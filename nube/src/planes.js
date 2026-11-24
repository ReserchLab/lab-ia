var PLANES = {
  free: {
    id: "free",
    nombre: "Gratis",
    usd: 0,
    mxn: 0,
    diarios: 100,
    ventajas: ["100 créditos cada día", "100 preguntas rápidas, 33 profundas o 16 investigaciones al día", "Los tres tipos de lab", "Skills públicas"]
  },
  semilla: {
    id: "semilla",
    nombre: "Semilla",
    usd: 5,
    mxn: 99,
    diarios: 300,
    ventajas: ["300 créditos cada día", "300 preguntas rápidas, 100 profundas o 50 investigaciones al día", "Sin recordatorios", "Soporte por correo"]
  },
  laboratorio: {
    id: "laboratorio",
    nombre: "Laboratorio",
    usd: 10,
    mxn: 199,
    diarios: 1e3,
    ventajas: ["1 000 créditos cada día", "1 000 preguntas rápidas o 166 investigaciones al día", "Combinar varios modelos en una respuesta", "Clave API labia-… para tus programas"]
  },
  instituto: {
    id: "instituto",
    nombre: "Instituto",
    usd: 15,
    mxn: 299,
    diarios: 5e3,
    ventajas: ["5 000 créditos cada día (uso profesional)", "Todo lo del plan Laboratorio", "Prioridad en la cola", "Soporte directo"]
  },
  // No se vende: se entrega con un código. Todo liberado, pero NO administra el laboratorio.
  total: {
    id: "total",
    nombre: "Acceso total",
    usd: 0,
    mxn: 0,
    diarios: 0,
    // 0 = sin límite
    ventajas: ["Créditos ilimitados", "Los tres tipos de lab", "Combinar varios modelos", "Clave API labia-…", "Entrenar tu propio modelo"]
  },
  // No se vende: el administrador del laboratorio no tiene cuota.
  admin: {
    id: "admin",
    nombre: "Administrador",
    usd: 0,
    mxn: 0,
    diarios: 0,
    // 0 = sin límite
    ventajas: ["Sin cuota: administras este laboratorio"]
  },
  // No se vende: es para quien trae su propia clave de Cloudflare o su propio gateway.
  // Si paga los modelos de su bolsillo, no le aplicamos cuota.
  clave_propia: {
    id: "clave_propia",
    nombre: "Con tu clave",
    usd: 0,
    mxn: 0,
    diarios: 0,
    // 0 = sin límite
    ventajas: ["Uso ilimitado con tu propia clave de Cloudflare"]
  }
};

var COSTES = { "lab-rapido": 1, "lab-profundo": 3, "lab-ciencia": 6 };

function coste({ motor, modo, modelos = 1 }) {
  const base = COSTES[motor] || (modo === "investigar" ? COSTES["lab-ciencia"] : COSTES["lab-rapido"]);
  return base * Math.max(1, Math.min(4, Number(modelos) || 1));
}

var PLANES_PAGADOS = ["semilla", "laboratorio", "instituto"];

var MONEDAS = { USD: "usd", MXN: "mxn" };

var mes = () => (new Date()).toISOString().slice(0, 7);

var dia = () => (new Date()).toISOString().slice(0, 10);

function finDelMesSiguiente() {
  const d2 = new Date();
  return Date.UTC(d2.getUTCFullYear(), d2.getUTCMonth() + 2, 1);
}

async function planDe(env, usuario) {
  if (usuario.rol === "admin") return { plan: "admin", estado: "admin", periodo_fin: null };
  const s2 = await env.DB.prepare(`SELECT u.clave_cloudflare, u.gateway_url, p.plan, p.estado, p.periodo_fin
      FROM usuarios u LEFT JOIN suscripciones p ON p.usuario = u.id WHERE u.id = ?`).bind(usuario.id).first();
  if (s2?.clave_cloudflare || s2?.gateway_url) return { plan: "clave_propia", estado: "clave_propia", periodo_fin: null };
  if (!s2 || !PLANES[s2.plan]) return { plan: "free", estado: "free", periodo_fin: null };
  const vigente = s2.estado === "activa" || s2.estado === "codigo" && (!s2.periodo_fin || Number(s2.periodo_fin) > Date.now()) || s2.periodo_fin && Number(s2.periodo_fin) > Date.now();
  return vigente ? { plan: s2.plan, estado: s2.estado, periodo_fin: s2.periodo_fin } : { plan: "free", estado: s2.estado, periodo_fin: s2.periodo_fin };
}

async function contador(env, clave) {
  const f2 = await env.DB.prepare("SELECT n FROM cuotas WHERE clave = ? AND expira > ?").bind(clave, Date.now()).first();
  return f2?.n || 0;
}

async function uso(env, usuarioId, plan) {
  const diarios = PLANES[plan]?.diarios ?? PLANES.free.diarios;
  const [mensual, diario] = await Promise.all([
    contador(env, `u:${usuarioId}:cr:${mes()}`),
    contador(env, `u:${usuarioId}:cr-dia:${dia()}`)
  ]);
  return {
    dia: { usados: diario, limite: diarios },
    mes: { usados: mensual },
    costes: COSTES
  };
}

async function revisar(env, usuarioId, plan, peticion) {
  const limite = PLANES[plan]?.diarios ?? PLANES.free.diarios;
  const cobro = coste(peticion);
  if (!limite) return { ok: true, cobro };
  const usados = await contador(env, `u:${usuarioId}:cr-dia:${dia()}`);
  if (usados + cobro > limite) {
    const falta = cobro > limite ? `Esta consulta cuesta ${cobro} créditos y tu lab tiene ${limite} al día.` : `Se te acabaron los créditos de hoy (${limite}). Se renuevan mañana.`;
    return {
      ok: false,
      motivo: "dia",
      cobro,
      limite,
      usados,
      plan,
      mensaje: `${falta} Sube de tipo de lab para tener más.`
    };
  }
  return { ok: true, cobro, limite, usados };
}

