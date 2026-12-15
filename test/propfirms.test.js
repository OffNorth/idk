// Ancien fonctionnement (positions de nuit permises, tous les comptes actifs) : le nouveau est testé dans test/noovernight.test.js
process.env.NO_OVERNIGHT ??= '0'; process.env.DISABLED_ACCOUNTS ??= 'none'; process.env.ACCOUNTS_100K ??= 'none';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');

const setup = (extra = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'));
  const cfg = { ...require('../src/config'), dataDir: dir, ftmoAi: 'off', lucidAi: 'off', autoAdapt: false, fillDelaySec: 0, ...extra };
  const { Store } = require('../src/store');
  return { cfg, store: new Store(dir) };
};
const strategy = () => require('../src/strategies').selectStrategies(['n_mom10_t05'])[0];
const T0 = Date.UTC(2026, 10, 17, 15) / 1000; // mardi 17/11/2026, séance de New York
const open = (sl = 25900) => ({ type: 'open', market: { id: 'nas100', name: 'Nasdaq 100' }, strategy: strategy(), pos: { side: 'long', entry: 26000, sl, initSl: sl, entryT: T0 } });

test('prop firms futures : 5 comptes (Bulenox, Topstep, Apex, Tradeify, MyFundedFutures), règles propres, contrats MNQ', () => {
  const { cfg } = setup();
  const { accountOf, ftmoAccounts, FIRM_IDS } = require('../src/ftmoAccount');
  assert.deepStrictEqual(FIRM_IDS, ['bulenox', 'topstep', 'apex', 'tradeify', 'mffu', 'mffur', 'mffup', 'lucidpro', 'luciddaily']);
  const ids = ftmoAccounts(cfg).map((a) => a.id);
  for (const id of FIRM_IDS) assert.ok(ids.includes(id), id);
  const b = accountOf(cfg, 'bulenox');
  assert.strictEqual(b.firm, 'Bulenox'); assert.ok(b.futures); assert.strictEqual(b.program.maxUsd, 2500); assert.strictEqual(b.file, 'pf-bulenox.json');
  assert.strictEqual(accountOf(cfg, 'apex').program.windowDays, 30);
  assert.strictEqual(accountOf(cfg, 'topstep').program.bestDay, 55);
  assert.ok(!ftmoAccounts({ ...cfg, propFirms: [] }).some((a) => FIRM_IDS.includes(a.id)), 'PROP_FIRMS vide : coupés');
  // évaluation : intraday au risque de l'évaluation Lucid intraday ; financé : journalières seulement
  const st = strategy();
  assert.ok(b.riskOf('nas100', st, 1) > 1);
  assert.strictEqual(b.riskOf('nas100', st, 'funded'), 0);
});

test('prop firms : perte du jour = positions fermées et journée finie, pas un échec ; Apex : échec après 30 jours', () => {
  const { cfg, store } = setup();
  const { createFtmo } = require('../src/ftmoAccount');
  const f = createFtmo({ cfg, store, account: 'bulenox' });
  f.onCycle([open(25700)], { nas100: 26000 }, T0);
  const n = Object.values(f.load().open)[0].n;
  assert.ok(n >= 1);
  // baisse qui coûte plus que 1 100 $ (perte du jour Bulenox) mais moins que 2 500 $ (perte max)
  const px = 26000 - Math.ceil(1200 / (2 * n));
  const out = f.onCycle([], { nas100: px }, T0 + 600);
  const s = f.load();
  assert.ok(!out.some((x) => x.type === 'fail'), 'pas un échec');
  assert.strictEqual(Object.keys(s.open).length, 0, 'positions fermées');
  assert.strictEqual(s.dayStopDay, s.day);
  f.onCycle([{ ...open(), pos: { ...open().pos, entryT: T0 + 900 } }], { nas100: px }, T0 + 900);
  assert.strictEqual(Object.keys(f.load().open).length, 0, 'plus de trade ce jour-là');
  // Apex : pas réussi en 30 jours → échec
  const a = createFtmo({ cfg, store, account: 'apex' });
  a.onCycle([], { nas100: 26000 }, T0);
  store.saveJson('pf-apex.json', { ...a.load(), startedAt: T0 });
  const res = a.onCycle([], { nas100: 26000 }, T0 + 31 * 86400);
  assert.ok(res.some((x) => x.type === 'fail' && /30 days/.test(x.why)), JSON.stringify(res.map((x) => x.why)));
});

