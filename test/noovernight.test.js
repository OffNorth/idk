const test = require('node:test');
const assert = require('node:assert');

test('15/12/2026 : pas de position gardée la nuit sur les comptes futures ; financé en intraday au risque d\'évaluation × k', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true };
  const { accountOf } = require('../src/ftmoAccount');
  assert.strictEqual(cfg.noOvernight, true);
  const daily = { id: 'rsi2', tf: '1d' };
  for (const id of ['bulenoxu', 'apexu', 'topstepu', 'luciddailyu', 'mffuu', 'lucidprou', 'topstep', 'bulenox', 'lucidc']) {
    const a = accountOf(cfg, id), k = cfg.fundedIntraFk[id];
    assert.ok(a.futures && a.noOvernight && k > 0, id);
    for (const ph of ['eval', 'funded']) assert.strictEqual(a.riskOf('russell', daily, ph), 0, `${id} ${ph} : pas de journalière`);
    const intra = a.strategies.map((s) => s.split(':')).map(([m, sid]) => [m, { id: sid, tf: '5m' }]).filter(([m, st]) => a.riskOf(m, st, 'eval') > 0);
    assert.ok(intra.length > 0, `${id} : des stratégies intraday`);
    for (const [m, st] of intra) assert.ok(Math.abs(a.riskOf(m, st, 'funded') - a.riskOf(m, st, 'eval') * k) < 1e-9, `${id} ${m}:${st.id} financé = éval × ${k}`);
  }
  const g = accountOf(cfg, 'gold'); // FTMO (CFD) : pas concerné
  assert.ok(!g.futures && !g.noOvernight);
  const legacy = accountOf({ ...cfg, noOvernight: false }, 'bulenox');
  assert.ok(legacy.riskOf('russell', daily, 'funded') > 0, 'NO_OVERNIGHT=0 : ancien fonctionnement');
});

test('15/12/2026 : comptes coupés (10 % pires années négatives sur la 2e moitié), 7 comptes prop firm gardés', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true };
  const { ftmoAccounts } = require('../src/ftmoAccount');
  const on = new Set(ftmoAccounts(cfg).map((a) => a.id));
  for (const id of ['bulenoxu', 'apexu', 'topstepu', 'luciddailyu', 'mffuu', 'lucidprou', 'topstep']) assert.ok(on.has(id), `${id} gardé`);
  for (const id of ['bulenox', 'apex', 'tradeify', 'mffu', 'mffur', 'mffup', 'lucidpro', 'luciddaily', 'mffupu', 'mffuru', 'tradeifyu', 'lucidu',
    'bulenox6', 'bulenox10', 'lucid6', 'lucid10', 'lucidc', 'lucidx', 'lucid1', 'lucidf']) assert.ok(!on.has(id), `${id} coupé`);
  assert.ok(ftmoAccounts({ ...cfg, disabledAccounts: [] }).some((a) => a.id === 'bulenox'), 'DISABLED_ACCOUNTS vide : remis');
});

test('15/12/2026 : Topstep Ultra et LucidDaily Ultra en 100K (capital, perte max 3 000 $, contrats, risque × 0,75, nouvelle évaluation)', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true };
  const { accountOf } = require('../src/ftmoAccount');
  const st = { id: 'n_orb15', tf: '5m' };
  for (const [id, c] of [['topstepu', 100], ['luciddailyu', 60]]) {
    const a = accountOf(cfg, id), b = accountOf({ ...cfg, accounts100k: {} }, id);
    assert.strictEqual(a.capital, 100_000, id);
    assert.ok(/100K/.test(a.label) && /100k/.test(a.program.key) && a.program.key !== b.program.key, `${id} : nouveau programme`);
    assert.strictEqual(a.program.maxUsd, 3000);
    assert.strictEqual(a.program.maxContracts, c);
    const m = a.strategies.map((k) => k.split(':')).find(([mk, s]) => b.riskOf(mk, { id: s, tf: '5m' }, 'eval') > 0);
    for (const ph of ['eval', 'funded']) assert.ok(Math.abs(a.riskOf(m[0], { id: m[1], tf: '5m' }, ph) - b.riskOf(m[0], { id: m[1], tf: '5m' }, ph) * 0.75) < 1e-9, `${id} ${ph}`);
    assert.strictEqual(b.capital ?? 50_000, 50_000);
  }
  assert.strictEqual(accountOf(cfg, 'luciddailyu').program.payout.buffer, 3100);
  assert.ok(accountOf(cfg, 'luciddailyu').newsFlat, 'annonces toujours actives');
  assert.ok(!accountOf(cfg, 'apexu').program.key.includes('100k'), 'les autres restent en 50K');
  void st;
});

test('15/12/2026 : ROOM_RISK_SCALE coupé sur Topstep et Topstep Ultra seulement (ROOM_RISK_OFF)', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true };
  const { phaseOptions } = require('../src/timeMachine');
  const { accountOf } = require('../src/ftmoAccount');
  assert.deepStrictEqual(cfg.roomRiskOff, ['topstep', 'topstepu']);
  for (const [id, on] of [['topstep', false], ['topstepu', false], ['luciddailyu', true], ['apexu', true]]) {
    const A = accountOf(cfg, id);
    assert.strictEqual(phaseOptions(cfg, A, { phase: 'eval', capital: A.capital ?? 50_000 }).roomScale, on, id);
  }
  assert.strictEqual(phaseOptions({ ...cfg, roomRiskOff: [] }, accountOf(cfg, 'topstep'), { phase: 'eval', capital: 50_000 }).roomScale, true);
});
