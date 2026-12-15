// Ancien fonctionnement (positions de nuit permises, tous les comptes actifs) : le nouveau est testé dans test/noovernight.test.js
process.env.NO_OVERNIGHT ??= '0'; process.env.DISABLED_ACCOUNTS ??= 'none'; process.env.ACCOUNTS_100K ??= 'none';
const test = require('node:test');
const assert = require('node:assert');
const { ruleFor } = require('../src/sizing');

test('taille selon la corrélation : FTMO réduit si le même groupe est ouvert ou à 3 positions ; Lucid inchangé', () => {
  const cfg = { ftmoSizing: 'plusieurs positions → moins', ftmoGroupSizing: true };
  const f = ruleFor(cfg, 'FTMO');
  const st = (markets) => ({ balance: 1e5, capital: 1e5, dayStart: 1e5, target: 10, open: markets.length, openTrades: markets.map((market) => ({ market })) });
  assert.strictEqual(f({ market: 'spx' }, st(['nas100'])), 0.5, 'S&P avec un Nasdaq ouvert');
  assert.strictEqual(f({ market: 'gold' }, st(['nas100'])), 1, 'or avec un Nasdaq ouvert : groupes différents');
  assert.strictEqual(f({ market: 'gold' }, st(['nas100', 'eurusd'])), 1, '2 positions d’autres groupes : taille normale');
  assert.strictEqual(f({ market: 'silver' }, st(['gold', 'nas100', 'eurusd'])), 0.25, 'même groupe et 3 positions');
  assert.strictEqual(ruleFor(cfg, 'Lucid')({ market: 'gold' }, st(['nas100', 'eurusd'])), 0.5, 'Lucid : ancienne règle (2 positions)');
  assert.strictEqual(ruleFor({ ...cfg, ftmoGroupSizing: false }, 'FTMO')({ market: 'spx' }, st(['nas100'])), 1, 'FTMO_GROUP_SIZING=0');
});

test('compte financé : risque selon la marge restante avant la perte max (FUNDED_CUSHION)', () => {
  const { cushionMul } = require('../src/sizing');
  assert.strictEqual(cushionMul(1), 1);
  assert.strictEqual(cushionMul(0.5), 0.5);
  assert.strictEqual(cushionMul(0.1), 0.25, 'au plus bas × 0,25');
  assert.strictEqual(cushionMul(3), 1, 'jamais plus que le risque normal');
  // Compte FTMO financé à mi-chemin de la perte max : taille divisée par 2
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const T0 = Date.UTC(2026, 10, 16, 10) / 1000;
  const notionalAt = (balance, cushion) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cushion-'));
    const cfg = { ...require('../src/config'), ftmoRiskMul: 1, ftmoEvalIntradayMul: 1, ftmoFundedRiskMul: 1, ftmoDayProfitCapPct: 0, ftmoMaxLossesDay: 0, dataDir: dir, ftmoEnabled: true,
      ftmoStrategies: ['gold:x_rsi2'], ftmoCapital: 100000, ftmoRisk: 1, ftmoLeverage: 30, ftmoDayStop: 0, ftmoFeeGold: 0, ftmoFeeNas: 0, ftmoProgram: '2step', ftmoSizing: 'fixe', ftmoAi: 'off', lucidEnabled: false, fundedCushion: cushion };
    const { Store } = require('../src/store'); const store = new Store(dir);
    const { createFtmo } = require('../src/ftmoAccount');
    const f = createFtmo({ cfg, store, account: 'gold' });
    f.forceFunded(T0 - 86400);
    store.saveJson('ftmo.json', { ...f.load(), balance, dayStart: balance, peak: 100000 });
    f.onCycle([{ type: 'open', market: { id: 'gold', name: 'Gold' }, strategy: { id: 'x_rsi2', name: 'Scalp' }, pos: { side: 'long', entry: 2000, sl: 1980, initSl: 1980, entryT: T0 } }], { gold: 2000 }, T0);
    return Object.values(f.load().open)[0]?.notional;
  };
  const full = notionalAt(100000, true), half = notionalAt(95000, true), off = notionalAt(95000, false);
  assert.ok(full > 0 && Math.abs(half / (off) - 0.5) < 0.01, `${full} / ${half} / ${off}`);
});

