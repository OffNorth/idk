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

test('IA bourse : pas d’or un jour férié, position fermée la veille à 16 h 45 (13 h 45 si la séance est courte)', () => {
  const gold = (iso) => [S.isOpen('xyz:GOLD', t(iso)), S.forceClose('xyz:GOLD', t(iso))];
  const OPEN = [true, false], OFF = [false, true];
  assert.deepStrictEqual(gold('2026-12-24T18:40:00Z'), OPEN); // 24/12, 13 h 40
  assert.deepStrictEqual(gold('2026-12-24T18:50:00Z'), OFF); // 13 h 50 : Noël demain
  assert.deepStrictEqual(gold('2026-12-27T22:50:00Z'), OFF); // dimanche 17 h 50
  assert.deepStrictEqual(gold('2026-12-27T23:10:00Z'), OPEN);
  assert.deepStrictEqual(gold('2026-12-31T21:40:00Z'), OPEN); // 31/12, 16 h 40
  assert.deepStrictEqual(gold('2027-01-01T01:11:00Z'), OFF); // 31/12, 20 h 11 : la journée du 1er janvier a commencé
  assert.deepStrictEqual(gold('2027-01-17T23:30:00Z'), OFF); // dimanche 18 h 30, lundi férié (Martin Luther King)
  assert.deepStrictEqual(gold('2027-01-18T23:10:00Z'), OPEN); // lundi 18 h 10 : journée du mardi
  assert.deepStrictEqual(gold('2026-11-27T00:30:00Z'), OPEN); // soir de Thanksgiving : journée du vendredi
  assert.deepStrictEqual(gold('2026-11-27T18:50:00Z'), OFF); // vendredi, séance courte, 13 h 50
});

test('IA bourse : vrais frais de chaque contrat, comptés dans le risque, et stop à 2 fois les coûts au moins (v6.111)', () => {
  const L = require('../src/llmTrader'), { takerOf } = require('../src/hyperliquid'), cfg0 = require('../src/config');
  assert.strictEqual(takerOf({}), 0.00045, 'crypto');
  assert.ok(Math.abs(takerOf({ deployerFeeScale: '1.0' }) - 0.0009) < 1e-9, 'or');
  assert.ok(Math.abs(takerOf({ deployerFeeScale: '1.0', growthMode: 'enabled' }) - 0.00009) < 1e-9, 'Nasdaq, actions');
  const c = S.stocksCfg(cfg0).llmAfter;
  assert.deepStrictEqual([c.llmFeeOf('xyz:GOLD', null), c.llmFeeOf('xyz:NVDA', null), c.llmFeeOf('xyz:NVDA', { 'xyz:NVDA': { taker: 0.0002 } })], [0.0009, 0.00009, 0.0002]);
  assert.strictEqual(S.stocksCfg({ ...cfg0, llmStocksFee: 0.001 }).llmAfter.llmFeeOf('xyz:GOLD', null), 0.001, 'LLM_STOCKS_FEE');
  for (const [coin, price, atr15m, tight] of [['xyz:GOLD', 4000, 0.3, true], ['xyz:GOLD', 4000, 30, false], ['xyz:NVDA', 190, 0.9, false]]) {
    const st = { capital: 50_000, balance: 50_000, positions: {}, closed: [] }, fee = c.llmFeeOf(coin, null);
    const p = L.openPos({ llmRiskPct: 0.4, llmFee: fee, llmCosts: c.llmCosts }, st, coin, { action: 'long', sl_atr: 1, tp_r: 1, confidence: 0.8 }, { price, atr15m }, 1);
    const dist = p.entry - p.sl, cost = p.entry * (2 * fee + 0.0002);
    assert.ok(Math.abs(dist - (tight ? 2 * cost : atr15m)) < 1e-6, `${coin} : stop à ${dist}`);
    const tr = L.closePos(st, coin, p.sl, 2, 'stop');
    assert.ok(Math.abs(tr.r + 1) < 0.01, `stop touché = −1 R, frais compris (${tr.r})`);
    assert.ok(Math.abs(tr.pnl + 200) < 2 || p.qty * p.entry > 149_999, `${tr.pnl}`);
  }
  // IA crypto : inchangée (frais en plus du risque)
  const st = { capital: 50_000, balance: 50_000, positions: {}, closed: [] }, p = L.openPos({ llmRiskPct: 0.4 }, st, 'BTC', { action: 'long', sl_atr: 1, tp_r: 1, confidence: 0.8 }, { price: 50_000, atr15m: 200 }, 1);
  assert.ok(Math.abs(p.entry - p.sl - 200) < 1e-6 && Math.abs(p.risk - p.qty * 200) < 1e-6);
});

test('IA bourse : configuration à part (fichier, marchés, texte du modèle)', () => {
  const c = S.stocksCfg({ llmStocks: true });
  assert.strictEqual(c.llmAfter.llmFile, 'llm-stocks.json');
  assert.deepStrictEqual(c.llmCoins, ['xyz:GOLD', 'xyz:XYZ100', 'xyz:SP500', 'xyz:NVDA', 'xyz:TSLA', 'xyz:AAPL']);
  assert.match(c.llmAfter.llmSystem, /stock, index and gold trader/);
  assert.doesNotMatch(c.llmAfter.llmSystem, /crypto_news_headlines_unverified/);
  assert.strictEqual(S.nameOf('xyz:XYZ100'), 'Nasdaq 100');
});

