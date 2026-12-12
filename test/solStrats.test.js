const test = require('node:test');
const assert = require('node:assert');
const { SOL, compute } = require('../src/solStrats');
const { trailStop } = require('../src/gold');

// Bug v5.52 → v6.60 : compute() ne renvoyait pas closes, trailStop lisait ind.closes[i] → « Cannot read properties of
// undefined » à chaque passage avec une position ouverte (sortie de minuit jamais exécutée, état non sauvegardé).
test('Solana : position ouverte, trailStop ne plante plus et suit le meilleur cours', () => {
  const t0 = Date.UTC(2026, 11, 10, 14, 30) / 1000; // 9 h 30 à New York
  const candles = Array.from({ length: 40 }, (_, k) => ({ t: t0 + k * 300, o: 100, h: 101 + (k > 6 ? k : 0), l: 99, c: 100 + k / 10 }));
  const ind = compute(candles);
  assert.strictEqual(ind.closes.length, candles.length);
  const pos = { side: 'long', best: 100, sl: 99 };
  assert.doesNotThrow(() => trailStop(SOL[0], pos, ind, 39));
  assert.strictEqual(pos.best, candles[39].c);
  assert.doesNotThrow(() => trailStop(SOL[0], { side: 'short', best: 1, sl: 2 }, { entry: [] }, 0)); // indicateurs sans closes
});
