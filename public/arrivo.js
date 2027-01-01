import { dpcTile, dpcLevel } from './dpc.js';
// Quando arriva la pioggia: si misura lo spostamento delle macchie nelle ultime immagini radar e lo si prolunga in avanti.
// È un'estrapolazione: non vede la pioggia che nasce o si spegne sul posto, quindi non va oltre un'ora.
const Z = 6, TILE = 512, CELL = 2, KM = 150, WORLD = 2 ** Z * TILE, MAX_KMH = 110;
export const HORIZON = 60;

// Colore RainViewer "Universal Blue" -> 0 niente, 0.4 goccioline deboli, da 1 in su pioggia, 3 forte
export function level(r, g, b, a) {
  if (a < 100) return 0; if (a < 250) return 0.4;
  return r > 200 || (r > 120 && g < 100) ? 3 : 1 + Math.min(1, Math.max(0, (221 - g) / 150));
}

// Spostamento medio in celle al minuto. frames: [{ time (ms), grid }] dal più vecchio al più recente.
export function motion(frames, N, cellKm) {
  const last = frames.at(-1), W = N + 1, sq = new Float64Array(W * W);
  for (let y = 0; y < N; y++) for (let x = 0, row = 0; x < N; x++) { row += last.grid[y * N + x] ** 2; sq[(y + 1) * W + x + 1] = sq[y * W + x + 1] + row; }
  const box = (x0, y0, x1, y1) => sq[y1 * W + x1] - sq[y0 * W + x1] - sq[y1 * W + x0] + sq[y0 * W + x0];
  const src = frames.slice(0, -1).map(f => {
    const c = []; let e = 0; f.grid.forEach((v, i) => { if (v) { c.push(i); e += v * v; } });
    const step = Math.ceil(c.length / 5000); return { dt: (last.time - f.time) / 6e4, e, step, c: step > 1 ? c.filter((_, i) => i % step === 0) : c, g: f.grid };
  }).filter(s => s.dt > 0 && s.c.length >= 12);
  if (!src.length) return null;
  const score = (vx, vy) => {
    let sum = 0;
    for (const s of src) {
      const dx = Math.round(vx * s.dt), dy = Math.round(vy * s.dt); let ab = 0, aa = 0;
      for (const i of s.c) { const x = i % N + dx, y = (i / N | 0) + dy; if (x < 0 || y < 0 || x >= N || y >= N) continue; const a = s.g[i]; aa += a * a; ab += a * last.grid[y * N + x]; }
      const bb = box(Math.max(0, dx), Math.max(0, dy), Math.min(N, N + dx), Math.min(N, N + dy));
      if (aa * s.step > s.e * 0.4 && bb > 0) sum += ab * s.step / Math.sqrt(aa * s.step * bb);
    }
    return sum / src.length;
  };
  const max = MAX_KMH / 60 / cellKm; let best = { vx: 0, vy: 0, q: score(0, 0) };
  const scan = (cx, cy, r, st) => { for (let y = cy - r; y <= cy + r + 1e-9; y += st) for (let x = cx - r; x <= cx + r + 1e-9; x += st) { if (Math.hypot(x, y) > max) continue; const q = score(x, y); if (q > best.q + 1e-6) best = { vx: x, vy: y, q }; } };
  scan(0, 0, max, 0.1); scan(best.vx, best.vy, 0.08, 0.02);
  return best;
}

