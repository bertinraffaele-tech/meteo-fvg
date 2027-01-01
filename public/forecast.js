// Logica pura: scelta dei modelli, stima combinata, riepiloghi. Nessun accesso a DOM o rete.
export const MODELS = [
  { id: 'italia_meteo_arpae_icon_2i', name: 'ICON-2I' },
  { id: 'icon_d2', name: 'ICON-D2' },
  { id: 'ecmwf_ifs', name: 'ECMWF' },
  { id: 'icon_eu', name: 'ICON-EU' },
  { id: 'icon_global', name: 'ICON' },
  { id: 'gfs_seamless', name: 'GFS' },
];
export const VARS = ['temperature_2m', 'precipitation', 'snowfall', 'weather_code', 'cloud_cover', 'relative_humidity_2m', 'wind_speed_10m'];
export const WET_MM = 0.1;
const LABEL = { s: 'Sereno', v: 'Poco nuvoloso', c: 'Nuvoloso', f: 'Nebbia', r: 'Pioggia', n: 'Neve', t: 'Temporale' };
const mean = a => (a.length ? a.reduce((q, x) => q + x, 0) / a.length : null);
const nums = a => a.filter(x => typeof x === 'number' && Number.isFinite(x));

export function kindOf(code, mm, snow, cloud) {
  if (mm >= WET_MM) {
    if (code >= 95) return 't';
    if (snow > 0 && snow * 10 / 7 >= mm / 2) return 'n'; // 1 mm d'acqua = circa 0,7 cm di neve
    return 'r';
  }
  if (code === 45 || code === 48) return 'f';
  if (typeof cloud === 'number') return cloud < 20 ? 's' : cloud < 60 ? 'v' : 'c';
  if (code === 0) return 's';
  if (code === 1 || code === 2) return 'v';
  return 'c';
}

// Risposta di Open-Meteo -> { hours: ['2026-12-31T00:00', ...], data: { modelId: [cella|null] } }
export function parse(json) {
  const h = json.hourly, data = {};
  for (const m of MODELS) {
    const get = v => h[`${v}_${m.id}`] ?? [];
    const [t, p, s, w, c, u, f] = VARS.map(get);
    data[m.id] = h.time.map((_, i) => (typeof t[i] !== 'number' || typeof p[i] !== 'number') ? null
      : { temp: t[i], mm: p[i], snow: s[i] ?? 0, kind: kindOf(w[i], p[i], s[i] ?? 0, c[i]), hum: u[i], wind: f[i] });
  }
  return { hours: h.time, data, offset: json.utc_offset_seconds, elevation: json.elevation };
}

export const localHour = (offset, now = Date.now()) => new Date(now + offset * 1000).toISOString().slice(0, 13) + ':00';

// Tre modelli per il giorno: devono coprire tutte le ore che restano.
// ICON-EU e ICON globale sono quasi lo stesso modello, quindi mai insieme.
export function modelsFor(fc, idx) {
  const out = [];
  for (const m of MODELS) {
    if (out.length === 3) break;
    if (m.id === 'icon_global' && out.some(x => x.id === 'icon_eu')) continue;
    if (idx.length && idx.every(i => fc.data[m.id][i])) out.push(m);
  }
  return out;
}

export function combine(cells) {
  const wet = cells.filter(c => c.mm >= WET_MM), rainy = wet.length * 2 > cells.length;
  let kind;
  if (rainy) {
    const n = k => wet.filter(c => c.kind === k).length * 2 >= wet.length;
    kind = n('t') ? 't' : n('n') ? 'n' : 'r';
  } else {
    const fog = cells.filter(c => c.kind === 'f').length * 2 > cells.length;
    const o = 'svc', r = cells.map(c => (o.includes(c.kind) ? o.indexOf(c.kind) : 2)).sort((a, b) => a - b);
    kind = fog ? 'f' : o[r[Math.floor(r.length / 2)]];
  }
  const ts = cells.map(c => c.temp);
  return { temp: mean(ts), spread: Math.max(...ts) - Math.min(...ts), mm: mean(cells.map(c => c.mm)), snow: mean(cells.map(c => c.snow ?? 0)), kind,
    label: LABEL[kind], wet: wet.length, of: cells.length, hum: mean(nums(cells.map(c => c.hum))), wind: mean(nums(cells.map(c => c.wind))) };
}

