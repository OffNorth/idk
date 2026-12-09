const test = require('node:test');
const assert = require('node:assert');
const U = require('../src/usdlead');
const { computeFor } = require('../src/sessions');

// 40 séances d'EUR/USD (9 h → 10 h NY) qui bougent de ±0,05 %, puis le 09/12/2026 : +0,3 % (dollar en baisse)
function load(lastMove) {
  U.state.bars.clear();
  const days = [];
  for (let d = Date.parse('2026-10-01T12:00:00Z'); d <= Date.parse('2026-12-09T12:00:00Z'); d += 86400_000) {
    const wd = new Date(d).getUTCDay(); if (wd && wd !== 6) days.push(new Date(d).toISOString().slice(0, 10));
  }
  days.forEach((day, k) => {
    const mv = day === '2026-12-09' ? lastMove : (k % 2 ? 0.05 : -0.05);
    U.state.bars.set(U.hourStart(day, 8), 1.1);
    U.state.bars.set(U.hourStart(day, 9), 1.1 * (1 + mv / 100));
  });
  U.state.at = 2e9;
}
// or en bougies 5 min sur toute la journée du 09/12/2026 (UTC)
const gold = [];
for (let t = Date.parse('2026-12-08T00:00:00Z') / 1000; t < Date.parse('2026-12-10T00:00:00Z') / 1000; t += 300) gold.push({ t, o: 4000, h: 4001, l: 3999, c: 4000, v: 1 });
const at = (iso) => gold.findIndex((c) => c.t === Date.parse(iso) / 1000);

test('g_usdlead : heure 9 h → 10 h NY et z par rapport aux séances précédentes', () => {
  load(0.3);
  assert.strictEqual(U.hourStart('2026-12-09', 9), Date.parse('2026-12-09T14:00:00Z') / 1000); // 9 h NY en hiver = 14 h UTC
  assert.strictEqual(U.hourStart('2026-07-09', 9), Date.parse('2026-07-09T13:00:00Z') / 1000); // heure d'été
  const s = U.signal('2026-12-09');
  assert.ok(Math.abs(s.r - 0.3) < 1e-9);
  assert.ok(s.z > 5);
});

test('g_usdlead : achat de l’or à 10 h NY si le dollar baisse, vente s’il monte, rien si le mouvement est faible, sortie à 15 h 55', () => {
  const x = computeFor(gold, 'gold');
  load(0.3);
  const e = U.STRATEGY.evaluate(x, at('2026-12-09T14:55:00Z')); // bougie 9 h 55 → 10 h NY
  assert.strictEqual(e.entry, 'long');
  assert.ok(Math.abs(e.sl - 24) < 1e-9); // 0,6 % de 4 000
  assert.strictEqual(U.STRATEGY.evaluate(x, at('2026-12-09T14:50:00Z')).entry, null); // avant 10 h
  assert.strictEqual(U.STRATEGY.evaluate(x, at('2026-12-09T15:20:00Z')).entry, null); // trop tard
  assert.strictEqual(U.STRATEGY.evaluate(x, at('2026-12-09T20:50:00Z')).exitLong, true); // 15 h 50 → 15 h 55 : sortie
  assert.strictEqual(U.STRATEGY.evaluate(x, at('2026-12-09T18:00:00Z')).exitLong, false);
  load(-0.3);
  assert.strictEqual(U.STRATEGY.evaluate(x, at('2026-12-09T14:55:00Z')).entry, 'short');
  load(0.02);
  assert.strictEqual(U.STRATEGY.evaluate(x, at('2026-12-09T14:55:00Z')).entry, null);
  U.state.bars.clear();
  assert.strictEqual(U.STRATEGY.evaluate(x, at('2026-12-09T14:55:00Z')).entry, null); // pas de données : pas de trade
});
