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
      : { temp: t[i], mm: p[i], kind: kindOf(w[i], p[i], s[i] ?? 0, c[i]), hum: u[i], wind: f[i] });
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
  return { temp: mean(ts), spread: Math.max(...ts) - Math.min(...ts), mm: mean(cells.map(c => c.mm)), kind,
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
    const wet = use.filter(h => 'rnt'.includes(h.est.kind)), pool = wet.length >= Math.min(3, use.length) ? wet : use.filter(h => !wet.includes(h));
    const count = {}; for (const h of pool.length ? pool : use) count[h.est.kind] = (count[h.est.kind] ?? 0) + 1;
    const split = hours.filter(h => h.est.wet > 0 && h.est.wet < h.est.of).length, agreeWet = hours.filter(h => h.est.wet === h.est.of).length;
    days.push({ date, models, hours, max: Math.max(...ts), min: Math.min(...ts), mm: hours.reduce((q, h) => q + h.est.mm, 0),
      kind: Object.entries(count).sort((a, b) => b[1] - a[1])[0][0], split, agreeWet,
      spread: mean(hours.map(h => h.est.spread)), isToday: date === cur.slice(0, 10) });
  }
  return days;
}

export function agreement(d) {
  if (d.models.length < 2) return { title: 'Un solo modello', text: 'Per questa data non c’è confronto.' };
  const share = d.split / d.hours.length, ore = n => (n === 1 ? '1 ora' : n + ' ore');
  const title = share > 0.25 || d.spread > 4 ? 'Accordo basso' : share > 0.1 || d.spread > 2.5 ? 'Accordo medio' : 'Accordo alto';
  const rain = d.split ? `Sulla pioggia sono divisi per ${ore(d.split)}${d.agreeWet ? `, concordi per ${ore(d.agreeWet)}` : ''}.`
    : d.agreeWet ? `Tutti prevedono precipitazioni per ${ore(d.agreeWet)}.` : 'Nessuno prevede precipitazioni.';
  return { title, text: `${rain} Temperature: ${d.spread.toFixed(1).replace('.', ',')}° di differenza media.` };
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