export function buildDays(fc, now = Date.now()) {
  const cur = localHour(fc.offset, now), byDate = new Map();
  fc.hours.forEach((t, i) => { const d = t.slice(0, 10); byDate.has(d) || byDate.set(d, []); byDate.get(d).push(i); });
  const days = [];
  for (const [date, all] of byDate) {
    if (date < cur.slice(0, 10)) continue;
    const idx = all.filter(i => fc.hours[i] >= cur), models = modelsFor(fc, idx);
    if (!models.length) continue;
    const hour = i => { const cells = models.map(m => fc.data[m.id][i]); return { time: fc.hours[i], cells, est: cells.every(Boolean) ? combine(cells) : null }; };
    const full = all.map(hour).filter(h => h.est), hours = full.filter(h => h.time >= cur);
    const ts = full.map(h => h.est.temp), day = hours.filter(h => +h.time.slice(11, 13) >= 7 && +h.time.slice(11, 13) <= 21), use = day.length ? day : hours;
    const wet = use.filter(h => 'rnt'.includes(h.est.kind)), sum = a => a.reduce((q, h) => q + h.est.mm, 0), pool = wet.length >= Math.min(3, use.length) || (wet.length && sum(use) >= 5) ? wet : use.filter(h => !wet.includes(h));
    const count = {}; for (const h of pool.length ? pool : use) count[h.est.kind] = (count[h.est.kind] ?? 0) + 1;
    const dark = hours.filter(h => !use.includes(h)), dn = dark.filter(h => 'rnt'.includes(h.est.kind));
    days.push({ date, night: sum(dark) > sum(use) && dn.length ? (dn.filter(h => h.est.kind === 'n').length * 2 > dn.length ? 'n' : 'r') : '', models, hours, max: Math.max(...ts), min: Math.min(...ts), mm: hours.reduce((q, h) => q + h.est.mm, 0), snow: hours.reduce((q, h) => q + h.est.snow, 0),
      kind: Object.entries(count).sort((a, b) => b[1] - a[1])[0][0], isToday: date === cur.slice(0, 10) });
  }
  return days;
}

// Quanto i modelli concordano nelle ore date, detto in parole semplici
export function agreement(hours) {
  const es = hours.map(h => h.est); if (!es.length || es[0].of < 2) return '';
  const share = es.filter(e => e.wet > 0 && e.wet < e.of).length / es.length, spread = mean(es.map(e => e.spread));
  return share > 0.25 || spread > 4 ? 'Previsione incerta: può cambiare.' : share > 0.1 || spread > 2.5 ? 'Previsione abbastanza affidabile.' : 'Previsione affidabile.';
}

// Alba e tramonto approssimati (pochi minuti di errore): servono solo per il colore del cielo.
export function isNight(time, lat, lon, offset) {
  const utc = Date.parse(time + 'Z') - offset * 1000 + 18e5, d = utc / 864e5 + 2440587.5 - 2451545, r = Math.PI / 180;
  const g = (357.529 + 0.98560028 * d) * r, L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = 23.439 * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ha = (280.46061837 + 360.98564736629 * d + lon) * r - ra;
  return Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(ha)) < -0.0145;
}

export function nearestStation(list, lat, lon, elevation, maxKm = 12) {
  let best = null;
  for (const s of list ?? []) {
    const km = Math.hypot((s.lat - lat) * 111.2, (s.lon - lon) * 111.2 * Math.cos(lat * Math.PI / 180));
    if (km <= maxKm && Math.abs(s.quota - (elevation ?? s.quota)) <= 150 && (!best || km < best.km)) best = { ...s, km };
  }
  return best;
}

// --- Previsione a parole ---
const WETK = 'rnt', isWet = h => WETK.includes(h.est.kind), hh = t => +t.slice(11, 13);
const orario = (t, today, pre) => {
  const h = hh(t), P = { a: ['a mezzanotte', 'all’1', 'alle '], da: ['da mezzanotte', 'dall’1', 'dalle '] }[pre];
  if (h === 0) return P[0];
  return (h === 1 ? P[1] : P[2] + h) + (t.slice(0, 10) === today ? '' : h < 6 ? ' di notte' : ' di domani');
};
export const gradi = x => { const v = Math.round(x) || 0; return `${v} ${Math.abs(v) === 1 ? 'grado' : 'gradi'}`; };
const plusHour = t => new Date(Date.parse(t + 'Z') + 36e5).toISOString().slice(0, 16);

