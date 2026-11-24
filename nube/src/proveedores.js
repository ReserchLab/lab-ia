import { recomendados, tareaDe } from "../../comun/tareas.mjs";
import { cifrar, descifrar } from "./cifrado.js";
import { esDePago, generarDePago } from "../../comun/imagenes-pago.mjs";
import { normalizarKaggle, probarCloudflare, probarKaggle } from "./entrenador.js";

var ADMIN_DASHBOARD_URL = "https://lab-ia-admin.reserchlab.workers.dev";

var _cacheSalud = null;

var _cacheSaludTimestamp = 0;

var CACHE_SALUD_TTL = 3 * 60 * 1e3;

var sinWAI = (modelo, sinWorkersAI) => sinWorkersAI && modelo?.startsWith("workersai/") ? "auto" : modelo;

async function obtenerRankingSalud(modo) {
  const ahora = Date.now();
  if (_cacheSalud && ahora - _cacheSaludTimestamp < CACHE_SALUD_TTL) {
    return _cacheSalud.ranking[modo] || [];
  }
  try {
    const res = await fetch(`${ADMIN_DASHBOARD_URL}/api/admin/salud/ranking?modo=${modo}`);
    if (res.ok) {
      _cacheSalud = await res.json();
      _cacheSaludTimestamp = Date.now();
      return _cacheSalud.ranking[modo] || [];
    }
  } catch (e2) {
    console.warn("[salud] Error obteniendo ranking:", e2.message);
  }
  return [];
}

async function candidatosConSalud(modelo, estricto = false, modo = "chat", texto = "", sinWorkersAI = false, admin = false, modelosTexto, waiAgotado2) {
  modelo = sinWAI(modelo, sinWorkersAI);
  const lista = (await modelosTexto()).filter((m2) => m2.id !== "auto");
  const tarea = tareaDe({ tarea: modo }, modo) || modo;
  const ranking = await obtenerRankingSalud(tarea);
  const proveedoresSanitarios = new Set(ranking.filter((r2) => r2.estado === "sana").map((r2) => r2.id));
  const proveedoresDegradados = new Set(ranking.filter((r2) => r2.estado === "degradada").map((r2) => r2.id));
  let listaFiltrada = lista.filter((m2) => {
    const provId = m2.id.split("/")[0];
    if (provId === "workersai" || provId === "gateway_personal" || provId === "freellmapi") return true;
    return proveedoresSanitarios.has(provId) || proveedoresDegradados.has(provId);
  });
  if (!listaFiltrada.length) {
    console.warn(`[salud] No había modelos de proveedores sanos para ${tarea}, incluyendo todos disponibles`);
    listaFiltrada = lista;
  }
  let orden = conFreeLLMApiPrimero(listaFiltrada, [...new Set([...recomendados(listaFiltrada, tarea, 4).map((m2) => m2.id), ...sinWorkersAI ? [] : RESPALDO])], tarea);
  if (await waiAgotado2()) orden = [...orden.filter((m2) => !m2.startsWith("workersai/")), ...orden.filter((m2) => m2.startsWith("workersai/"))];
  if (!orden.length) {
    const wai = lista.find((m2) => m2.id.startsWith("workersai/"));
    if (wai) return [wai.id];
  }
  return modelo && modelo !== "auto" ? [modelo, ...orden.filter((m2) => m2 !== modelo)] : orden;
}

var WAI_TEXTO = [
  ["@cf/openai/gpt-oss-120b", "gpt-oss 120B", 128e3],
  ["@cf/nvidia/nemotron-3-120b-a12b", "Nemotron 3 120B", 256e3],
  ["@cf/qwen/qwen3.8-27b", "Qwen 3.8 27B", 262144],
  ["@cf/zai-org/glm-4.7-flash", "GLM-4.7 Flash", 131072],
  ["@cf/google/gemma-4-26b-a4b-it", "Gemma 4 26B", 256e3],
  ["@cf/meta/llama-4-scout-17b-16e-instruct", "Llama 4 Scout", 131e3],
  ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "Llama 3.3 70B", 24e3],
  ["@cf/mistralai/mistral-small-3.1-24b-instruct", "Mistral Small 3.1", 128e3],
  ["@cf/qwen/qwq-32b", "QwQ 32B (razonamiento)", 24e3],
  ["@cf/deepseek-ai/deepseek-r1-distill-qwen-32b", "DeepSeek R1 Distill 32B", 8e4],
  ["@cf/qwen/qwen3-30b-a3b-fp8", "Qwen 3 30B A3B", 32768],
  ["@cf/qwen/qwen2.5-coder-32b-instruct", "Qwen 2.5 Coder 32B", 32768],
  ["@cf/openai/gpt-oss-20b", "gpt-oss 20B", 128e3],
  ["@cf/aisingapore/gemma-sea-lion-v4-27b-it", "SEA-LION v4 27B", 128e3],
  ["@cf/ibm-granite/granite-4.0-h-micro", "Granite 4.0 Micro", 131e3],
  ["@cf/meta/llama-3.1-8b-instruct-fp8", "Llama 3.1 8B", 32e3]
].map(([id, nombre, contexto2]) => ({ id: `workersai/${id}`, nombre: `${nombre} · Workers AI`, contexto: contexto2 }));

