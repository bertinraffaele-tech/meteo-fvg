// Radar della Protezione Civile e RainViewer (pioggia) e satellite EUMETSAT (nuvole) sulla stessa linea del tempo.
import { readGrids, readDpc, covered, forecast, words } from './arrivo.js';
import { dpcTile, dpcLast, dpcColors, nearItaly } from './dpc.js';
const $ = id => document.getElementById(id), L = window.L, PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8Z"/></svg>', PAUSE = '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6ZM14 4h4v16h-4Z"/></svg>';
const BOX = L.latLngBounds([44.4, 10.2], [47.6, 16.4]), HR = t => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
let map, me, frames = [], cur = 0, timer = null, rain = true, cloud = true, checkedAt = 0, busy = false, dpc = 0, rv = [], italy = null, sat = null; const clouds = new Map();

// Arrivo della pioggia nella località scelta
let place, grids = null, asked = '';
async function arrival() {
  const p = place; if (!p || !frames.length) return;
  const id = [p.lat, p.lon, dpc, rv.at(-1)?.path].join(), say = (a, b) => { $('a-title').textContent = a; $('a-text').textContent = b; }; $('a-place').textContent = p.name;
  if (grids?.id !== id) {
    if (asked === id) return; asked = id; grids = null; say('Guardo il radar…', '');
    try {
      let g = dpc && nearItaly(p) ? await readDpc([30, 25, 20, 15, 10, 5, 0].map(m => dpc - m * 6e4), p.lat, p.lon).catch(() => null) : null;
      if (!g) { const list = rv.slice(-4); if (!list.length) throw new Error('radar'); const [ok, q] = await Promise.all([covered(list[0].host, p.lat, p.lon).catch(() => true), readGrids(list, p.lat, p.lon)]); g = { ok, ...q }; }
      if (asked !== id) return; grids = { ok: true, ...g, id };
    } catch { if (asked === id) { asked = ''; say('Stima non disponibile', 'Non riesco a leggere il radar. Riprovo tra poco.'); } return; }
  }
  if (!grids.ok) return say('Radar non disponibile qui', 'Questa località è fuori dalla zona coperta.');
  const end = grids.frames.at(-1).time; if (Date.now() - end > 40 * 6e4) return say('Radar in ritardo', `L’ultima immagine è delle ${HR(end)}: troppo vecchia per dire quando piove.`);
  const w = words(forecast(grids.frames, grids.N, grids.cellKm, Date.now(), grids.mask), t => HR(Math.round((Date.now() + t * 6e4) / 3e5) * 3e5)); say(w.title, w.text);
}

// Nomi dei paesi: più si ingrandisce più ne compaiono, senza sovrapporsi. Righe: [nome, lat, lon, zoom minimo], in ordine di importanza.
let towns = [], names = null; const nameFiles = new Set();
async function addNames(u) {
  if (nameFiles.has(u)) return; nameFiles.add(u);
  try { const r = await fetch(u); if (!r.ok) return; const l = await r.json(); towns = towns.concat(l).sort((a, b) => a[3] - b[3]); drawNames(); } catch { nameFiles.delete(u); }
}
function needNames() { // fuori dal Nord-Est i paesi arrivano a riquadri di 10 gradi, solo quando si guarda lì
  if (map.getZoom() < 7.9) return; const b = map.getBounds();
  for (let x = Math.floor(b.getWest() / 10); x <= Math.floor(b.getEast() / 10); x++) for (let y = Math.floor(b.getSouth() / 10); y <= Math.floor(b.getNorth() / 10); y++) addNames(`data/mondo/${x}_${y}.json`);
}
function drawNames() {
  names?.remove(); names = L.layerGroup().addTo(map); const z = map.getZoom(), b = map.getBounds(), s = map.getSize(), m = map.latLngToContainerPoint(me.getLatLng()); let n = 0;
  const used = [[0, 0, s.x, 66], [s.x - 66, s.y - 66, s.x, s.y], [m.x - 15, m.y - 15, m.x + 15, m.y + 15]]; // spazio dei tasti e della freccia
  for (const [t, a, o, min] of towns) {
    if (min > z + 0.01) break; if (!b.contains([a, o])) continue;
    const q = map.latLngToContainerPoint([a, o]), w = t.length * 7.2 + 12, mine = Math.abs(q.x - m.x) < 24 && Math.abs(q.y - m.y) < 22, left = q.x + w + (mine ? 34 : 4) > s.x;
    const d = mine ? Math.max(0, left ? q.x - m.x + 15 : m.x - q.x + 15) : 0; // il nome del posto in cui si è sta accanto alla freccia, non sotto
    const r = [left ? q.x - w - d : q.x + (mine ? d + 9 : -5), q.y - 10, left ? q.x - (mine ? d + 9 : -5) : q.x + w + d, q.y + 10];
    if (r[0] < 2) continue;
    if (used.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) continue; used.push(r);
    const e = document.createElement('span'); e.textContent = t; e.style[left ? 'right' : 'left'] = `${9 + d}px`; if (min <= 7) e.style.fontSize = '14px';
    L.marker([a, o], { pane: 'nomi', interactive: false, keyboard: false, icon: L.divIcon({ className: 'paese', iconSize: [6, 6], html: e }) }).addTo(names); if (++n >= 70) break;
  }
}

