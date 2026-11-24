async function claveMaestra(env) {
  if (claveCache) return claveCache;
  let bruta = env.CLAVE_MAESTRA;
  if (!bruta) {
    const fila = await env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = '' AND clave = 'clave_maestra'").first();
    bruta = fila?.valor;
    if (!bruta) {
      bruta = b64(crypto.getRandomValues(new Uint8Array(32)));
      await env.DB.prepare("INSERT OR IGNORE INTO ajustes (usuario, clave, valor) VALUES ('', 'clave_maestra', ?)").bind(bruta).run();
      bruta = (await env.DB.prepare("SELECT valor FROM ajustes WHERE usuario = '' AND clave = 'clave_maestra'").first()).valor;
    }
  }
  const material = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bruta));
  claveCache = await crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
  return claveCache;
}

async function cifrar(env, texto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const datos = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await claveMaestra(env), new TextEncoder().encode(texto));
  return { cifrada: b64(datos), iv: b64(iv) };
}

async function descifrar(env, cifrada, iv) {
  const datos = await crypto.subtle.decrypt({ name: "AES-GCM", iv: desdeB64(iv) }, await claveMaestra(env), desdeB64(cifrada));
  return new TextDecoder().decode(datos);
}

async function sha256(texto) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto)));
}

async function hashContrasena(contrasena, sal = b64(crypto.getRandomValues(new Uint8Array(16)))) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(contrasena), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: desdeB64(sal), iterations: ITERACIONES }, base, 256);
  return { hash: b64(bits), sal };
}

function aleatorio(bytes = 24) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

function iguales(a2, b2) {
  if (typeof a2 !== "string" || typeof b2 !== "string" || a2.length !== b2.length) return false;
  let r2 = 0;
  for (let i2 = 0; i2 < a2.length; i2++) r2 |= a2.charCodeAt(i2) ^ b2.charCodeAt(i2);
  return r2 === 0;
}

let b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

let desdeB64 = (s2) => Uint8Array.from(atob(s2), (c2) => c2.charCodeAt(0));

let hex = (bytes) => [...new Uint8Array(bytes)].map((b2) => b2.toString(16).padStart(2, "0")).join("");

let claveCache = null;

let ITERACIONES = 2e4;

export { aleatorio, cifrar, descifrar, hashContrasena, iguales, sha256 };