const DIR = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ovest', 'ovest', 'nord-ovest'];
// Cosa succede al centro della griglia. Tempi in minuti da adesso.
// mask: 1 dove il radar vede; fuori da lì non si dice niente.
export function forecast(frames, N, cellKm, now = Date.now(), mask = null) {
  const last = frames.at(-1), R = (N - 1) / 2, age = Math.max(0, (now - last.time) / 6e4), m = motion(frames, N, cellKm), sure = !!m && m.q >= 0.45;
  const at = t => { // quota di pioggia nel cerchio da cui arriverà l'aria fra t minuti; il cerchio cresce con l'incertezza
    const px = R - (sure ? m.vx * t : 0), py = R - (sure ? m.vy * t : 0), r = 1.2 + 0.07 * Math.hypot(px - R, py - R), k = Math.ceil(r); let n = 0, wet = 0, sum = 0;
    for (let y = Math.round(py) - k; y <= Math.round(py) + k; y++) for (let x = Math.round(px) - k; x <= Math.round(px) + k; x++) {
      if (Math.hypot(x - px, y - py) > r) continue; if (x < 0 || y < 0 || x >= N || y >= N || (mask && !mask[y * N + x])) return null;
      const v = last.grid[y * N + x]; n++; if (v >= 1) { wet++; sum += v; }
    }
    return { f: wet / n, strong: wet > 0 && sum / wet >= 2.2 };
  };
  const wet = s => !!s && s.f >= 0.5, steps = [];
  for (let t = 0; t <= HORIZON; t += 5) { const s = at(age + t); if (!s) break; steps.push({ t, ...s, wet: wet(s) }); }
  let near = null;
  last.grid.forEach((v, i) => { if (v < 1) return; const x = i % N - R, y = (i / N | 0) - R, d = Math.hypot(x, y); if ((!near || d < near.d) && [1, -1, N, -N].filter(o => last.grid[i + o] >= 1).length >= 2) near = { d, x, y }; });
  if (near) near = { km: near.d * cellKm, dir: DIR[Math.round(Math.atan2(near.x, -near.y) / Math.PI * 4 + 8) % 8] };
  const out = { sure, near, age, kmh: m ? Math.hypot(m.vx, m.vy) * cellKm * 60 : 0, q: m?.q ?? 0, until: steps.at(-1)?.t ?? 0, now: wet(at(0)) || !!steps[0]?.wet, start: null, end: null, strong: false };
  if (out.now) { out.strong = !!at(0)?.strong; if (sure) { const i = steps.findIndex((s, j) => !s.wet && !steps[j + 1]?.wet); if (i >= 0) out.end = steps[i].t; } }
  else if (sure) { const i = steps.findIndex((s, j) => s.wet && (j === steps.length - 1 || steps[j + 1].wet)); if (i >= 0) { out.start = steps[i].t; out.strong = steps.slice(i, i + 4).some(s => s.wet && s.strong); } }
  return out;
}

const about = t => (t < 60 ? `${t} minuti` : 'un’ora');
export function words(f, clock) {
  const noun = f.strong ? 'Pioggia forte' : 'Pioggia', km = f.near ? Math.max(5, Math.round(f.near.km / 5) * 5) : 0;
  if (f.now) return { title: f.strong ? 'Piove forte adesso' : 'Piove adesso', text: !f.sure ? 'Dal radar non si capisce quando smette.' : f.end === null ? `Continua almeno per ${about(f.until)}.` : f.end <= 5 ? 'Sta per smettere.' : `Dovrebbe smettere tra circa ${about(f.end)}, verso le ${clock(f.end)}.` };
  if (f.start !== null) return f.start <= 5 ? { title: `${noun} a momenti`, text: 'Sta per arrivare.' } : { title: `${noun} tra circa ${about(f.start)}`, text: `Dovrebbe arrivare verso le ${clock(f.start)}.` };
  if (!f.near) return { title: 'Nessuna pioggia in arrivo', text: `Il radar non ne vede nel raggio di ${KM} km.` };
  const where = `La più vicina è a circa ${km} km, verso ${f.near.dir}`;
  if (!f.sure) return km <= 60 ? { title: 'Pioggia nei dintorni', text: `${where}. Dal radar non si capisce se arriverà.` } : { title: 'Nessuna pioggia vicina', text: `${where}.` };
  if (km <= 30) return { title: 'Pioggia nei dintorni', text: `${where}. Non sembra diretta qui, ma può cambiare.` };
  if (f.until < 15) return { title: 'Nessuna pioggia vicina', text: `${where}.` };
  return { title: 'Nessuna pioggia in arrivo', text: `Almeno per ${about(f.until)}. ${where}.` };
}

