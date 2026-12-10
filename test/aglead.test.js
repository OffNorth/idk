const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/aglead');
const { computeFor } = require('../src/sessions');

// ~50 séances d'argent (9 h 35 → 10 h 30 NY) qui bougent de ±0,1 %, puis le 09/12/2026 : lastMove
function load(lastMove) {
  A.state.bars.clear();
  let k = 0;
  for (let d = Date.parse('2026-10-01T12:00:00Z'); d <= Date.parse('2026-12-09T12:00:00Z'); d += 86400_000) {
    const wd = new Date(d).getUTCDay(); if (!wd || wd === 6) continue;
    const day = new Date(d).toISOString().slice(0, 10);
    const mv = day === '2026-12-09' ? lastMove : (k++ % 2 ? 0.1 : -0.1);
    A.state.bars.set(A.barStart(day, 9, 30), 50);
    A.state.bars.set(A.barStart(day, 10, 25), 50 * (1 + mv / 100));
  }
  A.state.at = 2e9;
}
const gold = [];
for (let t = Date.parse('2026-12-08T00:00:00Z') / 1000; t < Date.parse('2026-12-10T00:00:00Z') / 1000; t += 300) gold.push({ t, o: 4000, h: 4001, l: 3999, c: 4000, v: 1 });
const at = (iso) => gold.findIndex((c) => c.t === Date.parse(iso) / 1000);

test('g_aglead : bougies de 9 h 30 et 10 h 25 NY, z par rapport aux séances précédentes', () => {
  load(0.8);
  assert.strictEqual(A.barStart('2026-12-09', 10, 25), Date.parse('2026-12-09T15:25:00Z') / 1000); // hiver
  assert.strictEqual(A.barStart('2026-07-09', 9, 30), Date.parse('2026-07-09T13:30:00Z') / 1000); // été
  const s = A.signal('2026-12-09');
  assert.ok(Math.abs(s.r - 0.8) < 1e-9);
  assert.ok(s.z > 5);
});

test('g_aglead : or acheté à 10 h 30 NY si l’argent monte, vendu s’il baisse, rien si faible, sortie à 15 h 55', () => {
  const x = computeFor(gold, 'gold');
  load(0.8);
  const e = A.STRATEGY.evaluate(x, at('2026-12-09T15:25:00Z')); // bougie 10 h 25 → 10 h 30 NY
  assert.strictEqual(e.entry, 'long');
  assert.ok(Math.abs(e.sl - 24) < 1e-9); // 0,6 % de 4 000
  assert.strictEqual(A.STRATEGY.evaluate(x, at('2026-12-09T15:20:00Z')).entry, null); // avant 10 h 30
  assert.strictEqual(A.STRATEGY.evaluate(x, at('2026-12-09T15:45:00Z')).entry, null); // trop tard
  assert.strictEqual(A.STRATEGY.evaluate(x, at('2026-12-09T20:50:00Z')).exitLong, true);
  assert.strictEqual(A.STRATEGY.evaluate(x, at('2026-12-09T18:00:00Z')).exitLong, false);
  load(-0.8);
  assert.strictEqual(A.STRATEGY.evaluate(x, at('2026-12-09T15:25:00Z')).entry, 'short');
  load(0.03);
  assert.strictEqual(A.STRATEGY.evaluate(x, at('2026-12-09T15:25:00Z')).entry, null);
  A.state.bars.clear();
  assert.strictEqual(A.STRATEGY.evaluate(x, at('2026-12-09T15:25:00Z')).entry, null);
});

test('g_aglead : refresh garde les bougies terminées et redemande entre 10 h 30 et 10 h 50 si 10 h 25 manque', async () => {
  A.state.bars.clear(); A.state.at = 0;
  const now = Date.parse('2026-12-09T15:31:00Z') / 1000; // 10 h 31 NY
  const t25 = A.barStart('2026-12-09', 10, 25), t30 = A.barStart('2026-12-09', 10, 30);
  let calls = 0;
  const load = async (range) => { calls++; return [{ t: t25 - 300, c: 50 }, { t: t30, c: 51 }].concat(calls > 1 ? [{ t: t25, c: 50.5 }] : []); };
  await A.refresh({ load, now });
  assert.ok(!A.state.bars.has(t30), 'bougie pas finie ignorée');
  assert.ok(!A.state.bars.has(t25));
  await A.refresh({ load, now: now + 30 }); // 10 h 25 manque encore : nouvelle demande
  assert.strictEqual(calls, 2);
  assert.strictEqual(A.state.bars.get(t25), 50.5);
  await A.refresh({ load, now: now + 60 }); // complet : pas de nouvelle demande avant 30 min
  assert.strictEqual(calls, 2);
});

test('g_aglead : dans les stratégies, retirée de l’essai et des comptes (10/12/2026)', () => {
  const { STRATEGIES } = require('../src/strategies');
  assert.ok(STRATEGIES.some((s) => s.id === 'g_aglead'));
  assert.ok(!require('../src/config').trialStrategies.includes('gold:g_aglead'));
});
