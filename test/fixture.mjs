import { MODELS } from '../public/forecast.js';
// Risposta finta nel formato di Open-Meteo, con la copertura reale dei modelli (ore dall'inizio di oggi).
const COVER = { italia_meteo_arpae_icon_2i: 72, icon_d2: 60, ecmwf_ifs: 168, icon_eu: 120, icon_global: 168, gfs_seamless: 168 };
export function fixture(start = '2026-12-31') {
  const t0 = Date.parse(start + 'T00:00Z'), hourly = { time: Array.from({ length: 168 }, (_, i) => new Date(t0 + i * 36e5).toISOString().slice(0, 16)) };
  MODELS.forEach((m, k) => {
    const c = i => i < COVER[m.id], col = f => hourly.time.map((_, i) => (c(i) ? f(i) : null));
    const wet = i => ((i + k * 2) % 41) < 9, mm = i => (wet(i) ? +(0.4 + 1.6 * Math.abs(Math.sin(i * 0.7 + k))).toFixed(1) : 0);
    const put = (v, f) => { hourly[`${v}_${m.id}`] = col(f); };
    put('temperature_2m', i => +(5 + 4 * Math.cos((i % 24 - 14) / 24 * 2 * Math.PI) - i / 40 + [0, 0.8, -0.7, 0.5, 0.9, 1.6][k]).toFixed(1));
    put('precipitation', mm); put('snowfall', i => (i > 100 ? +(mm(i) * 0.7).toFixed(2) : 0)); put('weather_code', i => (wet(i) ? 61 : i % 24 < 6 ? 0 : 3));
    put('cloud_cover', i => (wet(i) ? 100 : Math.round(50 + 50 * Math.sin(i / 9 + k * 0.3)))); put('relative_humidity_2m', () => 80); put('wind_speed_10m', i => 5 + i % 7);
  });
  return { latitude: 46.06, longitude: 13.23, elevation: 113, utc_offset_seconds: 3600, hourly };
}
