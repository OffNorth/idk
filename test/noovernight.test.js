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
