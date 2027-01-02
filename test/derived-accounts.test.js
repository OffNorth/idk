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
  assert.ok(B.strategies.includes('gold:g_nypdl') && !A.strategies.includes('gold:g_nypdl'));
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
    if (id === 'luciddaily150') continue; // capital et risque propres : test à part
    const { ONE_DAY_50K } = require('../src/ftmoAccount');
    const A = accountOf({ ...cfg, disabledAccounts: [] }, id), B = accountOf({ ...cfg, disabledAccounts: [], ...(ONE_DAY_50K.has(id) ? { accounts100k: {} } : {}) }, base), m = cfg.oneDayMuls[id];
    assert.ok(A.oneTradeDay && A.oneDayBase === base, id);
    assert.deepStrictEqual(A.strategies, B.strategies.filter((k) => !(cfg.oneDayDrop[id] || []).includes(k)), id); // ONE_DAY_DROP : sans gold:g_nypdl sur Bulenox et Topstep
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

test('LucidDaily 150K 1 trade/jour : 5 000 $ en évaluation, 5 500 $ financé, règles du 150K', () => {
  const A = accountOf(cfg, 'luciddaily150'), P = A.program;
  assert.ok(A.enabled && A.futures && A.oneTradeDay && A.capital === 150000);
  assert.deepStrictEqual([P.maxUsd, P.lockAt, P.bestDay, P.maxContracts, P.payout.buffer, P.target], [4500, 100, 40, 100, 4600, 6]);
  const k = A.strategies.find((x) => A.riskOf(x.split(':')[0], { id: x.split(':')[1], tf: '5m' }, 'eval') > 0).split(':');
  for (const [ph, usd] of [['eval', 5000], ['funded', 5500]]) assert.ok(Math.abs(A.riskOf(k[0], { id: k[1], tf: '5m' }, ph) * 1500 - usd) < 1e-6);
  assert.strictEqual(A.riskOf('gold', { id: 'season', tf: '1d' }, 'eval'), 0);
  assert.deepStrictEqual(A.newsFlat, ['funded']);
  assert.strictEqual(accountOf({ ...cfg, lucid150: false }, 'luciddaily150').enabled, false);
});

test('The5ers 100K 1 trade/jour : 2 étapes, 3 jours à 500 $, retrait plafonné à 4 000 $', () => {
  const { createFtmo } = require('../src/ftmoAccount');
  const mem = {}, store = { loadJson: (f, d) => (mem[f] ? JSON.parse(JSON.stringify(mem[f])) : d), saveJson: (f, v) => { mem[f] = JSON.parse(JSON.stringify(v)); }, getMeta: () => null, setMeta: () => {} };
  const A = accountOf(cfg, 'the5ers1');
  assert.ok(A.enabled && !A.futures && A.firm === 'The5ers' && A.oneTradeDay);
  assert.strictEqual(A.riskOf('nas100', { id: 'n_orb15_t05', tf: '5m' }, 'eval'), 2);
  const f = createFtmo({ cfg, store, account: 'the5ers1' });
  assert.strictEqual(f.status({}).floor, 92000);
  const T = Date.parse('2026-12-08T15:00:00Z') / 1000;
  const put = (o) => { mem['the5ers1.json'] = { ...f.load(), day: '2026-12-08', dayStart: 110500, balance: 110500, days: ['a', 'b', 'c', 'd'], ...o }; };
  put({ dayPnl: { a: 5000, b: 5400, c: 100 } }); // 2 jours gagnants seulement
  f.onCycle([], {}, T); assert.strictEqual(f.load().phase, 1);
  put({ dayPnl: { a: 5000, b: 4900, c: 600 } });
  f.onCycle([], {}, T); assert.strictEqual(f.load().phase, 2); assert.strictEqual(f.load().balance, 100000);
  // financé : 7 000 $ de gain après 14 jours et 3 jours gagnants → 4 000 $ retirés (3 200 $ pour le trader), 3 000 $ restent
  put({ phase: 'funded', balance: 107000, dayStart: 107000, dayPnl: { '2026-12-08': 600 }, funded: { since: T - 20 * 86400, good: 1 } });
  let out = f.onCycle([], {}, T + 86400); assert.ok(!out.some((x) => x.type === 'payout'));
  put({ phase: 'funded', balance: 107000, dayStart: 107000, dayPnl: { '2026-12-08': 600 }, funded: { since: T - 20 * 86400, good: 2 } });
  out = f.onCycle([], {}, T + 86400); const w = out.find((x) => x.type === 'payout');
  assert.ok(w && w.amount === 4000 && w.trader === 3200); assert.strictEqual(f.load().balance, 103000);
});