test('Lucid sûre : pas de position intraday un jour de décision de la Fed (LUCID_SAFE_SKIP_EVENTS)', () => {
  const { cfg, store } = setup();
  const { createFtmo, accountOf } = require('../src/ftmoAccount');
  assert.deepStrictEqual(accountOf(cfg, 'lucid5').skipEvents, ['fomc']);
  const FOMC = Date.UTC(2026, 11, 9, 16) / 1000; // 09/12/2026, décision de la Fed
  const f = createFtmo({ cfg, store, account: 'lucid5' });
  f.onCycle([{ ...open(25900), pos: { ...open(25900).pos, entryT: FOMC } }], { nas100: 26000 }, FOMC);
  assert.strictEqual(Object.keys(f.load().open).length, 0, 'pas de trade le jour de la Fed');
  assert.strictEqual(f.load().eventSkip, 1);
  f.onCycle([{ ...open(25900), pos: { ...open(25900).pos, entryT: FOMC + 86400 } }], { nas100: 26000 }, FOMC + 86400);
  assert.strictEqual(Object.keys(f.load().open).length, 1, 'le lendemain : normal');
  const g = createFtmo({ cfg: { ...cfg, lucidSafeSkipEvents: [] }, store, account: 'lucid5' });
  void g;
});

test('Telegram : panneau « 🗂 Comptes » (tiroir) avec un bouton par compte', async () => {
  const { cfg, store } = setup();
  const { render } = require('../src/interactive');
  const out = await render(cfg, store, 'a', 'gold', []);
  assert.ok(out.png && out.png.length > 1000, 'image');
  assert.match(out.caption, /Simulated accounts/);
  const cbs = out.keyboard.inline_keyboard.flat().map((b) => b.callback_data).filter(Boolean);
  for (const k of ['m:f:g', 'm:f:g:l5', 'm:f:g:pb', 'm:f:g:pt', 'm:f:g:pa', 'm:f:g:pr', 'm:f:g:pm']) assert.ok(cbs.includes(k), k);
  const f = await render(cfg, store, 'f', 'gold', ['pb']);
  assert.ok(f.keyboard.inline_keyboard.flat().some((b) => b.callback_data === 'm:a:g'), 'bouton « All accounts » dans le panneau d’un compte');
});

test('FTMO : 1 position au plus dans le même sens par groupe (indices ensemble), g_mom8 retirée', () => {
  const { cfg, store } = setup({ ftmoCombined: true, ftmoMaxSameDir: 1 });
  const { createFtmo, accountOf } = require('../src/ftmoAccount');
  const A = accountOf(cfg, 'gold');
  assert.strictEqual(A.maxSameDir, 1);
  assert.ok(!A.strategies.includes('gold:g_mom8'));
  assert.strictEqual(accountOf(cfg, 'bulenox').maxSameDir || 0, 0, 'pas sur les prop firms');
  const f = createFtmo({ cfg: { ...cfg, ftmoTrendFilter: false }, store, account: 'gold' });
  const S = (id) => require('../src/strategies').selectStrategies([id])[0];
  const ev = (market, sid, side, k) => ({ type: 'open', market: { id: market, name: market }, strategy: S(sid), pos: { side, entry: 26000, sl: side === 'long' ? 25900 : 26100, initSl: side === 'long' ? 25900 : 26100, entryT: T0 + k } });
  f.onCycle([ev('nas100', 'n_noise', 'long', 0)], { nas100: 26000 }, T0);
  f.onCycle([ev('nas100', 'n_orb15', 'long', 60)], { nas100: 26000 }, T0 + 60); // même groupe, même sens → refusé
  let s = f.load();
  assert.strictEqual(Object.keys(s.open).length, 1);
  assert.strictEqual(s.sameDirSkip, 1);
  f.onCycle([ev('gold', 'g_orb30', 'short', 120)], { nas100: 26000, gold: 26000 }, T0 + 120); // or : autre groupe → accepté
  s = f.load();
  assert.strictEqual(Object.keys(s.open).length, 2);
});

