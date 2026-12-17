import { aleatorio, cifrar, descifrar, hashContrasena, iguales, sha256, verificarContrasena } from "./cifrado.js";

var DIAS_SESION = 30;

var NOMBRE_GALLETA = "labia_sesion";

function leerGalleta(request) {
  const c2 = request.headers.get("Cookie") || "";
  return c2.split(";").map((x2) => x2.trim()).find((x2) => x2.startsWith(`${NOMBRE_GALLETA}=`))?.slice(NOMBRE_GALLETA.length + 1) || "";
}

var galletaSesion = (token) => `${NOMBRE_GALLETA}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DIAS_SESION * 86400}`;

var galletaBorrada = () => `${NOMBRE_GALLETA}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

async function usuarioDeSesion(env, request) {
  const token = leerGalleta(request);
  if (!token) return null;
  return env.DB.prepare("SELECT u.id, u.email, u.rol FROM sesiones s JOIN usuarios u ON u.id = s.usuario WHERE s.token_hash = ? AND s.expira > ?").bind(await sha256(token), Date.now()).first();
}

async function usuarioDeClave(env, request) {
  const auth = request.headers.get("Authorization") || "";
  const clave = auth.replace(/^Bearer\s+/i, "").trim() || request.headers.get("x-api-key") || "";
  if (!clave.startsWith("labia-")) return null;
  return env.DB.prepare("SELECT id, email, rol FROM usuarios WHERE clave_hash = ?").bind(await sha256(clave)).first();
}

async function nuevaClave(env) {
  const clave = `labia-${aleatorio(24)}`;
  const { cifrada, iv } = await cifrar(env, clave);
  return { clave, clave_hash: await sha256(clave), clave_cifrada: cifrada, clave_iv: iv };
}

async function crearSesion(env, usuario) {
  const token = aleatorio(32);
  await env.DB.prepare("INSERT INTO sesiones (token_hash, usuario, expira) VALUES (?, ?, ?)").bind(await sha256(token), usuario, Date.now() + DIAS_SESION * 864e5).run();
  return token;
}

async function registroAbierto(env) {
  const fila = await env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = '' AND clave = 'registro_abierto'").first();
  return fila?.valor === "si";
}

async function hayUsuarios(env) {
  return Boolean(await env.DB.prepare("SELECT 1 FROM usuarios LIMIT 1").first());
}

async function registrar(env, email, contrasena) {
  email = String(email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw Object.assign(new Error("Escribe un email válido"), { estado: 400 });
  if (String(contrasena || "").length < 8) throw Object.assign(new Error("La contraseña necesita al menos 8 caracteres"), { estado: 400 });
  // El primer registro solo se vuelve admin si coincide con ADMIN_CORREO (si está configurado),
  // para que nadie se adueñe de un laboratorio recién desplegado antes que su dueñx.
  const primero = !await hayUsuarios(env) && (!env.ADMIN_CORREO || email === String(env.ADMIN_CORREO).trim().toLowerCase());
  if (!primero && !await registroAbierto(env)) throw Object.assign(new Error("El registro está cerrado. Pide acceso al administrador de este laboratorio.ia."), { estado: 403 });
  if (await env.DB.prepare("SELECT 1 FROM usuarios WHERE email = ?").bind(email).first()) throw Object.assign(new Error("Ese email ya tiene cuenta"), { estado: 409 });
  const { hash, sal } = await hashContrasena(contrasena);
  const id = crypto.randomUUID();
  const c2 = await nuevaClave(env);
  await env.DB.prepare("INSERT INTO usuarios (id, email, hash, sal, rol, clave_hash, clave_cifrada, clave_iv, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, email, hash, sal, primero ? "admin" : "usuario", c2.clave_hash, c2.clave_cifrada, c2.clave_iv, Date.now()).run();
  return crearSesion(env, id);
}

async function entrar(env, email, contrasena) {
  const u2 = await env.DB.prepare("SELECT id, hash, sal FROM usuarios WHERE email = ?").bind(String(email || "").trim().toLowerCase()).first();
  const v = await verificarContrasena(String(contrasena || ""), u2?.sal || "AAAAAAAAAAAAAAAAAAAAAA==", u2?.hash);
  if (!u2 || !v.ok) throw Object.assign(new Error("Email o contraseña incorrectos"), { estado: 400 });
  if (v.antiguo) await actualizarHash(env, u2.id, String(contrasena || ""), u2.sal);
  await env.DB.prepare("DELETE FROM sesiones WHERE expira < ?").bind(Date.now()).run();
  return crearSesion(env, u2.id);
}

async function salir(env, request) {
  const token = leerGalleta(request);
  if (token) await env.DB.prepare("DELETE FROM sesiones WHERE token_hash = ?").bind(await sha256(token)).run();
}

async function claveUnificada(env, usuario) {
  const u2 = await env.DB.prepare("SELECT clave_cifrada, clave_iv FROM usuarios WHERE id = ?").bind(usuario).first();
  return u2?.clave_cifrada ? descifrar(env, u2.clave_cifrada, u2.clave_iv) : null;
}

async function regenerarClave(env, usuario) {
  const c2 = await nuevaClave(env);
  await env.DB.prepare("UPDATE usuarios SET clave_hash = ?, clave_cifrada = ?, clave_iv = ? WHERE id = ?").bind(c2.clave_hash, c2.clave_cifrada, c2.clave_iv, usuario).run();
  return c2.clave;
}

async function ponerRegistroAbierto(env, abierto) {
  await env.DB.prepare("INSERT OR REPLACE INTO ajustes (usuario, clave, valor) VALUES ('', 'registro_abierto', ?)").bind(abierto ? "si" : "no").run();
}

var VIDA_RECUPERAR = 36e5;

async function crearEnlaceRecuperar(env, email, origen) {
  const u2 = await env.DB.prepare("SELECT id FROM usuarios WHERE email = ?").bind(String(email || "").trim().toLowerCase()).first();
  if (!u2) return null;
  const token = aleatorio(32);
  await env.DB.prepare("DELETE FROM ajustes WHERE usuario = ? AND clave LIKE 'recuperar:%'").bind(u2.id).run();
  await env.DB.prepare("INSERT INTO ajustes (usuario, clave, valor) VALUES (?, ?, ?)").bind(u2.id, `recuperar:${await sha256(token)}`, String(Date.now() + VIDA_RECUPERAR)).run();
  return `${origen}/recuperar?token=${token}`;
}

async function solicitarRecuperar(env, email, origen) {
  email = String(email || "").trim().toLowerCase();
  const enlace = await crearEnlaceRecuperar(env, email, origen);
  if (!enlace) return { ok: true };
  const { enviarCorreo: enviarCorreo2, plantillaRecuperar: plantillaRecuperar2 } = await import("./correo.js");
  const envio = await enviarCorreo2(env, {
    para: email,
    asunto: "Restablecer tu contraseña · laboratorio.ia",
    html: plantillaRecuperar2(enlace)
  });
  if (!envio.enviado) console.log("[recuperar]", envio.motivo, "→", email, enlace);
  return { ok: true };
}

async function restablecer(env, token, contrasena) {
  if (String(contrasena || "").length < 8) throw Object.assign(new Error("La contraseña necesita al menos 8 caracteres"), { estado: 400 });
  const clave = `recuperar:${await sha256(String(token || ""))}`;
  const fila = await env.DB.prepare("SELECT usuario, valor FROM ajustes WHERE clave = ?").bind(clave).first();
  const caducado = !fila || Number(fila.valor) < Date.now();
  if (fila) await env.DB.prepare("DELETE FROM ajustes WHERE usuario = ? AND clave = ?").bind(fila.usuario, clave).run();
  if (caducado) throw Object.assign(new Error("El enlace caducó o ya se usó. Pide uno nuevo."), { estado: 400 });
  const { hash, sal } = await hashContrasena(contrasena);
  await env.DB.prepare("UPDATE usuarios SET hash = ?, sal = ? WHERE id = ?").bind(hash, sal, fila.usuario).run();
  await env.DB.prepare("DELETE FROM sesiones WHERE usuario = ?").bind(fila.usuario).run();
  return crearSesion(env, fila.usuario);
}

// ── Límite de intentos (login, recuperación) ────────────────────────────────
// Usa la tabla cuotas: clave → contador con caducidad.
async function limitarIntentos(env, clave, max, ventanaMs) {
  const ahora = Date.now();
  const f2 = await env.DB.prepare("SELECT n, expira FROM cuotas WHERE clave = ?").bind(clave).first();
  if (f2 && f2.expira > ahora && f2.n >= max) {
    const min = Math.ceil((f2.expira - ahora) / 6e4);
    throw Object.assign(new Error(`Demasiados intentos. Prueba de nuevo en ${min} min.`), { estado: 429 });
  }
  if (!f2 || f2.expira <= ahora) await env.DB.prepare("INSERT OR REPLACE INTO cuotas (clave, n, expira) VALUES (?, 1, ?)").bind(clave, ahora + ventanaMs).run();
  else await env.DB.prepare("UPDATE cuotas SET n = n + 1 WHERE clave = ?").bind(clave).run();
}

async function limpiarIntentos(env, clave) {
  await env.DB.prepare("DELETE FROM cuotas WHERE clave = ?").bind(clave).run();
}

async function actualizarHash(env, id, contrasena, sal) {
  const { hash } = await hashContrasena(contrasena, sal);
  await env.DB.prepare("UPDATE usuarios SET hash = ? WHERE id = ?").bind(hash, id).run();
}

// ── Derechos ARCO: exportar y borrar la cuenta ──────────────────────────────
async function comprobarContrasena(env, usuarioId, contrasena) {
  const u2 = await env.DB.prepare("SELECT id, hash, sal FROM usuarios WHERE id = ?").bind(usuarioId).first();
  const v = await verificarContrasena(String(contrasena || ""), u2?.sal || "AAAAAAAAAAAAAAAAAAAAAA==", u2?.hash);
  if (!u2 || !v.ok) throw Object.assign(new Error("La contraseña no es correcta"), { estado: 400 });
  if (v.antiguo) await actualizarHash(env, u2.id, String(contrasena || ""), u2.sal);
}

/** Todo lo que guardamos de una persona, en JSON legible. Sin hashes, tokens ni claves. */
async function exportarCuenta(env, usuarioId) {
  const db = env.DB;
  const [u2, convs, msgs, skills, ajustes, susc, entren, sint] = await Promise.all([
    db.prepare("SELECT email, rol, creado FROM usuarios WHERE id = ?").bind(usuarioId).first(),
    db.prepare("SELECT id, titulo, skill, memoria, creada, actualizada FROM conversaciones WHERE usuario = ? ORDER BY creada").bind(usuarioId).all(),
    db.prepare("SELECT m.id, m.conversacion, m.rol, m.contenido, m.meta, m.creado FROM mensajes m JOIN conversaciones c ON c.id = m.conversacion WHERE c.usuario = ? ORDER BY m.creado").bind(usuarioId).all(),
    db.prepare("SELECT id, md, actualizada FROM skills WHERE usuario = ?").bind(usuarioId).all(),
    db.prepare("SELECT clave, valor FROM ajustes WHERE usuario = ? AND clave NOT LIKE 'recuperar:%'").bind(usuarioId).all(),
    db.prepare("SELECT plan, estado, periodo_fin, moneda, creado, actualizado FROM suscripciones WHERE usuario = ?").bind(usuarioId).first(),
    db.prepare("SELECT id, fase, origen, creado, actualizado FROM entrenamientos WHERE usuario = ?").bind(usuarioId).all(),
    db.prepare("SELECT id, trabajo, datos, creado FROM sinteticos WHERE usuario = ?").bind(usuarioId).all()
  ]);
  const porConv = new Map();
  for (const m2 of msgs.results || []) {
    let meta = {};
    try { meta = JSON.parse(m2.meta || "{}"); } catch {}
    if (!porConv.has(m2.conversacion)) porConv.set(m2.conversacion, []);
    porConv.get(m2.conversacion).push({ id: m2.id, rol: m2.rol, contenido: m2.contenido, meta, creado: m2.creado });
  }
  return {
    exportado: new Date().toISOString(),
    cuenta: u2,
    suscripcion: susc || null,
    conversaciones: (convs.results || []).map((c2) => ({ ...c2, mensajes: porConv.get(c2.id) || [] })),
    skills: skills.results || [],
    ajustes: ajustes.results || [],
    entrenamientos: entren.results || [],
    sinteticos: sint.results || []
  };
}

/**
 * Borra la cuenta y todos sus datos. Devuelve lo que hay que limpiar fuera de D1:
 * los ids de KV (imágenes y archivos) y la suscripción de Stripe a cancelar.
 */
async function borrarCuenta(env, usuarioId) {
  const db = env.DB;
  const susc = await db.prepare("SELECT suscripcion, estado FROM suscripciones WHERE usuario = ?").bind(usuarioId).first();
  const metas = await db.prepare("SELECT m.meta FROM mensajes m JOIN conversaciones c ON c.id = m.conversacion WHERE c.usuario = ?").bind(usuarioId).all();
  const media = new Set();
  for (const f2 of metas.results || []) for (const x2 of String(f2.meta || "").matchAll(/\/media\/([\w-]+)/g)) media.add(x2[1]);
  const conv = "SELECT id FROM conversaciones WHERE usuario = ?";
  await db.batch([
    db.prepare(`DELETE FROM mensajes WHERE conversacion IN (${conv})`).bind(usuarioId),
    db.prepare("DELETE FROM conversaciones WHERE usuario = ?").bind(usuarioId),
    db.prepare("DELETE FROM skills WHERE usuario = ?").bind(usuarioId),
    db.prepare("DELETE FROM ajustes WHERE usuario = ?").bind(usuarioId),
    db.prepare("DELETE FROM claves WHERE usuario = ?").bind(usuarioId),
    db.prepare("DELETE FROM entrenamientos WHERE usuario = ?").bind(usuarioId),
    db.prepare("DELETE FROM sinteticos WHERE usuario = ?").bind(usuarioId),
    db.prepare("DELETE FROM suscripciones WHERE usuario = ?").bind(usuarioId),
    db.prepare("DELETE FROM cuotas WHERE clave LIKE ?").bind(`u:${usuarioId}:%`),
    db.prepare("DELETE FROM sesiones WHERE usuario = ?").bind(usuarioId),
    db.prepare("DELETE FROM usuarios WHERE id = ?").bind(usuarioId)
  ]);
  return { media: [...media], suscripcionStripe: susc?.estado === "activa" ? susc.suscripcion : null };
}

export { borrarCuenta, claveUnificada, comprobarContrasena, crearEnlaceRecuperar, entrar, exportarCuenta, limitarIntentos, limpiarIntentos, galletaBorrada, galletaSesion, hayUsuarios, ponerRegistroAbierto, regenerarClave, registrar, registroAbierto, restablecer, salir, solicitarRecuperar, usuarioDeClave, usuarioDeSesion };
