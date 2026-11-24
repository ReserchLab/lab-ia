var VERSION = "8";

var SQL = [
  `CREATE TABLE IF NOT EXISTS ajustes (usuario TEXT NOT NULL, clave TEXT NOT NULL, valor TEXT NOT NULL, PRIMARY KEY (usuario, clave))`,
  `CREATE TABLE IF NOT EXISTS usuarios (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, hash TEXT NOT NULL, sal TEXT NOT NULL, rol TEXT NOT NULL DEFAULT 'usuario', clave_hash TEXT UNIQUE, clave_cifrada TEXT, clave_iv TEXT, creado INTEGER NOT NULL, clave_cloudflare TEXT, clave_cloudflare_fecha INTEGER, gateway_url TEXT, gateway_key_cifrada TEXT, gateway_key_iv TEXT)`,
  `CREATE TABLE IF NOT EXISTS sesiones (token_hash TEXT PRIMARY KEY, usuario TEXT NOT NULL, expira INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS claves (usuario TEXT NOT NULL, proveedor TEXT NOT NULL, cifrada TEXT NOT NULL, iv TEXT NOT NULL, estado TEXT, detalle TEXT, creada INTEGER NOT NULL, PRIMARY KEY (usuario, proveedor))`,
  `CREATE TABLE IF NOT EXISTS claves_globales (proveedor TEXT PRIMARY KEY, cifrada TEXT NOT NULL, iv TEXT NOT NULL, base TEXT, actualizada INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS conversaciones (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, titulo TEXT NOT NULL, skill TEXT, memoria TEXT NOT NULL DEFAULT '', memoria_hasta INTEGER NOT NULL DEFAULT 0, creada INTEGER NOT NULL, actualizada INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS conv_usuario ON conversaciones (usuario, actualizada)`,
  `CREATE TABLE IF NOT EXISTS mensajes (id TEXT PRIMARY KEY, conversacion TEXT NOT NULL, rol TEXT NOT NULL, contenido TEXT NOT NULL, meta TEXT NOT NULL DEFAULT '{}', creado INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mensajes_conv ON mensajes (conversacion, creado)`,
  `CREATE TABLE IF NOT EXISTS skills (usuario TEXT NOT NULL, id TEXT NOT NULL, md TEXT NOT NULL, actualizada INTEGER NOT NULL, PRIMARY KEY (usuario, id))`,
  `CREATE TABLE IF NOT EXISTS cache (clave TEXT PRIMARY KEY, valor TEXT NOT NULL, expira INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS cuotas (clave TEXT PRIMARY KEY, n INTEGER NOT NULL, expira INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS entrenamientos (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, fase TEXT NOT NULL, datos TEXT NOT NULL, token_hash TEXT, origen TEXT NOT NULL, creado INTEGER NOT NULL, actualizado INTEGER NOT NULL, bloqueo INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS entrenamientos_usuario ON entrenamientos (usuario, creado)`,
  `CREATE TABLE IF NOT EXISTS sinteticos (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, trabajo TEXT, datos TEXT NOT NULL, creado INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sinteticos_usuario ON sinteticos (usuario, creado)`,
  `CREATE TABLE IF NOT EXISTS donaciones (id INTEGER PRIMARY KEY AUTOINCREMENT, id_usr TEXT NOT NULL, tipo TEXT, direccion TEXT, fecha INTEGER NOT NULL)`,
  // Suscripciones: una fila por usuario, la mantiene Stripe (checkout + webhook).
  `CREATE TABLE IF NOT EXISTS suscripciones (usuario TEXT PRIMARY KEY, plan TEXT NOT NULL, estado TEXT NOT NULL, cliente TEXT, suscripcion TEXT, periodo_fin INTEGER, moneda TEXT, creado INTEGER NOT NULL, actualizado INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS suscripciones_stripe ON suscripciones (suscripcion)`,
  // Códigos de acceso: el admin los crea y los reparte; canjearlos da un tipo de lab sin pagar.
  `CREATE TABLE IF NOT EXISTS codigos (codigo TEXT PRIMARY KEY, plan TEXT NOT NULL, meses INTEGER NOT NULL DEFAULT 1, usos_max INTEGER NOT NULL DEFAULT 1, usos INTEGER NOT NULL DEFAULT 0, nota TEXT, creado INTEGER NOT NULL)`
];

var listo = false;

async function asegurarEsquema(db) {
  if (listo) return;
  try {
    const v2 = await db.prepare("SELECT valor FROM ajustes WHERE usuario = '' AND clave = 'esquema'").first();
    if (v2?.valor === VERSION) {
      listo = true;
      return;
    }
  } catch {
  }
  await db.batch(SQL.map((s2) => db.prepare(s2)));
  for (const s2 of [
    "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS clave_cloudflare TEXT",
    "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS clave_cloudflare_fecha INTEGER",
    "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS gateway_url TEXT",
    "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS gateway_key_cifrada TEXT",
    "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS gateway_key_iv TEXT"
  ]) {
    try {
      await db.prepare(s2).run();
    } catch {
    }
  }
  for (const s2 of ["ALTER TABLE entrenamientos ADD COLUMN bloqueo INTEGER NOT NULL DEFAULT 0"]) {
    try {
      await db.prepare(s2).run();
    } catch {
    }
  }
  for (const s2 of [
    "CREATE TABLE IF NOT EXISTS api_accesos (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, proveedor TEXT NOT NULL, modelo TEXT NOT NULL DEFAULT '*', activo INTEGER NOT NULL DEFAULT 1, creado INTEGER NOT NULL, actualizado INTEGER NOT NULL, PRIMARY KEY (usuario, proveedor, modelo))",
    "CREATE INDEX IF NOT EXISTS api_accesosUsuario ON api_accesos (usuario, activo)"
  ]) {
    try {
      await db.prepare(s2).run();
    } catch {
    }
  }
  await db.prepare("INSERT OR REPLACE INTO ajustes (usuario, clave, valor) VALUES ('', 'esquema', ?)").bind(VERSION).run();
  try {
    await db.prepare(`CREATE TABLE IF NOT EXISTS claves_globales (proveedor TEXT PRIMARY KEY, cifrada TEXT NOT NULL, iv TEXT NOT NULL, base TEXT, actualizada INTEGER NOT NULL)`).run();
  } catch {
  }
  listo = true;
}

export { asegurarEsquema };