test('FTMO Prime 2026 : 12 stratégies suivies en paper, 0,75 % par trade, plusieurs trades par jour', () => {
  const { selectStrategies, tfOf } = require('../src/strategies');
  const A = accountOf(cfg, 'prime26');
  assert.ok(A.enabled && !A.futures && !A.oneTradeDay && A.strategies.length === 12);
  const KEY = { nas100: 'nas' };
  for (const k of A.strategies) {
    const [m, sid] = k.split(':'), st = selectStrategies([sid])[0];
    assert.ok(st && st.id === sid && tfOf(st) === '5m', k);
    assert.ok(cfg[`${KEY[m] || m}Strategies`].includes(sid), `${k} suivie par son marché`);
    for (const ph of [1, 'funded']) assert.strictEqual(A.riskOf(m, { id: sid, tf: '5m' }, ph), 0.75);
  }
  assert.strictEqual(A.riskOf('nas100', { id: 'n_orb15_t05', tf: '5m' }, 1), 0);
  assert.strictEqual(accountOf({ ...cfg, prime26: false }, 'prime26').enabled, false);
});

test('FTMO Prime 2027 : 4 stratégies Nasdaq / S&P suivies en paper, 1 % par trade', () => {
  const { selectStrategies, tfOf } = require('../src/strategies');
  const A = accountOf(cfg, 'prime27');
  assert.ok(A.enabled && !A.futures && !A.oneTradeDay && A.strategies.length === 4);
  for (const k of A.strategies) {
    const [m, sid] = k.split(':'), st = selectStrategies([sid])[0];
    assert.ok(st && st.id === sid && tfOf(st) === '5m', k);
    assert.ok(cfg[m === 'nas100' ? 'nasStrategies' : `${m}Strategies`].includes(sid), `${k} suivie par son marché`);
    for (const ph of [1, 'funded']) assert.strictEqual(A.riskOf(m, { id: sid, tf: '5m' }, ph), 1);
  }
  assert.strictEqual(A.riskOf('silver', { id: 'n_orb5s_k1', tf: '5m' }, 1), 0);
  assert.strictEqual(accountOf({ ...cfg, prime27: false }, 'prime27').enabled, false);
});

test('Prime 2026 / 2027 : trades pris dans les deux sens (simulés sans filtre de tendance) ; FTMO 1 trade par jour garde le filtre', () => {
  const { createFtmo } = require('../src/ftmoAccount'), { selectStrategies } = require('../src/strategies');
  const T = Date.UTC(2026, 10, 18, 16) / 1000;
  const open = (account, key, side, dir) => {
    const mem = {}, store = { loadJson: (f, d) => mem[f] ?? d, saveJson: (f, v) => { mem[f] = v; }, getMeta: () => null, setMeta: () => {} };
    const c = { ...cfg, ftmoAi: 'off', autoAdapt: false, fillDelaySec: 0, ftmoTrendFilter: true }, [m, sid] = key.split(':');
    mem[`${m}.json`] = { trend: { dir }, accounts: {} };
    const f = createFtmo({ cfg: c, store, account });
    f.onCycle([], {}, T - 60);
    const sl = side === 'long' ? 24900 : 25100;
    f.onCycle([{ type: 'open', market: { id: m, name: m }, strategy: { ...selectStrategies([sid])[0], tf: '5m' }, pos: { side, entry: 25000, sl, initSl: sl, entryT: T } }], { [m]: 25000 }, T);
    const s = f.load();
    return { n: Object.keys(s.open).length, skip: s.trendSkip || 0 };
  };
  for (const [acc, key] of [['prime26', 'nas100:n_wvb05_k1'], ['prime27', 'nas100:n_firsthour_k2']]) {
    assert.strictEqual(accountOf(cfg, acc).trendFilter, false);
    for (const [side, dir] of [['short', 1], ['long', -1], ['long', 0], ['long', 1]]) assert.deepStrictEqual(open(acc, key, side, dir), { n: 1, skip: 0 }, `${acc} ${side}, tendance ${dir}`);
  }
  const k1 = accountOf(cfg, 'ftmo1').strategies.find((k) => k.startsWith('nas100:'));
  assert.deepStrictEqual(open('ftmo1', k1, 'short', 1), { n: 0, skip: 1 });
  assert.deepStrictEqual(open('ftmo1', k1, 'long', 1), { n: 1, skip: 0 });
});
