import { MODELS, VARS, parse, buildDays, agreement, isNight, localHour, nearestStation, phrase, dayWords, amount } from './forecast.js';
import { collectNear } from './osmer.js';
import { townAt } from './paese.js';
import { showRadar, hideRadar, moveRadar, onLocate } from './radar.js';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const S = { place: store.get('mia') ?? store.get('place') ?? { name: 'Udine', lat: 46.0693, lon: 13.2372 }, fc: null, at: 0, days: [], date: null, time: null, osmer: null, err: '', view: 'frase' };

const mine = p => p.gps || p.name === 'La mia posizione';
const title = p => (mine(p) ? `<span>${p.old ? 'Ultima posizione' : 'La mia posizione'}${p.town ? `<i>${esc(p.town)}</i>` : ''}</span>` : `<span>${esc(p.name)}</span>`);
// Scrive accanto a "La mia posizione" il paese in cui ci si trova; old = il telefono non ha dato la posizione, è quella di prima.
async function label(s, at = s, old = false) {
  const town = await townAt(at.lat, at.lon); if (s !== S.place) return;
  if (town) s.town = town; store.set('place', s); store.set('mia', s); s.old = old; draw();
}
const P = {
  sun: 'M16 10a6 6 0 1 0 .01 0ZM16 3v2M16 27v2M3 16h2M27 16h2M6.8 6.8l1.4 1.4M23.8 23.8l1.4 1.4M25.2 6.8l-1.4 1.4M8.2 23.8l-1.4 1.4', small: 'M11 7a4.5 4.5 0 1 0 .01 0ZM11 2v1M2 11.5h1M4.6 5l.8.8M17.4 5l-.8.8',
  moon: 'M20 4a12 12 0 1 0 8 17A10 10 0 0 1 20 4Z', low: 'M9 27h15a6 6 0 0 0 .6-12A8.5 8.5 0 0 0 8.4 16 5.5 5.5 0 0 0 9 27Z', high: 'M9 20h15a6 6 0 0 0 .6-12A8.5 8.5 0 0 0 8.4 9 5.5 5.5 0 0 0 9 20Z' };
function icon(k, night, size = 28) {
  const p = [], add = (d, a) => p.push(`<path d="${d}" ${a}/>`), sky = k === 's' || k === 'v';
  if (sky) night ? add(P.moon, 'fill="#e0b22e"') : add(k === 's' ? P.sun : P.small, 'fill="#ffc527" stroke="#ffc527" stroke-width="2" stroke-linecap="round"');
  if (k !== 's') add('rnt'.includes(k) ? P.high : P.low, `fill="${'rnt'.includes(k) ? '#71839b' : '#a3b1c2'}"`);
  if (k === 'r') add('M11 24l-1.5 4M17 24l-1.5 4M23 24l-1.5 4', 'stroke="#1f5eff" stroke-width="2.4" stroke-linecap="round"');
  if (k === 'n') add('M10 25v.01M16 28v.01M22 25v.01', 'stroke="#3d9be0" stroke-width="4" stroke-linecap="round"');
  if (k === 't') add('M17 20l-4 6h4l-2 5 6-7h-4l2-4Z', 'fill="#ff8a1f"');
  if (k === 'f') add('M5 30h22', 'stroke="#a3b1c2" stroke-width="2.4" stroke-linecap="round"');
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true">${p.join('')}</svg>`;
}
const r0 = x => { const v = Math.round(x); return Object.is(v, -0) ? 0 : v; }, mmText = v => (v >= 0.05 ? (v < 10 ? v.toFixed(1).replace('.', ',') : r0(v)) + ' mm' : '');
const dt = d => new Date(d + 'T12:00:00Z'), fmt = (d, o) => new Intl.DateTimeFormat('it-IT', { timeZone: 'UTC', ...o }).format(dt(d));
const dayName = d => (d.isToday ? 'Oggi' : fmt(d.date, { weekday: 'short' }).replace(/^./, c => c.toUpperCase())), dayLong = d => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' });
const clock = t => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }), night = t => isNight(t, S.place.lat, S.place.lon, S.fc.offset);
const cap = s => s.replace(/^./, c => c.toUpperCase());
const day = () => S.days.find(d => d.date === S.date) ?? S.days[0];