test('IA bourse façon LucidFlex : passage, perte max suiveuse, échec et réussite', async () => {
  const L = require('../src/llmTrader');
  const st = { capital: 50000, balance: 49191, positions: {}, closed: [] }, msgs = [];
  const deps = (px = {}) => ({ closePos: L.closePos, msgs, msgClose: () => 'closed', mids: async () => px });
  const t0 = Math.floor(Date.parse('2026-12-09T15:00:00Z') / 1000);
  await S.propStep(st, t0, deps());
  assert.strictEqual(st.balance, 50000); assert.strictEqual(st.prop.attempt, 1); assert.strictEqual(st.prop.floor, 48000);
  // +1 500 $ le 1er jour, puis fin de journée : la perte max suit (49 500 $)
  st.closed.push({ pnl: 1500, exitT: t0 + 60, r: 1 }); st.balance += 1500;
  await S.propStep(st, t0 + 86400, deps());
  assert.strictEqual(st.prop.floor, 49500);
  // position ouverte qui fait passer sous la perte max : échec, nouvelle évaluation
  st.positions['xyz:NVDA'] = { side: 'long', entry: 100, qty: 300, sl: 90, tp: 110, risk: 3000, fees: 0, entryT: t0, feeRate: 0 };
  await S.propStep(st, t0 + 86400 + 600, deps({ 'xyz:NVDA': 92 }));
  assert.strictEqual(st.prop.attempt, 2); assert.strictEqual(st.prop.fails, 1); assert.strictEqual(st.balance, 50000); assert.deepStrictEqual(Object.keys(st.positions), []);
  // réussite : +3 200 $ sur 3 jours, meilleur jour 1 200 $ (37 %)
  const t1 = st.prop.startT;
  for (const [i, v] of [[0, 1000], [1, 1200], [2, 1000]]) { st.closed.push({ pnl: v, exitT: t1 + i * 86400 + 60, r: 1 }); st.balance += v; }
  await S.propStep(st, t1 + 3 * 86400, deps());
  assert.strictEqual(st.prop.passes, 1); assert.strictEqual(st.prop.attempt, 3); assert.match(msgs.join('\n'), /passed/);
});

test('IA bourse : confiance minimum 45 % (la crypto garde la sienne)', () => {
  const cfg0 = require('../src/config');
  assert.strictEqual(S.stocksCfg(cfg0).llmAfter.llmMinConf, 0.45);
  assert.strictEqual(cfg0.llmMinConf, 0.55);
});

test('IA bourse : risque ouvert plafonné sous la marge avant la perte max (15/12/2026)', () => {
  const L = require('../src/llmTrader'), cfg0 = require('../src/config');
  const c = { ...S.stocksCfg(cfg0).llmAfter, llmRiskPct: 1 };
  assert.ok(c.llmRiskRoom, 'limite active par défaut (LLM_STOCKS_ROOM 0,9)');
  // solde 49 000, plancher 48 000 : marge 1 000 × 0,9 = 900 ; déjà 700 de risque ouvert → reste 200
  const st = { balance: 49_000, prop: { floor: 48_000 }, positions: { 'xyz:GOLD': { risk: 400 }, 'xyz:NVDA': { risk: 300 } } };
  assert.strictEqual(Math.round(S.riskRoom(st, 0.9)), 200);
  const d = { action: 'long', sl_atr: 1, tp_r: 1, confidence: 0.8 }, ctx = { price: 100, atr15m: 1 };
  const p = L.openPos(c, st, 'xyz:SP500', d, ctx, 1); // voulu 490 $ → réduit à 200 $
  assert.ok(p && Math.abs(p.risk - 200) < 1, `risque ${p && p.risk}`);
  assert.ok(d.roomCapped);
  // reste 0 → refusé
  const d2 = { action: 'short', sl_atr: 1, tp_r: 1, confidence: 0.8 };
  assert.strictEqual(L.openPos(c, st, 'xyz:AAPL', d2, ctx, 1), null);
  assert.ok(d2.roomRefused);
  assert.ok(!st.positions['xyz:AAPL']);
  // assez de marge : taille normale
  const st2 = { balance: 50_000, prop: { floor: 48_000 }, positions: {} }, d3 = { action: 'long', sl_atr: 1, tp_r: 1, confidence: 0.8 };
  assert.ok(Math.abs(L.openPos(c, st2, 'xyz:TSLA', d3, ctx, 1).risk - 500) < 1);
  // LLM_STOCKS_ROOM=0 : pas de limite ; l'IA crypto n'a pas de limite
  assert.strictEqual(S.stocksCfg({ ...cfg0, llmStocksRoom: 0 }).llmAfter.llmRiskRoom, null);
});