var WAI_IMAGEN = [];

var CATALOGO = [
  { id: "workersai", nombre: "Cloudflare Workers AI", sinClave: true, nota: "incluido en tu cuenta: 10 000 neuronas al día gratis", enlace: "https://dash.cloudflare.com/?to=/:account/ai/workers-ai" },
  { id: "kilo", nombre: "Kilo Gateway", base: "https://api.kilo.ai/api/gateway", sinClave: true, filtro: (id) => /:free$/.test(id), nota: "modelos :free sin clave", enlace: "https://app.kilo.ai" },
  { id: "pollinations", nombre: "Pollinations", base: "https://text.pollinations.ai/openai", sinClave: true, nota: "texto sin clave; imágenes con clave gratis", enlace: "https://enter.pollinations.ai", recomendado: "Imágenes FLUX cuando se agota Workers AI (desde Cloudflare, sin clave casi siempre está al límite)" },
  { id: "ovh", nombre: "OVH AI Endpoints", base: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1", sinClave: true, nota: "sin clave: 2 peticiones por minuto", enlace: "https://endpoints.ai.cloud.ovh.net" },
  { id: "tavily", nombre: "Tavily", tipo: "busqueda", nota: "1000 búsquedas al mes gratis", enlace: "https://app.tavily.com/home", recomendado: "Búsqueda web: sin ella, Investigar usa solo las bases académicas" },
  { id: "groq", nombre: "Groq", base: "https://api.groq.com/openai/v1", nota: "gratis, muy rápido", enlace: "https://console.groq.com/keys", recomendado: "Texto muy rápido y gratis" },
  { id: "google", nombre: "Google AI Studio (Gemini)", base: "https://generativelanguage.googleapis.com/v1beta/openai", filtro: (id) => /gemini|gemma/.test(id) && !/embedding|tts|image|audio|live/.test(id), nota: "texto gratis con límites diarios; imágenes Nano Banana de pago", enlace: "https://aistudio.google.com/apikey", recomendado: "Gemini: contexto enorme, ideal para investigar. Con facturación activa, también imágenes Nano Banana (~0,04 US$)" },
  { id: "openrouter", nombre: "OpenRouter", base: "https://openrouter.ai/api/v1", filtro: (id) => /:free$/.test(id), nota: "decenas de modelos :free", enlace: "https://openrouter.ai/keys", recomendado: "Muchos modelos gratis" },
  { id: "cerebras", nombre: "Cerebras", base: "https://api.cerebras.ai/v1", nota: "gratis, muy rápido", enlace: "https://cloud.cerebras.ai" },
  { id: "mistral", nombre: "Mistral", base: "https://api.mistral.ai/v1", filtro: (id) => !/embed|moderation|ocr/.test(id), nota: "plan gratuito de experimentación", enlace: "https://console.mistral.ai/api-keys/" },
  { id: "nvidia", nombre: "NVIDIA NIM", base: "https://integrate.api.nvidia.com/v1", filtro: (id) => !/embed|rerank|guard|reward|parse|clip|retriever/.test(id), nota: "créditos gratis", enlace: "https://build.nvidia.com/settings/api-keys" },
  { id: "github", nombre: "GitHub Models", base: "https://models.github.ai/inference", nota: "token de GitHub con permiso models:read", enlace: "https://github.com/settings/personal-access-tokens" },
  { id: "huggingface", nombre: "Hugging Face", base: "https://router.huggingface.co/v1", nota: "créditos mensuales gratis; texto e imágenes FLUX.1", enlace: "https://huggingface.co/settings/tokens", recomendado: "Imágenes FLUX.1 de respaldo" },
  { id: "sambanova", nombre: "SambaNova", base: "https://api.sambanova.ai/v1", nota: "gratis con límites", enlace: "https://cloud.sambanova.ai/apis" },
  { id: "cohere", nombre: "Cohere", base: "https://api.cohere.ai/compatibility/v1", filtro: (id) => /command/.test(id), nota: "clave de prueba gratis", enlace: "https://dashboard.cohere.com/api-keys" },
  { id: "llm7", nombre: "LLM7", base: "https://api.llm7.io/v1", nota: "clave gratis", enlace: "https://dash.llm7.io/#/api-keys" },
  { id: "zai", nombre: "Z.ai (GLM)", base: "https://api.z.ai/api/paas/v4", nota: "GLM-4.x Flash gratis", enlace: "https://z.ai/manage-apikey/apikey-list" },
  { id: "deepseek", nombre: "DeepSeek", base: "https://api.deepseek.com/v1", nota: "de pago, muy barato", enlace: "https://platform.deepseek.com/api_keys" },
  { id: "kaggle", nombre: "Kaggle (GPU para entrenar)", tipo: "entrenamiento", nota: "gratis: 30 h de GPU a la semana. Formato usuario:clave (o pega kaggle.json). Verifica tu teléfono en Kaggle", enlace: "https://www.kaggle.com/settings", recomendado: "Entrenar tu propio modelo automáticamente" },
  { id: "cloudflare", nombre: "Cloudflare API (subir tu modelo)", tipo: "entrenamiento", nota: "formato ID_DE_CUENTA:TOKEN; token con permiso «Workers AI: Edit»", enlace: "https://dash.cloudflare.com/profile/api-tokens" },
  { id: "openai", nombre: "OpenAI", base: "https://api.openai.com/v1", filtro: (id) => /^(gpt|o\d)/.test(id) && !/audio|realtime|tts|transcribe|image|search/.test(id), nota: "de pago: texto y GPT Image", enlace: "https://platform.openai.com/api-keys", recomendado: "Imágenes GPT Image (desde ~0,005 US$ con gpt-image-1-mini)" },
  { id: "stability", nombre: "Stability AI", sinClave: false, nota: "plan gratuito: 100 créditos/día; imágenes SDXL/SD3.5", enlace: "https://platform.stability.ai/account/keys", recomendado: "SDXL 1.0 y SD3.5 Large gratis hasta 100 imágenes/día" },
  { id: "alibaba", nombre: "Alibaba DashScope (Qwen-Image)", sinClave: false, nota: "imagen gratis con clave", enlace: "https://dashscope.console.aliyun.com/apiKey", recomendado: "Qwen-Image: gratis con clave de DashScope" }
];

var POR_ID = Object.fromEntries(CATALOGO.map((p2) => [p2.id, p2]));

var HORAS_CACHE = 6;

var RESPALDO = ["workersai/@cf/openai/gpt-oss-120b", "workersai/@cf/meta/llama-3.3-70b-instruct-fp8-fast", "workersai/@cf/qwen/qwen3.8-27b"];

/**
 * Selector de FreeLLMAPI que va primero según la tarea. «fusion» consulta varios modelos y
 * combina sus respuestas (más calidad, más lento); «auto» elige el mejor disponible (rápido).
 * Se puede cambiar con FREELLMAPI_SELECTORES = '{"rapido":"auto","razonamiento":"fusion",...}'.
 */
var SELECTORES_FLM = { rapido: "auto", chat: "auto", razonamiento: "fusion", investigar: "fusion", codigo: "auto" };
var selectoresFlm = SELECTORES_FLM;
function configurarSelectoresFlm(env) {
  try { selectoresFlm = env.FREELLMAPI_SELECTORES ? { ...SELECTORES_FLM, ...JSON.parse(env.FREELLMAPI_SELECTORES) } : SELECTORES_FLM; } catch { selectoresFlm = SELECTORES_FLM; }
}

function conFreeLLMApiPrimero(listaFiltrada, orden, tarea) {
  const hayFlm = listaFiltrada.some((m2) => m2.id.startsWith("freellmapi/"));
  if (!hayFlm) return orden;
  const selector = selectoresFlm[tarea] || "auto";
  const freellmapi = recomendados(listaFiltrada.filter((m2) => m2.id.startsWith("freellmapi/")), tarea, 3).map((m2) => m2.id);
  // Primero el selector de FreeLLMAPI (fusión o auto), luego sus modelos concretos y al final Workers AI de respaldo.
  return [...new Set([`freellmapi/${selector}`, ...freellmapi, ...orden])];
}

var ErrorProveedor = class extends Error {
  
  constructor(mensaje, estado, proveedor) {
    super(mensaje);
    this.estado = estado;
    this.proveedor = proveedor;
  }
};

async function leerSSE(flujo, alDato) {
  const lector = flujo.getReader();
  const dec = new TextDecoder();
  let resto = "";
  for (; ; ) {
    const { value, done } = await lector.read();
    if (done) break;
    resto += dec.decode(value, { stream: true });
    const lineas = resto.split("\n");
    resto = lineas.pop();
    for (const l2 of lineas) {
      if (!l2.startsWith("data:")) continue;
      const d2 = l2.slice(5).trim();
      if (!d2 || d2 === "[DONE]") continue;
      try {
        alDato(JSON.parse(d2));
      } catch (e2) {
        if (e2 instanceof ErrorProveedor) throw e2;
      }
    }
  }
}

function trozo(j2) {
  if (j2.error) throw new ErrorProveedor(j2.error.message || JSON.stringify(j2.error), 502);
  const d2 = j2.choices?.[0]?.delta || {};
  return { texto: d2.content || (typeof j2.response === "string" ? j2.response : ""), razon: d2.reasoning_content || d2.reasoning || "" };
}

async function aBytes(salida) {
  if (salida instanceof ReadableStream) return new Uint8Array(await new Response(salida).arrayBuffer());
  if (salida instanceof ArrayBuffer) return new Uint8Array(salida);
  if (salida instanceof Uint8Array) return salida;
  const b642 = salida?.image || salida?.result?.image;
  if (b642) return Uint8Array.from(atob(b642), (c2) => c2.charCodeAt(0));
  throw new Error("el modelo no devolvió una imagen");
}

var tipoImagen = (b2) => b2[0] === 137 ? "image/png" : b2[0] === 82 && b2[8] === 87 ? "image/webp" : "image/jpeg";

/**
 * Modo comercial: cuando el laboratorio cobra (hay Stripe), quien no es admin solo usa
 * modelos que el laboratorio paga de verdad (Workers AI) o sus propias claves.
 * Nada de claves globales del admin ni de proveedores gratuitos sin clave: sus términos
 * prohíben revender o compartir ese acceso (Groq §3.2, OpenRouter §7, etc.).
 * Se puede forzar con MODO_COMERCIAL = "si" | "no".
 */
function modoComercial(env) {
  if (env.MODO_COMERCIAL === "si") return true;
  if (env.MODO_COMERCIAL === "no") return false;
  return Boolean(env.STRIPE_SECRET_KEY);
}

function crearGateway(env, usuario, { sinWorkersAI = false, admin = false, apiControl = null } = {}) {
  configurarSelectoresFlm(env);
  const sinWAI2 = (m2) => sinWorkersAI && m2?.startsWith("workersai/") ? "auto" : m2;
  // Solo claves propias y Workers AI para quien no administra un laboratorio que cobra.
  const restringido = modoComercial(env) && !admin;
  // FreeLLMAPI del negocio: solo se comparte con clientxs si su dueñx declara que esa
  // instancia usa únicamente claves de pago o con licencia comercial (FREELLMAPI_COMERCIAL = "si").
  const flmCompartible = !restringido || env.FREELLMAPI_COMERCIAL === "si";
  async function getFreeLLMApiConfig() {
    const [f2, k2] = await Promise.all([
      env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = ? AND clave = 'freellmapi_url'").bind(usuario).first(),
      env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = ? AND clave = 'freellmapi_key'").bind(usuario).first()
    ]);
    let url = f2 ? f2.valor.trim() : "";
    let clave = k2 ? k2.valor.trim() : "";
    // Instancia del negocio configurada como secretos del Worker (preferida sobre los ajustes en D1).
    if ((!url || !clave) && flmCompartible && env.FREELLMAPI_URL && env.FREELLMAPI_KEY) {
      url = url || env.FREELLMAPI_URL.trim();
      clave = clave || env.FREELLMAPI_KEY.trim();
    }
    if ((!url || !clave) && flmCompartible) {
      const [g2, gk] = await Promise.all([
        !url ? env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = '' AND clave = 'freellmapi_url'").first() : null,
        !clave ? env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = '' AND clave = 'freellmapi_key'").first() : null
      ]);
      if (!url) url = g2 ? g2.valor.trim() : "";
      if (!clave) clave = gk ? gk.valor.trim() : "";
    }
    return {
      id: "freellmapi",
      nombre: "FreeLLMAPI · Diversos modelos",
      base: url || "http://localhost:31415/v1",
      tipo: "chat",
      sinClave: true,
      // sin clave propia del usuario: usa la clave global guardada por el admin (abajo)
      nota: "Modelos disponibles: Claude 3.5 Sonnet, Haiku, Nemotron, Qwen 3.8, Gemma, Mistral, etc.",
      recomendado: "Proveedor principal",
      _url: url,
      _clave: clave
    };
  }
  
  let _freellmapiConfig = null;
  async function cachedFreeLLMApiConfig() {
    if (!_freellmapiConfig) _freellmapiConfig = await getFreeLLMApiConfig();
    return _freellmapiConfig;
  }
  
  let filasClaves = null;
  const claves = new Map();
  async function misClaves() {
    if (!filasClaves) {
      const [propias, globales] = await Promise.all([
        env.DB.prepare("SELECT proveedor, cifrada, iv, estado, detalle FROM claves WHERE usuario = ?").bind(usuario).all(),
        restringido ? { results: [] } : env.DB.prepare("SELECT proveedor, cifrada, iv, NULL AS estado, NULL AS detalle FROM claves_globales").all()
      ]);
      const mapa = Object.fromEntries(globales.results.map((f2) => [f2.proveedor, f2]));
      for (const f2 of propias.results) mapa[f2.proveedor] = f2;
      filasClaves = mapa;
    }
    return filasClaves;
  }
  
  async function claveDe(prov) {
    if (claves.has(prov)) return claves.get(prov);
    const f2 = (await misClaves())[prov];
    const clave = f2 ? await descifrar(env, f2.cifrada, f2.iv) : null;
    claves.set(prov, clave);
    return clave;
  }
  
  async function disponibles() {
    const mias = await misClaves();
    const flm = await cachedFreeLLMApiConfig();
    const provs = restringido && !(flm._url && flm._clave) ? [] : [flm];
    const libre = (p2) => p2.sinClave && (!restringido || p2.id === "workersai");
    return CATALOGO.filter((p2) => (p2.tipo || "chat") === "chat" && (libre(p2) || mias[p2.id]) && !(sinWorkersAI && p2.id === "workersai")).concat(provs);
  }
  
  async function modelosDe(p2) {
    if (p2.id === "workersai") return WAI_TEXTO;
    const llave = `modelos:${p2.id}:${p2.sinClave ? "" : usuario}`;
    const c2 = await env.DB.prepare("SELECT valor FROM cache WHERE clave = ? AND expira > ?").bind(llave, Date.now()).first();
    if (c2) return JSON.parse(c2.valor);
    const clave = p2.id === "freellmapi" ? p2._clave : await claveDe(p2.id);
    const res = await fetch(`${p2.base}/models`, { headers: clave ? { Authorization: `Bearer ${clave}` } : {}, signal: AbortSignal.timeout(15e3) });
    if (!res.ok) throw new ErrorProveedor(`${p2.nombre}: HTTP ${res.status}`, res.status, p2.id);
    const d2 = await res.json();
    const lista2 = (d2.data || d2.models || []).map((m2) => ({ id: String(m2.id || m2.name || "").replace(/^models\//, ""), contexto: m2.context_length || m2.context_window || m2.max_context_length || null })).filter((m2) => m2.id && (!p2.filtro || p2.filtro(m2.id))).slice(0, 120).map((m2) => ({ id: `${p2.id}/${m2.id}`, nombre: `${m2.id} · ${p2.nombre}`, contexto: m2.contexto }));
    await env.DB.prepare("INSERT OR REPLACE INTO cache (clave, valor, expira) VALUES (?, ?, ?)").bind(llave, JSON.stringify(lista2), Date.now() + HORAS_CACHE * 36e5).run();
    return lista2;
  }
  
  async function misLoras() {
    if (sinWorkersAI) return [];
    const f2 = await env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = ? AND clave = 'loras'").bind(usuario).first();
    return f2 ? JSON.parse(f2.valor) : [];
  }
  
  async function ponerLoras(lista2) {
    await env.DB.prepare("INSERT OR REPLACE INTO ajustes (usuario, clave, valor) VALUES (?, 'loras', ?)").bind(usuario, JSON.stringify(lista2.slice(0, 20))).run();
    listaTexto = null;
  }
  
  let listaTexto = null;
  async function modelosTexto() {
    if (listaTexto) return listaTexto;
    const provs = await disponibles();
    const [listas, loras] = await Promise.all([Promise.allSettled(provs.map(modelosDe)), misLoras()]);
    const freeLlmApiEntry = [await cachedFreeLLMApiConfig()];
    const todosModelos = [
      ...freeLlmApiEntry,
      { id: "auto", nombre: "Automático (laboratorio.ia elige y cambia si falla)" },
      ...loras.map((l2) => ({ id: `workersai/${l2.base}#lora:${l2.lora}`, nombre: `★ ${l2.etiqueta || l2.lora} · tu modelo entrenado`, propio: true })),
      ...listas.flatMap((r2) => r2.status === "fulfilled" ? r2.value : [])
    ];
    if (!sinWorkersAI) {
      const tieneWorkersAI2 = todosModelos.some((m2) => m2.id.startsWith("workersai/"));
      if (!tieneWorkersAI2 && WAI_TEXTO.length > 0) todosModelos.unshift(WAI_TEXTO[0]);
    }
    listaTexto = todosModelos;
    return listaTexto;
  }
  
  async function contarModelosDisponibles(modelo, modeloBuscado, modelosTexto2) {
    const idProv = modelo.split("/")[0];
    const todos = await modelosTexto2();
    const modelosProv = todos.filter((m2) => m2.id.startsWith(`${idProv}/`));
    return modelosProv.length;
  }
  
  async function modelosImagen() {
    return [];
  }
  
  const LLAVE_AGOTADO = "workersai:agotado";
  let agotado = null;
  async function waiAgotado2() {
    if (agotado === null) agotado = Boolean(await env.DB.prepare("SELECT 1 FROM cache WHERE clave = ? AND expira > ?").bind(LLAVE_AGOTADO, Date.now()).first());
    return agotado;
  }
  
  async function marcarAgotado() {
    agotado = true;
    const ma\u00F1ana = new Date();
    ma\u00F1ana.setUTCHours(24, 0, 0, 0);
    await env.DB.prepare("INSERT OR REPLACE INTO cache (clave, valor, expira) VALUES (?, ?, ?)").bind(LLAVE_AGOTADO, "1", ma\u00F1ana.getTime()).run();
  }
  
  async function candidatos(modelo, estricto = false, modo = "chat", texto = "") {
    modelo = sinWAI2(modelo);
    if (modelo && modelo !== "auto" && estricto) {
      try {
        separar(modelo);
      } catch (e2) {
        console.warn(`[candidatos] Modelo desconocido: ${modelo}`);
        modelo = "auto";
      }
    }
    return await candidatosConSalud(modelo, estricto, modo, texto, sinWorkersAI, admin, modelosTexto, waiAgotado2);
  }
  
  function separar(modelo) {
    const i2 = modelo.indexOf("/");
    const prov = POR_ID[modelo.slice(0, i2)];
    if (prov) return { prov, id: modelo.slice(i2 + 1) };
    if (modelo.startsWith("freellmapi/")) {
      return { prov: { id: "freellmapi", nombre: "FreeLLMAPI", base: "", sinClave: true }, id: modelo.slice(i2 + 1) };
    }
    throw new ErrorProveedor(`Modelo desconocido: ${modelo}`, 400);
  }
  
  async function llamar(modelo, mensajes, { stream, max = 4096, temperatura, se\u00F1al, tiempo = 6e4 }) {
    const { prov, id } = separar(modelo);
    if (prov.id === "workersai") {
      try {
        const [base2, lora] = id.split("#lora:");
        return await env.AI.run(base2, { messages: mensajes, stream, max_tokens: lora ? Math.min(max, 2048) : max, ...lora ? { lora } : {}, ...temperatura != null ? { temperature: temperatura } : {} });
      } catch (e2) {
        if (/4006|daily free allocation/.test(e2.message)) await marcarAgotado();
        throw new ErrorProveedor(`Workers AI: ${e2.message}`, /5035|not available on the Workers Free/.test(e2.message) ? 402 : 502, "workersai");
      }
    }
    let base = prov.base || "";
    let claveFreeLLMApi = null;
    if (prov.id === "freellmapi") {
      const cfg = await cachedFreeLLMApiConfig();
      if (!base) base = cfg.base;
      claveFreeLLMApi = cfg._clave || null;
    }
    if (!base) throw new ErrorProveedor(`${prov.nombre}: no hay URL configurada`, 400, "freellmapi");
    const clave = prov.id === "freellmapi" ? claveFreeLLMApi : await claveDe(prov.id);
    if (!clave && prov.id === "freellmapi") throw new ErrorProveedor(`${prov.nombre}: falta la clave de FreeLLMAPI`, 401, "freellmapi");
    if (!clave && !prov.sinClave) throw new ErrorProveedor(`${prov.nombre}: falta la clave`, 401, prov.id);
    const corte = AbortSignal.any([AbortSignal.timeout(tiempo), ...se\u00F1al ? [se\u00F1al] : []]);
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...clave ? { Authorization: `Bearer ${clave}` } : {} },
      body: JSON.stringify({ model: id, messages: mensajes, stream, max_tokens: max, ...temperatura != null ? { temperature: temperatura } : {} }),
      signal: corte
    });
    if (!res.ok) {
      const t2 = await res.text().catch(() => "");
      let m2 = t2.slice(0, 300);
      try {
        const j2 = JSON.parse(t2);
        m2 = j2.error?.message || j2.message || m2;
      } catch {
      }
      throw new ErrorProveedor(`${prov.nombre}: ${m2 || `HTTP ${res.status}`}`, res.status, prov.id);
    }
    return stream ? res.body : res.json();
  }
  
  async function completar(mensajes, { modelo = "auto", max = 400, temperatura = 0.2, tiempo = 9e4, estricto = false } = {}) {
    let ultimo2;
    for (const m2 of (await candidatos(modelo, estricto)).slice(0, 4)) {
      try {
        const d2 = await llamar(m2, mensajes, { stream: false, max, temperatura, tiempo });
        const msg = d2.choices?.[0]?.message || {};
        const texto = msg.content ?? (typeof d2.response === "string" ? d2.response : "") ?? "";
        const razonamiento = msg.reasoning_content || msg.reasoning || "";
        if (!texto && !razonamiento) throw new ErrorProveedor("respuesta vacía", 502);
        return { texto: texto || "", razonamiento, fin: d2.choices?.[0]?.finish_reason, modelo: m2 };
      } catch (e2) {
        ultimo2 = e2;
      }
    }
    throw ultimo2 || new Error("sin proveedores");
  }
  
  async function conversar(mensajes, { modelo = "auto", se\u00F1al, alTexto, alRazonamiento, tarea, modo, texto }) {
    let ultimo2;
    for (const m2 of (await candidatos(modelo, true, tarea || modo || "chat", texto || "")).slice(0, 4)) {
      let empezo = false;
      try {
        const flujo = await llamar(m2, mensajes, { stream: true, max: 8192, se\u00F1al, tiempo: 3e5 });
        await leerSSE(flujo, (j2) => {
          const { texto, razon } = trozo(j2);
          if (razon) {
            empezo = true;
            alRazonamiento?.(razon);
          }
          if (texto) {
            empezo = true;
            alTexto(texto);
          }
        });
        if (!empezo) throw new ErrorProveedor(`${m2}: respuesta vacía`, 502);
        return m2;
      } catch (e2) {
        ultimo2 = e2;
        if (empezo || se\u00F1al?.aborted) throw e2;
      }
    }
    throw ultimo2 || new Error("sin proveedores");
  }
  
  async function modeloAutomatico(modelo, estricto = false, modo = "chat") {
    const esModeloEspecifico = modelo && modelo !== "auto";
    if (!esModeloEspecifico) return modelo;
    const provId = modelo.split("/")[0];
    const proveedor = POR_ID[provId];
    if (proveedor && !proveedor.sinClave) {
      const ranking = await obtenerRankingSalud(modo);
      const gratuito = ranking.find((r2) => {
        const p2 = POR_ID[r2.id];
        return r2.estado === "sana" && (p2?.sinClave === true || r2.id === "workersai" || r2.id === "gateway_personal");
      });
      if (gratuito) {
        const lista2 = await modelosTexto();
        const modeloGratuito = lista2.find((m2) => m2.id.startsWith(`${gratuito.id}/`) && !m2.propio);
        if (modeloGratuito) {
          console.log(`[auto] Reemplazando ${modelo} con ${modeloGratuito.id} (sin clave necesaria)`);
          return modeloGratuito.id;
        }
      }
    }
    return modelo;
  }
  
  async function imagen(prompt2, { modelo = "auto", ancho = 1024, alto = 1024, estilo = "fotorrealista", calidad = "rapida" } = {}) {
    if (esDePago(modelo)) {
      const r2 = await generarDePago({
        google: await claveDe("google"),
        openai: await claveDe("openai"),
        stability: await claveDe("stability")
      }, modelo, prompt2, { ancho, alto });
      if (r2) return r2;
      throw Object.assign(new Error("La calidad «De pago» necesita tu clave de Google AI Studio, OpenAI, Stability AI o NVIDIA NIM. Añádela en Ajustes → Modelos y proveedores."), { imagen: true });
    }
    let intentos;
    if (modelo !== "auto") intentos = [modelo];
    else {
      const wai = calidad === "alta" ? estilo === "fotorrealista" ? ["@cf/leonardo/lucid-origin", "@cf/black-forest-labs/flux-2-dev"] : ["@cf/black-forest-labs/flux-2-dev", "@cf/leonardo/lucid-origin"] : [];
      intentos = [...wai, "@cf/black-forest-labs/flux-1-schnell"].map((m2) => `workersai/${m2}`);
      if (await waiAgotado2()) intentos = [];
      intentos.push("pollinations/flux", "huggingface/black-forest-labs/FLUX.1-schnell");
    }
    const errores = [];
    for (const m2 of intentos) {
      try {
        if (m2.startsWith("pollinations/")) {
          const clave = await claveDe("pollinations");
          if (restringido && !clave) continue; // sin clave propia no se usa el acceso gratuito compartido
          const sem = Math.floor(Math.random() * 1e9);
          const url = clave ? `https://gen.pollinations.ai/image/${encodeURIComponent(prompt2)}?width=${ancho}&height=${alto}&model=${m2.split("/")[1]}&nologo=true&seed=${sem}` : `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt2)}?width=${ancho}&height=${alto}&model=${m2.split("/")[1]}&nologo=true&seed=${sem}`;
          const r2 = await fetch(url, { headers: clave ? { Authorization: `Bearer ${clave}` } : {}, signal: AbortSignal.timeout(12e4) });
          if (!r2.ok) throw new Error(r2.status === 402 || r2.status === 401 ? "sin clave, límite de la IP compartida" : `HTTP ${r2.status}`);
          const datos2 = new Uint8Array(await r2.arrayBuffer());
          return { datos: datos2, tipo: r2.headers.get("content-type") || tipoImagen(datos2), modelo: m2 };
        }
        if (m2.startsWith("huggingface/")) {
          const clave = await claveDe("huggingface");
          if (!clave) {
            errores.push("Hugging Face: sin token");
            continue;
          }
          const r2 = await fetch(`https://router.huggingface.co/hf-inference/models/${m2.slice("huggingface/".length)}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json", Accept: "image/png" },
            body: JSON.stringify({ inputs: prompt2, parameters: { width: ancho, height: alto } }),
            signal: AbortSignal.timeout(12e4)
          });
          if (!r2.ok) throw new Error(`HTTP ${r2.status} ${(await r2.text()).slice(0, 120)}`);
          const datos2 = new Uint8Array(await r2.arrayBuffer());
          return { datos: datos2, tipo: r2.headers.get("content-type") || tipoImagen(datos2), modelo: m2 };
        }
        if (m2.startsWith("stability/")) {
          const clave = await claveDe("stability");
          if (!clave) {
            errores.push("Stability AI: sin clave");
            continue;
          }
          const modeloName = m2.slice("stability/".length);
          const r2 = await stabilityImage(clave, prompt2, { ancho, alto, modelo: modeloName });
          return r2;
        }
        if (m2.startsWith("alibaba/")) {
          const clave = await claveDe("alibaba");
          if (!clave) {
            errores.push("Alibaba DashScope: sin clave");
            continue;
          }
          const modeloName = m2.slice("alibaba/".length);
          const r2 = await qwenImage(clave, prompt2, { ancho, alto, modelo: modeloName });
          return r2;
        }
        const def = WAI_IMAGEN.find((x2) => `workersai/${x2.id}` === m2);
        if (!def) throw new Error(`Modelo de imagen desconocido: ${m2}`);
        let salida;
        try {
          salida = await env.AI.run(def.id, def.entrada({ prompt: prompt2, ancho, alto }));
        } catch (e2) {
          if (/4006|daily free allocation/.test(e2.message)) {
            await marcarAgotado();
            throw new Error("cuota diaria agotada");
          }
          throw e2;
        }
        const datos = await aBytes(salida);
        return { datos, tipo: tipoImagen(datos), modelo: m2 };
      } catch (e2) {
        errores.push(`${m2.split("/").slice(1).join("/").replace("@cf/", "")}: ${e2.message}`);
      }
    }
    const tieneClaves = Boolean(await claveDe("pollinations")) || Boolean(await claveDe("huggingface")) || Boolean(await claveDe("alibaba"));
    if (modelo === "auto" && await waiAgotado2() && !tieneClaves) {
      throw Object.assign(new Error("Hoy se acabó la cuota gratis de imágenes de Workers AI (vuelve a las 00:00 UTC). Para seguir generando ya, añade una clave gratis de Pollinations, Hugging Face, Stability AI o NVIDIA NIM en Ajustes → Modelos y proveedores."), { imagen: true });
    }
    throw Object.assign(new Error(`No se pudo generar la imagen. ${errores.join(" · ")}`), { imagen: true });
  }
  
  async function buscar(consulta, n2 = 5) {
    const clave = await claveDe("tavily");
    if (!clave) throw new Error("No search key configured");
    const r2 = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${clave}` },
      body: JSON.stringify({ query: consulta, max_results: n2 }),
      signal: AbortSignal.timeout(3e4)
    });
    if (!r2.ok) throw new Error(`Tavily HTTP ${r2.status}`);
    return r2.json();
  }
  
  async function lista() {
    const mias = await misClaves();
    const flm = await cachedFreeLLMApiConfig();
    const proveedores = CATALOGO.map((p2) => ({
      id: p2.id,
      nombre: p2.nombre,
      tipo: p2.tipo === "busqueda" ? "búsqueda" : p2.tipo || "chat",
      sinClave: Boolean(p2.sinClave),
      configurado: Boolean(p2.sinClave || mias[p2.id]),
      propia: Boolean(mias[p2.id]),
      estado: mias[p2.id]?.estado || (p2.sinClave ? "sana" : null),
      detalle: mias[p2.id]?.detalle || "",
      enlace: p2.enlace,
      nota: p2.nota || "",
      recomendado: p2.recomendado || ""
    }));
    proveedores.unshift({
      id: "freellmapi",
      nombre: flm.nombre,
      tipo: "chat",
      sinClave: flm.sinClave,
      configurado: Boolean(flm._url || mias["freellmapi"]),
      propia: Boolean(mias["freellmapi"]),
      estado: mias["freellmapi"]?.estado || (flm._url ? "configurada" : null),
      detalle: flm._url ? `URL: ${flm._url}` : "",
      enlace: null,
      nota: flm.nota,
      recomendado: flm.recomendado
    });
    return { sesion: "ok", nube: true, resumen: { configured: proveedores.filter((p2) => p2.configurado).length, total: proveedores.length }, proveedores };
  }
  
  async function probarClave(p2, clave) {
    if (p2.id === "kaggle") return probarKaggle(clave);
    if (p2.id === "cloudflare") return probarCloudflare(clave);
    if (p2.id === "tavily") {
      const r3 = await fetch("https://api.tavily.com/search", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${clave}` }, body: JSON.stringify({ query: "test", max_results: 1 }), signal: AbortSignal.timeout(2e4) });
      return { ok: r3.ok, detalle: r3.ok ? "" : `HTTP ${r3.status}` };
    }
    const r2 = await fetch(`${p2.base}/models`, { headers: { Authorization: `Bearer ${clave}` }, signal: AbortSignal.timeout(2e4) });
    if (!r2.ok) return { ok: false, detalle: `HTTP ${r2.status}` };
    const d2 = await r2.json().catch(() => ({}));
    const n2 = (d2.data || d2.models || []).filter((m2) => !p2.filtro || p2.filtro(String(m2.id || m2.name || "").replace(/^models\//, ""))).length;
    return { ok: true, modelos: n2 };
  }
  
  async function agregar(plataforma, clave) {
    const p2 = POR_ID[plataforma];
    if (!p2 || p2.id === "workersai") throw Object.assign(new Error("Proveedor desconocido"), { estado: 400 });
    if (p2.id === "kaggle") clave = normalizarKaggle(clave);
    const prueba = await probarClave(p2, clave).catch((e2) => ({ ok: false, detalle: e2.message }));
    const { cifrada, iv } = await cifrar(env, clave);
    await env.DB.batch([
      env.DB.prepare("INSERT OR REPLACE INTO claves (usuario, proveedor, cifrada, iv, estado, detalle, creada) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(usuario, p2.id, cifrada, iv, prueba.ok ? "sana" : "inválida", prueba.detalle || "", Date.now()),
      env.DB.prepare("DELETE FROM cache WHERE clave = ?").bind(`modelos:${p2.id}:${p2.sinClave ? "" : usuario}`)
    ]);
    return { enmascarada: `${clave.slice(0, 4)}…${clave.slice(-4)}`, estado: prueba.ok ? "válida" : "inválida", modelos: prueba.modelos ?? null, detalle: prueba.detalle || "" };
  }
  
  async function quitar(plataforma) {
    await env.DB.prepare("DELETE FROM claves WHERE usuario = ? AND proveedor = ?").bind(usuario, plataforma).run();
  }
  
  return { completar, conversar, imagen, modelosTexto, modelosImagen, buscar, enLinea: async () => true, lista, agregar, quitar, misLoras, ponerLoras, claveDe };
}

export { modoComercial, crearGateway };
