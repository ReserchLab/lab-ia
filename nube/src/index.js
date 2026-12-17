import './red.js';
import { COSTES, MONEDAS, PLANES, PLANES_PAGADOS, anotar, canjear, catalogoPlanes, crearCodigo, guardarSuscripcion, planDe, porSuscripcionStripe, revisar, uso } from "./planes.js";
import { crearGateway } from "./proveedores.js";
import { LIMITES, asegurarInvitado, consumir, esDemo, rutaBloqueada } from "./demo.js";
import { AlmacenD1, tareasD1 } from "./almacen.js";
import { SkillsD1 } from "./skills.js";
import { crearNucleo } from "../../comun/nucleo.mjs";
import { borrarCuenta, claveUnificada, comprobarContrasena, crearEnlaceRecuperar, entrar, exportarCuenta, limitarIntentos, limpiarIntentos, galletaBorrada, galletaSesion, hayUsuarios, ponerRegistroAbierto, regenerarClave, registrar, registroAbierto, restablecer, salir, solicitarRecuperar, usuarioDeClave, usuarioDeSesion } from "./cuentas.js";
import { procesarArchivo, procesarURLs } from "./archivos.js";
import { TEMAS, avanzar, cancelar, crear, datosPorToken, ultimo, vistaPublica } from "./entrenador.js";
import { BASES_LORA } from "../../comun/entrenamiento.mjs";
import { rutasComunes } from "../../comun/api.mjs";
import { asegurarEsquema } from "./esquema.js";
import { manejarOpenAI } from "./openai.js";

var VERSION = "1.6.0";

// Planes que incluyen la clave de API labia-… (además de admin y quien trae su propia clave).
// Fecha de la versión vigente de /terminos y /privacidad.
var TERMINOS_VERSION = "2026-11-23";

var PLANES_CON_API = ["laboratorio", "instituto", "total", "admin", "clave_propia"];

var APK = { version: "1.6.0", tamanoKB: 143, url: "https://lab-ia.reserchlab.workers.dev/descargar", espejo: "https://labia-ciencia.pages.dev/laboratorio.ia.apk" };

async function resumenPlan(env, usuario) {
  const { plan, estado, periodo_fin } = await planDe(env, usuario);
  return { plan, planEstado: estado, planHasta: periodo_fin, uso: await uso(env, usuario.id, plan) };
}

function tieneWorkersAI(u2) {
  return true;
}

var json2 = (datos, estado = 200, extra = {}) => new Response(JSON.stringify(datos), {
  status: estado,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra }
});

function explicarNube(e2) {
  const m2 = e2?.message || "";
  if (e2?.imagen) return m2;
  if (/No search key configured/.test(m2)) return "buscador web no configurado";
  if (/neurons|daily free allocation/.test(m2)) return "Capacidad de Workers AI temporalmente agotada. El administrador puede ampliarla; mientras tanto, laboratorio.ia usará otros modelos disponibles.";
  return null;
}

async function registrarFallos(env, fallos) {
  if (!fallos?.length) return;
  const ahora = Date.now();
  for (const fallo of fallos) {
    const sep = fallo.indexOf(": ");
    const fuente = sep > 0 ? fallo.slice(0, sep).toLowerCase().replace(/\s+/g, "_") : "desconocido";
    const mensaje = sep > 0 ? fallo.slice(sep + 2) : fallo;
    const clave = `alerta:${fuente}`;
    const existente = await env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = '' AND clave = ?").bind(clave).first().catch(() => null);
    let registro = { mensaje, ts: ahora, count: 1, bloqueadoHasta: null };
    if (existente) {
      try {
        const prev = JSON.parse(existente.valor);
        registro.count = (prev.count || 0) + 1;
      } catch {
      }
    }
    if (/429/.test(mensaje)) registro.bloqueadoHasta = ahora + 36e5;
    await env.DB.prepare("INSERT OR REPLACE INTO ajustes (usuario, clave, valor) VALUES ('', ?, ?)").bind(clave, JSON.stringify(registro)).run().catch(() => {
    });
  }
}

function contexto(env, usuario) {
  const gateway = crearGateway(env, usuario.id, {
    sinWorkersAI: esDemo(env) || !tieneWorkersAI(usuario),
    admin: usuario.rol === "admin"
  });
  const almacen = new AlmacenD1(env.DB, usuario.id);
  const skills = new SkillsD1(env.DB, usuario.id);
  const tareas = tareasD1(env.DB, usuario.id);
  const nucleo = crearNucleo({
    gateway,
    almacen,
    skills,
    tareas,
    explicarExtra: explicarNube,
    verificacionAparte: true,
    guardarImagen: async (datos, tipo) => {
      const id = crypto.randomUUID();
      await env.MEDIA.put(id, datos, { metadata: { tipo, usuario: usuario.id } });
      return `/media/${id}`;
    }
  });
  return { gateway, almacen, skills, tareas, nucleo };
}

function respuestaSSE(ejecutar, request) {
  const { readable, writable } = new TransformStream();
  const w2 = writable.getWriter();
  const enc = new TextEncoder();
  let cerrado = false;
  const emitir = (evento, datos) => {
    if (!cerrado) w2.write(enc.encode(`event: ${evento}
data: ${JSON.stringify(datos)}

`)).catch(() => {
      cerrado = true;
    });
  };
  const latido = setInterval(() => {
    if (!cerrado) w2.write(enc.encode(": latido\n\n")).catch(() => {
      cerrado = true;
    });
  }, 15e3);
  const tarea = (async () => {
    try {
      await ejecutar(emitir, request.signal);
    } finally {
      clearInterval(latido);
      cerrado = true;
      await w2.close().catch(() => {
      });
    }
  })();
  return { respuesta: new Response(readable, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } }), tarea };
}