export function phrase(days, size = 12) {
  const hs = days.flatMap(d => d.hours).slice(0, size); if (!hs.length) return null;
  const today = hs[0].time.slice(0, 10), runs = [];
  hs.forEach((h, i) => { if (!isWet(h)) return; const r = runs.at(-1); if (r && i - r.b <= 2) r.b = i; else runs.push({ a: i, b: i }); }); // un'ora asciutta in mezzo non conta
  const what = r => {
    const x = hs.slice(r.a, r.b + 1).filter(isWet), n = k => x.filter(h => h.est.kind === k).length, k = n('t') ? 't' : n('n') * 2 > x.length ? 'n' : 'r', strong = Math.max(...x.map(h => h.est.mm)) >= 4;
    return { k, now: { t: 'Temporali', n: 'Nevica', r: strong ? 'Piove forte' : 'Piove' }[k], noun: { t: 'temporali', n: 'neve', r: strong ? 'pioggia forte' : 'pioggia' }[k] };
  };
  const end = r => orario(plusHour(hs[r.b].time), today, 'a'), start = r => orario(hs[r.a].time, today, 'da'), open = r => r.b === hs.length - 1, [r, r2] = runs;
  let text, kind;
  if (!r) {
    const c = {}; hs.forEach(h => { c[h.est.kind] = (c[h.est.kind] ?? 0) + 1; }); kind = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
    text = { s: 'Sereno, niente pioggia.', v: 'Qualche nuvola, niente pioggia.', c: 'Nuvoloso ma asciutto.', f: 'Nebbia, niente pioggia.' }[kind];
  } else if (r.a === 0) {
    const w = what(r); kind = w.k;
    text = open(r) ? `${w.now} almeno fino ${end(r)}.` : r2 ? `${w.now} fino ${end(r)}, poi di nuovo ${what(r2).noun} ${start(r2)}.` : `${w.now} fino ${end(r)}, poi asciutto.`;
  } else {
    const w = what(r); kind = r.a <= 3 ? w.k : hs[0].est.kind;
    text = open(r) || r2 ? `Asciutto fino ${orario(hs[r.a].time, today, 'a')}, poi ${w.noun}.` : `Asciutto, con ${w.noun} ${start(r)} ${end(r)}.`;
  }
  const h0 = hh(hs[0].time), all = days.flatMap(d => d.hours), later = h0 < 18 ? all.find(h => hh(h.time) === 21) : all.find((h, i) => i > 0 && hh(h.time) === 7);
  const temp = later ? `${gradi(later.est.temp).replace(/^./, c => c.toUpperCase())} ${h0 < 18 ? 'stasera' : h0 < 7 ? 'stamattina' : 'domattina'}.` : '';
  const trust = agreement(hs);
  return { text, temp, trust, kind, hours: hs };
}
// Quantità in tutto: centimetri se è soprattutto neve, altrimenti millimetri. Sotto 1 si dice solo se il tempo è da pioggia; niente se è asciutto.
export function amount({ kind: k, night, mm, snow }) {
  const kind = 'svcf'.includes(k) && night ? night : k, v = kind === 'n' ? snow : mm, u = kind === 'n' ? 'cm' : 'mm';
  return v >= 1 ? `${Math.round(v)} ${u}` : 'rnt'.includes(kind) && mm >= 0.05 ? `<1 ${u}` : '';
}
// Il tempo del giorno è quello fra le 7 e le 21; se la pioggia cade soprattutto fuori da quelle ore lo si dice.
export const dayWords = d => d.kind === 'r' && d.mm >= 15 ? 'molta pioggia' : 'svcf'.includes(d.kind) && d.mm >= 1 ? (d.night ? `${d.night === 'n' ? 'neve' : 'pioggia'} di notte` : 'qualche goccia') : { s: 'sereno', v: 'poco nuvoloso', c: 'nuvoloso', f: 'nebbia', r: 'pioggia', n: 'neve', t: 'temporali' }[d.kind];