// Bussola: la freccia indica dove punta il telefono (parte alta se è in piano, fotocamera se è in piedi).
let head = null, listening = false, locateCb = null; const ABS = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
export function heading(e, screenAngle = 0) {
  let h = null; const r = Math.PI / 180;
  if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
  else if (e.absolute && e.alpha !== null && e.beta !== null && e.gamma !== null) {
    const a = e.alpha * r, b = e.beta * r, g = e.gamma * r; // asse alto del telefono + direzione della fotocamera, sul piano orizzontale
    const x = -Math.cos(b) * Math.sin(a) - (Math.cos(a) * Math.sin(g) + Math.cos(g) * Math.sin(a) * Math.sin(b)), y = Math.cos(a) * Math.cos(b) - (Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.cos(g) * Math.sin(b));
    h = Math.hypot(x, y) < 0.15 ? null : Math.atan2(x, y) / r;
  }
  return h === null || Number.isNaN(h) ? null : (h + screenAngle + 720) % 360;
}
function turn(e) {
  const h = heading(e, screen.orientation?.angle ?? 0); if (h === null) return;
  if (head === null) head = h; else { const d = (h - head + 540) % 360 - 180; if (Math.abs(d) < 1) return; head += d * 0.25; } // non si riporta a 0-360: la freccia gira sempre dal lato corto
  drawMe();
}
function drawMe() { const el = me?.getElement(); if (!el) return; const on = !!place?.gps && head !== null; el.classList.toggle('verso', on); el.firstChild.style.transform = on ? `rotate(${head}deg)` : ''; }
function compass(on) { if (on === listening) return; listening = on; window[on ? 'addEventListener' : 'removeEventListener'](ABS, turn); if (!on) { head = null; drawMe(); } }
async function locate() {
  try { if (typeof DeviceOrientationEvent?.requestPermission === 'function') await DeviceOrientationEvent.requestPermission(); } catch {} // su iPhone il permesso si chiede solo dopo un tocco
  compass(true); if (place?.gps) map.setView([place.lat, place.lon], Math.max(map.getZoom(), 10)); else locateCb?.();
}
export const onLocate = f => { locateCb = f; };