test('deux évaluations Lucid (LUCID_SPLIT) : intraday seulement / journalières seulement ; le compte financé prend tout', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true, lucidSplit: true, lucidParallel: true, lucidDailyEval: true, lucidIntradayEval: true, lucidCombined: true };
  const { accountOf, ftmoAccounts } = require('../src/ftmoAccount');
  const { selectStrategies } = require('../src/strategies');
  const intra = selectStrategies(['n_mom10_t05'])[0], daily = selectStrategies(['double7'])[0];
  const a = accountOf(cfg, 'lucid'), b = accountOf(cfg, 'lucid2'), f = accountOf(cfg, 'lucidf');
  assert.ok(a.riskOf('nas100', intra, 'eval') > 0 && a.riskOf('spx', daily, 'eval') === 0, 'lucid : intraday seulement');
  assert.ok(b.riskOf('spx', daily, 'eval') > 0 && b.riskOf('nas100', intra, 'eval') === 0, 'lucid2 : journalières seulement');
  assert.ok(f.riskOf('nas100', intra, 'funded') === 0 && f.riskOf('spx', daily, 'funded') > 0, 'financé : journalières seulement (LUCID_FUNDED_DAILY_ONLY)');
  const fAll = accountOf({ ...cfg, lucidFundedDailyOnly: false }, 'lucidf');
  assert.ok(fAll.riskOf('nas100', intra, 'funded') > 0 && fAll.riskOf('spx', daily, 'funded') > 0, 'LUCID_FUNDED_DAILY_ONLY=0 : tout');
  assert.strictEqual(b.dayMgmt, false, 'lucid2 : pas de gestion de la journée');
  assert.strictEqual(accountOf({ ...cfg, lucidDailyDayMgmt: true }, 'lucid2').dayMgmt, true);
  assert.notStrictEqual(a.dayMgmt, false, 'lucid intraday : gestion de la journée gardée');
  assert.deepStrictEqual([a.file, b.file, f.file], ['lucid.json', 'lucid2.json', 'lucid-funded.json']);
  assert.ok(ftmoAccounts(cfg).some((x) => x.id === 'lucid2'));
  const c = accountOf(cfg, 'lucid3');
  assert.ok(c.enabled && c.file === 'lucid3.json' && c.tag === 'combined', 'lucid3 : évaluation fusionnée');
  assert.ok(c.riskOf('nas100', intra, 'eval') > 0 && c.riskOf('spx', daily, 'eval') > 0, 'lucid3 : intraday + journalières');
  assert.notStrictEqual(c.dayMgmt, false, 'lucid3 : gestion de la journée gardée');
  assert.ok(ftmoAccounts(cfg).some((x) => x.id === 'lucid3'));
  assert.ok(!ftmoAccounts({ ...cfg, lucidCombined: false }).some((x) => x.id === 'lucid3'), 'LUCID_COMBINED=0');
  assert.ok(!ftmoAccounts({ ...cfg, lucidSplit: false }).some((x) => x.id === 'lucid3'), 'LUCID_SPLIT=0 : lucid est déjà fusionné');
  assert.ok(!ftmoAccounts({ ...cfg, lucidSplit: false }).some((x) => x.id === 'lucid2'), 'LUCID_SPLIT=0 : une seule évaluation');
  assert.ok(accountOf({ ...cfg, lucidSplit: false }, 'lucid').riskOf('spx', daily, 'eval') > 0);
});

test('Lucid financé : règles du financé (pas de régularité, scaling des contrats, perte max bloquée dès le 1er retrait, 5 retraits)', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lucidf-'));
  const cfg = { ...require('../src/config'), dataDir: dir, ftmoEnabled: true, lucidEnabled: true, lucidSplit: true, lucidParallel: true, lucidFundedDirect: true, fundedCushion: false, ftmoAi: 'off', lucidAi: 'off' };
  const { Store } = require('../src/store'); const store = new Store(dir);
  const { createFtmo } = require('../src/ftmoAccount');
  const f = createFtmo({ cfg, store, account: 'lucidf' });
  const T0 = Date.UTC(2026, 10, 16, 15) / 1000;
  f.onCycle([], { gold: 2000 }, T0); // démarrage direct du compte financé
  const st = f.status({});
  assert.strictEqual(st.s.phase, 'funded');
  assert.strictEqual(st.program.label, 'LucidFlex funded');
  assert.strictEqual(st.program.bestDay, 0, 'pas de règle de régularité');
  assert.strictEqual(st.maxContracts, 20, '20 micros au départ (50K)');
  store.saveJson('lucid-funded.json', { ...f.load(), balance: 51500, dayStart: 51500, eodPeak: 51500 });
  assert.strictEqual(f.status({}).maxContracts, 30, '30 micros dès +1 000 $');
  assert.strictEqual(f.status({}).floor, 49500, 'perte max suiveuse avant le 1er retrait');
  store.saveJson('lucid-funded.json', { ...f.load(), funded: { since: T0, payouts: [{ t: T0, amount: 600, trader: 540 }] } });
  assert.strictEqual(f.status({}).floor, 50100, 'bloquée à capital + 100 $ dès le 1er retrait');
});

test('Lucid financé : risque × LUCID_FUNDED_RISK_MUL (2 par défaut), évaluation inchangée', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true, lucidSplit: false, lucidParallel: true, lucidFundedRiskMul: 2, lucidFundedDailyOnly: false };
  const { accountOf } = require('../src/ftmoAccount');
  const { selectStrategies } = require('../src/strategies');
  const daily = selectStrategies(['double7'])[0], intra = selectStrategies(['n_mom10_t05'])[0];
  const f = accountOf(cfg, 'lucidf'), e = accountOf({ ...cfg, lucidFundedRiskMul: 1 }, 'lucidf');
  assert.ok(Math.abs(f.riskOf('spx', daily, 'funded') - 2 * e.riskOf('spx', daily, 'funded')) < 1e-9);
  assert.ok(Math.abs(f.riskOf('nas100', intra, 'funded') - 2 * e.riskOf('nas100', intra, 'funded')) < 1e-9);
  assert.strictEqual(f.riskOf('spx', daily, 'eval'), e.riskOf('spx', daily, 'eval'), 'évaluation inchangée');
});

