const test = require('node:test');
const assert = require('node:assert');

test('Nasdaq 24 h : stratégie VP1 hors séance suivie par FTMO à 0,3 % et l’évaluation Lucid intraday', () => {
  const cfg = require('../src/config');
  assert.ok(cfg.nasxStrategies.includes('x_vp1x'));
  const { accountOf } = require('../src/ftmoAccount');
  const A = accountOf(cfg, 'gold');
  assert.ok(A.strategies.includes('nasx:x_vp1x'));
  assert.strictEqual(A.riskOf('nasx', { tf: '5m' }, 1), 0.3);
  // Lucid : seulement l'évaluation intraday (idée 26), au risque intraday ; pas la combinée, la journalière ni le financé
  const st = { id: 'x_vp1x', tf: '5m' };
  assert.ok(accountOf(cfg, 'lucid').riskOf('nasx', st, 1) > 0);
  assert.strictEqual(accountOf(cfg, 'lucid').maxLosses, 2);
  for (const id of ['lucid2', 'lucid3', 'lucidf']) assert.strictEqual(accountOf(cfg, id).riskOf('nasx', st, 1), 0);
});

test('VP1 : zone calme, sortie, retour au POC hors séance → ordre limite au niveau, stop 15 % ATR, objectif 2 R', () => {
  const { compute, DALE } = require('../src/daleStrats');
  // 20 jours de bougies 5 min (jours UTC) : range journalier ≈ 100 points ; puis à 2 h UTC (hors séance de New York)
  // 6 bougies 30 min calmes autour de 1000, sortie à 1060, retour à 1000
  const c = []; const t0 = 1_700_006_400 - (1_700_006_400 % 86400);
  for (let d = 0; d < 20; d++) for (let k = 0; k < 288; k++) {
    const t = t0 + d * 86400 + k * 300; const x = 1000 + 50 * Math.sin((k / 288) * 2 * Math.PI);
    c.push({ t, o: x, h: x + 2, l: x - 2, c: x, v: 100 });
  }
  const T = t0 + 20 * 86400;
  for (let k = 0; k < 36; k++) c.push({ t: T + k * 300, o: 1000, h: 1003, l: 997, c: 1000, v: 500 }); // 3 h calmes
  c.push({ t: T + 36 * 300, o: 1000, h: 1060, l: 1000, c: 1058, v: 300 });
  for (let k = 37; k < 42; k++) c.push({ t: T + k * 300, o: 1058, h: 1060, l: 1050, c: 1055, v: 100 });
  for (let k = 42; k < 50; k++) c.push({ t: T + k * 300, o: 1030, h: 1035, l: 995, c: 1005, v: 100 });
  const ind = compute(c);
  const i = ind.entry.findIndex(Boolean);
  assert.ok(i > 0, 'entrée trouvée');
  const sig = DALE[0].evaluate(ind, i);
  assert.strictEqual(sig.entry, 'long');
  assert.ok(Math.abs(sig.price - 1000) < 4, `entrée au POC (${sig.price})`);
  assert.ok(Math.abs(sig.tp - 2 * sig.sl) < 1e-9);
  assert.ok(Math.abs(sig.sl - 0.15 * 104) < 1, `stop 15 % de l'ATR (${sig.sl})`);
});

test('Solana : compte paper à part de 100 €, cassure du range d’ouverture, ordre au niveau, risque 1 %', () => {
  const cfg = require('../src/config');
  const M = require('../src/markets').marketById(cfg, 'sol');
  assert.strictEqual(M.startCapital, 100);
  assert.deepStrictEqual(cfg.solStrategies, ['x_solorb15', 'x_solorb021']);
  const { accountOf } = require('../src/ftmoAccount');
  for (const id of ['gold', 'lucid', 'lucid3', 'lucid4', 'lucid5', 'lucidf']) assert.ok(!accountOf(cfg, id).strategies.some((s) => s.startsWith('sol:')), `${id} : pas de Solana`);
  const { SOL } = require('../src/solStrats');
  // un jour : range 9 h 30 → 10 h New York (14 h 30 → 15 h UTC en hiver) entre 100 et 101, cassure à 10 h 05 au-dessus de 101
  const t0 = Date.UTC(2026, 0, 14, 0, 0) / 1000; const c = [];
  for (let k = 0; k < 288; k++) { const t = t0 + k * 300; const m = k * 5; const up = m >= 905 && m < 910; c.push({ t, o: up ? 100.9 : 100.5, h: up ? 102 : 101, l: 100, c: up ? 101.8 : 100.5 }); }
  const ind = SOL[0].compute(c); const i = ind.entry.findIndex(Boolean);
  assert.ok(i > 0);
  const sig = SOL[0].evaluate(ind, i);
  assert.strictEqual(sig.entry, 'long'); assert.strictEqual(sig.price, 101);
  assert.ok(Math.abs(sig.sl - 1.01) < 1e-9 && Math.abs(sig.tp - 5.05) < 1e-9, 'stop 1 %, objectif 5 %');
  assert.strictEqual(SOL[1].evaluate(ind, i).sl.toFixed(3), '0.202');
  assert.ok(ind.dayEnd[287], 'sortie à minuit UTC');
  assert.strictEqual(SOL[1].positionPct, 500, 'stop 0,2 % : position 5 × le compte = 1 % de risque');
});

test('Hyperliquid : bougies lues depuis l’API publique (prix en texte, temps en ms)', async () => {
  const { candles } = require('../src/hyperliquid');
  let body = null;
  const fake = async (url, opt) => { body = JSON.parse(opt.body); return { ok: true, json: async () => [
    { t: 1796112300000, o: '73.2', h: '73.3', l: '73.0', c: '73.1', v: '10' }, { t: 1796112000000, o: '73.1', h: '73.4', l: '73.1', c: '73.2', v: '5' }] }; };
  const c = await candles('SOL', 300, { from: 1796100000, to: 1796113000 }, fake);
  assert.strictEqual(body.type, 'candleSnapshot'); assert.strictEqual(body.req.coin, 'SOL'); assert.strictEqual(body.req.interval, '5m');
  assert.strictEqual(body.req.startTime, 1796100000 * 1000);
  assert.deepStrictEqual(c.map((x) => x.t), [1796112000, 1796112300]);
  assert.strictEqual(c[1].c, 73.1);
});
