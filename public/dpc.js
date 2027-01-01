// Radar nazionale del Dipartimento della Protezione Civile (Radar-DPC, CC BY-SA 4.0): pioggia al suolo in mm/h, 1 km, ogni 5 minuti.
// I riquadri sono immagini grigie: 0-255 = 0-100 mm/h, trasparente = fuori dalla zona vista dai radar.
const TILES = 'https://s3-prod-dpc-radar-webp-cache.s3.eu-south-1.amazonaws.com/SRI/', API = 'https://radar-api.protezionecivile.it/findLastProductByType?type=SRI';
const ROWS = { 7: { 44: [66, 69], 45: [66, 69], 46: [66, 69], 47: [66, 70], 48: [66, 70], 49: [67, 70], 50: [68, 70] }, 6: { 22: [33, 34], 23: [33, 35], 24: [33, 35], 25: [34, 35] }, 5: { 11: [16, 17], 12: [16, 17] }, 4: { 5: [8, 8], 6: [8, 8] }, 3: { 2: [4, 4], 3: [4, 4] } };
export const nearItaly = p => p.lat > 35 && p.lat < 48.5 && p.lon > 5.6 && p.lon < 19.7;
export function dpcTile(time, z, x, y) { // null dove il servizio non ha riquadri
  const r = ROWS[z]?.[y]; if (!r || x < r[0] || x > r[1]) return null;
  const d = new Date(time).toISOString(); return `${TILES}${d.slice(0, 10).replaceAll('-', '/')}/${d.slice(11, 13)}${d.slice(14, 16)}/${z}/${x}/${y}/sri.webp`;
}
export async function dpcLast() {
  const r = await fetch(API, { cache: 'no-store', signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('dpc');
  const t = (await r.json()).lastProducts?.[0]?.time; if (!(t > 0)) throw new Error('dpc'); return t;
}
// Intensità per il calcolo dell'arrivo: 0 asciutto, 1 pioggia debole, 2,2 circa 6 mm/h, 3 rovescio
export const dpcLevel = v => (v < 1 ? 0 : Math.min(3, 1 + 1.2 * Math.max(0, Math.log(v / 2.55 / 0.4)) / Math.log(15)));
// Stessi colori della legenda. Soglie in mm/h.
const STOPS = [[0.3, 136, 221, 238], [0.7, 0, 153, 204], [2.7, 0, 85, 136], [5.6, 255, 238, 0], [14, 255, 128, 0], [45, 224, 0, 0]];
export const dpcColors = (() => {
  const t = new Uint8ClampedArray(256 * 4);
  for (let v = 1; v < 256; v++) {
    const m = v / 2.55; let i = STOPS.findIndex(s => s[0] >= m); if (i < 0) i = STOPS.length - 1; const a = STOPS[Math.max(0, i - 1)], b = STOPS[i], f = a === b ? 0 : Math.min(1, Math.log(m / a[0]) / Math.log(b[0] / a[0]));
    for (let k = 0; k < 3; k++) t[v * 4 + k] = a[k + 1] + (b[k + 1] - a[k + 1]) * f; t[v * 4 + 3] = 255;
  }
  return t;
})();