test('Lucid financé : × LUCID_FUNDED_RISK_MUL jusqu\'au 1er retrait, puis × LUCID_FUNDED_RISK_MUL_AFTER', () => {
  const cfg = require('../src/config');
  const { lucidAfterPayoutMul } = require('../src/ftmoAccount');
  assert.strictEqual(cfg.lucidFundedRiskMul, 3);
  assert.strictEqual(cfg.lucidFundedRiskMulAfter, 1);
  assert.ok(Math.abs(lucidAfterPayoutMul(cfg) - 1 / 3) < 1e-9, 'après le 1er retrait : × 1 au lieu de × 3');
  assert.strictEqual(lucidAfterPayoutMul({ lucidFundedRiskMul: 2, lucidFundedRiskMulAfter: 2 }), 1);
  // Simulateur : le multiplicateur dépend du nombre de retraits vus par la règle de taille
  const { runPhase } = require('../src/ftmo');
  const seen = [];
  const t0 = Date.UTC(2025, 0, 6, 15) / 1000;
  const trades = [0, 1, 2].map((k) => ({ entryT: t0 + k * 86400, exitT: t0 + k * 86400 + 3600, entry: 100, initSl: 99, pnlPct: 2, riskPct: 1 }));
  runPhase(trades, { capital: 50_000, target: Infinity, dailyPct: Infinity, maxLossUsd: 2000, minDays: 0, sizer: (t, st) => { seen.push(st.paid); return 1; },
    payout: ({ balance, capital }) => (balance - capital > 500 ? 600 : 0) });
  assert.deepStrictEqual(seen, [0, 1, 2], 'nombre de retraits transmis à la règle de taille');
});

test('Lucid : pas de position inverse d\'un compte Lucid à l\'autre (LUCID_NO_CROSS_HEDGE)', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const { Store } = require('../src/store');
  const { createFtmo } = require('../src/ftmoAccount');
  const { selectStrategies } = require('../src/strategies');
  const T0 = Date.UTC(2026, 10, 17, 15) / 1000;
  const strategy = selectStrategies(['n_mom10_t05'])[0];
  const market = { id: 'nas100', name: 'Nasdaq 100' };
  const run = (cross) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xhedge-'));
    const store = new Store(dir);
    const cfg = { ...require('../src/config'), dataDir: dir, ftmoEnabled: true, lucidEnabled: true, lucidSplit: true, lucidParallel: true, lucidFundedDirect: false, lucidDailyEval: true, lucidIntradayEval: true,
      ftmoAi: 'off', lucidAi: 'off', autoAdapt: false, lucidNoCrossHedge: cross };
    // L'évaluation journalière tient un achat Nasdaq
    const d = createFtmo({ cfg, store, account: 'lucid2' });
    const s2 = d.load();
    s2.open = { 'nas100:rsi2:1': { market: 'nas100', sid: 'rsi2', side: 'long', entry: 26000, sl: 25500, initSl: 25500, entryT: T0 - 86400, n: 2, notional: 104000 } };
    store.saveJson('lucid2.json', s2);
    // L'évaluation intraday reçoit une vente Nasdaq
    const l = createFtmo({ cfg, store, account: 'lucid' });
    const out = l.onCycle([{ type: 'open', market, strategy, pos: { side: 'short', entry: 26000, sl: 26100, initSl: 26100, entryT: T0 } }], { nas100: 26000 }, T0);
    return { opened: out.some((x) => x.type === 'open'), s: l.load() };
  };
  const on = run(true);
  assert.strictEqual(on.opened, false, 'vente refusée : achat ouvert sur un autre compte Lucid');
  assert.strictEqual(on.s.skippedCross, 1);
  assert.strictEqual(run(false).opened, true, 'LUCID_NO_CROSS_HEDGE=0 : la vente passe');
});

test('Lucid : LUCID_FUNDED_STRATEGIES (russell:rsi2) sur le compte financé seulement', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true };
  const { accountOf } = require('../src/ftmoAccount');
  assert.ok(accountOf(cfg, 'lucidf').strategies.includes('russell:rsi2'));
  for (const id of ['lucid', 'lucid2', 'lucid3']) assert.ok(!accountOf(cfg, id).strategies.includes('russell:rsi2'), `${id} : pas de russell:rsi2`);
  assert.ok(cfg.russellStrategies.includes('rsi2'), 'suivie en paper');
});