function scene(k, dark, low) {
  const grey = !'sv'.includes(k), c = dark ? ['#14284d', '#fff', '#2b4470', '#1d3357'] : low ? ['#ffb36b', '#10243e', '#8a6f94', '#5d5a80'] : grey ? ['#a9c3d8', '#10243e', '#7590aa', '#4f6d87'] : ['#6cc0f7', '#10243e', '#5b8fc4', '#3a6d9f'];
  const orb = grey ? '' : `<circle cx="300" cy="${low ? 120 : 76}" r="30" fill="${dark ? '#f6e7b0' : '#ffc527'}"/>`;
  const cl = k === 's' ? '' : `<path d="M232 150h128a27 27 0 0 0 0-54 21 21 0 0 0-15 5 44 44 0 0 0-83-2 28 28 0 0 0-30 51Z" fill="${dark ? '#5a6f94' : '#f4f8fb'}"/>`;
  const drops = 'rnt'.includes(k) ? `<path d="${Array.from({ length: 26 }, (_, i) => `M${190 + (i * 53) % 196} ${158 + (i * 37) % 80}${k === 'n' ? 'v.01' : 'l-4 12'}`).join('')}" stroke="#fff" stroke-opacity=".8" stroke-width="${k === 'n' ? 5 : 2}" stroke-linecap="round"/>` : '';
  return { bg: c[0], ink: c[1], svg: `<svg viewBox="0 0 390 240" preserveAspectRatio="xMidYMax slice" fill="none" aria-hidden="true">${orb}${cl}<path d="M-90 236 40 224 70 230 108 216 140 222 176 214 206 188 236 208 270 160 292 184 312 170 346 204 390 180 480 220V312H-90Z" fill="${c[2]}"/><path d="M270 160 292 184 282 196 270 184 258 198 250 188ZM312 170 330 188 318 192 306 188 303 176Z" fill="#fff" fill-opacity=".85"/><path d="M-90 262C40 236 74 240 112 252S190 232 236 242 330 222 390 236L480 230V312H-90Z" fill="${c[3]}"/>${drops}</svg>` };
}
function notice() {
  const old = Date.now() - S.at > 3 * 36e5 && S.at;
  if (S.err) return `<div class="note bad" role="alert">${esc(S.err)}${S.at ? ` Mostro i dati delle ${clock(S.at)}.` : ''} <button data-act="retry">Riprova</button></div>`;
  return old ? `<div class="note">Dati di ${new Date(S.at).toLocaleString('it-IT', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}. <button data-act="retry">Aggiorna</button></div>` : '';
}
const inTutto = x => { const a = amount(x), n = a.startsWith('<'); return a ? `${n ? 'meno di ' : 'circa '}${a.replace('<', '')} di ${x.kind === 'n' ? 'neve' : 'pioggia'}` : ''; };
const daysBar = () => `<div class="days">${S.days.map(d => `<button data-day="${d.date}" aria-pressed="${d === day()}" aria-label="${esc(dayLong(d.date))}"><b>${dayName(d)}</b>${icon(d.kind, false, 30)}<i>${r0(d.max)}°</i><s>${r0(d.min)}°</s>${amount(d) ? `<small>${esc(amount(d))}</small>` : ''}</button>`).join('')}</div>`;

