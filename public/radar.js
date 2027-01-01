// Radar RainViewer (pioggia) e satellite EUMETSAT (nuvole) sulla stessa linea del tempo.
import { readGrids, covered, forecast, words } from './arrivo.js';
const $ = id => document.getElementById(id), L = window.L, PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8Z"/></svg>', PAUSE = '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6ZM14 4h4v16h-4Z"/></svg>';
const BOX = L.latLngBounds([44.4, 10.2], [47.6, 16.4]), HR = t => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
let map, me, frames = [], cur = 0, timer = null, rain = true, cloud = true, loadedAt = 0, busy = false; const clouds = new Map();

// Arrivo della pioggia nella località scelta
let place, grids = null, asked = '';
async function arrival() {
  const p = place, list = frames.slice(-4); if (!p || !list.length) return;
  const id = [p.lat, p.lon, list.at(-1).path].join(), say = (a, b) => { $('a-title').textContent = a; $('a-text').textContent = b; }; $('a-place').textContent = p.name;
  const late = (Date.now() - list.at(-1).time) / 6e4; if (late > 30) return say('Radar in ritardo', `L’ultima immagine è delle ${HR(list.at(-1).time)}: troppo vecchia per dire quando piove.`);
  if (grids?.id !== id) {
    if (asked === id) return; asked = id; grids = null; say('Guardo il radar…', '');
    try { const [ok, g] = await Promise.all([covered(list[0].host, p.lat, p.lon).catch(() => true), readGrids(list, p.lat, p.lon)]); if (asked !== id) return; grids = { id, ok, ...g }; }
    catch { if (asked === id) { asked = ''; say('Stima non disponibile', 'Non riesco a leggere il radar. Riprovo tra poco.'); } return; }
  }
  if (!grids.ok) return say('Radar non disponibile qui', 'Questa località è fuori dalla zona coperta.');
  const w = words(forecast(grids.frames, grids.N, grids.cellKm), t => HR(Math.round((Date.now() + t * 6e4) / 3e5) * 3e5)); say(w.title, w.text);
}

