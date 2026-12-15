const test = require('node:test');
const assert = require('node:assert');
const gbm = require('../src/aiGbm');
const { judge } = require('../src/aiFilter');

test('IA boosting : une stratégie absente de l\'apprentissage n\'est jamais refusée', () => {
  const m = gbm.load();
  assert.ok(gbm.knows(m, 'nas100:n_orb15', 'nas100'));
  assert.ok(gbm.knows(m, 'nas100:n_orb15_k2', 'nas100')); // variante « objectif K R » = origine
  assert.ok(!gbm.knows(m, 'silver:n_wvb05_t075', 'silver'));
  assert.ok(!gbm.knows(m, 'dow:n_mom10_t1be', 'dow'));
  const sig = { entryT: Date.UTC(2026, 11, 10, 15), entry: 100, sl: 99, side: 'long', market: 'silver', sid: 'silver:n_wvb05_t075', intraday: true };
  const r = judge({ aiGbm: true, aiGbmMin: 0.99 }, sig, null, null, null);
  assert.strictEqual(r.unknown, true);
  assert.strictEqual(r.ok, true); // seuil impossible, mais stratégie inconnue → acceptée
  const known = judge({ aiGbm: true, aiGbmMin: 0.99 }, { ...sig, market: 'nas100', sid: 'nas100:n_orb15' }, null, null, null);
  assert.strictEqual(known.unknown, false);
  assert.strictEqual(known.ok, false);
});
