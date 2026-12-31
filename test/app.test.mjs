import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, buildDays, combine, kindOf, isNight, nearestStation, agreement } from '../public/forecast.js';
import { parseBulletin, parseStation } from '../scripts/osmer.mjs';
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
test('accordo', () => { for (const d of days) assert.match(agreement(d).title, /^Accordo (alto|medio|basso)$/); });
test('bollettino OSMER', () => {
  const b = parseBulletin(`<data><previsioni><emissione>30-12-2026 13:02:00 UTC</emissione><scadenza id="1" data_validita="31-12-2026" giorno="DOMANI"><zone><zona id="1" nome="REGIONE" descrizione="R"><ATTENDIBILITA um="%">70</ATTENDIBILITA><TESTO>Gioved&amp;igrave; pioggia</TESTO></zona></zone></scadenza><TENDENZA_TESTO>Poi sole</TENDENZA_TESTO></previsioni></data>`);
  assert.deepEqual(b.giorni, [{ data: '2026-12-31', testo: 'Giovedì pioggia', attendibilita: 70 }]); assert.equal(b.emesso, '2026-12-30T13:02Z');
});
test('stazione OSMER', () => { const s = parseStation('<data><meteo_data><observation_time>31/12/2026 12.00 UTC</observation_time><rr um="mm">3.2</rr><t180 um="C">9.7</t180></meteo_data></data>', { id: 'UDI' }); assert.equal(s.t, 9.7); assert.equal(s.ora, '2026-12-31T12:00Z'); assert.equal(s.hum, null); });