test('messages HTML longs : coupés entre deux lignes, jamais au milieu d\'une balise', () => {
  const { splitHtml, truncHtml } = require('../src/htmlSplit');
  const block = (i) => `<b>Strategy ${i}</b> (<code>s${i}</code>)\n${'x'.repeat(300)}`;
  const text = Array.from({ length: 40 }, (_, i) => block(i)).join('\n\n');
  const parts = splitHtml(text, 4000);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 4000));
  for (const p of parts) assert.strictEqual((p.match(/<b>/g) || []).length, (p.match(/<\/b>/g) || []).length, 'balises fermées');
  assert.strictEqual(parts.join('\n'), text, 'rien de perdu');
  const t = truncHtml(text, 4096);
  assert.ok(t.length <= 4096 && t.endsWith('…') && (t.match(/<b>/g) || []).length === (t.match(/<\/b>/g) || []).length);
});

test('FTMO : intraday dans le sens de la tendance journalière seulement, journée verrouillée à +5 %', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const { dailyTrend } = require('../src/gold');
  const now = Date.UTC(2026, 10, 20) / 1000;
  const up = Array.from({ length: 260 }, (_, i) => ({ t: now - (261 - i) * 86400, c: 100 + i }));
  assert.strictEqual(dailyTrend(up, now).dir, 1);
  assert.strictEqual(dailyTrend(up.map((k, i) => ({ ...k, c: 400 - i })), now).dir, -1);
  assert.strictEqual(dailyTrend(up.slice(-100), now), null, 'pas assez d\'historique');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trend-'));
  const { Store } = require('../src/store'); const store = new Store(dir);
  const cfg = { ...require('../src/config'), dataDir: dir, ftmoEnabled: true, ftmoCombined: false, ftmoStrategies: ['gold:g_orb30'], ftmoAi: 'off', lucidEnabled: false, autoAdapt: false, ftmoTrendFilter: true, ftmoDayLockPct: 5, fillDelaySec: 0 };
  const { createFtmo } = require('../src/ftmoAccount');
  const T0 = Date.UTC(2026, 10, 16, 10) / 1000;
  const pos = (side, k) => ({ side, entry: 4000, sl: side === 'long' ? 3990 : 4010, initSl: side === 'long' ? 3990 : 4010, entryT: T0 + k });
  store.saveJson('gold.json', { trend: { dir: 1 }, accounts: {} });
  const f = createFtmo({ cfg, store });
  const ev = (side, k) => ({ type: 'open', market: { id: 'gold', name: 'Or' }, strategy: { id: 'g_orb30', name: 'ORB', tf: '5m' }, pos: pos(side, k) });
  f.onCycle([ev('short', 0)], { gold: 4000 }, T0);
  assert.strictEqual(Object.keys(f.load().open).length, 0, 'vente contre la tendance haussière refusée');
  assert.strictEqual(f.load().trendSkip, 1);
  f.onCycle([ev('long', 60)], { gold: 4000 }, T0 + 60);
  assert.strictEqual(Object.keys(f.load().open).length, 1, 'achat dans la tendance pris');
  // Le cours monte : le gain du jour dépasse +5 % → positions fermées
  f.onCycle([], { gold: 4000 * 1.5 }, T0 + 120);
  assert.strictEqual(Object.keys(f.load().open).length, 0, 'journée verrouillée');
  assert.strictEqual(f.load().dayLocked, 1);
});

test('Lucid : 2e évaluation intraday au risque × 5 (LUCID_AGGRESSIVE), évaluation journalière coupée par défaut', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true, lucidSplit: true, lucidAggressive: true, lucidIntradayEval: true };
  const { accountOf, ftmoAccounts } = require('../src/ftmoAccount');
  const { selectStrategies } = require('../src/strategies');
  const intra = selectStrategies(['n_mom10_t05'])[0], daily = selectStrategies(['double7'])[0];
  const a = accountOf(cfg, 'lucid'), x = accountOf(cfg, 'lucid4');
  const ids = ftmoAccounts(cfg).map((q) => q.id);
  assert.ok(ids.includes('lucid4') && !ids.includes('lucid2'), ids.join(','));
  assert.ok(Math.abs(x.riskOf('nas100', intra, 'eval') / a.riskOf('nas100', intra, 'eval') - 5 / 3) < 1e-9, 'risque × 5 au lieu de × 3');
  assert.strictEqual(x.riskOf('spx', daily, 'eval'), 0, 'intraday seulement');
  assert.strictEqual(x.maxLosses, 2);
  assert.strictEqual(x.file, 'lucid4.json');
  assert.ok(ftmoAccounts({ ...cfg, lucidDailyEval: true }).some((q) => q.id === 'lucid2'), 'LUCID_DAILY_EVAL=1');
  assert.ok(!ftmoAccounts({ ...cfg, lucidAggressive: false }).some((q) => q.id === 'lucid4'), 'LUCID_AGGRESSIVE=0');
  // évaluation « sûre » : risque × 1,5 au lieu de × 3, 1 perte par jour
  const y = accountOf(cfg, 'lucid5');
  assert.ok(ftmoAccounts(cfg).some((q) => q.id === 'lucid5'));
  assert.ok(Math.abs(y.riskOf('nas100', intra, 'eval') / a.riskOf('nas100', intra, 'eval') - 0.5) < 1e-9);
  assert.strictEqual(y.riskOf('spx', daily, 'eval'), 0);
  assert.strictEqual(y.maxLosses, 1);
  assert.strictEqual(y.riskOf('nasx', { id: 'x_vp1x', tf: '5m' }, 'eval') > 0, true, 'avec le Nasdaq hors séance');
});

