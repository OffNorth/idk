const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/aiGbm');
const { judge } = require('../src/aiFilter');

test('IA boosting : modèle chargé, probabilité entre 0 et 1, stratégie inconnue acceptée', () => {
  const m = G.load();
  assert.ok(m && m.trees.length > 0 && m.min > 0 && m.min < 1);
  const x = new Array(m.names.length - 2).fill(0); x[0] = 1;
  const p = G.predict(m, x, 'nas100:n_orb10l_t075', 'nas100');
  assert.ok(p > 0 && p < 1);
  const q = G.predict(m, x, 'nas100:inconnue', 'mars');
  assert.ok(q > 0 && q < 1);
  assert.notStrictEqual(p, G.predict(m, x, 'gold:g_gap', 'gold'), 'la stratégie compte');
});

test('IA boosting : utilisée avec AI_MARKET=0, seuil du modèle ou AI_GBM_MIN, AI_GBM=0 pour l’ancienne', () => {
  const cfg = { ...require('../src/config'), aiMarket: false };
  assert.strictEqual(cfg.aiGbm, true, 'activée par défaut');
  assert.deepStrictEqual(cfg.aiObserveAccounts, ['lucid6', 'bulenox6', 'lucid1', 'prime26', 'prime27', 'blitz']);
  const sig = { entryT: 1_790_000_000, entry: 100, sl: 99, side: 'long', market: 'gold', sid: 'gold:g_gap', intraday: true };
  const on = judge({ ...cfg, aiGbm: true }, sig, { closed: [] }, []);
  assert.strictEqual(on.kind, 'gbm'); assert.strictEqual(on.min, G.load().min); assert.strictEqual(on.ok, on.p >= on.min);
  assert.strictEqual(judge({ ...cfg, aiGbm: true, aiGbmMin: 0.99 }, sig, { closed: [] }, []).ok, false);
  const off = judge({ ...cfg, aiGbm: false }, sig, { closed: [] }, []);
  assert.ok(!off || off.kind !== 'gbm');
});
