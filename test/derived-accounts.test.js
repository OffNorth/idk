process.env.ACCOUNTS_100K ??= 'none';
const test = require('node:test');
const assert = require('node:assert');
const cfg = require('../src/config');
const { accountOf, ftmoAccounts } = require('../src/ftmoAccount');

test('Alpha Standard 50K : stratégies du compte de base, règles Alpha (perte max 2 000 $ bloquée au capital, régularité 50 %, 50 micros)', () => {
  const A = accountOf(cfg, 'alphas'), B = accountOf({ ...cfg, disabledAccounts: [] }, cfg.alphaBase);
  assert.deepStrictEqual(A.strategies, B.strategies);
  assert.strictEqual(A.file, 'pf-alphas.json');
  assert.strictEqual(A.program.key, 'alphas50k');
  assert.strictEqual(A.program.maxUsd, 2000);
  assert.strictEqual(A.program.lockAt, 0);
  assert.strictEqual(A.program.bestDay, 50);
  assert.strictEqual(A.program.maxContracts, 50);
  assert.deepStrictEqual(A.program.payout, { rule: 'lucid', cycleDays: 5, minDay: 200, share: 0.5, cap: 3000, min: 500, consistency: 40 });
  assert.deepStrictEqual(A.newsFlat, ['funded']);
  const st = A.strategies[0].split(':'), s = { id: st[1], tf: '5m' };
  assert.strictEqual(A.riskOf(st[0], s, 'eval'), B.riskOf(st[0], s, 'eval') * cfg.alphaEvalMul);
  assert.strictEqual(A.riskOf(st[0], s, 'funded'), B.riskOf(st[0], s, 'funded') * cfg.alphaFundedMul);
});

test('Bulenox 1 trade/jour : Bulenox Ultra, 1 trade par jour, risque × 1,5 en évaluation', () => {
  const A = accountOf(cfg, 'bulenox1'), B = accountOf(cfg, 'bulenoxu');
  assert.strictEqual(A.oneTradeDay, true);
  assert.strictEqual(A.file, 'pf-bulenox1.json');
  assert.deepStrictEqual(A.program, B.program);
  const st = A.strategies[0].split(':'), s = { id: st[1], tf: '5m' };
  assert.strictEqual(A.riskOf(st[0], s, 'eval'), B.riskOf(st[0], s, 'eval') * 1.5);
  assert.strictEqual(A.riskOf(st[0], s, 'funded'), B.riskOf(st[0], s, 'funded'));
});

test('comptes dérivés actifs, coupés par DISABLED_ACCOUNTS', () => {
  const ids = ftmoAccounts(cfg).map((a) => a.id);
  assert.ok(ids.includes('alphas') && ids.includes('bulenox1'));
  assert.strictEqual(accountOf({ ...cfg, disabledAccounts: ['alphas'] }, 'alphas').enabled, false);
});

test('versions 1 trade/jour : compte de base, 1 trade par jour, risque × ONE_DAY_MULS, réglages de marge de la base', () => {
  const { ONE_DAY_BASE } = require('../src/ftmoAccount');
  for (const [id, base] of Object.entries(ONE_DAY_BASE)) {
    const { ONE_DAY_50K } = require('../src/ftmoAccount');
    const A = accountOf({ ...cfg, disabledAccounts: [] }, id), B = accountOf({ ...cfg, disabledAccounts: [], ...(ONE_DAY_50K.has(id) ? { accounts100k: {} } : {}) }, base), m = cfg.oneDayMuls[id];
    assert.ok(A.oneTradeDay && A.oneDayBase === base, id);
    assert.deepStrictEqual(A.strategies, B.strategies);
    assert.strictEqual(A.capital, B.capital);
    const [mk, sid] = A.strategies[0].split(':'), st = { id: sid, tf: '5m' };
    assert.strictEqual(A.riskOf(mk, st, 'eval'), B.riskOf(mk, st, 'eval') * m.eval, id);
    assert.strictEqual(A.riskOf(mk, st, 'funded'), B.riskOf(mk, st, 'funded') * m.funded, id);
  }
  const ids = ftmoAccounts(cfg).map((a) => a.id);
  for (const id of ['topstep1', 'apexu1', 'mffuu1', 'lucidprou1', 'luciddailyu1', 'luciddaily1']) assert.ok(ids.includes(id), id);
  // LucidDaily 50K 1 trade/day : 50K même si LucidDaily Ultra est en 100K, annonces fortes à plat en financé
  const L = accountOf(cfg, 'luciddaily1');
  assert.strictEqual(L.capital, 50000); assert.strictEqual(L.program.maxUsd, 2000); assert.strictEqual(L.program.payout.buffer, 2100);
  assert.strictEqual(L.label, 'LucidDaily 50K 1 trade/day'); assert.deepStrictEqual(L.newsFlat, ['funded']);
  const big = { ...cfg, accounts100k: { luciddailyu: { mul: 0.75, contracts: 60 } } };
  assert.strictEqual(accountOf(big, 'luciddailyu1').capital, 100000);
  assert.strictEqual(accountOf(big, 'luciddaily1').capital, 50000);
  for (const id of ['topstepu1', 'alphas1']) assert.ok(!ids.includes(id), id); // 10 % pires années négatives sur la 2e moitié
  const { phaseOptions } = require('../src/timeMachine');
  if (phaseOptions) assert.strictEqual(phaseOptions({ ...cfg, roomRiskScale: true }, accountOf(cfg, 'topstep1'), { phase: 'eval', capital: 50000 }).roomScale, false);
});
