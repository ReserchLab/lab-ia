// Prueba de humo del Worker (npm run prueba): registro, límites, planes y API, exportar/borrar cuenta, verificador.
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';

const worker = (await import('./.worker.mjs')).default;

function crearD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    run: async () => { db.prepare(sql).run(...args); return { success: true }; },
    _exec() { db.prepare(sql).run(...args); },
  });
  return { prepare: (sql) => stmt(sql), batch: async (lista) => { db.exec('BEGIN'); try { for (const s of lista) s._exec(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } return []; }, _db: db };
}

function crearEnv(extra = {}) {
  const kv = new Map();
  return {
    DB: crearD1(),
    MEDIA: { put: async (k, v) => kv.set(k, v), get: async (k) => kv.get(k) ?? null, delete: async (k) => kv.delete(k), getWithMetadata: async (k) => ({ value: kv.get(k) ?? null, metadata: {} }), _kv: kv },
    ASSETS: { fetch: async () => new Response('no', { status: 404 }) },
    AI: { run: async () => ({ response: 'hola desde la prueba' }) },
    CLAVE_MAESTRA: 'clave-maestra-de-prueba-0123456789abcdef',
    STRIPE_SECRET_KEY: 'sk_test_falsa',
    REPO: 'https://github.com/ReserchLab/lab-ia',
    ...extra,
  };
}

const esperas = [];
const ctx = { waitUntil: (p) => esperas.push(p), passThroughOnException() {} };
const worker2 = (await import('./.worker.mjs?segunda')).default;
async function pedir(env, metodo, ruta, { cuerpo, galleta, clave, ip = '1.1.1.1' } = {}) {
  const h = { 'CF-Connecting-IP': ip };
  if (cuerpo) h['Content-Type'] = 'application/json';
  if (galleta) h.Cookie = galleta;
  if (clave) h.Authorization = `Bearer ${clave}`;
  const r = await (env._w || worker).fetch(new Request(`https://lab.test${ruta}`, { method: metodo, headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined }), env, ctx);
  const texto = await r.text();
  await Promise.allSettled(esperas.splice(0));
  let json = null; try { json = JSON.parse(texto); } catch {}
  return { estado: r.status, json, galleta: (r.headers.get('Set-Cookie') || '').split(';')[0] };
}

const ok = (n) => console.log('✓', n);
const env = crearEnv();

// ── Registro con consentimiento ──
let r = await pedir(env, 'POST', '/api/cuenta/registro', { cuerpo: { email: 'admin@lab.test', password: 'contrasena-1' } });
assert.equal(r.estado, 400); ok('registro sin aceptar términos → 400');
r = await pedir(env, 'POST', '/api/cuenta/registro', { cuerpo: { acepta: true, email: 'admin@lab.test', password: 'contrasena-1' } });
assert.equal(r.estado, 200, JSON.stringify(r.json)); const gAdmin = r.galleta; ok('registro aceptando → 200');
const cons = env.DB._db.prepare("SELECT valor FROM ajustes WHERE clave = 'consentimiento'").get();
assert.ok(cons && JSON.parse(cons.valor).terminos === '2026-11-23'); ok('consentimiento guardado con versión y fecha');
r = await pedir(env, 'GET', '/api/cuenta', { galleta: gAdmin });
assert.equal(r.json.rol, 'admin'); ok('primer registro es admin (sin ADMIN_CORREO)');
await pedir(env, 'PUT', '/api/cuenta/registro-abierto', { galleta: gAdmin, cuerpo: { abierto: true } });

r = await pedir(env, 'POST', '/api/cuenta/registro', { cuerpo: { acepta: true, email: 'ana@lab.test', password: 'contrasena-2' }, ip: '2.2.2.2' });
assert.equal(r.estado, 200); const gAna = r.galleta;
r = await pedir(env, 'GET', '/api/cuenta', { galleta: gAna });
assert.equal(r.json.rol, 'usuario'); const claveAna = r.json.clave; ok('segunda cuenta es usuario normal');

// ── ADMIN_CORREO ──
const env2 = crearEnv({ ADMIN_CORREO: 'duena@lab.test' }); env2._w = worker2;
r = await pedir(env2, 'POST', '/api/cuenta/registro', { cuerpo: { acepta: true, email: 'intrusx@lab.test', password: 'contrasena-3' } });
assert.equal(r.estado, 403, JSON.stringify(r.json)); ok('con ADMIN_CORREO, otra persona no puede adueñarse del laboratorio nuevo');
r = await pedir(env2, 'POST', '/api/cuenta/registro', { cuerpo: { acepta: true, email: 'duena@lab.test', password: 'contrasena-3' } });
assert.equal(r.estado, 200); r = await pedir(env2, 'GET', '/api/cuenta', { galleta: r.galleta });
assert.equal(r.json.rol, 'admin'); ok('con ADMIN_CORREO, esa persona sí queda como admin');

