// Il paese in cui ci si trova: il centro abitato più vicino negli elenchi della mappa. La posizione non esce dal telefono.
const size = r => (r <= 6 ? 4 : r <= 7 ? 3 : r <= 8.5 ? 1 : r <= 9 ? 0.6 : 0); // le città occupano più spazio: km attorno al centro
export function nearestTown(towns, lat, lon) {
  let best = null, score = 1 / 0; const cos = Math.cos(lat * Math.PI / 180);
  for (const t of towns) {
    const km = Math.hypot((t[1] - lat) * 111.2, ((t[2] - lon + 540) % 360 - 180) * 111.2 * cos), s = km - size(t[3]);
    if (s < score) { score = s; best = { name: t[0], km }; }
  }
  return !best || score > 30 ? '' : score > 5 ? `vicino a ${best.name}` : best.name;
}
const files = {};
const read = u => files[u] ??= fetch(u).then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => { delete files[u]; return []; });
export async function townAt(lat, lon) {
  const l = await Promise.all(['data/paesi.json', 'data/mondo/citta.json', `data/mondo/${Math.floor(lon / 10)}_${Math.floor(lat / 10)}.json`].map(read));
  return nearestTown(l.flat(), lat, lon);
}
