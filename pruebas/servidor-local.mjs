// Servidor local para probar la interfaz sin Cloudflare: el Worker real (pruebas/.worker.mjs, ver
// «npm run prueba») con D1 en SQLite en memoria, KV en memoria, la web de web/ como ASSETS y un
// Workers AI falso que repite el inicio de lo que recibe. Uso: node pruebas/servidor-local.mjs [puerto]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const worker = (await import('./.worker.mjs')).default;
const db = new DatabaseSync(':memory:');
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
  all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
  run: async () => { db.prepare(sql).run(...args); return { success: true }; },
  _exec() { db.prepare(sql).run(...args); },
});
const kv = new Map();
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
export const vistos = [];
const env = {
  DB: { prepare: (sql) => stmt(sql), batch: async (l) => { db.exec('BEGIN'); try { for (const s of l) s._exec(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } return []; } },
  MEDIA: { put: async (k, v, o) => kv.set(k, { v, m: o?.metadata }), get: async (k) => kv.get(k)?.v ?? null, delete: async (k) => kv.delete(k), getWithMetadata: async (k) => ({ value: kv.get(k)?.v ? new Blob([kv.get(k).v]).stream() : null, metadata: kv.get(k)?.m }) },
  ASSETS: { fetch: async (req) => {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p === '/') p = '/index.html';
    if (!path.extname(p) && fs.existsSync(path.join(raiz, 'web', p + '.html'))) p += '.html';
    const f = path.join(raiz, 'web', p);
    if (!f.startsWith(path.join(raiz, 'web')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return new Response('No existe', { status: 404 });
    return new Response(fs.readFileSync(f), { headers: { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' } });
  } },
  AI: { run: async (_m, entrada) => {
    const sis = entrada.messages?.[0]?.content || '';
    vistos.push(entrada.messages);
    const doc = sis.match(/<documento[\s\S]*?<\/documento>/)?.[0] || '(sin documento)';
    const t = `Recibí: ${doc.replace(/\s+/g, ' ').slice(0, 300)}`;
    return entrada.stream ? new Response(`data: ${JSON.stringify({ response: t })}\n\ndata: [DONE]\n\n`).body : { response: t };
  } },
  CLAVE_MAESTRA: 'clave-de-prueba-local-0123456789',
  MODO_COMERCIAL: 'no',
};
const ctx = { waitUntil: (p) => p.catch?.(() => {}), passThroughOnException() {} };
const puerto = Number(process.argv[2] || 8790);
http.createServer(async (req, res) => {
  const trozos = []; for await (const c of req) trozos.push(c);
  const r = await worker.fetch(new Request(`http://127.0.0.1:${puerto}${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(trozos) }), env, ctx);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  if (r.body) for await (const c of r.body) res.write(c);
  res.end();
}).listen(puerto, '127.0.0.1', () => console.log(`laboratorio.ia local en http://127.0.0.1:${puerto}`));