// ── Límite de intentos de login ──
for (let i = 0; i < 10; i++) {
  r = await pedir(env, 'POST', '/api/cuenta/entrar', { cuerpo: { email: 'ana@lab.test', password: 'mala' }, ip: '3.3.3.3' });
  assert.equal(r.estado, 400);
}
r = await pedir(env, 'POST', '/api/cuenta/entrar', { cuerpo: { email: 'ana@lab.test', password: 'contrasena-2' }, ip: '3.3.3.3' });
assert.equal(r.estado, 429, JSON.stringify(r.json)); ok(`11.º intento bloqueado: «${r.json.error}»`);

// ── API /v1 según plan ──
r = await pedir(env, 'GET', '/v1/models', { clave: claveAna });
assert.equal(r.estado, 403, JSON.stringify(r.json)); ok('plan Gratis no puede usar la API /v1 → 403');
env.DB._db.prepare("INSERT INTO suscripciones (usuario, plan, estado, creado, actualizado) SELECT id, 'laboratorio', 'activa', 0, 0 FROM usuarios WHERE email = 'ana@lab.test'").run();
env.DB._db.prepare("INSERT INTO claves_globales (proveedor, cifrada, iv, actualizada) VALUES ('groq', 'x', 'y', 0)").run();
r = await pedir(env, 'GET', '/v1/models', { clave: claveAna });
assert.equal(r.estado, 200, JSON.stringify(r.json));
const ids = r.json.data.map((m) => m.id);
assert.ok(ids.some((i) => i.startsWith('workersai/')), 'debe haber Workers AI');
assert.ok(!ids.some((i) => /^(groq|kilo|pollinations|ovh|freellmapi)\//.test(i)), 'no debe haber claves globales ni proveedores sin clave: ' + ids.filter((i) => !i.startsWith('workersai/')).join(','));
ok(`plan Laboratorio usa la API; solo ve modelos de Workers AI (${ids.length} modelos, sin la clave global de Groq ni proveedores gratuitos)`);
r = await pedir(env, 'POST', '/v1/chat/completions', { clave: claveAna, cuerpo: { model: 'auto', messages: [{ role: 'user', content: 'hola' }] } });
const usados = env.DB._db.prepare("SELECT n FROM cuotas WHERE clave LIKE '%:cr-dia:%'").get();
assert.equal(usados?.n, 1); ok(`/v1/chat/completions descuenta 1 crédito (respuesta HTTP ${r.estado})`);

// ── Conversación, exportar y borrar ──
const idAna = env.DB._db.prepare("SELECT id FROM usuarios WHERE email = 'ana@lab.test'").get().id;
env.DB._db.prepare("INSERT INTO conversaciones (id, usuario, titulo, creada, actualizada) VALUES ('c1', ?, 'Metformina', 1, 1)").run(idAna);
env.DB._db.prepare(`INSERT INTO mensajes (id, conversacion, rol, contenido, meta, creado) VALUES ('m1', 'c1', 'assistant', 'texto', '{"imagenes":["/media/img-1"]}', 1)`).run();
env.MEDIA._kv.set('img-1', 'bytes');
r = await pedir(env, 'GET', '/api/cuenta/exportar', { galleta: gAna });
assert.equal(r.estado, 200); assert.equal(r.json.cuenta.email, 'ana@lab.test'); assert.equal(r.json.conversaciones[0].mensajes.length, 1);
assert.ok(!JSON.stringify(r.json).includes('hash')); ok('exportar devuelve cuenta, conversaciones y mensajes, sin hashes');
r = await pedir(env, 'DELETE', '/api/cuenta', { galleta: gAna, cuerpo: { password: 'contrasena-2', confirmacion: 'NO' } });
assert.equal(r.estado, 400); ok('borrar sin escribir BORRAR → 400');
r = await pedir(env, 'DELETE', '/api/cuenta', { galleta: gAna, cuerpo: { password: 'mala', confirmacion: 'BORRAR' } });
assert.equal(r.estado, 400); ok('borrar con contraseña mala → 400');
r = await pedir(env, 'DELETE', '/api/cuenta', { galleta: gAna, cuerpo: { password: 'contrasena-2', confirmacion: 'BORRAR' } });
assert.equal(r.estado, 200, JSON.stringify(r.json));
const quedan = ['usuarios', 'conversaciones', 'mensajes', 'suscripciones', 'sesiones'].map((t) => [t, env.DB._db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${t === 'mensajes' ? "conversacion = 'c1'" : t === 'sesiones' || t === 'suscripciones' || t === 'conversaciones' ? `usuario = '${idAna}'` : `id = '${idAna}'`}`).get().n]);
assert.ok(quedan.every(([, n]) => n === 0), JSON.stringify(quedan)); assert.ok(!env.MEDIA._kv.has('img-1'));
ok('borrar cuenta elimina usuario, conversaciones, mensajes, suscripción, sesiones e imágenes');
r = await pedir(env, 'DELETE', '/api/cuenta', { galleta: gAdmin, cuerpo: { password: 'contrasena-1', confirmacion: 'BORRAR' } });
assert.equal(r.estado, 400); ok('la cuenta admin no se borra desde la app');

// ── Documentos adjuntos ──
{
  const e = crearEnv({ MODO_COMERCIAL: 'no' });
  e._w = (await import('./.worker.mjs?docs')).default;
  const vistos = [];
  e.AI.run = async (_modelo, entrada) => { vistos.push(entrada.messages); return entrada.stream ? new Response('data: {"response":"ok"}\n\ndata: [DONE]\n\n').body : { response: 'ok' }; };
  const g = (await pedir(e, 'POST', '/api/cuenta/registro', { cuerpo: { acepta: true, email: 'doc@lab.test', password: 'contrasena-1' } })).galleta;
  const texto = '[Página 1]\nEnsayo aleatorizado con 120 pacientes.\n\n[Página 2]\nLa metformina redujo la HbA1c en 1,1 %.';
  let rc = await pedir(e, 'POST', '/api/chat', { galleta: g, cuerpo: { texto: 'Resume el documento', motor: 'lab-rapido', archivos: [{ nombre: 'ensayo.pdf', tipo: 'pdf', paginas: 2, texto, url: 'https://malo.test/x' }] } });
  assert.equal(rc.estado, 200);
  const sis = () => vistos.at(-1)?.[0]?.content || '';
  assert.ok(sis().includes('<documento nombre="ensayo.pdf" nota="2 páginas">') && sis().includes('HbA1c en 1,1 %') && sis().includes('(pág. N)'), sis().slice(-600));
  ok('el modelo recibe el texto del documento con sus páginas e instrucciones para citarlas');
  const conv = e.DB._db.prepare('SELECT id FROM conversaciones').get().id;
  vistos.length = 0;
  rc = await pedir(e, 'POST', '/api/chat', { galleta: g, cuerpo: { conversacion: conv, texto: '¿Cuántos pacientes había?', motor: 'lab-rapido' } });
  assert.ok(sis().includes('120 pacientes'), 'en la pregunta siguiente el documento debe seguir ahí');
  assert.ok(vistos.at(-1).some((m) => m.role === 'user' && m.content.includes('[Adjuntó: «ensayo.pdf» (2 págs.)')));
  ok('en la pregunta siguiente (sin adjuntar) el modelo sigue teniendo el documento');
  const cv = await pedir(e, 'GET', `/api/conversaciones/${conv}`, { galleta: g });
  const ad = cv.json.mensajes[0].meta.adjuntos[0];
  assert.ok(!('texto' in ad) && ad.caracteres > 0 && !ad.url, JSON.stringify(ad));
  ok('al navegador vuelve la ficha del documento, sin el texto completo ni URLs ajenas');
  const grande = 'x'.repeat(70000);
  vistos.length = 0;
  await pedir(e, 'POST', '/api/chat', { galleta: g, cuerpo: { texto: 'Analiza', motor: 'lab-rapido', archivos: [{ nombre: 'largo.txt', tipo: 'texto', texto: grande }] } });
  assert.ok(sis().includes('recortado: solo el principio'), 'un documento demasiado largo debe marcarse como recortado');
  ok('un documento de 70 000 caracteres se recorta a 60 000 y el modelo lo sabe');
  const pdf = await e._w.fetch(new Request('https://lab.test/api/archivo/guardar', { method: 'POST', headers: { Cookie: g, 'Content-Type': 'application/pdf', 'X-Nombre': encodeURIComponent('ensayo.pdf') }, body: new Uint8Array([37, 80, 68, 70]) }), e, ctx);
  const { url } = await pdf.json();
  assert.ok(url?.startsWith('/media/'));
  const exe = await e._w.fetch(new Request('https://lab.test/api/archivo/guardar', { method: 'POST', headers: { Cookie: g, 'Content-Type': 'application/x-msdownload' }, body: new Uint8Array([1]) }), e, ctx);
  assert.equal(exe.status, 415);
  ok('se guarda la copia binaria del PDF y se rechazan otros tipos');
}

// ── FreeLLMAPI del negocio ──
const pedidosFlm = [];
const fetchReal = globalThis.fetch;
globalThis.fetch = async (url, op = {}) => {
  const u = String(url?.url || url);
  if (u.startsWith('https://flm.test/v1')) {
    if (u.endsWith('/models')) return Response.json({ data: [{ id: 'groq/llama-3.3-70b-versatile' }, { id: 'fusion' }, { id: 'auto' }] });
    const cuerpo = JSON.parse(op.body || '{}'); pedidosFlm.push({ modelo: cuerpo.model, auth: op.headers?.Authorization });
    if (cuerpo.stream) return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'respuesta fusionada' } }] })}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
    return Response.json({ id: 'x', object: 'chat.completion', model: cuerpo.model, choices: [{ index: 0, message: { role: 'assistant', content: 'respuesta fusionada' }, finish_reason: 'stop' }] });
  }
  if (u.includes('/api/admin/salud/ranking')) return Response.json({ ranking: {} });
  return fetchReal(url, op);
};
for (const [nombre, comercial, debeUsar] of [['sin FREELLMAPI_COMERCIAL', undefined, false], ['con FREELLMAPI_COMERCIAL=si', 'si', true]]) {
  const e = crearEnv({ FREELLMAPI_URL: 'https://flm.test/v1', FREELLMAPI_KEY: 'freellmapi-secreta', ...(comercial ? { FREELLMAPI_COMERCIAL: comercial } : {}) });
  e._w = (await import(`./.worker.mjs?flm${comercial || 'no'}`)).default;
  await pedir(e, 'POST', '/api/cuenta/registro', { cuerpo: { acepta: true, email: 'admin@flm.test', password: 'contrasena-1' } });
  const ga = (await pedir(e, 'POST', '/api/cuenta/entrar', { cuerpo: { email: 'admin@flm.test', password: 'contrasena-1' } })).galleta;
  await pedir(e, 'PUT', '/api/cuenta/registro-abierto', { galleta: ga, cuerpo: { abierto: true } });
  const gb = (await pedir(e, 'POST', '/api/cuenta/registro', { cuerpo: { acepta: true, email: 'bea@flm.test', password: 'contrasena-2' }, ip: '9.9.9.9' })).galleta;
  const cb = (await pedir(e, 'GET', '/api/cuenta', { galleta: gb })).json.clave;
  e.DB._db.prepare("INSERT INTO suscripciones (usuario, plan, estado, creado, actualizado) SELECT id, 'laboratorio', 'activa', 0, 0 FROM usuarios WHERE email = 'bea@flm.test'").run();
  pedidosFlm.length = 0;
  const rr = await pedir(e, 'POST', '/v1/chat/completions', { clave: cb, cuerpo: { model: 'auto', messages: [{ role: 'user', content: 'hola' }] } });
  assert.equal(rr.estado, 200, JSON.stringify(rr.json));
  if (debeUsar) {
    assert.ok(pedidosFlm.length >= 1 && pedidosFlm[0].auth === 'Bearer freellmapi-secreta', JSON.stringify(pedidosFlm));
    ok(`${nombre}: la clienta de pago usa el FreeLLMAPI del negocio (modelo pedido: «${pedidosFlm[0].modelo}»)`);
    for (const [motor, esperado] of [['lab-profundo', 'fusion'], ['lab-rapido', null]]) {
      pedidosFlm.length = 0;
      const rc = await pedir(e, 'POST', '/api/chat', { galleta: gb, cuerpo: { texto: '¿Cuál es el tamaño de muestra para una diferencia de 0.5 DE?', motor } });
      assert.equal(rc.estado, 200);
      if (esperado) { assert.equal(pedidosFlm[0]?.modelo, esperado, JSON.stringify(pedidosFlm)); ok(`${motor} responde con FreeLLMAPI «${esperado}»`); }
      else { assert.ok(!pedidosFlm.some((x) => x.modelo === 'fusion'), JSON.stringify(pedidosFlm)); ok(`${motor} no gasta fusión (usa ${pedidosFlm[0]?.modelo ? 'FreeLLMAPI «' + pedidosFlm[0].modelo + '»' : 'Workers AI'})`); }
    }
  } else {
    assert.equal(pedidosFlm.length, 0, JSON.stringify(pedidosFlm));
    ok(`${nombre}: el FreeLLMAPI del negocio NO se comparte con clientxs (solo Workers AI)`);
  }
}
const nucleoFlm = await import('../comun/tareas.mjs');
globalThis.fetch = fetchReal;

// ── Verificador ──
const { verificar } = await import('../comun/verificacion.mjs');
const v = await verificar({ respuesta: 'La metformina activa la AMPK.', fuentes: [{ n: 1, url: 'https://x', titulo: 't' }], completa: false });
assert.equal(v.estado, 'sin_citas'); ok('respuesta sin citas → «sin_citas», ya no «verificada»');
console.log('\nTodas las pruebas pasaron.');
