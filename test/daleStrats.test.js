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
