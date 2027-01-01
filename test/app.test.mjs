import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, buildDays, combine, kindOf, isNight, nearestStation, agreement, phrase, gradi, amount, dayWords } from '../public/forecast.js';
import { parseBulletin, parseStation } from '../public/osmer.js';
import { fixture } from './fixture.mjs';
const now = Date.parse('2026-12-31T13:20Z'), days = buildDays(parse(fixture()), now), names = d => d.models.map(m => m.name).join();
test('oggi parte dall’ora locale corrente', () => { assert.equal(days[0].hours[0].time, '2026-12-31T14:00'); assert.equal(days.length, 7); });
test('sempre tre modelli, scelti in base alla copertura', () => {
  assert.equal(names(days[0]), 'ICON-2I,ICON-D2,ECMWF'); assert.equal(names(days[2]), 'ICON-2I,ECMWF,ICON-EU');
  assert.equal(names(days[3]), 'ECMWF,ICON-EU,GFS'); assert.equal(names(days[6]), 'ECMWF,ICON,GFS');
});
test('stima: media e maggioranza', () => {
  const c = (temp, mm, kind) => ({ temp, mm, kind, hum: null, wind: 5 });
  const a = combine([c(8, 1.2, 'r'), c(9, 0.6, 'r'), c(7, 0, 'c')]); assert.equal(a.temp, 8); assert.equal(a.kind, 'r'); assert.equal(a.wet, 2); assert.ok(Math.abs(a.mm - 0.6) < 1e-9); assert.equal(a.hum, null);
  assert.equal(combine([c(8, 1.2, 'r'), c(9, 0, 's'), c(7, 0, 's')]).kind, 's'); assert.equal(combine([c(0, 1, 'n'), c(0, 1, 'n'), c(1, 1, 'r')]).kind, 'n');
});
test('tipo di tempo', () => { assert.equal(kindOf(71, 1, 0.7, 100), 'n'); assert.equal(kindOf(95, 3, 0, 100), 't'); assert.equal(kindOf(null, 0, 0, 10), 's'); assert.equal(kindOf(45, 0, 0, 100), 'f'); assert.equal(kindOf(61, 0, 0, 90), 'c'); });
test('notte e giorno a Udine', () => { const n = (t, o = 3600) => isNight(t, 46.06, 13.23, o); assert.equal(n('2026-12-31T12:00'), false); assert.equal(n('2026-12-31T18:00'), true); assert.equal(n('2026-12-31T06:00'), true); assert.equal(n('2026-06-21T20:00', 7200), false); assert.equal(n('2026-06-21T23:00', 7200), true); });
test('stazione vicina, non in quota', () => { const l = [{ nome: 'Monte', lat: 46.06, lon: 13.23, quota: 1800 }, { nome: 'Udine', lat: 46.04, lon: 13.23, quota: 91 }]; assert.equal(nearestStation(l, 46.06, 13.23, 113).nome, 'Udine'); assert.equal(nearestStation(l, 45, 12, 0), null); });
test('accordo', () => { for (const d of days) assert.match(agreement(d.hours), /^Previsione (incerta|abbastanza affidabile|affidabile)/); });
test('bollettino OSMER', () => {
  const b = parseBulletin(`<data><previsioni><emissione>30-12-2026 13:02:00 UTC</emissione><scadenza id="1" data_validita="31-12-2026" giorno="DOMANI"><zone><zona id="1" nome="REGIONE" descrizione="R"><ATTENDIBILITA um="%">70</ATTENDIBILITA><TESTO>Gioved&amp;igrave; pioggia</TESTO></zona></zone></scadenza><TENDENZA_TESTO>Poi sole</TENDENZA_TESTO></previsioni></data>`);
  assert.deepEqual(b.giorni, [{ data: '2026-12-31', testo: 'Giovedì pioggia', attendibilita: 70 }]); assert.equal(b.emesso, '2026-12-30T13:02Z');
});
test('stazione OSMER', () => { const s = parseStation('<data><meteo_data><observation_time>31/12/2026 12.00 UTC</observation_time><rr um="mm">3.2</rr><t180 um="C">9.7</t180></meteo_data></data>', { id: 'UDI' }); assert.equal(s.t, 9.7); assert.equal(s.ora, '2026-12-31T12:00Z'); assert.equal(s.hum, null); });
const seq = (start, kinds, wet = 3) => { const t0 = Date.parse(start + ':00Z'); return [{ hours: [...kinds].map((k, i) => ({ time: new Date(t0 + i * 36e5).toISOString().slice(0, 16), est: { kind: k, mm: 'rnt'.includes(k) ? 1 : 0, temp: 7, spread: 1, wet: 'rnt'.includes(k) ? wet : 0, of: 3 } })) }]; };
test('frasi', () => {
  const f = (s, k) => phrase(seq(s, k)).text;
  assert.equal(f('2026-12-31T14:00', 'rrrrcccccccc'), 'Piove fino alle 18, poi asciutto.');
  assert.equal(f('2026-12-31T14:00', 'ccccrrrccccc'), 'Asciutto, con pioggia dalle 18 alle 21.');
  assert.equal(f('2026-12-31T14:00', 'ccccccccrrrr'), 'Asciutto fino alle 22, poi pioggia.');
  assert.equal(f('2026-12-31T14:00', 'rrrrrrrrrrrr'), 'Piove almeno fino alle 2 di notte.');
  assert.equal(f('2026-12-31T20:00', 'nnnncccccccc'), 'Nevica fino a mezzanotte, poi asciutto.');
  assert.equal(f('2026-12-31T20:00', 'rrrrrccccccc'), 'Piove fino all’1 di notte, poi asciutto.');
  assert.equal(f('2026-12-31T14:00', 'rrcccrrccccc'), 'Piove fino alle 16, poi di nuovo pioggia dalle 19.');
  assert.equal(f('2026-12-31T14:00', 'rrcrrccccccc'), 'Piove fino alle 19, poi asciutto.');
  assert.equal(f('2026-12-31T14:00', 'ssssssssssss'), 'Sereno, niente pioggia.');
  assert.equal(phrase([]), null); assert.equal(gradi(-1), '-1 grado'); assert.equal(gradi(-0.2), '0 gradi');
  assert.match(phrase(seq('2026-12-31T14:00', 'rrrrcccccccc', 2)).trust, /incerta/);
});