// Nomi dei paesi: più si ingrandisce più ne compaiono, senza sovrapporsi. Righe: [nome, lat, lon, zoom minimo], in ordine di importanza.
let towns = [], names = null;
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
  map = L.map('map', { zoomControl: false, attributionControl: false, minZoom: 7.25, maxZoom: 12, maxBounds: BOX, maxBoundsViscosity: 1, zoomSnap: 0.25 }).setView([46.08, 13.1], 8);
  map.createPane('terra').style.zIndex = 200; map.createPane('nuvole').style.zIndex = 300; map.createPane('pioggia').style.zIndex = 350; map.createPane('linee').style.zIndex = 420; map.createPane('nomi').style.zIndex = 430; map.createPane('io').style.zIndex = 440; for (const k of ['nomi', 'io']) map.getPane(k).style.pointerEvents = 'none'; map.getPane('linee').style.pointerEvents = 'none';
  map.fitBounds([[45.55, 12.3], [46.68, 13.95]]);
  me = L.marker([p.lat, p.lon], { pane: 'io', interactive: false, keyboard: false, icon: L.divIcon({ className: 'me', iconSize: [44, 44], html: '<svg viewBox="-22 -22 44 44"><path class="freccia" d="M0-19 13 14 0 7-13 14Z"/><circle r="8"/></svg>' }) }).addTo(map);
  const go = L.control({ position: 'bottomright' }); go.onAdd = () => { const b = L.DomUtil.create('button', 'dove'); b.type = 'button'; b.setAttribute('aria-label', 'Centra sulla mia posizione'); b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>'; L.DomEvent.disableClickPropagation(b); b.onclick = locate; return b; }; go.addTo(map);
  map.on('moveend zoomend', drawNames); fetch('data/paesi.json').then(r => r.json()).then(a => { towns = a; drawNames(); }).catch(() => {});
  L.imageOverlay('data/satellite.webp', BOX, { pane: 'terra', interactive: false }).addTo(map);
  const near = () => { if (map.getZoom() < 9) return; map.off('zoomend', near); L.imageOverlay('data/satellite-fvg.webp', [[45.53, 12.25], [46.7, 13.98]], { pane: 'terra', interactive: false }).addTo(map); }; map.on('zoomend', near);
  const g = await (await fetch('data/confini.json')).json();
  L.geoJSON(g, { pane: 'linee', interactive: false, style: f => ({ fill: false, color: '#fff', opacity: f.properties.n === 'FVG' ? 0.95 : 0.4, weight: f.properties.n === 'FVG' ? 2 : 0.8 }) }).addTo(map);
}
// L'infrarosso è in scala di grigi (chiaro = nube alta e fredda): il grigio diventa trasparenza.
async function cloudImage(t) {
  const a = L.CRS.EPSG3857.project(BOX.getSouthWest()), b = L.CRS.EPSG3857.project(BOX.getNorthEast()), w = 640, h = Math.round(w * (b.y - a.y) / (b.x - a.x));
  const r = await fetch('https://view.eumetsat.int/geoserver/wms?' + new URLSearchParams({ service: 'WMS', version: '1.3.0', request: 'GetMap', layers: 'mtg_fd:ir105_hrfi', styles: '', crs: 'EPSG:3857', bbox: [a.x, a.y, b.x, b.y].join(), width: w, height: h, format: 'image/png', time: new Date(t).toISOString() }), { signal: AbortSignal.timeout(20000) });
  if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw new Error('satellite');
  const bmp = await createImageBitmap(await r.blob()), c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, w, h), q = d.data;
  for (let i = 0; i < q.length; i += 4) { const v = Math.min(1, Math.max(0, (q[i] - 85) / 130)); q[i] = 240; q[i + 1] = 245; q[i + 2] = 250; q[i + 3] = v * 215; }
  x.putImageData(d, 0, 0); return c.toDataURL();
}
const cloudTime = f => Math.floor(Math.min(f.time, loadedAt - 30 * 6e4) / 6e5) * 6e5;
function needCloud(f) {
  const t = cloudTime(f); if (clouds.has(t)) return; clouds.set(t, null);
  cloudImage(t).then(u => { if (!map) return; clouds.set(t, L.imageOverlay(u, BOX, { pane: 'nuvole', opacity: 0, interactive: false }).addTo(map)); show(cur); }).catch(() => { clouds.set(t, 'err'); show(cur); });
}
// Tessere radar senza il velo semitrasparente (echi deboli che di solito non arrivano a terra)
const Rain = L.GridLayer.extend({ createTile(c, done) {
  const k = Object.assign(document.createElement('canvas'), { width: 512, height: 512 }), g = k.getContext('2d', { willReadFrequently: true }), z = c.z - 1, n = 2 ** z;
  (async () => {
    const r = await fetch(`${this.options.base}/512/${z}/${((c.x % n) + n) % n}/${c.y}/2/1_1.png`); if (!r.ok) throw new Error('radar');
    g.drawImage(await createImageBitmap(await r.blob()), 0, 0); const d = g.getImageData(0, 0, 512, 512), q = d.data;
    for (let i = 3; i < q.length; i += 4) if (q[i] < 250) q[i] = 0;
    g.putImageData(d, 0, 0);
  })().then(() => done(null, k), e => done(e, k));
  return k;
} });
function show(i) {
  if (!frames.length) return; cur = i; const f = frames[i], ct = cloudTime(f);
  if (!f.layer) f.layer = new Rain({ base: f.host + f.path, pane: 'pioggia', tileSize: 512, minNativeZoom: 6, maxNativeZoom: 8, opacity: 0, updateWhenZooming: false }).addTo(map);
  frames.forEach((x, j) => x.layer?.setOpacity(j === i && rain ? 0.8 : 0));
  if (cloud) needCloud(f);
  for (const [t, l] of clouds) if (l && l !== 'err') l.setOpacity(cloud && t === ct ? 1 : 0);
  $('r-range').value = i; $('r-time').textContent = HR(f.time);
  const ago = Math.max(0, Math.round((Date.now() - f.time) / 6e4)), c = clouds.get(ct);
  $('r-note').textContent = `${ago === 1 ? '1 minuto' : `${ago} minuti`} fa${cloud ? c === 'err' ? '. Nuvole non disponibili' : c ? `. Nuvole delle ${HR(ct)}` : '. Carico le nuvole…' : ''}`;
}
function stop() { clearInterval(timer); timer = null; $('play').innerHTML = PLAY; $('play').setAttribute('aria-label', 'Avvia animazione'); }
function play() {
  if (timer) return stop(); if (!frames.length) return;
  frames.forEach((f, i) => { const k = cur; show(i); cur = k; }); // prepara tutte le immagini
  $('play').innerHTML = PAUSE; $('play').setAttribute('aria-label', 'Ferma animazione'); show(0); let hold = 0;
  timer = setInterval(() => { if (cur === frames.length - 1 && hold++ < 2) return; hold = 0; show((cur + 1) % frames.length); }, 500);
}
export async function showRadar(p) {
  place = p; if (busy) return; busy = true;
  try {
    if (!map) { $('play').innerHTML = PLAY; await create(p); } map.invalidateSize(); compass(true); drawMe();
    if ((timer || Date.now() - loadedAt < 5 * 6e4) && frames.length) return;
    const r = await fetch('https://api.rainviewer.com/public/weather-maps.json', { cache: 'no-cache', signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('radar');
    const j = await r.json(); if (!j.radar.past.length) throw new Error('vuoto');
    stop(); frames.forEach(f => f.layer?.remove()); clouds.forEach(l => l && l !== 'err' && l.remove()); clouds.clear();
    loadedAt = Date.now(); frames = j.radar.past.map(f => ({ time: f.time * 1000, path: f.path, host: j.host })); $('r-range').max = frames.length - 1; show(frames.length - 1);
  } catch { if (!frames.length) $('r-note').textContent = 'Radar non raggiungibile. Riapri questa scheda per riprovare.'; } finally { busy = false; if (frames.length) arrival(); else { $('a-title').textContent = 'Stima non disponibile'; $('a-text').textContent = ''; } }
}
export const hideRadar = () => { timer && stop(); compass(false); };
export const moveRadar = p => { place = p; if (!me) return; me.setLatLng([p.lat, p.lon]); drawMe(); drawNames(); if (!map.getBounds().contains([p.lat, p.lon])) map.panTo([p.lat, p.lon]); arrival(); };
$('play').onclick = play; $('r-range').oninput = e => { timer && stop(); show(+e.target.value); };
$('b-rain').onclick = e => { rain = !rain; e.currentTarget.setAttribute('aria-pressed', rain); show(cur); }; $('b-cloud').onclick = e => { cloud = !cloud; e.currentTarget.setAttribute('aria-pressed', cloud); show(cur); };
