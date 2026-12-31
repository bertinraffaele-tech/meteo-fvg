// Scarica bollettino e stazioni OSMER (ARPA FVG, CC BY 4.0) e li salva in un JSON leggibile dall'app.
// Serve perché il sito OSMER non permette ai browser di leggerne i dati direttamente.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseBulletin, parseStation, bulletinPaths } from '../public/osmer.js';
const BASE = 'https://dev.meteo.fvg.it/', ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
async function get(p) {
  const r = await fetch(BASE + p, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'meteo-personale/1.0' } });
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
  return r.text();
}
export async function collect() {
  const lista = JSON.parse(await readFile(path.join(ROOT, 'public/data/stazioni.json'), 'utf8'));
  const pages = bulletinPaths(await get(''));
  if (!pages.length) throw new Error('nessun bollettino elencato');
  // Tengo anche il penultimo: il bollettino uscito oggi parte da domani, quello di ieri parla di oggi.
  const boll = [];
  for (const p of pages) try { boll.push(parseBulletin(await get(p))); } catch (e) { console.warn(e.message); }
  if (!boll.length) throw new Error('nessun bollettino leggibile');
  const stazioni = [], queue = [...lista];
  await Promise.all(Array.from({ length: 5 }, async () => { for (let s; (s = queue.shift());) try { const v = parseStation(await get(`xml/stazioni/${s.id}.xml`), s); v && stazioni.push(v); } catch (e) { console.warn(e.message); } }));
  return { fonte: 'ARPA FVG – https://www.meteo.fvg.it/', acquisito: new Date().toISOString(), bollettini: boll.reverse(), stazioni };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.join(ROOT, 'public/data/osmer.json');
  let d;
  try { d = await collect(); } catch (e) {
    // Se OSMER non risponde, meglio ripubblicare l'ultimo file buono che perdere il bollettino.
    if (!process.env.SITE_URL) throw e;
    console.warn('OSMER non raggiungibile, riuso i dati già pubblicati:', e.message);
    const r = await fetch(process.env.SITE_URL.replace(/\/?$/, '/') + 'data/osmer.json'); if (!r.ok) throw e; d = await r.json();
  }
  await mkdir(path.dirname(out), { recursive: true }); await writeFile(out, JSON.stringify(d));
  console.log(`${d.bollettini.length} bollettini, ${d.stazioni.length} stazioni`);
}