test('arrivo della pioggia', async () => {
  const { forecast, words } = await import('../public/arrivo.js'), N = 177, km = 1.7, now = Date.UTC(2027, 0, 1, 10), clock = t => `+${t}`;
  // macchia irregolare di raggio r che passa per (x0,y0) celle dal centro all'ultima immagine, con velocità (vx,vy) celle ogni 10 min
  const film = (x0, y0, vx, vy, r = 14) => [3, 2, 1, 0].map(k => { const g = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = x - 88 - x0 + vx * k, dy = y - 88 - y0 + vy * k, d = Math.hypot(dx, dy * 1.3); if (d < r + 3 * Math.sin(dx) * Math.cos(dy / 2)) g[y * N + x] = d < r / 2 ? 2 : 1.2; } return { time: now - k * 6e5, grid: g }; });
  const f = (...a) => forecast(film(...a), N, km, now);
  const arriva = f(-35, 0, 6, 0); assert.ok(arriva.sure && !arriva.now); assert.ok(Math.abs(arriva.start - 35) <= 5, `arrivo ${arriva.start}`); assert.match(words(arriva, clock).title, /^Pioggia tra circa \d+ minuti$/);
  const via = f(35, 0, 6, 0); assert.equal(via.start, null); assert.equal(via.near.dir, 'est'); assert.match(words(via, clock).title, /Nessuna pioggia in arrivo/);
  const lato = f(-35, 30, 6, 0); assert.equal(lato.start, null); assert.match(words(f(20, 0, 6, 0), clock).text, /può cambiare/);
  const sopra = f(0, 0, 5, 0); assert.ok(sopra.now); assert.ok(Math.abs(sopra.end - 30) <= 7, `fine ${sopra.end}`); assert.match(words(sopra, clock).text, /smettere tra circa/);
  const nulla = f(0, 0, 0, 0, -9); assert.equal(nulla.near, null); assert.match(words(nulla, clock).text, /150 km/);
});