test('FTMO réglé pour la vitesse : risque × FTMO_SPEED_MUL pendant le challenge seulement, pas sur les autres comptes', () => {
  const { cfg } = setup({ ftmoCombined: true });
  const { accountOf } = require('../src/ftmoAccount');
  const S = (id) => require('../src/strategies').selectStrategies([id])[0];
  const base = accountOf({ ...cfg, ftmoSpeedMul: 1 }, 'gold'), fast = accountOf({ ...cfg, ftmoSpeedMul: 2.5 }, 'gold');
  for (const [m, st] of [['nas100', S('n_noise')], ['gold', S('down3')], ['btc', null]]) {
    assert.ok(Math.abs(fast.riskOf(m, st, 1) / base.riskOf(m, st, 1) - 2.5) < 1e-9, `${m} : × 2,5 en challenge`);
    assert.strictEqual(fast.riskOf(m, st, 'funded'), base.riskOf(m, st, 'funded'), `${m} : risque normal une fois financé`);
  }
  const c = { ...cfg, ftmoSpeedMul: 2.5 };
  for (const id of ['ftmo6', 'lucid5', 'bulenox']) assert.strictEqual(accountOf(c, id).riskOf('nas100', S('n_mom10_t05'), 1), accountOf({ ...c, ftmoSpeedMul: 1 }, id).riskOf('nas100', S('n_mom10_t05'), 1), `${id} inchangé`);
});

test('Tradeify financé : la perte max n’est jamais bloquée au capital (lockAt null), même après un retrait', () => {
  const { cfg, store } = setup();
  const { createFtmo, accountOf } = require('../src/ftmoAccount');
  const f = createFtmo({ cfg, store, account: 'tradeify' });
  f.forceFunded();
  const file = accountOf(cfg, 'tradeify').file;
  const s = store.loadJson(file, null);
  assert.strictEqual(s.phase, 'funded');
  const maxUsd = f.status({}).program.maxUsd;
  // plus haut de clôture à capital + 3 000 $, puis un retrait
  Object.assign(s, { balance: s.capital + 1000, eodPeak: s.capital + 3000, funded: { ...(s.funded || {}), payouts: [{ t: T0, amount: 2000, trader: 1600 }] } });
  store.saveJson(file, s);
  const floor = f.status({}).floor;
  assert.strictEqual(floor, s.capital + 3000 - maxUsd, `seuil suiveur (${floor}), pas bloqué au capital`);
});

test('tous les comptes simulés sont dans la liste des fichiers recalés au changement de source des cours', () => {
  const { cfg } = setup({ top6: true, lucidSplit: true, lucidCombined: true, lucidDailyEval: true, lucidAggressive: true, lucidSafe: true, lucidParallel: true });
  const { accountOf, ACCOUNT_FILES, FIRM_IDS } = require('../src/ftmoAccount');
  for (const id of ['gold', 'nas100', 'ftmo6', 'lucid', 'lucid2', 'lucid3', 'lucid4', 'lucid5', 'lucid6', 'lucidf', ...FIRM_IDS]) {
    const file = accountOf(cfg, id).file;
    assert.ok(ACCOUNT_FILES.includes(file), `${id} → ${file}`);
  }
});

test('Bulenox top 6 : règles Bulenox, 6 meilleures stratégies au risque du compte Lucid top 6', () => {
  const cfg = { ...setup().cfg, accountTp: {} }; // listes d'origine (sans ACCOUNT_TP)
  const { accountOf, ftmoAccounts, PROP_IDS, ACCOUNT_FILES } = require('../src/ftmoAccount');
  const a = accountOf(cfg, 'bulenox6'), b = accountOf(cfg, 'bulenox'), l6 = accountOf(cfg, 'lucid6');
  assert.ok(PROP_IDS.includes('bulenox6') && ACCOUNT_FILES.includes('pf-bulenox6.json'));
  assert.ok(ftmoAccounts(cfg).some((x) => x.id === 'bulenox6'));
  assert.strictEqual(a.firm, 'Bulenox'); assert.strictEqual(a.program.maxUsd, b.program.maxUsd); assert.strictEqual(a.program.dayStopUsd, 1100);
  assert.deepStrictEqual(a.strategies, cfg.top6LucidStrategies);
  const st = require('../src/strategies').selectStrategies(['n_noise'])[0];
  assert.strictEqual(a.riskOf('nas100', st, 1), l6.riskOf('nas100', st, 1));
  assert.ok(!ftmoAccounts({ ...cfg, bulenoxTop6: false }).some((x) => x.id === 'bulenox6'), 'BULENOX_TOP6=0 : coupé');
});