const px = (lat, lon) => { const s = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360 * WORLD, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD]; };
async function pixels(url, x0, y0, size, tile = TILE) {
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size }), g = c.getContext('2d', { willReadFrequently: true }), jobs = [];
  for (let ty = Math.floor(y0 / tile); ty * tile < y0 + size; ty++) for (let tx = Math.floor(x0 / tile); tx * tile < x0 + size; tx++) jobs.push((async () => {
    const u = url(tx, ty); if (!u) return; const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('radar');
    g.drawImage(await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), tx * tile - x0, ty * tile - y0);
  })());
  await Promise.all(jobs); return g.getImageData(0, 0, size, size).data;
}
const area = (lat, lon) => { const cellKm = CELL * 40075 * Math.cos(lat * Math.PI / 180) / WORLD, R = Math.round(KM / cellKm), N = 2 * R + 1, size = N * CELL, [cx, cy] = px(lat, lon); return { cellKm, R, N, size, x0: Math.round(cx - size / 2), y0: Math.round(cy - size / 2) }; };
function toGrid(d, N, size, val) {
  const grid = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0, w = 0; for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) { const o = ((y * CELL + j) * size + x * CELL + i) * 4, v = val(d, o); s += v; w += v >= 1; } grid[y * N + x] = w * 2 >= CELL * CELL ? Math.max(1, s / (CELL * CELL)) : Math.min(0.9, s / (CELL * CELL)); }
  return grid;
}
// RainViewer. list: fotogrammi { time, host, path } dal più vecchio al più recente
export async function readGrids(list, lat, lon) {
  const { cellKm, N, size, x0, y0 } = area(lat, lon);
  return { N, cellKm, frames: await Promise.all(list.map(async f => ({ time: f.time, grid: toGrid(await pixels((x, y) => `${f.host}${f.path}/${TILE}/${Z}/${x}/${y}/2/0_0.png`, x0, y0, size), N, size, (d, o) => level(d[o], d[o + 1], d[o + 2], d[o + 3])) }))) };
}
// Protezione Civile. I suoi riquadri da 256 a zoom 7 hanno gli stessi punti di quelli da 512 a zoom 6. null se il posto non è ben dentro la zona vista.
export async function readDpc(times, lat, lon) {
  const { cellKm, R, N, size, x0, y0 } = area(lat, lon), mask = new Uint8Array(N * N).fill(1);
  const frames = (await Promise.all(times.map(async time => {
    try {
      const d = await pixels((x, y) => dpcTile(time, 7, x, y), x0, y0, size, 256);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!d[((y * CELL) * size + x * CELL) * 4 + 3]) mask[y * N + x] = 0;
      return { time, grid: toGrid(d, N, size, (q, o) => (q[o + 3] ? dpcLevel(q[o]) : 0)) };
    } catch { return null; } // un'immagine mancante non ferma la stima
  }))).filter(Boolean);
  if (frames.length < 3 || frames.at(-1).time !== times.at(-1)) throw new Error('dpc');
  const k = Math.round(80 / cellKm); let n = 0, ok = 0;
  for (let y = R - k; y <= R + k; y++) for (let x = R - k; x <= R + k; x++) if (Math.hypot(x - R, y - R) <= k) { n++; ok += mask[y * N + x]; }
  return mask[R * N + R] && ok / n > 0.85 ? { N, cellKm, frames, mask } : null;
}
export async function covered(host, lat, lon) {
  const [x, y] = px(lat, lon), d = await pixels((a, b) => `${host}/v2/coverage/0/${TILE}/${Z}/${a}/${b}/0/0_0.png`, Math.floor(x), Math.floor(y), 1); return d[3] < 128;
}