test('bussola', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../public/radar.js', import.meta.url), 'utf8');
  const heading = new Function(src.slice(src.indexOf('export function heading'), src.indexOf('function turn')).replace('export ', '') + 'return heading')();
  const h = (alpha, beta, gamma, a) => heading({ alpha, beta, gamma, absolute: true }, a), near = (x, y) => assert.ok(Math.abs((x - y + 540) % 360 - 180) < 1, `${x} invece di ${y}`);
  for (const b of [0, 30, 60, 90]) { near(h(0, b, 0), 0); near(h(270, b, 0), 90); near(h(90, b, 0), 270); }
  near(h(0, 0, 0, 90), 90); near(heading({ webkitCompassHeading: 200 }), 200); assert.equal(heading({ alpha: 10, beta: 0, gamma: 0, absolute: false }), null);
});

test('altezza del sole', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../public/radar.js', import.meta.url), 'utf8');
  const sun = new Function(src.slice(src.indexOf('export const sunHeight'), src.indexOf('// Opacità della nuvola')).replace('export const', 'return') )();
  const deg = (...a) => Math.asin(sun(...a)) * 180 / Math.PI;
  assert.ok(Math.abs(deg(Date.UTC(2027, 5, 21, 11, 10), 46, 13.2) - 67.4) < 1.5); assert.ok(Math.abs(deg(Date.UTC(2027, 0, 1, 11, 11), 46, 13.2) - 21) < 1.5); assert.ok(deg(Date.UTC(2027, 0, 1, 23), 46, 13.2) < -50);
});

test('quantità del giorno', () => {
  const a = (kind, mm, snow = 0) => amount({ kind, mm, snow });
  assert.equal(a('r', 12.4), '12 mm'); assert.equal(a('r', 0.4), '<1 mm'); assert.equal(a('c', 0.4), ''); assert.equal(a('c', 1.2), '1 mm'); assert.equal(a('s', 0), ''); assert.equal(a('n', 10, 7), '7 cm'); assert.equal(a('n', 1, 0.6), '<1 cm');
  const mk = f => buildDays({ offset: 3600, hours: Array.from({ length: 24 }, (_, i) => `2027-01-05T${String(i).padStart(2, '0')}:00`), data: Object.fromEntries(['italia_meteo_arpae_icon_2i', 'icon_d2', 'ecmwf_ifs', 'icon_eu', 'icon_global', 'gfs_seamless'].map(m => [m, Array.from({ length: 24 }, (_, i) => ({ temp: 5, mm: f(i), snow: 0, kind: f(i) ? 'r' : 'v', hum: 50, wind: 5 }))])) }, now)[0];
  const notte = mk(i => (i < 5 ? 4 : 0)); assert.equal(dayWords(notte), 'pioggia di notte'); assert.equal(amount(notte), '20 mm'); assert.equal(notte.kind, 'v');
  const rovescio = mk(i => (i === 15 ? 12 : 0)); assert.equal(dayWords(rovescio), 'pioggia'); assert.equal(dayWords(mk(i => (i === 15 ? 2 : 0))), 'qualche goccia'); assert.equal(dayWords(mk(() => 0)), 'poco nuvoloso');
  for (const d of days) assert.ok(Math.abs(d.mm - d.hours.reduce((q, h) => q + h.est.mm, 0)) < 1e-9);
});

test('paese della posizione', async () => {
  const { nearestTown } = await import('../public/paese.js'), { readFileSync } = await import('node:fs'), l = JSON.parse(readFileSync(new URL('../public/data/paesi.json', import.meta.url)));
  assert.equal(nearestTown(l, 46.0693, 13.2372), 'Udine'); assert.equal(nearestTown(l, 45.962, 12.979), 'Codroipo'); assert.equal(nearestTown(l, 46.1996, 12.9036), 'Castelnovo del Friuli');
  assert.equal(nearestTown(l, 46.09, 13.22), 'Udine'); assert.equal(nearestTown(l, 30, -40), ''); assert.equal(nearestTown([], 46, 13), '');
  assert.equal(nearestTown([['Fiji', -17, 179.99, 9]], -17, -179.99), 'Fiji');
});