test('retrait : règle de régularité (meilleur jour du cycle ≤ consistency % du gain du cycle)', () => {
  const { payoutConsistent } = require('../src/ftmo');
  assert.strictEqual(payoutConsistent({}, { a: 900, b: 100 }), true); // pas de règle
  assert.strictEqual(payoutConsistent({ consistency: 50 }, { a: 400, b: 300, c: 300 }), true);
  assert.strictEqual(payoutConsistent({ consistency: 40 }, { a: 500, b: 300, c: 200 }), false); // 50 % > 40 %
  assert.strictEqual(payoutConsistent({ consistency: 50 }, new Map([['a', 600], ['b', -200], ['c', 400]])), false); // 600 > 400
  assert.strictEqual(payoutConsistent({ consistency: 50 }, { a: -100 }), false);
});

test('Bulenox Ultra Prime : règles Bulenox, 3 stratégies en moins, risque × 2,5 en évaluation et × 1,25 en financé', () => {
  const cfg = setup().cfg;
  const { accountOf, ftmoAccounts, PROP_IDS, ACCOUNT_FILES } = require('../src/ftmoAccount');
  const u = accountOf(cfg, 'bulenoxu'), b = accountOf(cfg, 'bulenox');
  assert.ok(PROP_IDS.includes('bulenoxu') && ACCOUNT_FILES.includes('pf-bulenoxu.json'));
  assert.ok(ftmoAccounts(cfg).some((x) => x.id === 'bulenoxu'));
  assert.strictEqual(u.label, 'Bulenox 50K Ultra Prime'); assert.strictEqual(u.firm, 'Bulenox');
  assert.strictEqual(u.program.maxUsd, 2500); assert.strictEqual(u.program.dayStopUsd, 1100); assert.deepStrictEqual(u.program.payout, b.program.payout);
  const drop = ['nas100:n_orb15_t05', 'nas100:n_wvb07_t05', 'gold:g_yieldfall'];
  assert.deepStrictEqual(cfg.ultra.bulenox.drop, drop);
  assert.deepStrictEqual(u.strategies, b.strategies.filter((k) => !drop.includes(k)));
  const [or60, orb15] = require('../src/strategies').selectStrategies(['n_or60_t05', 'n_orb15_t05']);
  const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `${x} ≠ ${y}`);
  assert.ok(b.riskOf('nas100', or60, 'eval') > 0);
  close(u.riskOf('nas100', or60, 'eval'), b.riskOf('nas100', or60, 'eval') * 2.5);
  close(u.riskOf('nas100', or60, 'funded'), b.riskOf('nas100', or60, 'funded') * 1.25);
  assert.strictEqual(u.riskOf('nas100', orb15, 'eval'), 0, 'stratégie retirée : pas de risque');
  assert.ok(!ftmoAccounts({ ...cfg, ultraAccounts: [] }).some((x) => x.id === 'bulenoxu'), 'ULTRA_ACCOUNTS vide : coupé');
});

test('Ultra Prime : un compte par prop firm, objectifs de la base, stratégies retirées', () => {
  const cfg = setup().cfg;
  const { accountOf, ftmoAccounts, ULTRA_IDS, ULTRA_BASE, ACCOUNT_FILES } = require('../src/ftmoAccount');
  assert.strictEqual(ULTRA_IDS.length, 10);
  for (const id of ULTRA_IDS) {
    const u = accountOf(cfg, id), b = accountOf(cfg, ULTRA_BASE[id]), drop = cfg.ultra[ULTRA_BASE[id]].drop;
    assert.ok(ACCOUNT_FILES.includes(`pf-${id}.json`) && /Ultra Prime$/.test(u.label), id);
    assert.ok(ftmoAccounts(cfg).some((x) => x.id === id), `${id} actif`);
    assert.deepStrictEqual(u.strategies, b.strategies.filter((k) => !drop.includes(k)), `${id} : liste de la base moins les retraits`);
    for (const k of drop) assert.ok(b.strategies.includes(k), `${id} : ${k} existe dans la base`);
    assert.deepStrictEqual(u.program, b.program, `${id} : mêmes règles`);
  }
  // topstep : variante d'objectif de la base (…_k15) bien retirée
  assert.ok(!accountOf(cfg, 'topstepu').strategies.includes('nas100:n_crabel7_15_t075_k15'));
});