test('01/12/2026 : évaluations intraday, ×5 et combinée arrêtées ; comptes « Top 6 » FTMO et Lucid', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true, lucidSplit: true, accountTp: {} }; // listes d'origine (sans ACCOUNT_TP)
  const { accountOf, ftmoAccounts } = require('../src/ftmoAccount');
  const { selectStrategies } = require('../src/strategies');
  const ids = ftmoAccounts(cfg).map((a) => a.id);
  for (const id of ['lucid', 'lucid3', 'lucid4', 'lucid2']) assert.ok(!ids.includes(id), `${id} arrêtée`);
  for (const id of ['gold', 'ftmo6', 'lucid5', 'lucid6', 'lucidf']) assert.ok(ids.includes(id), `${id} active`);
  const f6 = accountOf(cfg, 'ftmo6'), l6 = accountOf(cfg, 'lucid6');
  assert.deepStrictEqual(f6.strategies, [...cfg.top6Strategies.map((k) => k.replace(/:g_orb30$/, ':g_orb30_t2')), 'tsla:n_gapgo'], 'Top 6 FTMO + Tesla');
  assert.deepStrictEqual(l6.strategies, cfg.top6LucidStrategies.map((k) => (k === 'nas100:n_orb15' ? 'nas100:n_orb15_t075' : k)), 'Lucid : pas de Tesla, n_orb15 à 0,75 R');
  assert.ok(accountOf(cfg, 'bulenox6').strategies.includes('nas100:n_orb15'), 'Bulenox top 6 : n_orb15 originale');
  assert.ok(accountOf({ ...cfg, lucid6Orb15T075: false }, 'lucid6').strategies.includes('nas100:n_orb15'), 'LUCID6_ORB15_T075=0 : originale');
  assert.ok(cfg.nasStrategies.includes('n_orb15_t075'), 'variante calculée par le bot');
  assert.ok(l6.strategies.includes('nas100:n_noise_t1'), 'Lucid top 6 : n_noise avec objectif 1 R');
  assert.ok(!l6.strategies.some((k) => /g_orb30/.test(k)) && f6.strategies.includes('gold:g_orb30_t2'), 'g_orb30 retirée de Lucid/Bulenox top 6, gardée sur FTMO top 6 (objectif 2 R)');
  assert.ok(accountOf({ ...cfg, top6LucidStrategies: [...cfg.top6LucidStrategies, 'gold:g_orb30_t1'] }, 'lucid6').strategies.includes('gold:g_orb30_t1'), 'liste modifiable');
  assert.ok(f6.strategies.includes('nas100:n_noise') && !f6.strategies.includes('nas100:n_noise_t1'), 'FTMO top 6 : originales');
  assert.ok(f6.riskOf('tsla', selectStrategies(['n_gapgo'])[0], 1) > 0, 'Tesla tradé sur le Top 6 FTMO');
  const st = (s) => selectStrategies([s])[0];
  assert.strictEqual(f6.riskOf('nas100', st('n_noise'), 1), accountOf(cfg, 'gold').riskOf('nas100', st('n_noise'), 1), 'même risque que le compte FTMO');
  assert.strictEqual(f6.riskOf('nas100', st('n_mom10'), 1), 0, 'hors du top 6');
  assert.strictEqual(l6.riskOf('gold', st('g_mom8'), 1), 0.6, 'or à 0,6 % (300 $ sur 50 000 $) sur Lucid top 6');
  assert.strictEqual(l6.riskOf('nas100', st('n_noise_t1'), 1), 1, 'Nasdaq à 1 % (500 $ sur 50 000 $) sur Lucid top 6');
  assert.strictEqual(accountOf({ ...cfg, top6RiskGoldPct: null, top6RiskNasPct: null }, 'lucid6').riskOf('gold', st('g_mom8'), 1), cfg.lucidEvalGoldRisk, 'TOP6_RISK_*=0 : ancien risque de l\'or');
  assert.strictEqual(l6.file, 'lucid6.json'); assert.strictEqual(f6.file, 'ftmo6.json');
});

