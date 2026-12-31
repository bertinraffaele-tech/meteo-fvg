// Server per provare l'app sul PC: http://localhost:8080
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public');
const T = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', png: 'image/png', woff2: 'font/woff2' };
http.createServer(async (q, r) => {
  try {
    const p = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root + path.sep)) throw 0;
    const b = await readFile(p); r.writeHead(200, { 'Content-Type': T[p.split('.').pop()] ?? 'text/plain' }); r.end(b);
  } catch { r.writeHead(404); r.end('Non trovato'); }
}).listen(process.env.PORT ?? 8080, '127.0.0.1', () => console.log('http://localhost:' + (process.env.PORT ?? 8080)));