async function create(p) {
  map = L.map('map', { zoomControl: false, attributionControl: false, minZoom: 4, maxZoom: 12, maxBounds: [[-75, -180], [80, 180]], maxBoundsViscosity: 1, zoomSnap: 0.25 }).setView([46.08, 13.1], 8);
  map.createPane('terra').style.zIndex = 200; map.createPane('nuvole').style.zIndex = 300; map.createPane('pioggia').style.zIndex = 350; map.createPane('linee').style.zIndex = 420; map.createPane('nomi').style.zIndex = 430; map.createPane('io').style.zIndex = 440; for (const k of ['nomi', 'io']) map.getPane(k).style.pointerEvents = 'none'; map.getPane('linee').style.pointerEvents = 'none';
  const FVG = L.latLngBounds([45.55, 12.3], [46.68, 13.95]); FVG.contains([p.lat, p.lon]) ? map.fitBounds(FVG) : map.setView([p.lat, p.lon], 8.5);
  me = L.marker([p.lat, p.lon], { pane: 'io', interactive: false, keyboard: false, icon: L.divIcon({ className: 'me', iconSize: [44, 44], html: '<svg viewBox="-22 -22 44 44"><path class="freccia" d="M0-19 13 14 0 7-13 14Z"/><circle r="8"/></svg>' }) }).addTo(map);
  const go = L.control({ position: 'bottomright' }); go.onAdd = () => { const b = L.DomUtil.create('button', 'dove'); b.type = 'button'; b.setAttribute('aria-label', 'Centra sulla mia posizione'); b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>'; L.DomEvent.disableClickPropagation(b); b.onclick = locate; return b; }; go.addTo(map);
  map.on('moveend zoomend', () => { needNames(); drawNames(); }); addNames('data/paesi.json'); addNames('data/mondo/citta.json'); needNames();
  L.imageOverlay('data/satellite.webp', BOX, { pane: 'terra', interactive: false }).addTo(map);
  L.tileLayer('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg', { pane: 'terra', maxNativeZoom: 13, className: 'foto' }).addTo(map); // sotto resta la foto del Nord-Est, che funziona anche senza rete
  fetch('data/mondo/confini.json').then(r => r.json()).then(g => L.geoJSON(g, { pane: 'linee', interactive: false, style: { color: '#fff', opacity: 0.4, weight: 0.8 } }).addTo(map)).catch(() => {});
  const g = await (await fetch('data/confini.json')).json();
  L.geoJSON(g, { pane: 'linee', interactive: false, style: f => ({ fill: false, color: '#fff', opacity: f.properties.n === 'FVG' ? 0.95 : 0.4, weight: f.properties.n === 'FVG' ? 2 : 0.8 }) }).addTo(map);
}
// Nuvole da due prodotti EUMETSAT. La maschera (c'è nuvola o no, giorno e notte) vede anche quelle basse e non le confonde con la neve;
// il dettaglio viene di giorno dalle immagini visibili, di notte dall'infrarosso. Da solo l'infrarosso perde quasi tutte le nuvole basse.
// I satelliti coprono Europa, Africa e dintorni.
const seen = (lat, lon) => Math.hypot(lat, lon) < 68, HALF = 20037508.342789, Q = 15 * 6e4;
export const sunHeight = (t, lat, lon) => { // seno dell'altezza del sole, approssimato
  const r = Math.PI / 180, d = t / 864e5 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * d) * r, l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g)) * r, e = 23.439 * r;
  const h = (280.46061837 + 360.98564736629 * d + lon) * r - Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), s = Math.sin(e) * Math.sin(l);
  return Math.sin(lat * r) * s + Math.cos(lat * r) * Math.sqrt(1 - s * s) * Math.cos(h);
};
// Opacità della nuvola: m = copertura 0-1, q = pixel del dettaglio
export const cloudAlpha = (m, r, g, b, sun) => {
  const tex = sun > 0.1 ? Math.max(Math.min(g, b), r) / 255 / Math.min(1, 0.35 + sun * 1.2) : (r - 70) / 130;
  return 255 * m * (0.44 + 0.42 * Math.min(1, Math.max(0, tex)));
};
async function wms(layer, time, x0, y0, x1, y1, size) {
  const r = await fetch('https://view.eumetsat.int/geoserver/wms?' + new URLSearchParams({ service: 'WMS', version: '1.3.0', request: 'GetMap', layers: layer, styles: '', crs: 'EPSG:3857', bbox: [x0, y0, x1, y1].join(), width: size, height: size, format: 'image/png', transparent: 'true', time: new Date(time).toISOString() }), { signal: AbortSignal.timeout(20000) });
  if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw new Error('satellite');
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(await createImageBitmap(await r.blob()), 0, 0); return { c, g, d: g.getImageData(0, 0, size, size) };
}
const Cloud = L.GridLayer.extend({ createTile(c, done) {
  const k = Object.assign(document.createElement('canvas'), { width: 512, height: 512 }), z = c.z - 1, s = 2 * HALF / 2 ** z, x0 = -HALF + c.x * s, y1 = HALF - c.y * s, m = L.CRS.EPSG3857.unproject(L.point(x0 + s / 2, y1 - s / 2)), t = this.options.time;
  if (Math.hypot(m.lat, m.lng) > 85) { setTimeout(() => done(null, k)); return k; }
  (async () => {
    const sun = sunHeight(t, m.lat, m.lng), n = 128, e = s / n * 2; // un bordo di 2 punti evita le cuciture fra i riquadri quando la maschera si ammorbidisce
    const [mask, det] = await Promise.all([wms('msg_fes:clm', Math.min(Math.round(t / Q) * Q, sat?.mask ?? Infinity), x0 - e, y1 - s - e, x0 + s + e, y1 + e, n + 4), wms(sun > 0.1 ? 'mtg_fd:rgb_cloudtype' : 'mtg_fd:ir105_hrfi', t, x0, y1 - s, x0 + s, y1, 512)]);
    const p = mask.d.data; const w = n + 4, on = new Uint8Array(w * w);
    for (let i = 0; i < on.length; i++) { const o = i * 4; on[i] = p[o + 3] && p[o] > 200 && p[o + 1] > 200 && p[o + 2] > 200 ? 1 : 0; }
    for (let y = 1; y < w - 1; y++) for (let x = 1; x < w - 1; x++) { // media con i punti vicini: bordi morbidi invece dei quadretti
      let v = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) v += on[(y + j) * w + x + i] * (2 - Math.abs(i)) * (2 - Math.abs(j)); p[(y * w + x) * 4 + 3] = v / 16 * 255;
    }
    mask.g.putImageData(mask.d, 0, 0);
    const g = k.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(mask.c, 2, 2, n, n, 0, 0, 512, 512);
    const d = g.getImageData(0, 0, 512, 512), q = d.data, f = det.d.data;
    for (let i = 0; i < q.length; i += 4) { const a = cloudAlpha(q[i + 3] / 255, f[i], f[i + 1], f[i + 2], sun); q[i] = 240; q[i + 1] = 245; q[i + 2] = 250; q[i + 3] = a; }
    g.putImageData(d, 0, 0);
  })().then(() => done(null, k), e => done(e, k));
  return k;
} });
// Il satellite dice da sé qual è l'ultima immagine pronta; se non risponde si resta prudenti con 30 minuti.
async function satTimes() {
  const last = async l => { const r = await fetch(`https://view.eumetsat.int/geoserver/${l}/wms?service=WMS&version=1.3.0&request=GetCapabilities`, { cache: 'no-cache', signal: AbortSignal.timeout(6000) }), t = Date.parse((await r.text()).match(/name="time" default="([^"]+)"/)?.[1]); if (!(t > 0)) throw 0; return t; };
  try { const [mask, a, b] = await Promise.all(['msg_fes/clm', 'mtg_fd/rgb_cloudtype', 'mtg_fd/ir105_hrfi'].map(last)); return { mask, last: Math.min(a, b, mask + 9e5) }; }
  catch { const t = Date.now() - 30 * 6e4; return { mask: Math.floor(t / Q) * Q, last: t }; }
}
const cloudTime = f => Math.floor(Math.min(f.time, sat.last) / 6e5) * 6e5;
function needCloud(f) {
  const t = cloudTime(f); if (clouds.has(t)) return;
  const l = new Cloud({ time: t, pane: 'nuvole', tileSize: 512, minNativeZoom: 3, maxNativeZoom: 7, opacity: 0, updateWhenZooming: false }); l.stato = 'carico'; clouds.set(t, l);
  l.on('load', () => { if (l.stato === 'carico') l.stato = 'ok'; show(cur); }).on('tileerror', () => { l.stato = 'err'; }).on('loading', () => { l.stato = 'carico'; }); l.addTo(map);
}
// Riquadri di pioggia: dentro la zona italiana la Protezione Civile, fuori RainViewer senza il velo semitrasparente (echi deboli che di solito non arrivano a terra).
const bitmap = async u => { const r = await fetch(u); if (!r.ok) throw new Error('radar'); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }); };
const canvas = () => { const k = Object.assign(document.createElement('canvas'), { width: 512, height: 512 }); return [k, k.getContext('2d', { willReadFrequently: true })]; };
const Rain = L.GridLayer.extend({ createTile(c, done) {
  const [k, g] = canvas(), { f } = this.options, z = c.z - 1, n = 2 ** z, x = ((c.x % n) + n) % n;
  (async () => {
    let q = null;
    if (f.dpc) {
      const list = z >= 7 ? [[dpcTile(f.dpc, z, x, c.y), 0, 0, 512]] : [0, 1, 2, 3].map(i => [dpcTile(f.dpc, z + 1, 2 * x + i % 2, 2 * c.y + (i >> 1)), i % 2 * 256, (i >> 1) * 256, 256]), [, h] = canvas(); h.imageSmoothingQuality = 'high';
      const ok = await Promise.all(list.map(async ([u, a, b, s]) => { if (!u) return false; try { h.drawImage(await bitmap(u), a, b, s, s); return true; } catch { return false; } }));
      if (ok.some(Boolean)) q = h.getImageData(0, 0, 512, 512).data;
    }
    let all = !!q; for (let i = 3; all && i < q.length; i += 4) if (q[i] < 128) all = false;
    if (!all && f.rv) { try { g.drawImage(await bitmap(`${f.rv.host}${f.rv.path}/512/${z}/${x}/${c.y}/2/1_1.png`), 0, 0); } catch (e) { if (!q) throw e; } }
    const d = g.getImageData(0, 0, 512, 512), o = d.data;
    for (let i = 0; i < o.length; i += 4) {
      if (q && q[i + 3] >= 128) { const v = q[i] * 4; o[i] = dpcColors[v]; o[i + 1] = dpcColors[v + 1]; o[i + 2] = dpcColors[v + 2]; o[i + 3] = dpcColors[v + 3]; }
      else if (o[i + 3] < 250) o[i + 3] = 0;
    }
    g.putImageData(d, 0, 0);
  })().then(() => done(null, k), e => done(e, k));
  return k;
} });
function show(i) {
  if (!frames.length) return; cur = i; const f = frames[i], ct = sat && cloudTime(f);
  if (!f.layer) f.layer = new Rain({ f, pane: 'pioggia', tileSize: 512, minNativeZoom: 3, maxNativeZoom: 8, opacity: 0, updateWhenZooming: false }).addTo(map);
  frames.forEach((x, j) => x.layer?.setOpacity(j === i && rain ? 0.8 : 0));
  if (cloud && sat) needCloud(f);
  for (const [t, l] of clouds) l.setOpacity(cloud && t === ct ? 1 : 0);
  $('r-range').value = i; $('r-time').textContent = HR(f.time);
  const ago = Math.max(0, Math.round((Date.now() - f.time) / 6e4)), c = clouds.get(ct);
  $('r-note').textContent = `${ago === 1 ? '1 minuto' : `${ago} minuti`} fa${cloud ? !seen(map.getCenter().lat, map.getCenter().lng) ? '. Nuvole non disponibili in questa zona' : c?.stato === 'err' ? '. Nuvole non disponibili' : c?.stato === 'ok' ? `. Nuvole delle ${HR(ct)}` : '. Carico le nuvole…' : ''}`;
}
function stop() { clearInterval(timer); timer = null; $('play').innerHTML = PLAY; $('play').setAttribute('aria-label', 'Avvia animazione'); }
function play() {
  if (timer) return stop(); if (!frames.length) return;
  frames.forEach((f, i) => { const k = cur; show(i); cur = k; }); // prepara tutte le immagini
  $('play').innerHTML = PAUSE; $('play').setAttribute('aria-label', 'Ferma animazione'); show(0); let hold = 0;
  timer = setInterval(() => { if (cur === frames.length - 1 && hold++ < 2) return; hold = 0; show((cur + 1) % frames.length); }, 500);
}
// RainViewer scrive sull'immagine l'ora di pubblicazione: confrontata con la Protezione Civile, la pioggia mostrata è di circa 10 minuti prima.
const RV_LAG = 10 * 6e4;
export async function showRadar(p) {
  place = p; if (busy) return; busy = true;
  try {
    if (!map) { $('play').innerHTML = PLAY; await create(p); } map.invalidateSize(); compass(true); drawMe();
    const it = nearItaly(p), end = frames.at(-1)?.time ?? 0, now = Date.now();
    if (frames.length && it === italy && (timer || now - checkedAt < 5e4 || now - end < (dpc ? 12 : 21) * 6e4)) return; // si chiede solo quando può esserci un'immagine nuova
    const [a, b] = await Promise.all([it ? dpcLast().catch(() => 0) : 0, fetch('https://api.rainviewer.com/public/weather-maps.json', { cache: 'no-cache', signal: AbortSignal.timeout(15000) }).then(r => (r.ok ? r.json() : null)).catch(() => null)]);
    const list = (b?.radar?.past ?? []).map(f => ({ time: f.time * 1000 - RV_LAG, path: f.path, host: b.host })), use = a && a > (list.at(-1)?.time ?? 0) - 15 * 6e4 ? a : 0; if (!use && !list.length) throw new Error('radar');
    checkedAt = Date.now(); const last = use || list.at(-1).time; if (it === italy && last === end && !!use === !!dpc) return;
    stop(); frames.forEach(f => f.layer?.remove()); italy = it; dpc = use; rv = list;
    const near = t => rv.reduce((m, f) => (Math.abs(f.time - t) <= 10 * 6e4 && (!m || Math.abs(f.time - t) < Math.abs(m.time - t)) ? f : m), null);
    frames = use ? Array.from({ length: 13 }, (_, i) => { const t = use - (12 - i) * 6e5; return { time: t, dpc: t, rv: near(t) }; }) : rv.map(f => ({ time: f.time, rv: f }));
    $('r-range').max = frames.length - 1; show(frames.length - 1);
    satTimes().then(s => { sat = s; const keep = new Set(frames.map(cloudTime)); clouds.forEach((l, t) => { if (!keep.has(t) || l.stato === 'err') { l.remove(); clouds.delete(t); } }); show(cur); });
  } catch { if (!frames.length) $('r-note').textContent = 'Radar non raggiungibile. Riapri questa scheda per riprovare.'; } finally { busy = false; if (frames.length) arrival(); else { $('a-title').textContent = 'Stima non disponibile'; $('a-text').textContent = ''; } }
}
export const hideRadar = () => { timer && stop(); compass(false); };
export const moveRadar = p => { place = p; if (!me) return; me.setLatLng([p.lat, p.lon]); drawMe(); drawNames(); if (!map.getBounds().contains([p.lat, p.lon])) map.setView([p.lat, p.lon], Math.max(8.5, Math.min(map.getZoom(), 10)), { animate: false }); nearItaly(p) === italy ? arrival() : showRadar(p); };
$('play').onclick = play; $('r-range').oninput = e => { timer && stop(); show(+e.target.value); };
$('b-rain').onclick = e => { rain = !rain; e.currentTarget.setAttribute('aria-pressed', rain); show(cur); }; $('b-cloud').onclick = e => { cloud = !cloud; e.currentTarget.setAttribute('aria-pressed', cloud); show(cur); };