async function api(request, env, ctx, ruta, invitado) {
  const metodo = request.method;
  let leido;
  const cuerpo = async () => leido ??= await request.json().catch(() => ({}));
  if (esDemo(env)) {
    if (rutaBloqueada(metodo, ruta)) return json2({ error: "No disponible en la versión de prueba. Crea tu propio laboratorio.ia gratis: https://labia-ciencia.pages.dev" }, 403);
    if (ruta === "/api/estado" && metodo === "GET") {
      const u2 = await usuarioDeSesion(env, request);
      return json2({ version: VERSION, nube: true, demo: false, autorizado: Boolean(u2), local: false, gateway: true, usuario: u2 ? { email: u2.email, rol: u2.rol } : null, hayUsuarios: await hayUsuarios(env), repo: env.REPO });
    }
    if (ruta === "/api/chat" && metodo === "POST") {
      const p2 = await cuerpo();
      if (p2.modo === "imagen") return json2({ error: "Las imágenes no están en la versión de prueba. En tu propio laboratorio.ia sí: https://labia-ciencia.pages.dev" }, 403);
      if (Array.isArray(p2.combinar?.modelos)) p2.combinar.modelos = p2.combinar.modelos.slice(0, LIMITES.modelosCombinados);
      const peso = p2.combinar?.modelos?.length >= 2 ? p2.combinar.modelos.length : 1;
      if (p2.archivo) {
        const buffer = p2.archivo;
        const nombre = p2.nombreArchivo || "archivo.txt";
        const tipo = p2.mimeType || "text/plain";
        const resultado = await procesarArchivo(buffer, nombre, tipo);
        if (resultado.error) return json2({ error: resultado.error }, 400);
        p2.texto = (p2.texto || "") + "\n\n--- Archivo adjunto ---\n" + resultado.texto;
      }
      await consumir(env, request, invitado.id, p2.modo, peso);
    }
  }
  if (ruta === "/api/publico/info") {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Cache-Control": "public, max-age=300" };
    if (metodo === "OPTIONS") return new Response(null, { headers: cors });
    const { MOTORES: MOTORES2 } = await import("../../comun/motores.mjs");
    const { catalogo: catalogoFuentes } = await import("../../comun/fuentes.mjs");
    const fuentes = catalogoFuentes(null).map(({ id, nombre, area }) => ({ id, nombre, area }));
    return json2({
      version: VERSION,
      app: "https://lab-ia.reserchlab.workers.dev",
      registroAbierto: await registroAbierto(env),
      pagos: Boolean(env.STRIPE_SECRET_KEY),
      planes: catalogoPlanes(),
      costes: COSTES,
      motores: MOTORES2.map(({ id, nombre, icono, resumen, tarea }) => ({ id, nombre, icono, resumen, tarea })),
      skills: (await new SkillsD1(env.DB, "").todas()).length,
      fuentes,
      apk: APK
    }, 200, cors);
  }
  if (ruta === "/api/estado" && metodo === "GET") {
    const u2 = await usuarioDeSesion(env, request);
    return json2({
      version: VERSION,
      nube: true,
      autorizado: Boolean(u2),
      local: false,
      gateway: true,
      usuario: u2 ? { email: u2.email, rol: u2.rol } : null,
      hayUsuarios: await hayUsuarios(env),
      registroAbierto: await registroAbierto(env),
      repo: env.REPO,
      apk: APK,
      pagos: Boolean(env.STRIPE_SECRET_KEY),
      ...u2 ? await resumenPlan(env, u2) : {}
    });
  }
  if (ruta === "/api/cuenta/registro" && metodo === "POST") {
    const { email, password, acepta } = await cuerpo();
    if (acepta !== true) return json2({ error: "Debes aceptar los Términos y el Aviso de privacidad, y tener 18 años o más." }, 400);
    await limitarIntentos(env, `registro:ip:${request.headers.get("CF-Connecting-IP") || "?"}`, 5, 36e5);
    const token = await registrar(env, email, password);
    // Prueba del consentimiento: qué versión de los términos aceptó y cuándo.
    ctx.waitUntil((async () => {
      const u2 = await env.DB.prepare("SELECT id FROM usuarios WHERE email = ?").bind(String(email).trim().toLowerCase()).first();
      if (u2) await env.DB.prepare("INSERT OR REPLACE INTO ajustes (usuario, clave, valor) VALUES (?, 'consentimiento', ?)").bind(u2.id, JSON.stringify({ terminos: TERMINOS_VERSION, mayorDeEdad: true, fecha: Date.now() })).run();
    })());
    return json2({ ok: true }, 200, { "Set-Cookie": galletaSesion(token) });
  }
  if (ruta === "/api/cuenta/entrar" && metodo === "POST") {
    const { email, password } = await cuerpo();
    // Máximo 10 intentos fallidos cada 15 min por IP y por email.
    const ip = request.headers.get("CF-Connecting-IP") || "?";
    const claveEmail = `login:e:${String(email || "").trim().toLowerCase()}`;
    await limitarIntentos(env, `login:ip:${ip}`, 10, 9e5);
    await limitarIntentos(env, claveEmail, 10, 9e5);
    const token = await entrar(env, email, password);
    ctx.waitUntil(limpiarIntentos(env, claveEmail));
    return json2({ ok: true }, 200, { "Set-Cookie": galletaSesion(token) });
  }
  if (ruta === "/api/cuenta/salir" && metodo === "POST") {
    await salir(env, request);
    return json2({ ok: true }, 200, { "Set-Cookie": galletaBorrada() });
  }
  if (ruta === "/api/cuenta/recuperar" && metodo === "POST") {
    const { email } = await cuerpo();
    if (!email?.trim()) return json2({ error: "Escribe tu email" }, 400);
    await limitarIntentos(env, `recuperar:ip:${request.headers.get("CF-Connecting-IP") || "?"}`, 5, 36e5);
    await solicitarRecuperar(env, email, new URL(request.url).origin);
    return json2({ ok: true });
  }
  if (ruta === "/api/stripe/webhook" && metodo === "POST") {
    if (!env.STRIPE_WEBHOOK_SECRET) return json2({ error: "Webhook no configurado" }, 503);
    const firma = request.headers.get("stripe-signature") || "";
    const crudo = await request.text();
    const { initStripe: initStripe2 } = await import("./stripe.js");
    const st2 = await initStripe2(env);
    let evento;
    try {
      evento = await st2.webhooks.constructEventAsync(crudo, firma, env.STRIPE_WEBHOOK_SECRET);
    } catch (e2) {
      return json2({ error: `Firma no válida: ${e2.message}` }, 400);
    }
    const o2 = evento.data.object;
    if (evento.type === "checkout.session.completed" && o2.mode === "subscription") {
      const sub = await st2.subscriptions.retrieve(o2.subscription);
      await guardarSuscripcion(env, {
        usuario: o2.metadata?.id_usr || o2.client_reference_id,
        plan: o2.metadata?.plan || "semilla",
        estado: "activa",
        cliente: o2.customer,
        suscripcion: o2.subscription,
        periodo_fin: sub.current_period_end * 1e3,
        moneda: (o2.currency || "usd").toUpperCase()
      });
    } else if (evento.type === "invoice.paid" || evento.type === "invoice.payment_succeeded") {
      if (o2.subscription) {
        const sub = await st2.subscriptions.retrieve(o2.subscription);
        await porSuscripcionStripe(env, o2.subscription, { estado: "activa", periodo_fin: sub.current_period_end * 1e3 });
      }
    } else if (evento.type === "invoice.payment_failed") {
      if (o2.subscription) await porSuscripcionStripe(env, o2.subscription, { estado: "pago_fallido" });
    } else if (evento.type === "customer.subscription.updated") {
      const estado = o2.cancel_at_period_end ? "cancelada" : o2.status === "active" ? "activa" : o2.status;
      await porSuscripcionStripe(env, o2.id, { estado, plan: o2.metadata?.plan || null, periodo_fin: o2.current_period_end * 1e3 });
    } else if (evento.type === "customer.subscription.deleted") {
      await porSuscripcionStripe(env, o2.id, { estado: "terminada", periodo_fin: Date.now() });
    }
    return json2({ recibido: true });
  }
  if (ruta === "/api/cuenta/restablecer" && metodo === "POST") {
    const { token, password } = await cuerpo();
    if (!token) return json2({ error: "Falta el enlace de recuperación" }, 400);
    const sesion = await restablecer(env, token, password);
    return json2({ ok: true }, 200, { "Set-Cookie": galletaSesion(sesion) });
  }
  const usuario = invitado || await usuarioDeSesion(env, request);
  if (!usuario) return json2({ error: "Inicia sesión en laboratorio.ia" }, 401);
  const c2 = contexto(env, usuario);
  if (usuario.rol !== "admin" && !esDemo(env)) {
    const soloAdmin = ruta.startsWith("/api/proveedores") && metodo !== "GET" || ruta.startsWith("/api/usuario/clave-cloudflare") || ruta.startsWith("/api/usuario/gateway") && metodo !== "GET" || ruta === "/api/tareas" && metodo === "PUT" || ruta === "/api/tareas/recomendar" || ruta === "/api/tareas/probar";
    if (soloAdmin) return json2({ error: "Esto lo configura el administrador del laboratorio." }, 403);
    if (ruta.startsWith("/api/entrenamiento/auto") || ruta.startsWith("/api/entrenamiento/modelos") || ruta.startsWith("/api/entrenamiento/sinteticos")) {
      const { plan } = await planDe(env, usuario);
      if (!["instituto", "total"].includes(plan)) return json2({ error: "Entrenar tu propio modelo está en los labs Instituto y Acceso total." }, 403);
    }
  }
  if (ruta === "/api/chat" && metodo === "POST" && !esDemo(env)) {
    const p2 = await cuerpo();
    if (p2.modo === "imagen") return json2({ error: "La generación de imágenes está desactivada por ahora. Usa Lab Rápido, Lab Profundo o Lab Investigación." }, 403);
    const modelos = p2.combinar?.modelos?.length >= 2 ? p2.combinar.modelos.length : 1;
    const { plan } = await planDe(env, usuario);
    const r2 = await revisar(env, usuario.id, plan, { motor: p2.motor, modo: p2.modo, modelos });
    if (!r2.ok) return json2({ error: r2.mensaje, limite: { motivo: r2.motivo, coste: r2.cobro, limite: r2.limite, usados: r2.usados, plan } }, 402);
    ctx.waitUntil(anotar(env, usuario.id, r2.cobro));
  }
  if (ruta === "/api/cuenta" && metodo === "GET") {
    return json2({ email: usuario.email, rol: usuario.rol, clave: await claveUnificada(env, usuario.id), registroAbierto: await registroAbierto(env) });
  }
  // Derechos ARCO: descargar todos tus datos y borrar tu cuenta tú mismx.
  if (ruta === "/api/cuenta/exportar" && metodo === "GET") {
    const datos = await exportarCuenta(env, usuario.id);
    return new Response(JSON.stringify(datos, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="laboratorio-ia-mis-datos-${new Date().toISOString().slice(0, 10)}.json"` } });
  }
  if (ruta === "/api/cuenta" && metodo === "DELETE") {
    if (usuario.rol === "admin") return json2({ error: "La cuenta de administración no se puede borrar desde aquí." }, 400);
    const { password, confirmacion } = await cuerpo();
    if (confirmacion !== "BORRAR") return json2({ error: "Escribe BORRAR para confirmar." }, 400);
    await limitarIntentos(env, `borrar:${usuario.id}`, 5, 9e5);
    await comprobarContrasena(env, usuario.id, password);
    const { media, suscripcionStripe } = await borrarCuenta(env, usuario.id);
    ctx.waitUntil((async () => {
      if (suscripcionStripe && env.STRIPE_SECRET_KEY) {
        try {
          const { initStripe: initStripe2 } = await import("./stripe.js");
          const st2 = await initStripe2(env);
          await st2.subscriptions.cancel(suscripcionStripe);
        } catch (e2) { console.error("borrar cuenta: no se pudo cancelar Stripe", suscripcionStripe, e2.message); }
      }
      for (const id of media) await env.MEDIA.delete(id).catch(() => {});
    })());
    return json2({ ok: true }, 200, { "Set-Cookie": galletaBorrada() });
  }
  if (ruta === "/api/cuenta/clave" && metodo === "POST") return json2({ clave: await regenerarClave(env, usuario.id) });
  if (ruta === "/api/cuenta/registro-abierto" && metodo === "PUT") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const { abierto } = await cuerpo();
    await ponerRegistroAbierto(env, Boolean(abierto));
    return json2({ registroAbierto: Boolean(abierto) });
  }
  if (ruta === "/api/admin/recuperar" && metodo === "POST") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const { email } = await cuerpo();
    const enlace = await crearEnlaceRecuperar(env, email, new URL(request.url).origin);
    if (!enlace) return json2({ error: "Ese email no tiene cuenta aquí" }, 404);
    const { hayCorreo: hayCorreo2 } = await import("./correo.js");
    return json2({ enlace, correo: hayCorreo2(env) });
  }
  if (ruta === "/api/admin/globales" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const r2 = await env.DB.prepare("SELECT proveedor, base, actualizada FROM claves_globales ORDER BY proveedor").all();
    return json2({ globales: r2.results || [] });
  }
  if (ruta === "/api/admin/globales" && metodo === "POST") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const { proveedor, clave, base } = await cuerpo();
    if (!proveedor || !clave?.trim()) return json2({ error: "Falta proveedor o clave" }, 400);
    const cifrado = await import("./cifrado.js").then((m2) => m2.cifrar(env, clave.trim()));
    await env.DB.prepare(
      "INSERT OR REPLACE INTO claves_globales (proveedor, cifrada, iv, base, actualizada) VALUES (?, ?, ?, ?, ?)"
    ).bind(proveedor, cifrado.cifrada, cifrado.iv, base || "", Date.now()).run();
    return json2({ ok: true, mensaje: `Clave global para ${proveedor} guardada` });
  }
  if (ruta.startsWith("/api/admin/globales/") && metodo === "DELETE") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const proveedor = ruta.split("/").pop();
    await env.DB.prepare("DELETE FROM claves_globales WHERE proveedor = ?").bind(proveedor).run();
    return json2({ ok: true, mensaje: `Clave global para ${proveedor} eliminada` });
  }
  if (ruta === "/api/admin/users" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const users = await env.DB.prepare("SELECT id, email, rol, creado FROM usuarios ORDER BY creado DESC LIMIT 100").all();
    const userConvs = await env.DB.prepare("SELECT usuario, COUNT(*) as cnt FROM conversaciones GROUP BY usuario").all();
    const convMap = Object.fromEntries((userConvs.results || []).map((r2) => [r2.usuario, r2.cnt]));
    const userMsgs = await env.DB.prepare("SELECT m.conversacion, COUNT(*) as cnt FROM mensajes m JOIN conversaciones c ON m.conversacion = c.id GROUP BY c.usuario").all();
    const msgMap = Object.fromEntries((userMsgs.results || []).map((r2) => {
      const uid = userConvs.results?.find((u2) => u2.usuario === r2.conversacion)?.usuario;
      return [uid, r2.cnt];
    }));
    return json2({ total: users.results?.length || 0, users: (users.results || []).map((u2) => ({ ...u2, conversaciones: convMap[u2.id] || 0, mensajes: msgMap[u2.id] || 0 })) });
  }
  if (ruta.startsWith("/api/admin/users/") && metodo === "DELETE") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const userId = ruta.split("/").pop();
    if (userId === usuario.id) return json2({ error: "No puedes eliminar tu propia cuenta" }, 400);
    await env.DB.prepare("DELETE FROM usuarios WHERE id = ?").bind(userId).run();
    await env.DB.prepare("DELETE FROM sesiones WHERE usuario = ?").bind(userId).run();
    await env.DB.prepare("DELETE FROM conversaciones WHERE usuario = ?").bind(userId).run();
    await env.DB.prepare("DELETE FROM mensajes WHERE conversacion IN (SELECT id FROM conversaciones WHERE usuario = ?)").bind(userId).run();
    return json2({ ok: true });
  }
  if (ruta === "/api/admin/conversations" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const convs = await env.DB.prepare(`
      SELECT c.id, c.titulo, c.skill, c.creada, u.email
      FROM conversaciones c
      LEFT JOIN usuarios u ON c.usuario = u.id
      ORDER BY c.creada DESC
      LIMIT 50
    `).all();
    const convMsgs = await env.DB.prepare("SELECT conversacion, COUNT(*) as cnt FROM mensajes GROUP BY conversacion").all();
    const msgMap = Object.fromEntries((convMsgs.results || []).map((r2) => [r2.conversacion, r2.cnt]));
    return json2({ total: convs.results?.length || 0, conversations: (convs.results || []).map((c3) => ({ ...c3, mensaje_count: msgMap[c3.id] || 0 })) });
  }
  if (ruta === "/api/admin/messages" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const r2 = await env.DB.prepare("SELECT COUNT(*) as total FROM mensajes").first();
    const modelos = await env.DB.prepare(`
      SELECT
        CASE
          WHEN meta LIKE '%modelo%"%' THEN json_extract(meta, '$.modelo')
          WHEN contenido LIKE '%workersai/%' THEN 'workersai'
          ELSE 'unknown'
        END as modelo,
        COUNT(*) as cnt
      FROM mensajes
      WHERE meta IS NOT NULL AND meta != ''
      GROUP BY modelo
      ORDER BY cnt DESC
      LIMIT 10
    `).all();
    return json2({ total: r2?.total || 0, modelos: modelos.results || [] });
  }
  if (ruta === "/api/admin/sessions" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const r2 = await env.DB.prepare("SELECT COUNT(*) as total FROM sesiones WHERE expira > ?").bind(Date.now()).first();
    return json2({ total: r2?.total || 0 });
  }
  if (ruta === "/api/admin/model-trends" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const trends = await env.DB.prepare(`
      SELECT
        strftime('%Y-%m-%d', creado/1000, 'unixepoch') as day,
        CASE
          WHEN meta LIKE '%modelo%"%' THEN json_extract(meta, '$.modelo')
          WHEN contenido LIKE '%workersai/%' THEN 'workersai'
          ELSE 'unknown'
        END as modelo,
        COUNT(*) as cnt
      FROM mensajes
      WHERE meta IS NOT NULL AND meta != ''
      GROUP BY day, modelo
      ORDER BY day DESC, cnt DESC
      LIMIT 40
    `).all();
    return json2({ trends: trends.results || [] });
  }
  if (ruta === "/api/admin/stats" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const [users, convs, msgs, sessions, imagenes] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) as total FROM usuarios").first(),
      env.DB.prepare("SELECT COUNT(*) as total FROM conversaciones").first(),
      env.DB.prepare("SELECT COUNT(*) as total FROM mensajes").first(),
      env.DB.prepare("SELECT COUNT(*) as total FROM sesiones WHERE expira > ?").bind(Date.now()).first(),
      env.DB.prepare("SELECT COUNT(*) as total FROM kv WHERE namespace = ?").bind("MEDIA").first()
    ]);
    const hoy2 = new Date();
    hoy2.setHours(0, 0, 0, 0);
    const hoyMs = hoy2.getTime();
    const activHoy = await env.DB.prepare(`
      SELECT
        (SELECT COUNT(*) FROM usuarios WHERE creado >= ?) as nuevos,
        (SELECT COUNT(*) FROM conversaciones WHERE creada >= ?) as nuevas_conv,
        (SELECT COUNT(*) FROM mensajes WHERE creado >= ?) as nuevos_msgs
    `).bind(hoyMs, hoyMs, hoyMs).first();
    const agotado = await env.DB.prepare("SELECT valor FROM cache WHERE clave = ? AND expira > ?").bind("workersai:agotado", Date.now()).first();
    return json2({
      users: users?.total || 0,
      conversaciones: convs?.total || 0,
      mensajes: msgs?.total || 0,
      sesiones_activas: sessions?.total || 0,
      imagenes_storage: imagenes?.total || 0,
      hoy: activHoy || { nuevos: 0, nuevas_conv: 0, nuevos_msgs: 0 },
      workersai_agotado: Boolean(agotado)
    });
  }
  if (ruta === "/api/proveedores" && metodo === "GET") return json2(await c2.gateway.lista());
  if (ruta === "/api/proveedores/gratis" && metodo === "POST") return json2({ activados: [] });
  if (ruta === "/api/proveedores/clave" && metodo === "POST") {
    if (usuario.rol !== "admin") return json2({ error: "Las claves de proveedores las gestiona el administrador." }, 403);
    const { plataforma, clave } = await cuerpo();
    if (!plataforma || !clave?.trim()) return json2({ error: "Falta la clave" }, 400);
    if (plataforma === "freellmapi" || plataforma === "freellmapi_clave") {
      const valor = clave.trim();
      const esUrl = plataforma === "freellmapi";
      if (esUrl && !/^https?:\/\/.+/.test(valor)) return json2({ error: "La URL debe empezar por http:// o https://" }, 400);
      const campo = esUrl ? "freellmapi_url" : "freellmapi_key";
      await env.DB.batch([
        env.DB.prepare(`INSERT OR REPLACE INTO ajustes (usuario, clave, valor) VALUES (?, '${campo}', ?)`).bind(usuario.id, valor),
        env.DB.prepare(`INSERT OR REPLACE INTO ajustes (usuario, clave, valor) VALUES ('', '${campo}', ?)`).bind(valor),
        env.DB.prepare("DELETE FROM cache WHERE clave LIKE 'modelos:freellmapi:%'")
      ]);
      return json2({ ok: true, mensaje: `FreeLLMAPI (${esUrl ? "URL" : "clave"}) configurado para todos los usuarios` });
    }
    return json2(await c2.gateway.agregar(plataforma, clave.trim()));
  }
  if (ruta === "/api/usuario/freellmapi-config" && metodo === "GET") {
    const f2 = await env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = ? AND clave = 'freellmapi_url'").bind(usuario.id).first();
    let url = f2?.valor || "";
    if (!url) {
      const g2 = await env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = '' AND clave = 'freellmapi_url'").first();
      url = g2?.valor || "";
    }
    return json2({ url, global: Boolean(!f2?.valor && url) });
  }
  if (ruta === "/api/usuario/clave-cloudflare" && metodo === "POST") {
    if (usuario.rol !== "admin") {
      return json2({ error: "La suscripción es el método para acceder a Workers AI. Visita /api/suscripcion/checkout para suscribirte." }, 403);
    }
    const { clave } = await cuerpo();
    if (!clave?.trim()) return json2({ error: "Falta la clave Cloudflare (labia-...)" }, 400);
    if (!/^labia-/i.test(clave.trim())) return json2({ error: 'Formato inválido: debe empezar por "labia-"' }, 400);
    const id = usuario.id;
    await env.DB.prepare(
      "INSERT INTO usuarios (id, clave_cloudflare, clave_cloudflare_fecha) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET clave_cloudflare = ?, clave_cloudflare_fecha = ?"
    ).bind(id, clave.trim(), Date.now(), clave.trim(), Date.now()).run();
    return json2({ ok: true, mensaje: "Clave Cloudflare guardada. Tu usuario ahora tendrá acceso gratuito a Workers AI." });
  }
  if (ruta === "/api/usuario/gateway" && metodo === "GET") {
    if (usuario.rol !== "admin") {
      return json2({ error: "Visita /api/suscripcion/checkout para suscribirte" }, 403);
    }
    const u2 = await env.DB.prepare("SELECT gateway_url, gateway_key_cifrada IS NOT NULL AS tiene_key FROM usuarios WHERE id = ?").bind(usuario.id).first();
    return json2({ url: u2?.gateway_url || "", tieneKey: Boolean(u2?.tiene_key) });
  }
  if (ruta === "/api/usuario/gateway" && metodo === "POST") {
    if (usuario.rol !== "admin") {
      return json2({ error: "Visita /api/suscripcion/checkout para suscribirte" }, 403);
    }
    const { url, key } = await cuerpo();
    if (!url?.trim()) return json2({ error: "Falta la URL del Worker" }, 400);
    if (!/^https?:\/\//i.test(url.trim())) return json2({ error: "URL inválida (debe empezar por http:// o https://)" }, 400);
    try {
      const testUrl = url.replace(/\/+$/, "");
      const health = await fetch(testUrl + "/health", { headers: key ? { "Authorization": "Bearer " + key } : {} });
      if (!health.ok) throw new Error("Worker no responde en /health");
      const models = await fetch(testUrl + "/v1/models", { headers: key ? { "Authorization": "Bearer " + key } : {} });
      if (!models.ok) throw new Error("Worker no responde en /v1/models");
      const m2 = await models.json();
      if (!m2?.data?.length) throw new Error("Worker no expone modelos");
    } catch (e2) {
      return json2({ error: "Validación fallida: " + e2.message }, 400);
    }
    const id = usuario.id;
    let keyCifrada = null, keyIv = null;
    if (key?.trim()) {
      const cryptoKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.CLAVE_MAESTRA), { name: "AES-GCM" }, false, ["encrypt"]);
      keyIv = crypto.getRandomValues(new Uint8Array(12));
      const enc = await crypto.subtle.encrypt({ name: "AES-GCM", iv: keyIv }, cryptoKey, new TextEncoder().encode(key.trim()));
      keyCifrada = Array.from(new Uint8Array(enc));
    }
    await env.DB.prepare(
      "INSERT INTO usuarios (id, gateway_url, gateway_key_cifrada, gateway_key_iv) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET gateway_url = ?, gateway_key_cifrada = ?, gateway_key_iv = ?"
    ).bind(id, url.trim(), keyCifrada ? JSON.stringify(keyCifrada) : null, keyIv ? Array.from(keyIv) : null, url.trim(), keyCifrada ? JSON.stringify(keyCifrada) : null, keyIv ? Array.from(keyIv) : null).run();
    return json2({ ok: true, mensaje: "Gateway personal guardado y validado. Se usará para Workers AI." });
  }
  if (ruta === "/api/usuario/gateway" && metodo === "DELETE") {
    if (usuario.rol !== "admin") {
      return json2({ error: "Visita /api/suscripcion/checkout para suscribirte" }, 403);
    }
    const id = usuario.id;
    await env.DB.prepare("UPDATE usuarios SET gateway_url = NULL, gateway_key_cifrada = NULL, gateway_key_iv = NULL WHERE id = ?").bind(id).run();
    return json2({ ok: true, mensaje: "Gateway personal eliminado." });
  }
  if (ruta === "/api/planes" && metodo === "GET") {
    return json2({ planes: catalogoPlanes(), pagos: Boolean(env.STRIPE_SECRET_KEY), ...await resumenPlan(env, usuario) });
  }
  if (ruta === "/api/suscripcion/checkout" && metodo === "POST") {
    const { plan, moneda } = await cuerpo();
    const def = PLANES[plan];
    if (!def || !PLANES_PAGADOS.includes(plan)) return json2({ error: "Plan desconocido" }, 400);
    const mon = (moneda || "USD").toUpperCase();
    if (!MONEDAS[mon]) return json2({ error: "Moneda no soportada" }, 400);
    if (!env.STRIPE_SECRET_KEY) return json2({ error: "Los pagos no están configurados en este laboratorio." }, 503);
    const importe = Math.round((mon === "MXN" ? def.mxn : def.usd) * 100);
    if (!importe) return json2({ error: "Ese plan no se cobra" }, 400);
    const origen = new URL(request.url).origin;
    const { initStripe: initStripe2 } = await import("./stripe.js");
    const st2 = await initStripe2(env);
    const previa = await env.DB.prepare("SELECT cliente FROM suscripciones WHERE usuario = ?").bind(usuario.id).first();
    const session = await st2.checkout.sessions.create({
      mode: "subscription",
      line_items: [{
        quantity: 1,
        price_data: {
          currency: MONEDAS[mon],
          unit_amount: importe,
          recurring: { interval: "month" },
          product_data: { name: `laboratorio.ia · plan ${def.nombre}`, description: def.ventajas.join(" · ") }
        }
      }],
      success_url: `${origen}/suscripcion/exito?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origen}/`,
      ...previa?.cliente ? { customer: previa.cliente } : { customer_email: usuario.email },
      client_reference_id: usuario.id,
      metadata: { id_usr: usuario.id, plan },
      subscription_data: { metadata: { id_usr: usuario.id, plan } },
      allow_promotion_codes: true
    });
    return json2({ url: session.url });
  }
  if (ruta === "/api/codigo" && metodo === "POST") {
    const { codigo } = await cuerpo();
    const r2 = await canjear(env, usuario, codigo);
    return json2({ ok: true, ...r2, ...await resumenPlan(env, usuario) });
  }
  if (ruta === "/api/admin/codigos" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const r2 = await env.DB.prepare("SELECT codigo, plan, meses, usos_max, usos, nota, creado FROM codigos ORDER BY creado DESC LIMIT 200").all();
    return json2({ codigos: r2.results || [], planes: Object.values(PLANES).map((p2) => ({ id: p2.id, nombre: p2.nombre })) });
  }
  if (ruta === "/api/admin/codigos" && metodo === "POST") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const d2 = await cuerpo();
    try {
      return json2(await crearCodigo(env, d2));
    } catch (e2) {
      if (/UNIQUE/i.test(e2.message)) return json2({ error: "Ese código ya existe" }, 409);
      throw e2;
    }
  }
  if (ruta.startsWith("/api/admin/codigos/") && metodo === "DELETE") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    await env.DB.prepare("DELETE FROM codigos WHERE codigo = ?").bind(decodeURIComponent(ruta.split("/").pop())).run();
    return json2({ ok: true });
  }
  if (ruta === "/api/suscripcion/portal" && metodo === "POST") {
    const fila = await env.DB.prepare("SELECT cliente FROM suscripciones WHERE usuario = ?").bind(usuario.id).first();
    if (!fila?.cliente) return json2({ error: "Todavía no tienes suscripción" }, 400);
    const { initStripe: initStripe2 } = await import("./stripe.js");
    const st2 = await initStripe2(env);
    try {
      const portal = await st2.billingPortal.sessions.create({ customer: fila.cliente, return_url: new URL(request.url).origin });
      return json2({ url: portal.url });
    } catch (e2) {
      return json2({ error: `El portal de Stripe no está activado todavía (${e2.message})` }, 502);
    }
  }
  if (ruta === "/api/admin/suscripciones" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const r2 = await env.DB.prepare(`SELECT s.plan, s.estado, s.periodo_fin, s.moneda, s.actualizado, u.email
      FROM suscripciones s JOIN usuarios u ON u.id = s.usuario ORDER BY s.actualizado DESC LIMIT 200`).all();
    const filas = r2.results || [];
    const activas = filas.filter((f2) => f2.estado === "activa");
    const ingreso = activas.reduce((t2, f2) => t2 + (PLANES[f2.plan]?.usd || 0), 0);
    return json2({ suscripciones: filas, activas: activas.length, ingresoMensualUSD: ingreso });
  }
  if (ruta === "/api/admin/dashboard" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const [users, convs, msgs, sessions, imagenes, susc, codigos, globales] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) as total FROM usuarios").first(),
      env.DB.prepare("SELECT COUNT(*) as total FROM conversaciones").first(),
      env.DB.prepare("SELECT COUNT(*) as total FROM mensajes").first(),
      env.DB.prepare("SELECT COUNT(*) as total FROM sesiones WHERE expira > ?").bind(Date.now()).first(),
      Promise.resolve({ total: 0 }),
      // imágenes KV (no hay tabla D1 para esto)
      env.DB.prepare(`SELECT s.plan, s.estado, s.periodo_fin, s.moneda, s.actualizado, u.email
        FROM suscripciones s LEFT JOIN usuarios u ON u.id = s.usuario ORDER BY s.actualizado DESC LIMIT 200`).all(),
      env.DB.prepare("SELECT codigo, plan, meses, usos_max, usos, nota, creado FROM codigos ORDER BY creado DESC LIMIT 200").all(),
      env.DB.prepare("SELECT proveedor, base, actualizada FROM claves_globales ORDER BY proveedor").all()
    ]);
    const hoy2 = new Date();
    hoy2.setHours(0, 0, 0, 0);
    const hoyMs = hoy2.getTime();
    const activHoy = await env.DB.prepare(`
      SELECT
        (SELECT COUNT(*) FROM usuarios WHERE creado >= ?) as nuevos,
        (SELECT COUNT(*) FROM conversaciones WHERE creada >= ?) as nuevas_conv,
        (SELECT COUNT(*) FROM mensajes WHERE creado >= ?) as nuevos_msgs
    `).bind(hoyMs, hoyMs, hoyMs).first();
    const agotado = await env.DB.prepare("SELECT valor FROM cache WHERE clave = ? AND expira > ?").bind("workersai:agotado", Date.now()).first();
    const proveedoresRaw = await env.DB.prepare("SELECT DISTINCT proveedor, estado, detalle, creada FROM claves ORDER BY proveedor").all();
    return json2({
      stats: {
        users: users?.total || 0,
        conversaciones: convs?.total || 0,
        mensajes: msgs?.total || 0,
        sesiones_activas: sessions?.total || 0,
        imagenes_storage: imagenes?.total || 0,
        hoy: activHoy || { nuevos: 0, nuevas_conv: 0, nuevos_msgs: 0 },
        workersai_agotado: Boolean(agotado)
      },
      suscripciones: susc.results || [],
      activas: (susc.results || []).filter((f2) => f2.estado === "activa").length,
      ingresoMensualUSD: (susc.results || []).filter((f2) => f2.estado === "activa").reduce((t2, f2) => t2 + (PLANES[f2.plan]?.usd || 0), 0),
      codigos: codigos.results || [],
      globales: globales.results || [],
      proveedores: proveedoresRaw.results || []
    });
  }
  if (ruta === "/api/admin/alertas" && metodo === "GET") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const filas = await env.DB.prepare("SELECT clave, valor FROM ajustes WHERE usuario = '' AND clave LIKE 'alerta:%' ORDER BY clave").all();
    const alertas = (filas.results || []).map((f2) => {
      try {
        return { fuente: f2.clave.slice(7), ...JSON.parse(f2.valor) };
      } catch {
        return null;
      }
    }).filter(Boolean);
    return json2({ alertas });
  }
  if (ruta.startsWith("/api/admin/alertas/") && metodo === "DELETE") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    const fuente = ruta.slice("/api/admin/alertas/".length);
    await env.DB.prepare("DELETE FROM ajustes WHERE usuario = '' AND clave = ?").bind(`alerta:${fuente}`).run();
    return json2({ ok: true });
  }
  if (ruta === "/api/admin/alertas" && metodo === "DELETE") {
    if (usuario.rol !== "admin") return json2({ error: "Solo el administrador" }, 403);
    await env.DB.prepare("DELETE FROM ajustes WHERE usuario = '' AND clave LIKE 'alerta:%'").run();
    return json2({ ok: true });
  }
  const pq = ruta.match(/^\/api\/proveedores\/clave\/([\w-]+)$/);
  if (pq && metodo === "DELETE") {
    if (usuario.rol !== "admin") return json2({ error: "Las claves de proveedores las gestiona el administrador." }, 403);
    await c2.gateway.quitar(pq[1]);
    return json2({ ok: true });
  }
  if (ruta === "/api/entrenamiento/auto" && metodo === "GET") {
    const t2 = await ultimo(env, usuario.id);
    const claves = await c2.gateway.lista();
    const tiene = (id) => claves.proveedores.find((p2) => p2.id === id)?.propia;
    return json2({ trabajo: vistaPublica(t2), kaggle: Boolean(tiene("kaggle")), cloudflare: Boolean(env.CF_API_TOKEN || tiene("cloudflare")), temas: TEMAS });
  }
  if (ruta === "/api/entrenamiento/auto" && metodo === "POST") {
    const t2 = await crear(env, usuario.id, new URL(request.url).origin, c2.gateway, await cuerpo());
    ctx.waitUntil(avanzar(env, contexto));
    return json2({ trabajo: vistaPublica(t2) });
  }
  if (ruta === "/api/entrenamiento/auto" && metodo === "DELETE") {
    const t2 = await cancelar(env, usuario.id);
    return json2({ trabajo: vistaPublica(t2) });
  }
  if (ruta === "/api/entrenamiento/sinteticos" && metodo === "DELETE") {
    await c2.almacen.borrarSinteticos();
    return json2({ ok: true });
  }
  if (ruta === "/api/entrenamiento/modelos" && metodo === "GET") return json2({ modelos: await c2.gateway.misLoras() });
  if (ruta === "/api/entrenamiento/modelos" && metodo === "POST") {
    const { lora, base, etiqueta } = await cuerpo();
    if (!BASES_LORA.some((b2) => b2.id === base)) return json2({ error: "Modelo base no compatible con LoRA" }, 400);
    if (!/^[\w.-]{1,80}$/.test(String(lora || ""))) return json2({ error: "Escribe el nombre o el ID del ajuste fino tal como aparece en Cloudflare" }, 400);
    const lista = (await c2.gateway.misLoras()).filter((l2) => l2.lora !== lora);
    lista.unshift({ lora, base, etiqueta: String(etiqueta || "").trim().slice(0, 60) || lora, creado: Date.now() });
    await c2.gateway.ponerLoras(lista);
    const prueba = await c2.nucleo.probarModelo({ modelo: `workersai/${base}#lora:${lora}` });
    return json2({ modelos: lista, prueba });
  }
  const ml = ruta.match(/^\/api\/entrenamiento\/modelos\/([\w.-]+)$/);
  if (ml && metodo === "DELETE") {
    await c2.gateway.ponerLoras((await c2.gateway.misLoras()).filter((l2) => l2.lora !== ml[1]));
    return json2({ ok: true });
  }
  // Copia del original (PDF o imagen) para verlo luego en el chat. El texto lo extrae el navegador.
  if (ruta === "/api/archivo/guardar" && metodo === "POST") {
    const tipo = (request.headers.get("Content-Type") || "").split(";")[0].trim();
    if (!/^(application\/pdf|image\/(png|jpeg|webp|gif))$/.test(tipo)) return json2({ error: "Solo se guardan PDF e imágenes" }, 415);
    const largo = Number(request.headers.get("Content-Length") || 0);
    if (largo > 25 * 1024 * 1024) return json2({ error: "El archivo pesa más de 25 MB" }, 413);
    const datos = await request.arrayBuffer();
    if (!datos.byteLength || datos.byteLength > 25 * 1024 * 1024) return json2({ error: "Archivo vacío o demasiado grande" }, 413);
    let nombre = "archivo";
    try { nombre = decodeURIComponent(request.headers.get("X-Nombre") || "archivo").slice(0, 120); } catch {}
    const id = crypto.randomUUID();
    await env.MEDIA.put(id, datos, { metadata: { tipo, usuario: usuario.id, nombre } });
    return json2({ url: `/media/${id}` });
  }
  // Compatibilidad con clientes viejos (el archivo llega como lista de bytes en JSON).
  if (ruta === "/api/archivo/procesar" && metodo === "POST") {
    const { archivo, nombre, mimeType } = await cuerpo();
    if (!archivo) return json2({ error: "Falta el archivo" }, 400);
    const buffer = Uint8Array.from(archivo);
    let url = null;
    try {
      const id = crypto.randomUUID();
      await env.MEDIA.put(id, buffer.slice(), { metadata: { tipo: mimeType || "application/octet-stream", usuario: usuario.id, nombre } });
      url = `/media/${id}`;
    } catch (e2) {
      console.warn("[archivo] no se pudo guardar para visor:", e2.message);
    }
    const resultado = await procesarArchivo(buffer, nombre, mimeType);
    if (resultado.error) return json2({ error: resultado.error }, 400);
    resultado.url = url;
    if (resultado.tipo === "imagen" && url) resultado.texto = `![${nombre}](${url})`;
    return json2(resultado);
  }
  if (ruta === "/api/url/scrapear" && metodo === "POST") {
    const { urls } = await cuerpo();
    if (!Array.isArray(urls) || !urls.length) return json2({ error: "Falta URLs" }, 400);
    const resultado = await procesarURLs(urls);
    return json2({ resultados: resultado });
  }
  const comun = await rutasComunes(c2.nucleo, c2, { metodo, ruta, cuerpo });
  if (comun?.sse) {
    const sseFn = comun.sse;
    const { respuesta, tarea } = respuestaSSE(async (emitir, signal) => {
      await sseFn((evento, datos) => {
        emitir(evento, datos);
        if (evento === "fuentes" && datos.fallos?.length) registrarFallos(env, datos.fallos).catch(() => {
        });
      }, signal);
    }, request);
    ctx.waitUntil(tarea);
    return respuesta;
  }
  if (comun?.archivo) return new Response(comun.archivo.texto, { headers: { "Content-Type": comun.archivo.tipo, "Content-Disposition": `attachment; filename="${comun.archivo.nombre}"`, "Cache-Control": "no-store" } });
  if (comun) return json2(comun.datos, comun.estado);
  return json2({ error: "Ruta desconocida" }, 404);
}

var index_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const ruta = decodeURIComponent(url.pathname);
    const metodo = request.method;
    try {
      await asegurarEsquema(env.DB);
      const dt2 = ruta.match(/^\/api\/entrenamiento\/datos\/([a-f0-9]{48})$/);
      if (dt2 && !esDemo(env)) {
        const datos = await datosPorToken(env, dt2[1], contexto);
        return datos ? json2(datos) : json2({ error: "Enlace caducado" }, 404);
      }
      if (ruta === "/suscripcion/exito" && metodo === "GET") {
        const sessionId = url.searchParams.get("session_id");
        const html = (cuerpo) => new Response(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Suscripción · laboratorio.ia</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font-family:system-ui,sans-serif;max-width:480px;margin:60px auto;padding:20px;text-align:center;color:#111}a.btn{background:#111;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;display:inline-block;margin-top:16px}</style></head><body>${cuerpo}<a class="btn" href="/">Volver a laboratorio.ia</a><p style="font-size:12px;color:#999;margin-top:28px">ResearchLab AI</p></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8" } });
        if (!sessionId) return html("<h1>Suscripción</h1><p>No encontramos la sesión de pago.</p>");
        try {
          const { initStripe: initStripe2 } = await import("./stripe.js");
          const st2 = await initStripe2(env);
          const session = await st2.checkout.sessions.retrieve(sessionId);
          if (session.payment_status === "paid" && session.subscription) {
            const sub = await st2.subscriptions.retrieve(session.subscription);
            await guardarSuscripcion(env, {
              usuario: session.metadata?.id_usr || session.client_reference_id,
              plan: session.metadata?.plan || "semilla",
              estado: "activa",
              cliente: session.customer,
              suscripcion: session.subscription,
              periodo_fin: sub.current_period_end * 1e3,
              moneda: (session.currency || "usd").toUpperCase()
            });
            const def = PLANES[session.metadata?.plan] || PLANES.semilla;
            return html(`<h1>¡Listo! Plan ${def.nombre} activo ✓</h1><p>Gracias por sostener laboratorio.ia. Tu cuota nueva ya está disponible.</p>`);
          }
          return html("<h1>Pago pendiente</h1><p>Stripe todavía no confirma el cobro. En cuanto lo haga, tu plan se activa solo.</p>");
        } catch (e2) {
          console.warn("suscripcion/exito:", e2.message);
          return html("<h1>Pago recibido</h1><p>No pudimos confirmarlo en este momento; si el cobro salió bien, tu plan se activará en unos minutos.</p>");
        }
      }
      if (ruta.startsWith("/api/")) {
        if (!esDemo(env)) return await api(request, env, ctx, ruta);
        const { usuario, galleta } = await asegurarInvitado(env, request);
        const r2 = await api(request, env, ctx, ruta, usuario);
        if (galleta) r2.headers.append("Set-Cookie", galleta);
        return r2;
      }
      if (ruta.startsWith("/v1/")) {
        if (esDemo(env)) return json2({ error: { message: "La API no está en la versión de prueba", type: "invalid_request_error" } }, 404);
        if (request.method === "OPTIONS") return new Response(null, { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST" } });
        const usuario = await usuarioDeClave(env, request);
        if (!usuario) return json2({ error: { message: "Clave de laboratorio.ia no válida (labia-…)", type: "authentication_error" } }, 401);
        // La API es parte de los planes Laboratorio e Instituto, y gasta créditos como el chat.
        const { plan } = await planDe(env, usuario);
        // Con pagos activos, la API es parte de los planes (aparte del modo comercial, que trata de proveedores).
        if (env.STRIPE_SECRET_KEY && !PLANES_CON_API.includes(plan)) {
          return json2({ error: { message: "La API de laboratorio.ia está incluida en los planes Laboratorio e Instituto.", type: "insufficient_quota" } }, 403);
        }
        if (request.method === "POST") {
          const r2 = await revisar(env, usuario.id, plan, { motor: ruta.includes("/images/") ? "lab-profundo" : "lab-rapido" });
          if (!r2.ok) return json2({ error: { message: r2.mensaje, type: "insufficient_quota" } }, 429);
          ctx.waitUntil(anotar(env, usuario.id, r2.cobro));
        }
        return await manejarOpenAI(request, crearGateway(env, usuario.id, { admin: usuario.rol === "admin" }), ruta);
      }
      if (ruta.startsWith("/media/")) {
        const usuario = await usuarioDeSesion(env, request);
        if (!usuario) return json2({ error: "Sin acceso" }, 401);
        const { value, metadata } = await env.MEDIA.getWithMetadata(ruta.slice(7), { type: "stream" });
        if (!value || metadata?.usuario !== usuario.id) return json2({ error: "No existe" }, 404);
        return new Response(value, { headers: { "Content-Type": metadata.tipo || "image/png", "Cache-Control": "private, max-age=31536000, immutable" } });
      }
      if (env.APK_CODIGO && ruta === `/apk/${env.APK_CODIGO}`) {
        const apk = await env.MEDIA.get("apk-personal", { type: "stream" });
        if (!apk) return json2({ error: "No hay APK personal subido" }, 404);
        return new Response(apk, { headers: { "Content-Type": "application/vnd.android.package-archive", "Content-Disposition": 'attachment; filename="lab.ia-personal.apk"', "Cache-Control": "no-store" } });
      }
      if (ruta === "/descargar" || ruta === "/lab.ia.apk" || ruta === "/laboratorio.ia.apk") {
        const apk = await env.ASSETS.fetch(new Request(new URL("/descargas/laboratorio.ia.apk", request.url)));
        if (!apk.ok) return Response.redirect(`${env.REPO}/releases/latest/download/lab.ia.apk`, 302);
        return new Response(apk.body, { headers: { "Content-Type": "application/vnd.android.package-archive", "Content-Disposition": `attachment; filename="laboratorio.ia-${APK.version}.apk"`, "Cache-Control": "no-store" } });
      }
      const esAdminRuta = ruta === "/admin030690" || ruta === "/admin030690/";
      const resp0 = esAdminRuta ? await env.ASSETS.fetch(new Request(new URL("/app/", request.url))) : await env.ASSETS.fetch(request);
      const extM = ((ruta.match(/\.[a-z0-9]+$/i) || [""])[0]).toLowerCase();
      const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon" };
      const tipoM = TIPOS[extM] || (!extM && (ruta === "/home" || ruta.endsWith("/")) ? TIPOS[".html"] : null);
      const resp = resp0.ok && tipoM && resp0.headers.get("content-type") !== tipoM ? new Response(resp0.body, { status: resp0.status, headers: (() => { const h = new Headers(resp0.headers); h.set("Content-Type", tipoM); return h; })() }) : resp0;
      const ct2 = resp.headers.get("content-type") || "";
      if (ct2.includes("text/html")) {
        const h2 = new Headers(resp.headers);
        h2.set("Cache-Control", "no-store");
        return new Response(resp.body, { status: resp.status, headers: h2 });
      }
      return resp;
    } catch (e2) {
      return json2({ error: explicarNube(e2) || e2.message }, e2.estado || 500);
    }
  },
  // Cron (cada minuto): avanza los entrenamientos automáticos.
  async scheduled(evento, env, ctx) {
    if (esDemo(env)) return;
    await asegurarEsquema(env.DB);
    ctx.waitUntil(avanzar(env, contexto));
  }
};

export default index_default;