function bulletin(d) {
  const o = S.osmer; if (!o) return '';
  const inFvg = S.place.lat > 45.5 && S.place.lat < 46.7 && S.place.lon > 12.3 && S.place.lon < 14; if (!inFvg) return '';
  let g, b; for (b of o.bollettini) if ((g = b.giorni.find(x => x.data === d.date))) break;
  const last = o.bollettini[0], end = last.giorni.at(-1).data;
  const src = x => `<p class="src">Emesso ${new Date(x.emesso).toLocaleString('it-IT', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}. Fonte: <a href="https://www.meteo.fvg.it/">ARPA FVG</a>, <a href="https://creativecommons.org/licenses/by/4.0/deed.it">CC BY 4.0</a>.</p>`;
  if (g) return `<section class="osmer"><h2>Bollettino OSMER, ${esc(dayLong(d.date))}</h2><p>${esc(g.testo)}</p>${g.attendibilita ? `<p><b>Attendibilità ${g.attendibilita}%</b></p>` : ''}${src(b)}</section>`;
  const next = new Date(dt(end).getTime() + 864e5).toISOString().slice(0, 10);
  if (d.date === next && last.tendenza) return `<section class="osmer"><h2>Tendenza OSMER, dopo ${esc(fmt(end, { weekday: 'long' }))}</h2><p>${esc(last.tendenza)}</p>${src(last)}</section>`;
  return '';
}
function strip(d) {
  const W = 56, hs = d.hours, ts = hs.map(h => h.est.temp), lo = Math.min(...ts), sp = Math.max(4, Math.max(...ts) - lo), y = t => 114 - (t - lo) / sp * 22, top = Math.max(2, ...hs.map(h => h.est.mm));
  const c = ts.map((t, i) => (i ? `C${i * W} ${y(ts[i - 1])} ${i * W} ${y(t)} ${i * W + 28} ${y(t)}` : `M28 ${y(t)}`)).join('');
  return `<div class="strip${hs.some(h => mmText(h.est.mm)) ? '' : ' dry'}"><div><svg class="curve" width="${hs.length * W}" height="172" fill="none" aria-hidden="true"><path d="${c}" stroke="#ff8a1f" stroke-width="3" stroke-linecap="round"/></svg>${hs.map(h => `<button data-hour="${h.time}" aria-pressed="${h.time === S.time}">${d.isToday && h === hs[0] ? 'Ora' : h.time.slice(11)}${icon(h.est.kind, night(h.time))}<em style="top:${r0(y(h.est.temp) - 25)}px">${r0(h.est.temp)}°</em><u style="height:${r0(h.est.mm / top * 18)}px"></u><small>${mmText(h.est.mm)}</small></button>`).join('')}</div></div>`;
}
function drawOggi() {
  const d = day();
  if (!d) { $('oggi').innerHTML = `<section class="hero" style="background:#6cc0f7"><button class="place" data-act="places">${title(S.place)}</button></section>${notice() || '<div class="note" role="status">Carico le previsioni…</div>'}`; return; }
  const h = d.hours.find(x => x.time === S.time) ?? d.hours[0], e = h.est, isNow = d.isToday && h === d.hours[0], dark = night(h.time), t = Date.parse(h.time + 'Z'), iso = x => new Date(x).toISOString().slice(0, 16);
  const low = !dark && 'sv'.includes(e.kind) && (night(iso(t - 36e5)) || night(iso(t + 36e5))), sc = scene(e.kind, dark, low);
  const st = isNow ? nearestStation(S.osmer?.stazioni.filter(x => Math.abs(Date.now() - Date.parse(x.ora)) < 2.5 * 36e5), S.place.lat, S.place.lon, S.fc.elevation) : null;
  const seen = e.wet === 0 ? 'no' : e.wet === e.of ? 'sì' : e.wet * 2 > e.of ? 'probabile' : 'poco probabile';
  const old = document.querySelector('.strip')?.scrollLeft ?? 0, scr = $('oggi').scrollTop;
  $('oggi').innerHTML = `<section class="hero" style="background:${sc.bg};color:${sc.ink}">${sc.svg}<button class="place" data-act="places"><svg class="pin" viewBox="0 0 24 24"><path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>${title(S.place)}</button>
<div class="when">${isNow ? 'Adesso' : cap(fmt(d.date, { weekday: 'long', day: 'numeric' })) + ', ore ' + h.time.slice(11)}</div><div class="big">${r0(st ? st.t : e.temp)}°</div><div class="cond">${e.label}</div></section>
<div class="facts"><span>${e.kind === 'n' ? 'Neve' : 'Pioggia'} <b>${seen}</b></span><span>Vento <b>${e.wind === null ? '–' : r0(e.wind) + ' km/h'}</b></span><span>Umidità <b>${e.hum === null ? '–' : r0(e.hum) + '%'}</b></span></div>
${notice()}${st ? `<div class="note">Temperatura misurata a ${esc(st.nome)} alle ${clock(st.ora)}${st.mm > 0 ? `, ${mmText(st.mm)} nell’ultima ora` : ''}. Il resto è previsto.</div>` : ''}
${daysBar()}${inTutto(d) ? `<p class="tot">${d.isToday ? 'Da adesso a mezzanotte' : cap(fmt(d.date, { weekday: 'long' }))}: <b>${inTutto(d)}</b></p>` : ''}${strip(d)}
<p class="fid">${agreement(d.hours)}</p>${bulletin(d)}<p class="src">Stima calcolata su ${d.models.length === 1 ? 'un modello meteo' : d.models.length + ' modelli meteo'}, dati <a href="https://open-meteo.com/">Open-Meteo</a> (CC BY 4.0) delle ${clock(S.at)}. Per le allerte segui la Protezione Civile.</p>`;
  document.querySelector('.strip').scrollLeft = old; $('oggi').scrollTop = scr;
}
const PIN = '<svg class="pin" viewBox="0 0 24 24"><path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
const station = () => nearestStation(S.osmer?.stazioni.filter(x => Math.abs(Date.now() - Date.parse(x.ora)) < 2.5 * 36e5), S.place.lat, S.place.lon, S.fc?.elevation);
const TINT = { s: ['#ffc527', '#10243e'], v: ['#8fd0f7', '#10243e'], c: ['#b9cbd9', '#10243e'], f: ['#d8dad6', '#10243e'], r: ['#1c449c', '#ffffff'], n: ['#e4eff8', '#10243e'], t: ['#43306f', '#ffffff'] };
function drawFrase() {
  const el = $('frase'), p = phrase(S.days), head = `<button class="place" data-act="places">${PIN}${title(S.place)}</button>`, scr = el.scrollTop;
  if (!p) { el.style.background = TINT.v[0]; el.style.color = TINT.v[1]; el.innerHTML = `<div class="say">${head}</div>${notice() || '<div class="say" role="status">Carico le previsioni…</div>'}`; return; }
  const dry = 'svcf'.includes(p.kind), [bg, ink] = dry && night(p.hours[0].time) ? ['#14284d', '#ffffff'] : TINT[p.kind], st = station(), t = st ? st.t : p.hours[0].est.temp, top = Math.max(2, ...p.hours.map(h => h.est.mm)), sum = k => p.hours.reduce((q, h) => q + h.est[k], 0);
  const wets = p.hours.filter(h => 'rnt'.includes(h.est.kind)), tot = inTutto({ kind: wets.length ? (wets.filter(h => h.est.kind === 'n').length * 2 > wets.length ? 'n' : 'r') : 'c', mm: sum('mm'), snow: sum('snow') });
  const rained = st?.mm > 0 && !'rnt'.includes(p.hours[0].est.kind) ? ` Nell’ultima ora ha piovuto: ${mmText(st.mm)}.` : '';
  el.style.background = bg; el.style.color = ink;
  el.innerHTML = `<div class="say">${head}<p class="nowt"><b>${r0(t)}°</b> ${st ? `misurati alle ${clock(st.ora)}` : 'adesso'}</p><h1>${`${p.text} ${p.temp}`.replace(/(alle|dalle) (?=\d)|(?<=\d) (?=grad)/g, m => m.trimEnd() + '\u00a0')}</h1></div>${notice()}
<div class="say">${tot ? `<p class="tot12">${cap(tot)} nelle prossime ${p.hours.length} ore</p>` : ''}${p.hours.some(h => h.est.mm >= 0.05) ? `<div class="blocks" role="img" aria-label="Pioggia prevista nelle prossime ${p.hours.length} ore">${p.hours.map(h => `<i><u style="height:${h.est.mm >= 0.05 ? Math.max(12, r0(h.est.mm / top * 100)) : 0}%"></u></i>`).join('')}</div>
<div class="axis"><span>Ora</span>${[4, 8].filter(i => p.hours[i]).map(i => `<span style="left:${i / p.hours.length * 100}%">${p.hours[i].time.slice(11)}</span>`).join('')}</div>` : ''}
<p class="trust">${p.trust}${rained}</p>
<ul>${S.days.slice(1).map((d, i) => `<li><button data-day="${d.date}" data-open="1"><b>${i ? cap(fmt(d.date, { weekday: 'long' })) : 'Domani'}</b><span>${dayWords(d)}</span>${amount(d) ? `<em>${esc(amount(d))}</em>` : ''}<b>${r0(d.max)}°</b></button></li>`).join('')}</ul>
<button class="classic" data-day="${S.days[0].date}" data-open="1">Vedi ora per ora</button><p class="cred">Stima da modelli tramite <a href="https://open-meteo.com/">Open-Meteo</a>. Misure <a href="https://www.meteo.fvg.it/">ARPA FVG</a>${S.osmer?.diretto ? ', lette direttamente dal telefono' : ''}. Per le allerte segui la Protezione Civile.</p></div>`;
  el.scrollTop = scr;
}
function draw() { $('a-place').innerHTML = title(S.place); drawFrase(); drawOggi(); }
function go(v) { S.view = v; for (const x of ['frase', 'oggi', 'radar']) $(x).hidden = x !== v; document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-pressed', b.dataset.go === v)); v === 'radar' ? showRadar(S.place) : hideRadar(); }

const key = p => `fc:${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
function use(raw, at) {
  S.fc = parse(raw); S.at = at; S.days = buildDays(S.fc).slice(0, 7);
  if (!S.days.some(d => d.date === S.date)) S.date = S.days[0]?.date;
  const d = day(); if (d && !d.hours.some(h => h.time === S.time)) S.time = (d.hours.find(h => h.time.endsWith('12:00') && !d.isToday) ?? d.hours[0]).time;
}
let ticket = 0;
async function load(force) {
  const p = S.place, my = ++ticket, c = store.get(key(p)); S.err = '';
  if (c) try { use(c.raw, c.at); } catch { S.at = 0; }
  draw(); if (c && S.days.length && !force && Date.now() - c.at < 30 * 6e4) return;
  try {
    const q = new URLSearchParams({ latitude: p.lat, longitude: p.lon, hourly: VARS.join(), models: MODELS.map(m => m.id).join(), forecast_days: 7, timezone: 'auto' });
    const r = await fetch('https://api.open-meteo.com/v1/forecast?' + q, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Object.assign(new Error(), { status: r.status });
    const raw = await r.json(); if (my !== ticket) return;
    use(raw, Date.now());
    try { const m = store.get('mia'); for (const k of Object.keys(localStorage)) if (k.startsWith('fc:') && k !== key(p) && !(m && k === key(m))) localStorage.removeItem(k); } catch {}
    store.set(key(p), { raw, at: S.at });
  } catch (e) {
    if (my !== ticket) return;
    S.err = e.status === 429 ? 'Troppe richieste a Open-Meteo per oggi da questa rete.' : navigator.onLine === false ? 'Sei senza connessione.' : 'Non riesco a scaricare le previsioni.';
  }
  draw();
}
const COPY = location.hostname === 'app.meteofvg.invalid', ANDROID = COPY || !!window.MandiAPK; // COPY: copia dentro l'APK; ANDROID: nell'APK, anche con la versione online
async function loadOsmer() {
  const p = S.place;
  try {
    let o;
    if (ANDROID) try { S.osmer ??= store.get('osmer'); o = await collectNear(p.lat, p.lon); o.diretto = true; store.set('osmer', o); } catch (e) { if (COPY) throw e; } // se OSMER non risponde: dati pubblicati
    if (!o) { const r = await fetch('data/osmer.json', { cache: 'no-cache' }); if (!r.ok) return; o = await r.json(); }
    if (p === S.place) { S.osmer = o; draw(); }
  } catch { draw(); }
}

const dlg = $('places'), msg = t => { $('p-msg').textContent = t; };
function pick(p) { S.place = { name: p.name, lat: p.lat, lon: p.lon, gps: p.gps }; store.set('place', S.place); if (p.gps) store.set('mia', S.place); store.set('recent', [p, ...(store.get('recent') ?? []).filter(x => x.name !== p.name)].slice(0, 6)); Object.assign(S, { fc: null, days: [], at: 0, date: null, time: null }); dlg.close(); moveRadar(S.place); load(); if (p.gps) label(S.place); if (ANDROID) loadOsmer(); }
function list(a) { $('results').innerHTML = a.map((p, i) => `<li><button data-i="${i}">${esc(p.name)}<small>${esc(p.sub ?? '')}</small></button></li>`).join(''); $('results').onclick = e => { const b = e.target.closest('button'); if (b) pick(a[+b.dataset.i]); }; }
let timer, seq = 0, own = null;
// Al servizio di ricerca mancano alcuni comuni (per esempio Castelnovo del Friuli): si guarda anche nell'elenco della mappa.
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'-]/g, ' ').toLowerCase().trim();
async function ownTowns(q) {
  try {
    own ??= Promise.all(['data/paesi.json', 'data/mondo/citta.json'].map(async u => (await fetch(u)).json()));
    const [near, far] = await own, k = plain(q), hit = (l, n) => [...l.filter(c => plain(c[0]) === k), ...(k.length > 2 ? l.filter(c => plain(c[0]) !== k && plain(c[0]).startsWith(k)) : [])].slice(0, n);
    return [...hit(near, 4), ...hit(far, 2)].map(c => ({ name: c[0], lat: c[1], lon: c[2], sub: '', pop: c[3] <= 7 ? 1e5 : c[3] <= 9 ? 8000 : 1000, it: near.includes(c) }));
  } catch { own = null; return []; }
}
async function search() {
  const q = $('q').value.trim(), n = ++seq; if (q.length < 2) { msg(''); list(store.get('recent') ?? []); return; }
  try {
    const mine = ownTowns(q), r = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name: q, count: 20, language: 'it' })); if (!r.ok) throw 0;
    const j = await r.json(); if (n !== seq) return;
    const found = (j.results ?? []).filter(x => !x.feature_code || x.feature_code.startsWith('PPL') || x.feature_code === 'ADM3').map(x => ({ name: x.name, lat: x.latitude, lon: x.longitude, pop: x.population ?? 0, it: x.country_code === 'IT', sub: [x.admin3 !== x.name && x.admin3, x.admin2, x.admin1, x.country].filter(Boolean).join(', ') }));
    const extra = (await mine).filter(c => !found.some(f => Math.hypot(f.lat - c.lat, f.lon - c.lon) < 0.06)); if (n !== seq) return;
    const score = x => (plain(x.name) === plain(q) ? 5 : 0) + Math.log10(x.pop + 10) + (x.it ? 2.5 : 0), a = [...found, ...extra].sort((x, y) => score(y) - score(x)).slice(0, 10).map(({ name, lat, lon, sub }) => ({ name, lat, lon, sub }));
    msg(a.length ? '' : 'Nessuna località trovata.'); list(a);
  } catch { if (n === seq) msg('Ricerca non riuscita. Controlla la connessione.'); }
}
$('q').oninput = () => { clearTimeout(timer); timer = setTimeout(search, 300); };
$('search').onsubmit = e => { e.preventDefault(); clearTimeout(timer); search(); };
$('close').onclick = () => dlg.close();
const here = p => ({ name: 'La mia posizione', gps: true, lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3) });
// All'apertura l'app usa sempre la posizione del telefono; poi, finché si resta su "La mia posizione", la segue (oltre 1,5 km si aggiorna).
function follow(opening) {
  const s = S.place, me = mine(s); if (!(me || opening) || !navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(p => { const n = here(p); if (s !== S.place || dlg.open) return; if (!me || Math.hypot((n.lat - s.lat) * 111, (n.lon - s.lon) * 111 * Math.cos(n.lat * Math.PI / 180)) > 1.5) pick(n); else label(s, n); }, e => {
    if (me && s === S.place) label(s, s, true);
    const last = store.get('place'); if (opening && e.code === 1 && s === S.place && !dlg.open && last && !last.gps && last.name !== s.name) pick(last); // permesso negato: si torna all'ultimo posto scelto
  }, { timeout: 12000, maximumAge: 3e5 });
}
onLocate(() => { $('places').showModal(); $('q').value = ''; list(store.get('recent') ?? []); $('gps').click(); }); // stesso percorso del tasto "Usa la mia posizione", messaggi compresi
$('gps').onclick = () => { msg('Cerco la posizione…'); navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => { msg(''); pick(here(p)); }, () => msg('Posizione non disponibile. Controlla il permesso del browser.'), { timeout: 12000, maximumAge: 6e5 }) : msg('Questo browser non fornisce la posizione.'); };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const { go: v, day: d, hour, act } = b.dataset;
  if (v) go(v);
  else if (d) { S.date = d; const x = day(); S.time = (x.hours.find(h => h.time.endsWith('12:00') && !x.isToday) ?? x.hours[0]).time; draw(); const s = document.querySelector('.strip'); if (s) { if (b.dataset.open) go('oggi'); s.scrollLeft = Math.max(0, x.hours.findIndex(h => h.time === S.time) * 56 - 112); } if (b.dataset.open) $('oggi').scrollTop = 0; }
  else if (hour) { S.time = hour; drawOggi(); }
  else if (act === 'retry') load(true);
  else if (act === 'places') { $('q').value = ''; msg(''); list(store.get('recent') ?? []); dlg.showModal(); }
});
let left = 0; // dopo mezz'ora in secondo piano il ritorno vale come una nuova apertura
document.addEventListener('visibilitychange', () => { if (document.hidden) left = Date.now(); else { load(); loadOsmer(); follow(left && Date.now() - left > 18e5); if (S.view === 'radar') showRadar(S.place); } });
setInterval(() => { if (!document.hidden && S.fc && S.days[0]?.hours[0].time !== localHour(S.fc.offset)) load(); if (!document.hidden && S.view === 'radar') { showRadar(S.place); follow(); } }, 6e4);
load(); loadOsmer(); follow(true);
if (!COPY && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
