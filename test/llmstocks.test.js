const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/llmStocks');

const t = (iso) => Math.floor(Date.parse(iso) / 1000);

test('IA bourse : séance des actions et indices (9 h 30 → 15 h 45 New York, fériés, séances courtes)', () => {
  assert.strictEqual(S.isOpen('xyz:NVDA', t('2026-12-09T14:29:00Z')), false); // 9 h 29
  assert.strictEqual(S.isOpen('xyz:NVDA', t('2026-12-09T14:31:00Z')), true);
  assert.strictEqual(S.isOpen('xyz:XYZ100', t('2026-12-09T20:44:00Z')), true); // 15 h 44
  assert.strictEqual(S.forceClose('xyz:XYZ100', t('2026-12-09T20:46:00Z')), true); // 15 h 46 : fermeture forcée
  assert.strictEqual(S.isOpen('xyz:NVDA', t('2026-12-12T16:00:00Z')), false); // samedi
  assert.strictEqual(S.isOpen('xyz:NVDA', t('2026-12-25T16:00:00Z')), false); // Noël
  assert.strictEqual(S.isOpen('xyz:NVDA', t('2026-12-24T17:50:00Z')), false); // 12 h 50, séance courte (clôture 13 h)
});

test('IA bourse : or ouvert presque 24 h, fermé le vendredi à 16 h 45 New York et le week-end', () => {
  assert.strictEqual(S.isOpen('xyz:GOLD', t('2026-12-09T03:00:00Z')), true); // nuit en semaine
  assert.strictEqual(S.isOpen('xyz:GOLD', t('2026-12-09T22:30:00Z')), false); // pause 17 h → 18 h
  assert.strictEqual(S.forceClose('xyz:GOLD', t('2026-12-09T22:30:00Z')), false); // la pause ne ferme pas la position
  assert.strictEqual(S.forceClose('xyz:GOLD', t('2026-12-11T21:50:00Z')), true); // vendredi 16 h 50
  assert.strictEqual(S.isOpen('xyz:GOLD', t('2026-12-13T23:10:00Z')), true); // dimanche 18 h 10
});

test('IA bourse : configuration à part (fichier, marchés, texte du modèle)', () => {
  const c = S.stocksCfg({ llmStocks: true });
  assert.strictEqual(c.llmAfter.llmFile, 'llm-stocks.json');
  assert.deepStrictEqual(c.llmCoins, ['xyz:GOLD', 'xyz:XYZ100', 'xyz:SP500', 'xyz:NVDA', 'xyz:TSLA', 'xyz:AAPL']);
  assert.match(c.llmAfter.llmSystem, /stock, index and gold trader/);
  assert.doesNotMatch(c.llmAfter.llmSystem, /crypto_news_headlines_unverified/);
  assert.strictEqual(S.nameOf('xyz:XYZ100'), 'Nasdaq 100');
});
