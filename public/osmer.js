// Lettura degli XML OSMER: usata dallo script orario e, nell'app Android, direttamente sul telefono.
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
export const bulletinPaths = html => [...new Set([...html.matchAll(/xml\/previsioni\/PW\d{8}\.xml/g)].map(m => m[0]))].sort().slice(-2);
// Nell'app Android gli indirizzi sotto app.meteofvg.invalid/osmer/ vengono inoltrati al sito OSMER dal telefono; servono solo le stazioni vicine.
export async function collectNear(lat, lon) {
  const get = async p => { const r = await fetch('https://app.meteofvg.invalid/osmer/' + p, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(p); return r.text(); };
  const lista = await (await fetch('data/stazioni.json')).json(), km = s => Math.hypot((s.lat - lat) * 111, (s.lon - lon) * 77);
  const near = lista.filter(s => km(s) < 12).sort((x, y) => km(x) - km(y)).slice(0, 5), ok = a => a.filter(x => x.status === 'fulfilled' && x.value).map(x => x.value);
  const [b, s] = await Promise.all([get('').then(h => Promise.allSettled(bulletinPaths(h).map(async p => parseBulletin(await get(p))))).catch(() => []), Promise.allSettled(near.map(async x => parseStation(await get(`xml/stazioni/${x.id}.xml`), x)))]);
  const bollettini = ok(b).reverse(); if (!bollettini.length) throw new Error('bollettino');
  return { bollettini, stazioni: ok(s) };
}