test('15/12/2026 : compte Bulenox « sélectif » (bulenoxs) : 4 stratégies, 0,75 % intraday, × 15 journalières, même risque financé, feu vert', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true, selectAcct: true };
  const { accountOf, ftmoAccounts, PROP_IDS, ACCOUNT_FILES } = require('../src/ftmoAccount');
  const a = accountOf(cfg, 'bulenoxs'), b = accountOf(cfg, 'bulenox');
  assert.deepStrictEqual(a.strategies, ['nas100:n_crabel7_15_t075_k15', 'eurusd:ibs_k05', 'russell:rsi2', 'nas100:n_orb15_t075']);
  assert.ok(a.firm === 'Bulenox' && a.program.maxUsd === b.program.maxUsd && a.program.dayStopUsd === 1100 && a.tag === 'selective');
  assert.ok(PROP_IDS.includes('bulenoxs') && ACCOUNT_FILES.includes('pf-bulenoxs.json'));
  for (const ph of ['eval', 'funded']) {
    assert.strictEqual(a.riskOf('nas100', { id: 'n_orb15_t075', tf: '5m' }, ph), 0.75);
    assert.strictEqual(a.riskOf('nas100', { id: 'n_crabel7_15_t075_k15', tf: '5m' }, ph), 0.75);
    assert.strictEqual(a.riskOf('russell', { id: 'rsi2', tf: '1d' }, ph), 11.25);
    assert.strictEqual(a.riskOf('nas100', { id: 'n_wvb05_t075', tf: '5m' }, ph), 0, 'hors liste : pas tradée');
  }
  assert.ok(!(cfg.aiObserveAccounts || []).includes('bulenoxs'), 'feu vert actif');
  assert.ok(ftmoAccounts({ ...cfg, propFirms: ['bulenox'] }).some((x) => x.id === 'bulenoxs'), 'actif avec Bulenox');
  assert.ok(!ftmoAccounts({ ...cfg, propFirms: ['bulenox'], selectAcct: false }).some((x) => x.id === 'bulenoxs'), 'SELECT_ACCT=0 le coupe');
});

test('15/12/2026 : comptes sélectifs des autres firmes (+ LucidDaily 100K) : règles de la base, risque par compte, Tradeify écarté', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true, selectAcct: true };
  const { accountOf, ftmoAccounts, SELECT_BASE, PROP_IDS } = require('../src/ftmoAccount');
  const st = { id: 'n_orb15_t075', tf: '5m' }, d = { id: 'rsi2', tf: '1d' };
  for (const [id, base] of Object.entries(SELECT_BASE)) {
    const a = accountOf(cfg, id), b = accountOf(cfg, base);
    assert.ok(PROP_IDS.includes(id) && a.firm === b.firm && a.tag === 'selective' && a.file === `pf-${id}.json`, id);
    assert.deepStrictEqual(a.strategies, cfg.selectStrategies);
    const r = cfg.selectRisk[id];
    for (const ph of ['eval', 'funded']) { assert.strictEqual(a.riskOf('nas100', st, ph), r); assert.strictEqual(a.riskOf('russell', d, ph), r * 15); }
  }
  assert.ok(!SELECT_BASE.tradeifys, 'Tradeify : pas de compte sélectif (moins bon que l\'actuel sur la 2e moitié)');
  assert.strictEqual(cfg.selectRisk.topsteps, 1);
  const L = accountOf(cfg, 'luciddaily100s');
  assert.ok(L.capital === 100_000 && L.program.maxUsd === 3000 && L.program.maxContracts === 60 && L.program.payout.buffer === 3100 && /100K/.test(L.label));
  const on = ftmoAccounts(cfg).filter((x) => x.tag === 'selective').map((x) => x.id);
  assert.ok(on.length >= 1 && on.every((x) => cfg.selectAccounts.includes(x)));
  assert.ok(!ftmoAccounts({ ...cfg, selectAccounts: ['bulenoxs'] }).some((x) => x.id === 'topsteps'), 'SELECT_ACCOUNTS choisit');
});

test('15/12/2026 : comptes sélectifs coupés par défaut (positions de plusieurs jours interdites par les prop firms)', () => {
  const cfg = { ...require('../src/config'), ftmoEnabled: true, lucidEnabled: true };
  const { ftmoAccounts } = require('../src/ftmoAccount');
  assert.strictEqual(cfg.selectAcct, false);
  assert.ok(!ftmoAccounts(cfg).some((x) => x.tag === 'selective'));
});