test('comptes de comparaison top 6+4 : Lucid et Bulenox avec 4 stratégies Nasdaq de plus, mêmes risques', () => {
  const cfg = { ...require('../src/config'), accountEvalMul: {}, accountFundedMul: {}, accountTp: {} }; // risques et listes de base (sans ACCOUNT_EVAL_MUL / ACCOUNT_FUNDED_MUL / ACCOUNT_TP)
  const { accountOf, ftmoAccounts, PROP_IDS, ACCOUNT_FILES } = require('../src/ftmoAccount');
  const { selectStrategies } = require('../src/strategies');
  const st = (s) => selectStrategies([s])[0];
  for (const [id, base] of [['lucid10', 'lucid6'], ['bulenox10', 'bulenox6']]) {
    const a = accountOf(cfg, id), b = accountOf(cfg, base);
    const orig = (k) => k.replace(/:n_orb15_t075$/, ':n_orb15'); // 11/12/2026 : n_orb15 à 0,75 R sur Lucid top 6 seulement
    assert.deepStrictEqual(a.strategies, [...new Set([...b.strategies.map(orig).filter((k) => k !== 'gold:g_usdlead'), ...cfg.top10Extra])], `${id} = ${base} − g_usdlead + extras`);
    assert.ok(a.strategies.includes('nas100:n_orb15') && !a.strategies.includes('nas100:n_orb15_t075'), `${id} : n_orb15 originale`);
    assert.strictEqual(a.strategies.length, b.strategies.length + 4);
    // 09/12/2026 : le dollar et l'argent mènent l'or sur le top 6, l'argent seul sur le top 6+4, or à 0,6 %
    // 10/12/2026 : g_usdlead / g_aglead retirées (décalage d'heure de l'or)
    assert.ok(![...a.strategies, ...b.strategies].some((k) => /g_(usd|ag)lead/.test(k)));
    assert.strictEqual(a.riskOf('gold', st('g_mom8'), 1), 0.6);
    assert.ok(a.enabled && PROP_IDS.includes(id) && ACCOUNT_FILES.includes(`pf-${id}.json`));
    assert.strictEqual(a.riskOf('nas100', st('n_noise_t1'), 1), b.riskOf('nas100', st('n_noise_t1'), 1), 'même risque que le top 6');
    assert.strictEqual(a.riskOf('nas100', st('n_orb10l_t075'), 1), 1, 'extras : Nasdaq 1 %');
    assert.strictEqual(b.riskOf('nas100', st('n_orb10l_t075'), 1), 0, 'le top 6 ne prend pas les extras');
    assert.ok(ftmoAccounts(cfg).some((x) => x.id === id));
  }
  assert.ok(!accountOf({ ...cfg, top10: false }, 'lucid10').enabled, 'TOP10=0 coupe les comptes');
});

test('08/12/2026 : compte « Claude » (Lucid 50K, stratégies choisies par Claude)', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true, accountEvalMul: {}, accountFundedMul: {} };
  const { accountOf, ftmoAccounts } = require('../src/ftmoAccount');
  const c = accountOf(cfg, 'lucidc');
  assert.deepStrictEqual(c.strategies, ['nas100:n_orb10l_t075', 'nas100:n_wvb05_t075', 'russell:rsi2', 'spx:rsi2']); // 10/12/2026 : g_usdlead / g_aglead retirées
  assert.strictEqual(c.file, 'pf-lucidc.json');
  assert.strictEqual(c.riskOf('gold', { id: 'g_usdlead', tf: '5m' }, 'eval'), 0, '10/12/2026 : plus d\'or sur le compte Claude');
  assert.strictEqual(c.riskOf('nas100', { id: 'n_orb10l_t075', tf: '5m' }, 'funded'), 1.75, '09/12/2026 : financé × 1 (Monte Carlo 1 an)');
  assert.ok(Math.abs(accountOf({ ...cfg, claudeFundedMul: 0.33 }, 'lucidc').riskOf('nas100', { id: 'n_orb10l_t075', tf: '5m' }, 'funded') - 1.75 * 0.33) < 1e-9, 'CLAUDE_FUNDED_MUL=0.33 : réduit');
  assert.ok(ftmoAccounts(cfg).some((a) => a.id === 'lucidc'), 'actif par défaut');
  assert.strictEqual(c.riskOf('nas100', { id: 'n_orb10l_t075', tf: '5m' }, 'eval'), 1.75, 'Nasdaq intraday 1,75 %');
  assert.strictEqual(c.riskOf('nas100', { id: 'n_noise_t1', tf: '5m' }, 'eval'), 0, 'stratégie hors liste : pas prise');
  assert.ok(!ftmoAccounts({ ...cfg, claudeAcct: false }).some((a) => a.id === 'lucidc'), 'CLAUDE_ACCT=0 le coupe');
});

test('09/12/2026 : prop firms financées au risque × 1 (Tradeify × 0,5), Monte Carlo sur 1 an', () => {
  const { FIRM_RULES } = require('../src/ftmoAccount');
  for (const id of ['bulenox', 'topstep', 'apex', 'mffu']) assert.strictEqual(FIRM_RULES[id].fundedMul, 1, id);
  assert.strictEqual(FIRM_RULES.tradeify.fundedMul, 0.5);
});