async function anotar(env, usuarioId, cobro = 1) {
  const sumar = "INSERT INTO cuotas (clave, n, expira) VALUES (?, ?, ?) ON CONFLICT(clave) DO UPDATE SET n = n + ?";
  const finMes = finDelMesSiguiente();
  const finDia = Date.UTC((new Date()).getUTCFullYear(), (new Date()).getUTCMonth(), (new Date()).getUTCDate() + 2);
  await env.DB.batch([
    env.DB.prepare(sumar).bind(`u:${usuarioId}:cr:${mes()}`, cobro, finMes, cobro),
    env.DB.prepare(sumar).bind(`u:${usuarioId}:cr-dia:${dia()}`, cobro, finDia, cobro)
  ]);
}

async function guardarSuscripcion(env, { usuario, plan, estado, cliente, suscripcion, periodo_fin, moneda }) {
  const ahora = Date.now();
  await env.DB.prepare(`INSERT INTO suscripciones (usuario, plan, estado, cliente, suscripcion, periodo_fin, moneda, creado, actualizado)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(usuario) DO UPDATE SET plan = ?, estado = ?, cliente = COALESCE(?, cliente),
        suscripcion = COALESCE(?, suscripcion), periodo_fin = ?, moneda = COALESCE(?, moneda), actualizado = ?`).bind(
    usuario,
    plan,
    estado,
    cliente || null,
    suscripcion || null,
    periodo_fin || null,
    moneda || null,
    ahora,
    ahora,
    plan,
    estado,
    cliente || null,
    suscripcion || null,
    periodo_fin || null,
    moneda || null,
    ahora
  ).run();
}

async function porSuscripcionStripe(env, idStripe, { estado, plan, periodo_fin }) {
  const fila = await env.DB.prepare("SELECT usuario FROM suscripciones WHERE suscripcion = ?").bind(idStripe).first();
  if (!fila) return false;
  await env.DB.prepare("UPDATE suscripciones SET estado = ?, plan = COALESCE(?, plan), periodo_fin = COALESCE(?, periodo_fin), actualizado = ? WHERE suscripcion = ?").bind(estado, plan || null, periodo_fin || null, Date.now(), idStripe).run();
  return true;
}

var catalogoPlanes = () => Object.values(PLANES).filter((p2) => !["clave_propia", "admin", "total"].includes(p2.id)).map((p2) => ({
  id: p2.id,
  nombre: p2.nombre,
  usd: p2.usd,
  mxn: p2.mxn,
  diarios: p2.diarios,
  ventajas: p2.ventajas
}));

var normaliza = (c2) => String(c2 || "").trim().toUpperCase().replace(/\s+/g, "");

async function canjear(env, usuario, codigo) {
  const cod = normaliza(codigo);
  if (!cod) throw Object.assign(new Error("Escribe el código"), { estado: 400 });
  const fila = await env.DB.prepare("SELECT * FROM codigos WHERE codigo = ?").bind(cod).first();
  if (!fila) throw Object.assign(new Error("Ese código no existe"), { estado: 404 });
  if (fila.usos >= fila.usos_max) throw Object.assign(new Error("Ese código ya se agotó"), { estado: 409 });
  if (!PLANES[fila.plan]) throw Object.assign(new Error("El código apunta a un plan que ya no existe"), { estado: 409 });
  const ya2 = await env.DB.prepare("SELECT plan, estado FROM suscripciones WHERE usuario = ?").bind(usuario.id).first();
  if (ya2?.estado === "activa") throw Object.assign(new Error("Ya tienes una suscripción pagada activa. Cancélala antes de usar un código."), { estado: 409 });
  const periodo_fin = fila.meses > 0 ? Date.now() + fila.meses * 30 * 864e5 : null;
  await guardarSuscripcion(env, { usuario: usuario.id, plan: fila.plan, estado: "codigo", periodo_fin });
  await env.DB.prepare("UPDATE codigos SET usos = usos + 1 WHERE codigo = ?").bind(cod).run();
  return { plan: fila.plan, nombre: PLANES[fila.plan].nombre, meses: fila.meses, periodo_fin };
}

async function crearCodigo(env, { codigo, plan, meses = 1, usos_max = 1, nota }) {
  if (!PLANES[plan]) throw Object.assign(new Error("Plan desconocido"), { estado: 400 });
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const trozo2 = (n2) => [...crypto.getRandomValues(new Uint8Array(n2))].map((b2) => letras[b2 % letras.length]).join("");
  const cod = normaliza(codigo) || `LABIA-${trozo2(4)}-${trozo2(4)}`;
  await env.DB.prepare("INSERT INTO codigos (codigo, plan, meses, usos_max, usos, nota, creado) VALUES (?, ?, ?, ?, 0, ?, ?)").bind(cod, plan, Math.max(0, Number(meses) || 0), Math.max(1, Number(usos_max) || 1), nota || null, Date.now()).run();
  return { codigo: cod, plan, meses: Number(meses) || 0, usos_max: Number(usos_max) || 1 };
}

export { COSTES, MONEDAS, PLANES, PLANES_PAGADOS, anotar, canjear, catalogoPlanes, crearCodigo, guardarSuscripcion, planDe, porSuscripcionStripe, revisar, uso };
