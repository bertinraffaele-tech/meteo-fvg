// Scarica bollettino e stazioni OSMER (ARPA FVG, CC BY 4.0) e li salva in un JSON leggibile dall'app.
// Serve perché il sito OSMER non permette ai browser di leggerne i dati direttamente.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const BASE = 'https://dev.meteo.fvg.it/', ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', agrave: 'à', egrave: 'è', eacute: 'é', igrave: 'ì', ograve: 'ò', ugrave: 'ù', Agrave: 'À', Egrave: 'È', Eacute: 'É', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', hellip: '…' };
const decode1 = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => e[0] !== '#' ? ENT[e] ?? m : String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)));
export const text = s => decode1(decode1(s ?? '')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
export const tag = (x, t) => x.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`))?.[1];
const num = s => { const v = parseFloat(s); return Number.isFinite(v) && v > -900 ? v : null; };
const iso = (s, sep) => { const [d, m, y] = s.split(sep); return `${y}-${m}-${d}`; };

export function parseBulletin(xml) {
  const em = text(tag(xml, 'emissione')).match(/(\d\d-\d\d-\d{4}) (\d\d:\d\d)/);
  if (!em) throw new Error('bollettino: data di emissione mancante');
  const giorni = [...xml.matchAll(/<scadenza\s([^>]*)>([\s\S]*?)<\/scadenza>/g)].map(([, a, b]) => {
    const z = b.match(/<zona\s[^>]*nome="REGIONE"[^>]*>([\s\S]*?)<\/zona>/)?.[1] ?? '';
    return { data: iso(a.match(/data_validita="([^"]+)"/)[1], '-'), testo: text(tag(z, 'TESTO')), attendibilita: num(tag(z, 'ATTENDIBILITA')) };
  }).filter(g => g.testo);
  if (!giorni.length) throw new Error('bollettino: nessun giorno');
  return { emesso: `${iso(em[1], '-')}T${em[2]}Z`, situazione: text(tag(xml, 'SITUAZIONEGENERALE_TESTO')), tendenza: text(tag(xml, 'TENDENZA_TESTO')), giorni };
}
export function parseStation(xml, s) {
  const m = tag(xml, 'meteo_data') ?? '', o = tag(m, 'observation_time')?.match(/(\d\d\/\d\d\/\d{4}) (\d\d)[.:](\d\d)/), t = num(tag(m, 't180'));
  if (!o || t === null) return null;
  return { ...s, ora: `${iso(o[1], '/')}T${o[2]}:${o[3]}Z`, t, mm: num(tag(m, 'rr')), hum: num(tag(m, 'rh')), wind: num(tag(m, 'v10')), cielo: num(tag(m, 'cloudiness')) };
}
async function get(p) {
  const r = await fetch(BASE + p, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'meteo-personale/1.0' } });
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
  return r.text();
}
export async function collect() {
  const lista = JSON.parse(await readFile(path.join(ROOT, 'scripts/stazioni.json'), 'utf8'));
  const pages = [...(await get('')).matchAll(/xml\/previsioni\/PW\d{8}\.xml/g)].map(m => m[0]).sort();
  if (!pages.length) throw new Error('nessun bollettino elencato');
  // Tengo anche il penultimo: il bollettino uscito oggi parte da domani, quello di ieri parla di oggi.
  const uniq = [...new Set(pages)].slice(-2), boll = [];
  for (const p of uniq) try { boll.push(parseBulletin(await get(p))); } catch (e) { console.warn(e.message); }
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