test('09/12/2026 : « version prudente » : risque × par compte en évaluation / une fois financé (ACCOUNT_EVAL_MUL / ACCOUNT_FUNDED_MUL)', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true };
  const base = { ...cfg, accountEvalMul: {}, accountFundedMul: {} };
  const { accountOf } = require('../src/ftmoAccount');
  const { selectStrategies } = require('../src/strategies');
  const st = (s) => selectStrategies([s])[0];
  assert.deepStrictEqual(cfg.accountEvalMul, { bulenox: 1.5, tradeify: 1.5, bulenox6: 1.5, bulenox10: 1.5, lucidc: 1.5, bulenoxu: 3.75, topstepu: 3, apexu: 3, tradeifyu: 2.25, mffuu: 3, mffuru: 3, mffupu: 3, lucidprou: 3, luciddailyu: 3, lucidu: 2 });
  assert.deepStrictEqual(cfg.accountFundedMul, { bulenox: 1.5, tradeify: 1.5, bulenox6: 1.5, bulenox10: 1.5, lucidc: 1.5, bulenoxu: 1.875, topstepu: 3, apexu: 2.5, tradeifyu: 1.5, mffuu: 2.5, mffuru: 2.5, mffupu: 3, lucidprou: 1.25, luciddailyu: 1.5, lucidu: 1.25, topstep: 2, apex: 2, mffu: 2, mffur: 2, mffup: 2 });
  const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg} : ${a} ≠ ${b}`);
  const n = { id: 'n_orb10l_t075', tf: '5m' };
  close(accountOf(cfg, 'lucidc').riskOf('nas100', n, 'eval'), 1.75 * 1.5, 'Claude évaluation × 1,5');
  close(accountOf(cfg, 'lucidc').riskOf('nas100', n, 'funded'), 1.75 * 1.5, 'Claude financé × 1,5');
  const daily = st('rsi2') || { id: 'rsi2', tf: '1d' };
  for (const [id, e, f] of [['topstep', 1, 2], ['apex', 1, 2], ['mffu', 1, 2], ['bulenox', 1.5, 1.5], ['tradeify', 1.5, 1.5]]) {
    const a = accountOf(cfg, id), b = accountOf(base, id);
    close(a.riskOf('russell', daily, 'funded'), b.riskOf('russell', daily, 'funded') * f, `${id} financé`);
    close(a.riskOf('nas100', st('n_noise_t1'), 'eval'), b.riskOf('nas100', st('n_noise_t1'), 'eval') * e, `${id} évaluation`);
  }
  for (const id of ['bulenox6', 'bulenox10']) close(accountOf(cfg, id).riskOf('gold', st('g_mom8'), 'eval'), 0.9, `${id} or 0,6 % × 1,5`);
  for (const id of ['lucid6', 'lucid10', 'ftmo6', 'gold', 'lucid5']) {
    const a = accountOf(cfg, id), b = accountOf(base, id);
    for (const ph of ['eval', 'funded']) assert.strictEqual(a.riskOf('nas100', st('n_noise_t1'), ph), b.riskOf('nas100', st('n_noise_t1'), ph), `${id} inchangé`);
  }
});

test('10/12/2026 : compte « extrême » (Lucid 50K) : risque × 4 mais jamais plus de 1 000 $ perdus sur un trade, 1 perte par jour', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true };
  const { accountOf, ftmoAccounts, PROP_IDS, ACCOUNT_FILES } = require('../src/ftmoAccount');
  const x = accountOf(cfg, 'lucidx');
  assert.deepStrictEqual(x.strategies, [...cfg.claudeStrategies, 'nas100:n_orb30l_t075', 'nas100:n_wvb07_t05']);
  assert.strictEqual(x.file, 'pf-lucidx.json'); assert.strictEqual(x.maxLosses, 1);
  assert.ok(PROP_IDS.includes('lucidx') && ACCOUNT_FILES.includes('pf-lucidx.json'));
  for (const ph of ['eval', 'funded']) {
    for (const [m, id, tf] of [['nas100', 'n_orb10l_t075', '5m'], ['russell', 'rsi2', '1d'], ['nas100', 'n_wvb07_t05', '5m']]) {
      const usd = (x.riskOf(m, { id, tf }, ph) * 50_000) / 100;
      assert.ok(usd > 0 && usd <= 1000 + 1e-9, `${m}:${id} ${ph} : ${usd} $ ≤ 1 000 $ (perte max du compte 2 000 $)`);
    }
  }
  assert.ok(Math.abs((x.riskOf('nas100', { id: 'n_orb10l_t075', tf: '5m' }, 'eval') * 50_000) / 100 - 1000) < 1e-6, 'Nasdaq 1,75 % × 4 plafonné à 1 000 $');
  assert.ok(ftmoAccounts(cfg).some((a) => a.id === 'lucidx'), 'actif par défaut');
  assert.ok(!ftmoAccounts({ ...cfg, extremeAcct: false }).some((a) => a.id === 'lucidx'), 'EXTREME_ACCT=0 le coupe');
});

test('n_orb15_t075 : variante de n_orb15 (même famille, même unité de temps)', () => {
  const { selectStrategies } = require('../src/strategies');
  const [a, b] = [selectStrategies(['n_orb15'])[0], selectStrategies(['n_orb15_t075'])[0]];
  assert.ok(a && b && b.id === 'n_orb15_t075' && b.tf === a.tf && b.evaluate !== a.evaluate);
});

test('11/12/2026 : compte « 1 trade par jour » (lucid1) : stratégies du top 6 Lucid, risque × 2,5, IA en observation', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true, accountTp: {} };
  const { accountOf, ftmoAccounts, PROP_IDS, ACCOUNT_FILES } = require('../src/ftmoAccount');
  const a = accountOf(cfg, 'lucid1'), l6 = accountOf(cfg, 'lucid6');
  assert.deepStrictEqual(a.strategies, l6.strategies);
  assert.ok(a.strategies.includes('nas100:n_orb15_t075'));
  assert.ok(a.oneTradeDay && a.file === 'pf-lucid1.json' && PROP_IDS.includes('lucid1') && ACCOUNT_FILES.includes('pf-lucid1.json'));
  for (const ph of ['eval', 'funded']) for (const [m, id] of [['nas100', 'n_orb15_t075'], ['gold', 'g_mom8']]) {
    const st = { id, tf: '5m' };
    assert.ok(Math.abs(a.riskOf(m, st, ph) - 2.5 * l6.riskOf(m, st, ph)) < 1e-9 && a.riskOf(m, st, ph) > 0, `${m}:${id} ${ph} × 2,5`);
  }
  assert.ok(cfg.aiObserveAccounts.includes('lucid1'), 'testé sans le feu vert : avis seulement');
  assert.ok(ftmoAccounts(cfg).some((x) => x.id === 'lucid1'), 'actif par défaut');
  assert.ok(!ftmoAccounts({ ...cfg, oneDayAcct: false }).some((x) => x.id === 'lucid1'), 'ONE_DAY_ACCT=0 le coupe');
});

test('12/12/2026 : objectif de gain par compte (ACCOUNT_TP) : variante « …_kK », même entrée, risque de l\'origine, origine plus tradée', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true };
  const { accountOf } = require('../src/ftmoAccount');
  const { selectStrategies } = require('../src/strategies');
  const off = { ...cfg, accountTp: {} };
  // réglages par défaut
  const want = { lucid6: ['nas100:n_crabel4_t05_k15'], bulenox6: ['nas100:n_orb15_k1', 'nas100:n_crabel4_t05_k15'], mffu: ['eurusd:ibs_k05', 'nas100:n_orb10l_t075_k1', 'nas100:n_crabel7_15_t075_k15'],
    lucid1: ['nas100:n_orb15_t075_k1', 'gold:g_mom8_k2', 'nas100:n_crabel4_t05_k1'], lucid10: ['nas100:n_orb10l_t075_k1', 'nas100:n_noise_t1_k2', 'gold:g_mom8_k15'],
    lucid: ['nas100:n_crabel7_15_t075_k15'], topstep: ['nas100:n_orb10l_t075_k1', 'nas100:n_crabel7_15_t075_k15'], apex: ['nas100:n_orb10l_t075_k1', 'nas100:n_crabel7_15_t075_k15'] };
  for (const [id, list] of Object.entries(want)) {
    const a = accountOf(cfg, id), b = accountOf(off, id);
    for (const v of list) {
      const [m, sid] = v.split(':'), o = sid.replace(/_k\d+$/, '');
      assert.ok(a.strategies.includes(v) && !a.strategies.includes(`${m}:${o}`), `${id} : ${v} remplace ${o}`);
      assert.ok(b.strategies.includes(`${m}:${o}`), `${id} : ${o} sans ACCOUNT_TP`);
      const tf = selectStrategies([o])[0].tf;
      for (const ph of ['eval', 'funded']) {
        assert.strictEqual(a.riskOf(m, { id: sid, tf }, ph), b.riskOf(m, { id: o, tf }, ph), `${id} ${v} ${ph} : risque de l'origine`);
        assert.strictEqual(a.riskOf(m, { id: o, tf }, ph), 0, `${id} ${o} ${ph} : plus tradée`);
      }
      assert.ok(cfg[`${m === 'nas100' ? 'nas' : m}Strategies`].includes(sid), `${sid} calculée par le bot`);
    }
  }
  for (const id of ['tradeify', 'lucidc', 'bulenox', 'bulenox10']) assert.deepStrictEqual(accountOf(cfg, id).strategies, accountOf(off, id).strategies, `${id} inchangé`);
  // la variante : même entrée et même stop, gain pris à K × le risque
  const v = selectStrategies(['n_orb15_k1'])[0], s = selectStrategies(['n_orb15'])[0];
  assert.ok(v && v.id === 'n_orb15_k1' && v.tf === s.tf && v.tpK === 1 && v.tpOf === 'n_orb15');
  assert.strictEqual(selectStrategies(['n_orb15_k3']).length, 0, 'K hors liste refusé');
  // l'IA boosting voit la variante comme l'origine
  const { predict } = require('../src/aiGbm');
  if (predict) {
    const model = { sids: ['nas100:n_orb15'], markets: ['nas100'], base: 0, trees: [{ is_leaf: [0, 1, 1], feature_idx: [0], missing_go_to_left: [1], is_categorical: [0], num_threshold: [0.5], left: [1], right: [2], value: [0, -1, 1], bits: [], bitset_idx: [] }] };
    assert.strictEqual(predict(model, [], 'nas100:n_orb15_k1', 'nas100'), predict(model, [], 'nas100:n_orb15', 'nas100'));
  }
});
