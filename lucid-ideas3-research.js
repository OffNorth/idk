#!/usr/bin/env node
/**
 * Idées Lucid, 3e série (npm run lucid-ideas3, 27/11/2026), réglages actuels : évaluation intraday (risque × 3, journée
 * finie à +750 $ ou après 1 perte), évaluation journalière (sans gestion de la journée), évaluation combinée, compte
 * financé journalières seulement à risque × 2, règles officielles du financé.
 *   1. Financé : journée finie dès +150 $ (jour gagnant qui compte pour le retrait), +200 / +300 $.
 *   2. Financé : risque × 2 jusqu'au 1er retrait puis × 1 (et l'inverse).
 *   3. Évaluations : risque × la marge restante avant la perte max (coussin, plancher 0,25 / 0,5).
 *   4. Évaluations : plafond du jour 30 / 35 / 40 % de l'objectif, ou calculé avec la règle des 40 %.
 *   5. Évaluations : dernière ligne droite, risque réduit à ce qu'il faut pour finir.
 *   6. Pause d'une stratégie qui décroche (N pertes de suite, ou sous sa moyenne récente), reprise après un gain fictif.
 *   7. Risque selon la volatilité (distance du stop, basée sur l'ATR, comparée aux 20 trades précédents).
 *   8. Rachat d'une évaluation différé après un échec (pause fixe, ou attendre que les stratégies repartent).
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const cfg = require('./src/config');
const { backtest } = require('./src/gold');
const { aggregate } = require('./src/history');
const { challengeStats, runPhase, fundedRun, cmeDay, rStats } = require('./src/ftmo');
const { RULES } = require('./src/sizing');
const { buildTrades } = require('./src/ftmoTrades');
const { accountOf } = require('./src/ftmoAccount');
const { selectStrategies } = require('./src/strategies');
const { nySession } = require('./src/oanda');
const { polygonBars } = require('./src/polygon');
const { cachedYahoo } = require('./src/yahoo');
const { metalsOpen } = require('./src/binance');

const CACHE = path.join(__dirname, 'data', 'research');
const Y = (y, m = 1) => Date.UTC(y, m - 1, 1) / 1000;
const DAY = 86400;
const sgn = (x, d = 2) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`;
const offC = new Map();
const nyOff = (t) => { const d = Math.floor(t / DAY); if (!offC.has(d)) { const s = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(new Date((d * DAY + 61200) * 1000)).find((p) => p.type === 'timeZoneName').value; offC.set(d, (Number((s.match(/GMT([+-]\d+)/) || [])[1]) || -5) * 3600); } return offC.get(d); };
const nyHour = (t) => Math.floor(((t + nyOff(t)) % DAY) / 3600);
const nyDay = (t) => Math.floor((t + nyOff(t)) / DAY);
const stopPct = (t) => (Math.abs(t.entry - t.initSl) / t.entry) * 100;
const R = (t) => t.pnlPct / stopPct(t);
const CLUSTER = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', googl: 'idx', pltr: 'idx', lly: 'idx', ba: 'idx', gold: 'metal', silver: 'metal', eurusd: 'fx', tlt: 'bond' };
const STOCKS = { tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA' };

(async () => {
  /* ---------- Comptes actuels (comme npm run ideas) + actions intraday du compte FTMO ---------- */
  const { all, q5, daily: DLY } = await buildTrades(cfg, CACHE, { withLucid: true });
  const qs = nySession(aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60));
  const strat = (sid) => { const [m, id] = sid.split(':'); return [m, selectStrategies([id])[0] || { id, tf: '1d' }]; };
  const nyRun = (bars, s, sid, m, mult, fee, feePct = 0.003, fin = 6) => backtest({ ...s, compute: (c, sec) => s.compute(c, sec, 'nas100') }, bars, { size: 1000, feePct, financingPct: fin, barSec: 300, market: 'nas100' }).list
    .map((t) => ({ ...t, sid, market: m, intraday: true, contractUsd: t.entry * mult, contractFee: fee }));
  const pg = async (tk, m = 5) => nySession(m === 1 ? aggregate(await polygonBars(CACHE, tk, 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60) : await polygonBars(CACHE, tk, 5, '2024-11-18', { maxAgeH: Infinity }));
  const NYB = { nas100: [qs, 82, 2.5], silver: [await pg('SLV'), 1075, 3.5], dow: [await pg('DIA'), 50, 2.5], russell: [await pg('IWM'), 50, 2.5], spx: [await pg('SPY', 1), 50, 4] };
  for (const [m, tk] of Object.entries(STOCKS)) NYB[m] = [await pg(tk), 1, 0, 0.005];
  const A0 = q5[0].t + 30 * DAY;
  const P = { B: [Y(2009) + 60 * DAY, Y(2020)], C: [Y(2020), Infinity], A: [A0, Infinity] };
  const accts = {};
  for (const id of ['ftmo', 'lucid']) {
    const A = accountOf({ ...cfg, ftmoEnabled: true, lucidEnabled: true, lucidSplit: false }, id === 'ftmo' ? 'gold' : 'lucid');
    const sids = A.strategies.filter((k) => A.riskOf(...strat(k), 'eval') > 0);
    const intra = sids.filter((k) => { const [m, s] = strat(k); return s.tf && s.tf !== '1d' && NYB[m]; })
      .flatMap((k) => { const [b, mult, fee, fp] = NYB[k.split(':')[0]]; return nyRun(b, strat(k)[1], k, k.split(':')[0], mult, fee, fp); });
    const list = [...all.filter((t) => sids.includes(t.sid) && !(t.intraday && NYB[t.market])), ...intra].map((t) => ({ ...t, riskPct: A.riskOf(...strat(t.sid), 'eval') }));
    accts[id] = { A, list, sids };
  }
  const levCap = Object.fromEntries(Object.keys(STOCKS).map((m) => [m, 5]));
  const RF = { steps: 1, capital: 100_000, target: 10, target1: 10, dailyPct: 3, maxPct: 10, trailingMax: true, bestDayPct: 50, minDays: 4, dayStopPct: cfg.ftmoDayStop, riskPct: 1, levCap,
    sizer: require('./src/sizing').ruleFor(cfg, 'FTMO'), dayProfitCapUsd: (cfg.ftmoDayProfitCapPct / 100) * 10_000, maxLossesPerDay: cfg.ftmoMaxLossesDay || Infinity };
  const RL = { capital: 50_000, steps: 1, target1: 6, target: 6, dailyPct: Infinity, maxLossUsd: 2000, eodTrailing: true, lockAt: 100, bestDayPct: cfg.lucidConsistency, minDays: 2,
    contracts: true, maxContracts: 40, minOneRisk: 0.4, leverage: 1000, dayOf: cmeDay, dayStopPct: cfg.ftmoDayStop, riskPct: 1, sizer: RULES[cfg.ftmoSizing],
    dayProfitCapUsd: (cfg.lucidDayProfitCapPct / 100) * 50_000 * 0.06, maxLossesPerDay: cfg.lucidMaxLossesDay || Infinity };
  const inPer = (t, k, a, b) => t.entryT >= a && t.entryT < b && (k === 'A' || !(t.intraday && t.market !== 'gold'));
  const evaluate = (id, list, extra = {}) => {
    const o = { ...(id === 'ftmo' ? RF : RL), ...extra };
    const cs = Object.entries(P).map(([k, [a, b]]) => challengeStats(list.filter((t) => inPer(t, k, a, b)), { horizonDays: 365, start: a, ...(Number.isFinite(b) ? { end: b } : {}), ...o }));
    const res = { per: cs.map((c) => c?.passRate ?? NaN), days: cs.map((c) => c?.medianDays), p14: 0, p30: 0, f14: 0 };
    if (id === 'lucid' && !o.noSpeed) {
      const l = list.filter((t) => t.entryT >= A0).sort((x, y) => x.entryT - y.entryT);
      const end = l[l.length - 1].entryT - 60 * DAY; let n = 0;
      for (let s = A0; s < end; s += DAY) {
        const wd = new Date(s * 1000).getUTCDay(); if (wd === 0 || wd === 6) continue;
        n++; const r = runPhase(l.filter((t) => t.entryT >= s && t.entryT < s + 200 * DAY), { ...o, from: s }); const d = (r.at - s) / DAY;
        if (r.outcome === 'target' && d <= 14) res.p14++; if (r.outcome === 'target' && d <= 30) res.p30++; if ((r.outcome === 'daily' || r.outcome === 'maxloss') && d <= 14) res.f14++;
      }
      res.p14 = (res.p14 / n) * 100; res.p30 = (res.p30 / n) * 100; res.f14 = (res.f14 / n) * 100;
    }
    return res;
  };
  const fmt = (r) => `${r.per.map((p, i) => `${p.toFixed(0).padStart(3)} %${process.env.DAYS ? ` (${r.days?.[i] ? r.days[i].toFixed(0) : '—'} j)` : ''}`).join(' |')}${r.p14 || r.p30 ? ` || ≤14 j ${r.p14.toFixed(0).padStart(2)} % · ≤30 j ${r.p30.toFixed(0).padStart(2)} % · échec ≤14 j ${r.f14.toFixed(0).padStart(2)} %` : ''}`;
  const better = (r, ref, id) => r.per.every((p, i) => p >= ref.per[i] - 0.5) && (id !== 'lucid' || (r.p14 >= ref.p14 - 0.5 && r.f14 <= ref.f14 + 0.5))
    && (r.per.some((p, i) => p > ref.per[i] + 0.5) || (id === 'lucid' && (r.p14 > ref.p14 + 0.5 || r.p30 > ref.p30 + 0.5)));
  const ref = { ftmo: evaluate('ftmo', accts.ftmo.list), lucid: evaluate('lucid', accts.lucid.list) };
  const line = (id, name, r) => console.log(`${better(r, ref[id], id) ? '✅' : '  '} ${id.padEnd(5)} ${name.padEnd(46)} ${fmt(r)}`);
  console.log(`Référence · FTMO ${fmt(ref.ftmo)}\n            Lucid ${fmt(ref.lucid)}  (réussite < 1 an 2009–19 | 2020–26 | nov. 24–26)\n`);

  const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null; const want = (n) => !ONLY || ONLY.includes(String(n));
  const LIST = (id) => accts[id].list;
  const lucidOpen = (l, a) => l.filter((t) => t.entryT >= a).sort((x, y) => x.entryT - y.entryT);
  const starts = (a, b, step = DAY) => { const out = []; for (let s = a; s < b; s += step) { const wd = new Date(s * 1000).getUTCDay(); if (wd !== 0 && wd !== 6) out.push(s); } return out; };
  const pc = (x) => `${(x * 100).toFixed(0).padStart(3)} %`;
  const usd = (x) => (Number.isFinite(x) ? `${Math.round(x).toLocaleString('fr-FR')} $` : '—');
  const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
  // Périodes Lucid : nov. 24–26 (tout, départ chaque jour ouvré) ; 2009–19 et 2020–26 (journalières, départ chaque semaine)
  const LP = { 'nov. 24–26': [A0, Infinity, DAY, true], '2009–19': [Y(2009) + 60 * DAY, Y(2020), 7 * DAY, false], '2020–26': [Y(2020), Infinity, 7 * DAY, false] };
  const sub = (l, withIntra) => l.filter((t) => withIntra || !(t.intraday && t.market !== 'gold'));
  const PRICE50 = 136, PRICE100 = 230; // LucidFlex 50K / 100K (prix catalogue ; 100K estimé, à vérifier)

  /* ---------- 3 et 4. Lucid 100K, objectifs plus longs une fois financé ---------- */
  const lucidPayout = (minDay, cap) => {
    let good = 0; let nPay = 0; let cycleStart = -Infinity;
    return ({ day, balance, capital, dayPnl }) => {
      if ((dayPnl.get(day) || 0) >= minDay) good++;
      const gain = balance - capital;
      if (nPay >= 5 || good < 5 || gain <= 0 || balance <= cycleStart) return 0; // 5 retraits au plus, gain net positif sur le cycle
      const amt = Math.min(gain * 0.5, cap);
      if (amt < 500) return 0;
      good = 0; nPay++; cycleStart = balance - amt;
      return amt;
    };
  };
  // Compte financé Lucid (règles officielles, oct. 2026) : contrats selon le gain, perte max bloquée dès le 1er retrait
  const RLF = { ...RL, target: Infinity, bestDayPct: 0, minDays: 0, dayProfitCapUsd: Infinity, maxLossesPerDay: Infinity, scaling: [[0, 20], [1000, 30], [2000, 40]], lockOnPayout: true };
  const cushionLucid = (t, st) => (RULES[cfg.ftmoSizing] || RULES.fixe)(t, st) * require('./src/sizing').cushionMul(st.room);
  const fundedLucid = (l, o = {}, { minDay = 150, cap = 2000 } = {}) => {
    const xs = l.filter((t) => t.entryT >= A0).sort((x, y) => x.entryT - y.entryT);
    const end = xs[xs.length - 1].entryT - 365 * DAY; let n = 0, paid = 0, lost = 0, p60 = 0;
    for (const s of starts(A0, end > A0 ? end : xs[xs.length - 1].entryT - 200 * DAY)) {
      n++;
      const r = runPhase(xs, { ...RLF, ...o, from: s, until: s + 365 * DAY, payout: lucidPayout(minDay, cap) });
      paid += r.paid.reduce((a, p) => a + p.amount, 0) * 0.9;
      if (r.paid.length && r.paid[0].t - s <= 60 * DAY) p60++;
      if (r.outcome === 'maxloss') lost++;
    }
    return { paid: paid / n, lost: lost / n, p60: p60 / n };
  };
  const fundedRisk = (l) => l.map((t) => ({ ...t, riskPct: accts.lucid.A.riskOf(...strat(t.sid), 'funded') }));

  const RLE = RL; // évaluation Lucid (réglages actuels)
  const L = LIST('lucid');
  const isNas = (t) => t.intraday && t.market === 'nas100';
  const INTRA = L.filter((t) => t.intraday), DAILY = L.filter((t) => !t.intraday);
  const EV_MUL = cfg.lucidEvalIntradayMul ?? 3;

  /* Compte financé : départ chaque jour ouvré (nov. 24–25, tout) et chaque semaine (2020–24, journalières seules) */
  const FP = { 'nov. 24–26': [A0, true, DAY], '2020–24': [Y(2020), false, 7 * DAY] };
  const payoutWith = ({ buffer = 0, maxOnly = false, minDay = 150, cap = 2000, mode = 'flex' } = {}) => {
    let good = 0, nPay = 0, cycleStart = -Infinity, cycleDays = [];
    return ({ day, balance, capital, dayPnl }) => {
      if (mode === 'pro' || mode === 'daily') {
        // LucidPro : gain du cycle ≥ 500 $, meilleur jour ≤ 40 % du gain du cycle, solde gardé au-dessus de capital + 2 100 $,
        // 2 000 $ au 1er retrait puis 2 500 $ ; LucidDaily : chaque jour, tout ce qui dépasse capital + 2 100 $ (≥ 500 $)
        cycleDays.push(dayPnl.get(day) || 0);
        const above = balance - (capital + 2100);
        if (above < 500 || balance <= cycleStart) return 0;
        let amt = above;
        if (mode === 'pro') {
          const cyc = cycleDays.reduce((a, b) => a + b, 0);
          if (cyc < 500 || Math.max(...cycleDays) > 0.4 * cyc) return 0;
          amt = Math.min(above, nPay ? 2500 : 2000);
        }
        nPay++; cycleStart = balance - amt; cycleDays = [];
        return amt;
      }
      if ((dayPnl.get(day) || 0) >= minDay) good++;
      const gain = balance - capital;
      if (nPay >= 5 || good < 5 || gain <= 0 || balance <= cycleStart) return 0;
      const amt = Math.min(gain * 0.5, cap);
      if (amt < 500 || (maxOnly && amt < cap)) return 0;
      if (balance - amt < capital + 100 + buffer) return 0; // marge gardée au-dessus de la perte max bloquée
      good = 0; nPay++; cycleStart = balance - amt;
      return amt;
    };
  };
  const funded = (l, o = {}, pay = {}) => Object.fromEntries(Object.entries(FP).map(([k, [a, intra, step]]) => {
    const xs = l.filter((t) => (intra || !t.intraday) && t.entryT >= a).sort((x, y) => x.entryT - y.entryT);
    if (!xs.length) return [k, null];
    const b = intra ? xs[xs.length - 1].entryT - 365 * DAY : Y(2025);
    let n = 0, paid = 0, lost = 0, p60 = 0, nPays = 0;
    for (const s of starts(a, b > a ? b : xs[xs.length - 1].entryT - 200 * DAY, step)) {
      n++;
      const r = runPhase(xs, { ...RLF, ...o, from: s, until: s + 365 * DAY, payout: payoutWith(pay) });
      paid += r.paid.reduce((x, p) => x + p.amount, 0) * 0.9; nPays += r.paid.length;
      if (r.paid.length && r.paid[0].t - s <= 60 * DAY) p60++;
      if (r.outcome === 'maxloss') lost++;
    }
    return [k, { paid: paid / n, p60: p60 / n, lost: lost / n, nPays: nPays / n }];
  }));
  const fline = (name, f) => console.log(`   ${name.padEnd(44)} ${Object.entries(f).map(([k, v]) => (v ? `${k} : retraits 12 mois ${usd(v.paid).padStart(7)} (${v.nPays.toFixed(1)} retraits) · 1er ≤ 60 j ${pc(v.p60)} · perdus ${pc(v.lost)}` : `${k} : —`)).join('  |  ')}`);
  const FL = fundedRisk(L); // risque « financé » actuel (× LUCID_FUNDED_RISK_MUL)

  const scale = (l, m) => (m === 1 ? l : l.map((t) => ({ ...t, riskPct: t.riskPct * m })));
  const multi = (lists, price = PRICE50, o = {}) => {
    const end = L[L.length - 1].entryT - 120 * DAY; let n = 0, any30 = 0, any365 = 0, fundedN = 0, bought = 0; const firsts = [];
    for (const s of starts(A0, end)) {
      n++; bought += lists.length; let first = Infinity;
      for (const x of lists) {
        const r = runPhase(x.filter((t) => t.entryT >= s && t.entryT < s + 365 * DAY), { ...RLE, ...o, from: s });
        if (r.outcome === 'target') { fundedN++; first = Math.min(first, (r.at - s) / DAY); }
      }
      if (first <= 30) any30++; if (Number.isFinite(first)) { any365++; firsts.push(first); }
    }
    return `au moins une réussie ≤ 30 j ${pc(any30 / n)} · < 1 an ${pc(any365 / n)} (${median(firsts).toFixed(0)} j) · financés par départ ${(fundedN / n).toFixed(2)} · coût par compte financé ${usd((bought * price) / fundedN)}`;
  };
  const evalStats = (l, o = {}) => { const r = evaluate('lucid', l, o); return { per: r.per, p14: r.p14, p30: r.p30, f14: r.f14 }; };
  const fmtE = (r, intraOnly) => (intraOnly ? `nov. 24–26 ${r.per[2].toFixed(0).padStart(3)} %` : `${r.per.map((p) => `${p.toFixed(0).padStart(3)} %`).join(' |')}`) + ` · ≤14 j ${pc(r.p14 / 100)} · ≤30 j ${pc(r.p30 / 100)} · échec ≤14 j ${pc(r.f14 / 100)}`;
  /* ---------- Réglages actuels ---------- */
  const NODM = { dayProfitCapUsd: Infinity, maxLossesPerDay: Infinity };
  const EVALS = { intraday: [INTRA, {}, true], daily: [DAILY, NODM, false], combined: [L, {}, false] };
  const FLD = FL.filter((t) => !t.intraday); // financé : journalières seulement, risque × 2
  const baseSizer = RULES[cfg.ftmoSizing] || RULES.fixe;
  const evRef = Object.fromEntries(Object.entries(EVALS).map(([k, [l, o]]) => [k, evalStats(l, o)]));
  const fRef = funded(FLD);
  const evBetter = (r, ref, intraOnly) => {
    const idx = intraOnly ? [2] : [0, 1, 2];
    const noWorse = idx.every((i) => !(r.per[i] < ref.per[i] - 0.5)) && r.p14 >= ref.p14 - 0.5 && r.f14 <= ref.f14 + 0.5 && r.p30 >= ref.p30 - 0.5;
    const some = idx.some((i) => r.per[i] > ref.per[i] + 0.5) || r.p14 > ref.p14 + 0.5 || r.p30 > ref.p30 + 0.5 || r.f14 < ref.f14 - 0.5;
    return noWorse && some;
  };
  const fBetter = (f) => Object.keys(fRef).every((k) => !fRef[k] || (f[k].paid >= fRef[k].paid - 25 && f[k].lost <= fRef[k].lost + 0.005))
    && Object.keys(fRef).some((k) => fRef[k] && (f[k].paid > fRef[k].paid + 25 || f[k].lost < fRef[k].lost - 0.005));
  const evLine = (name, mk) => {
    for (const [k, [l, o, intraOnly]] of Object.entries(EVALS)) {
      const [l2, o2] = mk(l, o, k);
      const r = evalStats(l2, o2);
      console.log(`${evBetter(r, evRef[k], intraOnly) ? '✅' : '  '} ${k.padEnd(9)} ${name.padEnd(44)} ${fmtE(r, intraOnly)}`);
    }
  };
  const fLine = (name, f) => { process.stdout.write(fBetter(f) ? '✅' : '  '); fline(name, f); };
  console.log('Référence (réglages actuels)');
  for (const [k, [, , intraOnly]] of Object.entries(EVALS)) console.log(`   ${k.padEnd(9)} ${fmtE(evRef[k], intraOnly)}`);
  fline('financé (journalières, × 2)', fRef);
  console.log('');

  /* ---------- 1. Financé : journée finie à +X $ ---------- */
  if (want(1)) {
    console.log('=== 1. Financé : plus de nouveau trade dès que la journée a fait +X $ ===');
    for (const cap of [150, 200, 300, 500]) fLine(`journée finie à +${cap} $`, funded(FLD, { dayProfitCapUsd: cap }));
    fLine('journée finie à +150 $ (toutes les stratégies)', funded(FL, { dayProfitCapUsd: 150 }));
    console.log('');
  }

  /* ---------- 2. Financé : risque selon les retraits ---------- */
  if (want(2)) {
    console.log('=== 2. Financé : risque avant / après le 1er retrait ===');
    fLine('× 2 puis × 1 après le 1er retrait', funded(FLD, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? 0.5 : 1) }));
    fLine('× 2 puis × 1,5 après le 1er retrait', funded(FLD, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? 0.75 : 1) }));
    fLine('× 1 puis × 2 après le 1er retrait', funded(FLD, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? 1 : 0.5) }));
    fLine('× 3 puis × 1 après le 1er retrait', funded(FLD, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? 0.5 : 1.5) }));
    console.log('');
  }

  /* ---------- 3. Évaluations : coussin avant la perte max ---------- */
  const cush = (lo) => (t, st) => baseSizer(t, st) * Math.min(1, Math.max(lo, st.room));
  if (want(3)) {
    console.log('=== 3. Évaluations : risque × marge restante avant la perte max ===');
    for (const lo of [0.25, 0.5, 0.75]) evLine(`coussin, plancher × ${lo}`, (l, o) => [l, { ...o, sizer: cush(lo) }]);
    fLine('financé : coussin plancher × 0,5 (rappel : × 0,25 refusé)', funded(FLD, { sizer: cush(0.5) }));
    console.log('');
  }

  /* ---------- 4. Évaluations : plafond du jour ---------- */
  if (want(4)) {
    console.log('=== 4. Évaluations : plafond de gain du jour (objectif 3 000 $, meilleur jour ≤ 40 %) ===');
    const TG = 50_000 * 0.06;
    for (const p of [30, 35, 40]) evLine(`plafond ${p} % de l'objectif (${(TG * p) / 100} $)`, (l, o) => [l, { ...o, dayProfitCapUsd: (TG * p) / 100 }]);
    // Règle des 40 % : un jour peut monter jusqu'à 40 % de l'objectif, ou plus si le gain déjà fait le permet (g ≤ 0,4 (G + g))
    const dyn = ({ capital, dayStart }) => Math.max(0.4 * TG, (0.4 / 0.6) * Math.max(0, dayStart - capital));
    evLine('plafond calculé (règle des 40 %)', (l, o) => [l, { ...o, dayProfitCapUsd: Infinity, dayCapFn: dyn }]);
    const dyn25 = ({ capital, dayStart }) => Math.max(0.25 * TG, (0.4 / 0.6) * Math.max(0, dayStart - capital));
    evLine('plafond calculé, au moins 750 $', (l, o) => [l, { ...o, dayProfitCapUsd: Infinity, dayCapFn: dyn25 }]);
    console.log('');
  }

  /* ---------- 5. Dernière ligne droite ---------- */
  const stretch = (k, lo) => (t, st) => {
    const need = st.capital * (1 + st.target / 100) - st.balance;
    const planned = (st.balance * (t.riskPct ?? 1)) / 100;
    return baseSizer(t, st) * (need > 0 ? Math.min(1, Math.max(lo, need / (k * planned))) : lo);
  };
  if (want(5)) {
    console.log('=== 5. Évaluations : près de l\'objectif, risque réduit à ce qu\'il faut pour finir ===');
    for (const [k, lo] of [[1, 0.25], [1, 0.5], [2, 0.25], [0.5, 0.25]]) evLine(`risque ≤ reste ÷ ${k} R (plancher × ${lo})`, (l, o) => [l, { ...o, sizer: stretch(k, lo) }]);
    console.log('');
  }

  /* ---------- 6. Pause d'une stratégie qui décroche ---------- */
  // Causal : on ne regarde que les trades (fictifs, tous pris) de la stratégie clôturés avant l'entrée
  const pauseFilter = (l, rule) => {
    const by = new Map();
    for (const t of [...l].sort((a, b) => a.exitT - b.exitT)) { if (!by.has(t.sid)) by.set(t.sid, []); by.get(t.sid).push(t); }
    return l.filter((t) => {
      const h = by.get(t.sid); let lo = 0, hi = h.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (h[m].exitT < t.entryT) lo = m + 1; else hi = m; }
      return rule(h.slice(Math.max(0, lo - 40), lo).map(R));
    });
  };
  const streakRule = (n) => (rs) => rs.length < n || rs.slice(-n).some((r) => r > 0);
  const maRule = (n) => (rs) => { if (rs.length < 2 * n) return true; let c = 0; const cum = rs.map((r) => (c += r)); const ma = cum.slice(-n).reduce((a, b) => a + b, 0) / n; return cum[cum.length - 1] >= ma; };
  if (want(6)) {
    console.log('=== 6. Pause d\'une stratégie qui décroche (reprise après un gain fictif) ===');
    for (const n of [3, 4, 5]) evLine(`pause après ${n} pertes de suite`, (l, o) => [pauseFilter(l, streakRule(n)), o]);
    for (const n of [10, 20]) evLine(`pause sous la moyenne de ses ${n} derniers trades`, (l, o) => [pauseFilter(l, maRule(n)), o]);
    for (const n of [3, 4]) fLine(`financé : pause après ${n} pertes de suite`, funded(pauseFilter(FLD, streakRule(n))));
    fLine('financé : pause sous la moyenne de 20 trades', funded(pauseFilter(FLD, maRule(20))));
    console.log('');
  }

  /* ---------- 7. Risque selon la volatilité ---------- */
  // Distance du stop (en %, basée sur l'ATR pour la plupart des stratégies) comparée à la médiane des 20 trades précédents
  const volScale = (l, lo, hi) => {
    const by = new Map();
    for (const t of [...l].sort((a, b) => a.entryT - b.entryT)) { if (!by.has(t.sid)) by.set(t.sid, []); by.get(t.sid).push(t); }
    const out = [];
    for (const h of by.values()) h.forEach((t, i) => {
      const prev = h.slice(Math.max(0, i - 20), i).map(stopPct).filter((x) => x > 0);
      const m = prev.length >= 10 ? median(prev) : NaN;
      const mul = Number.isFinite(m) && stopPct(t) > 0 ? Math.min(hi, Math.max(lo, m / stopPct(t))) : 1;
      out.push({ ...t, riskPct: t.riskPct * mul });
    });
    return out;
  };
  if (want(7)) {
    console.log('=== 7. Risque selon la volatilité (stop plus large que d\'habitude → moins de risque) ===');
    for (const [lo, hi] of [[0.5, 1], [0.5, 1.5], [0.25, 1], [0.75, 1.25]]) evLine(`risque × médiane ÷ stop, entre × ${lo} et × ${hi}`, (l, o) => [volScale(l, lo, hi), o]);
    for (const [lo, hi] of [[0.5, 1], [0.5, 1.5]]) fLine(`financé : entre × ${lo} et × ${hi}`, funded(volScale(FLD, lo, hi)));
    console.log('');
  }

  /* ---------- 8. Rachat différé après un échec ---------- */
  // Évaluations enchaînées pendant 1 an à partir de chaque départ : après un échec, rachat le lendemain (actuel) ou plus tard.
  const chain = (l, o, wait, a, step) => {
    const xs = [...l].sort((x, y) => x.entryT - y.entryT);
    const dayR = new Map(); for (const t of xs) { const d = cmeDay(t.exitT); dayR.set(d, (dayR.get(d) || 0) + R(t) * (t.riskPct || 1)); }
    const dayKeys = [...dayR.keys()].sort();
    const last = xs[xs.length - 1].entryT - 365 * DAY;
    let n = 0, bought = 0, fundedN = 0; const firsts = [];
    for (const s of starts(a, last, step)) {
      n++; let t = s, first = Infinity;
      while (t < s + 365 * DAY) {
        bought++;
        const r = runPhase(xs.filter((x) => x.entryT >= t && x.entryT < s + 365 * DAY), { ...RLE, ...o, from: t });
        if (r.outcome === 'target') { fundedN++; first = (r.at - s) / DAY; break; }
        if (r.outcome === 'open') { bought--; break; }
        t = wait(r.at, dayR, dayKeys);
      }
      if (Number.isFinite(first)) firsts.push(first);
    }
    return { cost: fundedN ? (bought * PRICE50) / fundedN : Infinity, rate: firsts.length / n, med: median(firsts), perStart: bought / n };
  };
  const nextDay = (at) => at + DAY;
  const pauseDays = (k) => (at) => at + k * DAY;
  const untilGood = (k) => (at, dayR, keys) => { // attendre que la somme des k derniers jours (fictifs) soit positive
    const d0 = cmeDay(at); const i0 = keys.findIndex((d) => d > d0); if (i0 < 0) return Infinity;
    for (let i = i0 + k - 1; i < keys.length; i++) {
      if (keys.slice(i - k + 1, i + 1).reduce((x, d) => x + dayR.get(d), 0) > 0) return Date.parse(`${keys[i]}T23:00:00Z`) / 1000 + 3600;
    }
    return Infinity;
  };
  if (want(8)) {
    console.log('=== 8. Rachat après un échec (évaluations enchaînées 1 an, 136 $ l\'évaluation) ===');
    const PER8 = { 'nov. 24–26': [A0, DAY, true], '2009–19': [Y(2009) + 60 * DAY, 7 * DAY, false], '2020–25': [Y(2020), 7 * DAY, false] };
    for (const [k, [l, o, intraOnly]] of Object.entries(EVALS)) {
      for (const [name, w] of [['rachat le lendemain (actuel)', nextDay], ['pause 5 jours', pauseDays(7)], ['pause 2 semaines', pauseDays(14)],
        ['attendre 3 jours fictifs positifs (somme)', untilGood(3)], ['attendre 5 jours fictifs positifs (somme)', untilGood(5)]]) {
        const parts = Object.entries(PER8).filter(([, [, , intra]]) => !intraOnly || intra).map(([pk, [a, step, intra]]) => {
          const xs = l.filter((t) => (intra || !t.intraday) && (pk !== '2009–19' || t.entryT < Y(2020)));
          if (!xs.length) return `${pk} —`;
          const c = chain(xs, o, w, a, step);
          return `${pk} : financé < 1 an ${pc(c.rate)} (${Number.isFinite(c.med) ? c.med.toFixed(0) : '—'} j) · ${c.perStart.toFixed(1)} éval. · ${usd(c.cost)}/financé`;
        });
        console.log(`   ${k.padEnd(9)} ${name.padEnd(42)} ${parts.join('  |  ')}`);
      }
    }
  }
  /* ---------- 9. Suite de l'idée 2 : risque avant / après le 1er retrait (risque de base = × 1 du financé) ---------- */
  if (want(9)) {
    console.log('=== 9. Financé : risque avant → après le 1er retrait (multiplicateurs du risque des journalières) ===');
    const F1 = FLD.map((t) => ({ ...t, riskPct: t.riskPct / (cfg.lucidFundedRiskMul || 2) }));
    for (const [b, a2] of [[2, 2], [2, 1], [3, 1], [3, 1.5], [3, 0.75], [4, 1], [4, 0.75], [5, 1], [3, 1, 2]]) {
      const after2 = a2;
      fLine(`× ${b} puis × ${after2}${b === 2 && after2 === 2 ? ' (actuel)' : ''}`, funded(F1, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? after2 : b) }));
    }
    fLine('× 3 puis × 1 après le 2e retrait', funded(F1, { sizer: (t, st) => baseSizer(t, st) * (st.paid >= 2 ? 1 : 3) }));
    console.log('');
  }
  /* ---------- 10. LucidFlex 150K au lieu de 50K ---------- */
  // Sources secondaires (nov. 2026, à vérifier) : objectif 9 000 $, perte max 4 500 $ suiveuse fin de journée bloquée à
  // capital + 100 $, 100 micros, régularité 40 %, retrait ≤ 3 000 $ (5 jours ≥ 250 $), ≈ 295 $ ; plan de scaling du
  // financé non publié : supposé 50 / 75 / 100 micros (0 / +1 500 / +3 000 $) ou 100 d'emblée.
  if (want(10)) {
    console.log('=== 10. LucidFlex 150K au lieu de 50K (réglages actuels) ===');
    const E150 = { capital: 150_000, maxLossUsd: 4500, maxContracts: 100, dayProfitCapUsd: 0.25 * 9000 };
    const F150 = { capital: 150_000, maxLossUsd: 4500, maxContracts: 100 };
    for (const [rn, rk] of [['même risque en %', 1], ['risque × 0,75 (même part de la perte max)', 0.75]]) {
      const sc = (l) => scale(l, rk);
      console.log(`  150K, ${rn}`);
      for (const [k, [l, o, intraOnly]] of Object.entries(EVALS)) {
        const o2 = { ...o, ...E150, ...(o.dayProfitCapUsd === Infinity ? { dayProfitCapUsd: Infinity } : {}) };
        console.log(`     ${k.padEnd(9)} ${fmtE(evalStats(sc(l), o2), intraOnly)}   (50K : ${fmtE(evRef[k], intraOnly)})`);
      }
      console.log(`     deux évaluations 150K : ${multi([sc(INTRA), sc(DAILY)], 295, E150)}`);
      for (const [sn, scaling] of [['scaling supposé 50/75/100', [[0, 50], [1500, 75], [3000, 100]]], ['100 micros d\'emblée', [[0, 100]]]]) {
        fline(`financé 150K, ${sn}`, funded(sc(FLD), { ...F150, scaling, sizer: (t, st) => baseSizer(t, st) * (st.paid ? 1 / 3 : 1) }, { minDay: 250, cap: 3000 }));
      }
    }
    console.log(`  50K (actuel) : deux évaluations ${multi([INTRA, DAILY], PRICE50)}`);
    fline('financé 50K (actuel, × 3 puis × 1)', funded(FLD, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? 1 / 3 : 1) }));
    console.log('');
  }
  /* ---------- 11. Pas de position inverse d'un compte Lucid à l'autre ---------- */
  // Approximation : chaque compte est supposé prendre tous ses signaux ; un trade est retiré si, à son entrée, un autre
  // compte Lucid tient une position inverse sur le même marché (le premier entré garde la main ; à égalité, l'ordre du bot :
  // financé, intraday, journalières, combinée). Le compte financé est supposé actif tout le temps (cas le plus serré).
  if (want(11)) {
    console.log('=== 11. Pas de position inverse d\'un compte Lucid à l\'autre (hedging entre comptes interdit) ===');
    const crossFilter = (books) => {
      const evs = [];
      books.forEach((b, bi) => b.list.forEach((t) => evs.push({ t, bi })));
      evs.sort((x, y) => x.t.entryT - y.t.entryT || x.bi - y.bi);
      const open = []; const keep = books.map(() => new Set());
      for (const { t, bi } of evs) {
        for (let i = open.length - 1; i >= 0; i--) if (open[i].t.exitT <= t.entryT) open.splice(i, 1);
        if (open.some((o) => o.bi !== bi && o.t.market === t.market && o.t.side !== t.side)) continue;
        keep[bi].add(t); open.push({ t, bi });
      }
      return books.map((b, bi) => b.list.filter((t) => keep[bi].has(t)));
    };
    const sets = { 'deux évaluations + financé': ['funded', 'intraday', 'daily'], 'trois évaluations + financé': ['funded', 'intraday', 'daily', 'combined'] };
    const LISTS = { funded: FLD, intraday: INTRA, daily: DAILY, combined: L };
    for (const [sn, ids] of Object.entries(sets)) {
      const out = crossFilter(ids.map((id) => ({ id, list: LISTS[id] })));
      console.log(`  ${sn}`);
      ids.forEach((id, i) => {
        const removed = LISTS[id].length - out[i].length;
        if (id === 'funded') { process.stdout.write(`     trades retirés ${removed} / ${LISTS[id].length}`); fline('financé', funded(out[i])); return; }
        const [, o, intraOnly] = EVALS[id];
        console.log(`     ${id.padEnd(9)} trades retirés ${String(removed).padStart(4)} / ${LISTS[id].length} · ${fmtE(evalStats(out[i], o), intraOnly)}   (sans : ${fmtE(evRef[id], intraOnly)})`);
      });
    }
    console.log('');
  }
  /* ---------- 12. Intraday or sur les évaluations Lucid (LUCID_EVAL_GOLD) ---------- */
  if (want(12)) {
    console.log('=== 12. Intraday or (MGC) ajouté aux évaluations intraday et combinée ===');
    const goldIds = cfg.lucidEvalGold.length ? cfg.lucidEvalGold : ['gold:g_orb30', 'gold:g_orb60', 'gold:g_mom8', 'gold:g_gap', 'gold:g_asiabrk', 'gold:g_nypdl'];
    const G = all.filter((t) => goldIds.includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: (cfg.lucidIntradayRisk ?? 0.45) * (cfg.lucidEvalIntradayMul ?? 3) }));
    const noG = (l) => l.filter((t) => !goldIds.includes(t.sid));
    console.log(`   ${G.length} trades or (2009–2026)`);
    const one = (ids, risk) => all.filter((t) => ids.includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    for (const [nm, ids] of [['les 6', goldIds], ['g_asiabrk + g_nypdl', ['gold:g_asiabrk', 'gold:g_nypdl']], ['g_orb30 seule', ['gold:g_orb30']], ['g_nypdl seule', ['gold:g_nypdl']]]) {
      for (const risk of [0.45, 0.2, 0.1]) {
        const r1 = evalStats([...noG(INTRA), ...one(ids, risk)].sort((x, y) => x.entryT - y.entryT), {});
        console.log(`   intraday + or ${nm.padEnd(20)} à ${String(risk).padEnd(4)} % ${fmtE(r1, true)}`);
      }
    }
    for (const [k, base, o, intraOnly] of [['intraday', noG(INTRA), {}, true], ['combined', noG(L), {}, false]]) {
      const r0 = evalStats(base, o), r1 = evalStats([...base, ...G].sort((x, y) => x.entryT - y.entryT), o);
      console.log(`   ${k.padEnd(9)} sans or ${fmtE(r0, intraOnly)}\n   ${''.padEnd(9)} avec or ${fmtE(r1, intraOnly)}`);
    }
    console.log('');
  }
  /* ---------- 13. Rendement Lucid avec les réglages actuels (×3 → ×1 financé, anti-hedging, or g_nypdl) ---------- */
  if (want(13)) {
    console.log('=== 13. Rendement Lucid, réglages actuels ===');
    const after = (k) => ({ sizer: (t, st) => baseSizer(t, st) * (st.paid ? k : 1) });
    const CUR = after(1 / 3);
    console.log('  a. Compte financé');
    fline('journalières, × 3 → × 1 (actuel)', funded(FLD, CUR));
    fline('+ intraday Nasdaq', funded(FL.filter((t) => !t.intraday || isNas(t)), CUR));
    fline('+ tout l\'intraday', funded(FL, CUR));
    for (const [nm, pay] of [['retrait si marge ≥ 1 000 $', { buffer: 1000 }], ['retrait si marge ≥ 1 500 $', { buffer: 1500 }], ['seulement le retrait max', { maxOnly: true }]]) fline(nm, funded(FLD, CUR, pay));
    console.log('  b. Séparer les marchés (anti-hedging entre comptes, approximation section 11)');
    const xf = (books) => { // même filtre que la section 11
      const evs = []; books.forEach((l, bi) => l.forEach((t) => evs.push({ t, bi })));
      evs.sort((x, y) => x.t.entryT - y.t.entryT || x.bi - y.bi);
      const open = []; const keep = books.map(() => new Set());
      for (const { t, bi } of evs) {
        for (let i = open.length - 1; i >= 0; i--) if (open[i].t.exitT <= t.entryT) open.splice(i, 1);
        if (open.some((o) => o.bi !== bi && o.t.market === t.market && o.t.side !== t.side)) continue;
        keep[bi].add(t); open.push({ t, bi });
      }
      return books.map((l, bi) => l.filter((t) => keep[bi].has(t)));
    };
    const intraMk = new Set(INTRA.map((t) => t.market));
    const ONLY13 = process.env.SEP ? process.env.SEP.split(',') : null;
    for (const [nm, drop, fDrop] of [['aucune séparation (actuel)', new Set(), new Set()], ['journalières sans Nasdaq', new Set(['nas100']), new Set(['nas100'])],
      ['journalières sans les marchés intraday', intraMk, intraMk], ['éval. journalière sans Nasdaq, financé inchangé', new Set(['nas100']), new Set()],
      ['éval. journalière sans Nasdaq ni Dow, financé inchangé', new Set(['nas100', 'dow']), new Set()]].filter((x, i) => !ONLY13 || ONLY13.includes(String(i)))) {
      const D = DAILY.filter((t) => !drop.has(t.market)), F = FLD.filter((t) => !fDrop.has(t.market));
      const [f2, i2, d2] = xf([F, INTRA, D]);
      console.log(`   ${nm}`);
      console.log(`      intraday  ${fmtE(evalStats(i2, {}), true)}`);
      console.log(`      daily     ${fmtE(evalStats(d2, NODM), false)}`);
      fline('      financé', funded(f2, CUR));
      console.log(`      deux évaluations : ${multi([i2, d2])}`);
    }
    console.log('  c. Évaluation intraday (avec or g_nypdl 0,2 %)');
    for (const [nm, l, o] of [['× 3 (actuel)', INTRA, {}], ['× 2', INTRA.map((t) => (t.market === 'gold' ? t : { ...t, riskPct: t.riskPct * 2 / 3 })), {}],
      ['× 3 + coussin plancher 0,5', INTRA, { sizer: cush(0.5) }], ['× 2 + coussin plancher 0,5', INTRA.map((t) => (t.market === 'gold' ? t : { ...t, riskPct: t.riskPct * 2 / 3 })), { sizer: cush(0.5) }]]) {
      console.log(`      ${nm.padEnd(30)} ${fmtE(evalStats(l, o), true)}`);
    }
    console.log('');
  }
  /* ---------- 14. Nouvelles stratégies Lucid (journalières hors Nasdaq, argent intraday) ---------- */
  if (want(14)) {
    console.log('=== 14. Nouvelles stratégies pour Lucid ===');
    const { computeAll } = require('./src/indicators');
    const CUR = { sizer: (t, st) => baseSizer(t, st) * (st.paid ? 1 / 3 : 1) };
    const DR = accts.lucid.A.riskOf('spx', selectStrategies(['double7'])[0], 'eval'); // risque des journalières Lucid (évaluation)
    const FMUL = cfg.lucidFundedRiskMul ?? 3;
    const MK = { spx: ['^GSPC', 5, 4], dow: ['^DJI', 0.5, 2.5], russell: ['^RUT', 5, 2.5], silver: ['SI=F', 1000, 3.5] };
    const vix = (await cachedYahoo(CACHE, '^VIX', '1d', {}, 72)).filter((k) => k.c > 0);
    const D = {}; for (const [m, [sym]] of Object.entries(MK)) D[m] = (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0);
    const goldD = (await cachedYahoo(CACHE, 'GC=F', '1d', {}, 72)).filter((k) => k.c > 0);
    const tag = (l, m, sid) => l.map((t) => ({ ...t, sid, market: m, intraday: false, contractUsd: t.entry * MK[m][1], contractFee: MK[m][2] }));
    const per3 = (l) => [[Y(2009), Y(2015)], [Y(2015), Y(2021)], [Y(2021), Infinity]].map(([a2, b]) => rStats(l.filter((t) => t.entryT >= a2 && t.entryT < b)));
    const cands = [];
    const have = new Set([...DAILY, ...FLD].map((t) => t.sid));
    // 1, 2, 5 : stratégies existantes sur S&P, Dow, Russell, argent
    for (const [m] of Object.entries(MK)) {
      const ind = computeAll(D[m], D[m], 86400, null, vix, {});
      for (const id of ['tom', 'rsi2', 'ibs', 'down3', 'double7', 'cumrsi', 'n_low10', 'dip5', 'n_drop', 'n_2down', 'n_weekrev']) {
        const sid = `${m}:${id}`; if (have.has(sid)) continue;
        const st = selectStrategies([id])[0]; if (!st) continue;
        let l; try { l = backtest(st, D[m], { size: 1000, feePct: 0.01, financingPct: 5, barSec: 86400, ind, daily: D[m], vix }).list; } catch (e) { console.log(`   ${sid} : erreur ${e.message}`); continue; }
        cands.push({ sid, fam: id === 'tom' ? 'fin de mois' : id === 'n_weekrev' ? 'semaine' : 'portage', l: tag(l, m, sid) });
      }
    }
    // Simulateur journalier simple (achat à la clôture, stop 3 ATR touché par le plus bas, sortie à la clôture)
    const atr = (d) => { const out = []; let a2 = 0; d.forEach((k, i) => { const tr = i ? Math.max(k.h - k.l, Math.abs(k.h - d[i - 1].c), Math.abs(k.l - d[i - 1].c)) : k.h - k.l; a2 = i < 14 ? (a2 * i + tr) / (i + 1) : (a2 * 13 + tr) / 14; out.push(a2); }); return out; };
    const simLong = (d, enter, exit, maxHold = 10) => {
      const A2 = atr(d), out = []; let pos = null;
      for (let i = 30; i < d.length; i++) {
        const k = d[i];
        if (pos) {
          const held = i - pos.i;
          let px = null;
          if (k.l <= pos.sl) px = Math.min(k.o, pos.sl); else if (exit(i, pos) || held >= maxHold) px = k.c;
          if (px !== null) { out.push({ side: 'long', entry: pos.entry, sl: pos.sl, initSl: pos.sl, entryT: pos.t, exit: px, exitT: k.t + 86400 - 3600, pnlPct: (px / pos.entry - 1) * 100 - 0.02, worstPct: (Math.min(pos.low, k.l) / pos.entry - 1) * 100 }); pos = null; continue; }
          pos.low = Math.min(pos.low, k.l);
        } else if (enter(i)) pos = { i, entry: k.c, sl: k.c - 3 * A2[i], t: k.t + 86400 - 3600, low: k.c };
      }
      return out;
    };
    const byDate = (d) => new Map(d.map((k) => [new Date(k.t * 1000).toISOString().slice(0, 10), k.c]));
    // 3. Russell en retard sur le S&P (5 jours) → achat du Russell
    { const R = D.russell, S = byDate(D.spx); const sc = R.map((k) => S.get(new Date(k.t * 1000).toISOString().slice(0, 10)));
      const ret = (i, n) => (R[i].c / R[i - n].c) - (sc[i] && sc[i - n] ? sc[i] / sc[i - n] : 1);
      for (const thr of [0.02, 0.03]) {
        const l = simLong(R, (i) => sc[i] && sc[i - 5] && ret(i, 5) < -thr, (i) => sc[i] && sc[i - 5] && ret(i, 5) > 0, 10);
        cands.push({ sid: `russell:x_rutspx${thr * 100}`, fam: 'Russell / S&P', l: tag(l, 'russell', `russell:x_rutspx${thr * 100}`) });
      } }
    // 4. Ratio or / argent au plus haut sur 20 jours → achat de l'argent
    { const Sv = D.silver, G = byDate(goldD); const r = Sv.map((k) => { const g = G.get(new Date(k.t * 1000).toISOString().slice(0, 10)); return g ? g / k.c : null; });
      for (const n of [20, 60]) {
        const l = simLong(Sv, (i) => r[i] && r.slice(i - n, i).every((x) => x && x < r[i]), (i, p) => r[i] && r.slice(i - 10, i).filter(Boolean).reduce((a2, x, _, arr) => a2 + x / arr.length, 0) > r[i], 10);
        cands.push({ sid: `silver:x_gsratio${n}`, fam: 'ratio or / argent', l: tag(l, 'silver', `silver:x_gsratio${n}`) });
      } }
    // 6. Argent intraday : panoplie « objectif 0,5 R » du Nasdaq
    const IR = (cfg.lucidIntradayRisk ?? 0.45) * (cfg.lucidEvalIntradayMul ?? 3);
    const intraC = [];
    for (const id of ['n_mom10_t05', 'n_orb15_t05', 'n_orb10l_t075', 'n_orb30l_t075', 'n_or60_t05', 'n_crabel4_t05', 'n_crabel7_15_t075', 'n_wvb07_t05']) {
      const sid = `silver:${id}`; const [b, mult, fee, fp] = NYB.silver;
      const l = nyRun(b, selectStrategies([id])[0], sid, 'silver', mult, fee, fp);
      const y = [[0, A0 + 335 * DAY], [A0 + 335 * DAY, Infinity]].map(([a2, b2]) => rStats(l.filter((t) => t.entryT >= a2 && t.entryT < b2)));
      const ok = y.every((p) => p.expR > 0.02 && p.n >= 15);
      console.log(`   ${ok ? '✓' : '·'} ${sid.padEnd(28)} ${y.map((p) => `${sgn(p.expR)} R (${p.n})`).join(' / ')}`);
      if (ok) intraC.push({ sid, l: l.map((t) => ({ ...t, riskPct: IR })) });
    }
    // Sélection seule (journalières) : > +0,02 R sur 2009–14, 2015–20, 2021–26, ≥ 15 trades chacune
    const dailyOk = [];
    for (const c of cands) {
      const p = per3(c.l); const ok = p.every((x) => x.expR > 0.02 && x.n >= 15);
      console.log(`   ${ok ? '✓' : '·'} ${c.sid.padEnd(28)} ${c.fam.padEnd(18)} ${p.map((x) => `${sgn(x.expR)} R (${x.n})`).join(' / ')}`);
      if (ok) dailyOk.push(c);
    }
    // Système (évaluations intraday + journalière, financé), anti-hedging entre comptes
    const xf = (books) => {
      const evs = []; books.forEach((l, bi) => l.forEach((t) => evs.push({ t, bi })));
      evs.sort((x, y) => x.t.entryT - y.t.entryT || x.bi - y.bi);
      const open = []; const keep = books.map(() => new Set());
      for (const { t, bi } of evs) {
        for (let i = open.length - 1; i >= 0; i--) if (open[i].t.exitT <= t.entryT) open.splice(i, 1);
        if (open.some((o) => o.bi !== bi && o.t.market === t.market && o.t.side !== t.side)) continue;
        keep[bi].add(t); open.push({ t, bi });
      }
      return books.map((l, bi) => l.filter((t) => keep[bi].has(t)));
    };
    const multiN = (lists) => {
      const end = L[L.length - 1].entryT - 120 * DAY; let n = 0, any30 = 0, fundedN = 0, bought = 0; const firsts = [];
      for (const s0 of starts(A0, end)) {
        n++; bought += lists.length; let first = Infinity;
        for (const [x, o] of lists) { const r = runPhase(x.filter((t) => t.entryT >= s0 && t.entryT < s0 + 365 * DAY), { ...RLE, ...o, from: s0 }); if (r.outcome === 'target') { fundedN++; first = Math.min(first, (r.at - s0) / DAY); } }
        if (first <= 30) any30++; if (Number.isFinite(first)) firsts.push(first);
      }
      return { any30: any30 / n, med: median(firsts), cost: (bought * PRICE50) / fundedN };
    };
    const sysEval = (dAdd, iAdd) => {
      const sortT = (l) => l.sort((x, y) => x.entryT - y.entryT);
      const Dd = sortT([...DAILY, ...(process.env.FONLY ? [] : dAdd).map((t) => ({ ...t, riskPct: DR }))]); // FONLY=1 : compte financé seulement
      const Ff = sortT([...FLD, ...dAdd.map((t) => ({ ...t, riskPct: DR * FMUL }))]);
      const Ii = sortT([...INTRA, ...iAdd]);
      const [f2, i2, d2] = xf([Ff, Ii, Dd]);
      return { i: evalStats(i2, {}), d: evalStats(d2, NODM), f: funded(f2, CUR), m: multiN([[i2, {}], [d2, NODM]]) };
    };
    const sysFmt = (r) => `intraday ${fmtE(r.i, true)}\n         daily ${fmtE(r.d, false)}\n         2 éval. : ≥1 réussie ≤ 30 j ${pc(r.m.any30)} · médiane ${r.m.med.toFixed(0)} j · ${usd(r.m.cost)}/financé · financé ${Object.entries(r.f).map(([k, v]) => `${k} ${usd(v.paid)} (perdus ${pc(v.lost)})`).join(' | ')}`;
    const sysBetter = (r, b) => {
      const no = r.m.cost <= b.m.cost + 2 && r.m.any30 >= b.m.any30 - 0.005 && r.m.med <= b.m.med + 2
        && Object.keys(b.f).every((k) => r.f[k].paid >= b.f[k].paid - 25 && r.f[k].lost <= b.f[k].lost + 0.005)
        && r.d.per.every((p, i) => !(p < b.d.per[i] - 0.5)) && !(r.i.per[2] < b.i.per[2] - 0.5);
      const up = r.m.cost < b.m.cost - 2 || r.m.any30 > b.m.any30 + 0.005 || r.m.med < b.m.med - 2 || Object.keys(b.f).some((k) => r.f[k].paid > b.f[k].paid + 25)
        || r.d.per.some((p, i) => p > b.d.per[i] + 0.5) || r.i.per[2] > b.i.per[2] + 0.5;
      return no && up;
    };
    let accD = [], accI = []; let best = sysEval([], []);
    console.log(`\n   Système actuel\n         ${sysFmt(best)}`);
    const CANDS = process.env.CANDS ? process.env.CANDS.split(',') : null;
    const all14 = [...dailyOk.map((c) => ({ ...c, kind: 'd' })), ...intraC.map((c) => ({ ...c, kind: 'i' }))].filter((c) => !CANDS || CANDS.includes(c.sid));
    // classement : chaque candidate seule sur le système
    const scored = all14.map((c) => { const r = sysEval(c.kind === 'd' ? c.l : [], c.kind === 'i' ? c.l : []); return { c, r, ok: sysBetter(r, best) }; });
    for (const { c, r, ok } of scored) console.log(`${ok ? '✅' : '  '} + ${c.sid}\n         ${sysFmt(r)}`);
    const kept = [];
    for (const { c } of scored.filter((x) => x.ok).sort((x, y) => x.r.m.cost - y.r.m.cost)) {
      const nd = c.kind === 'd' ? [...accD, ...c.l] : accD, ni = c.kind === 'i' ? [...accI, ...c.l] : accI;
      const r = sysEval(nd, ni);
      const ok = sysBetter(r, best);
      console.log(`${ok ? '✅' : '  '} ensemble + ${c.sid}\n         ${sysFmt(r)}`);
      if (ok) { accD = nd; accI = ni; best = r; kept.push(c.sid); }
    }
    console.log(`\n   Retenues : ${kept.join(', ') || 'aucune'}`);
  }
  /* ---------- 15. Une seule position par idée (plusieurs stratégies qui entrent ensemble sur le même marché) ---------- */
  if (want(15)) {
    console.log('=== 15. Entrées groupées : même marché, même sens, à moins de N minutes ===');
    // mode 'first' : une seule position (la première) ; 'split' : toutes, risque partagé ; 'cap' : risque total ≤ 1,5 × une
    const cluster = (l, win, mode) => {
      const xs = [...l].sort((a, b) => a.entryT - b.entryT); const out = []; const groups = [];
      for (const t of xs) {
        const g = groups.find((g2) => g2.m === t.market && g2.side === t.side && t.entryT - g2.t0 <= win && g2.open);
        if (g) g.list.push(t); else groups.push({ m: t.market, side: t.side, t0: t.entryT, list: [t], open: true });
        for (const g2 of groups) if (t.entryT - g2.t0 > win) g2.open = false;
      }
      let merged = 0;
      for (const g of groups) {
        if (g.list.length === 1) { out.push(g.list[0]); continue; }
        merged += g.list.length - 1;
        if (mode === 'first') out.push(g.list[0]);
        else if (mode === 'split') for (const t of g.list) out.push({ ...t, riskPct: t.riskPct / g.list.length });
        else for (const t of g.list) out.push({ ...t, riskPct: t.riskPct * Math.min(1, 1.5 / g.list.length) });
      }
      return { list: out.sort((a, b) => a.entryT - b.entryT), merged };
    };
    const refF = evaluate('ftmo', LIST('ftmo'));
    console.log(`   FTMO actuel                          ${fmt(refF)}`);
    for (const win of [60, 300, 900]) for (const mode of ['first', 'split', 'cap']) {
      const c = cluster(LIST('ftmo'), win, mode);
      const r = evaluate('ftmo', c.list);
      console.log(`${better(r, refF, 'ftmo') ? '✅' : '  '} FTMO ${String(win / 60).padStart(2)} min ${mode.padEnd(5)} (${String(c.merged).padStart(4)} groupés) ${fmt(r)}`);
    }
    for (const [k, [l, o, intraOnly]] of Object.entries(EVALS)) {
      console.log(`   Lucid ${k.padEnd(9)} actuel             ${fmtE(evRef[k], intraOnly)}`);
      for (const mode of ['first', 'split', 'cap']) {
        const c = cluster(l, 300, mode); const r = evalStats(c.list, o);
        console.log(`${evBetter(r, evRef[k], intraOnly) ? '✅' : '  '} Lucid ${k.padEnd(9)} 5 min ${mode.padEnd(5)} (${String(c.merged).padStart(4)}) ${fmtE(r, intraOnly)}`);
      }
    }
    for (const mode of ['first', 'split', 'cap']) fLine(`financé 5 min ${mode}`, funded(cluster(FLD, 300, mode).list, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? 1 / 3 : 1) }));
    console.log('');
  }
  /* ---------- 16. Idées d'un ami : verrou du jour, filtre de tendance, stratégies faibles, poids du journalier ---------- */
  if (want(16)) {
    console.log('=== 16. Moins de dépendance aux gros jours ===');
    const refF = evaluate('ftmo', LIST('ftmo'));
    const lineF = (name, r) => console.log(`${better(r, refF, 'ftmo') ? '✅' : '  '} FTMO  ${name.padEnd(48)} ${fmt(r)}`);
    const lineL = (k, name, r) => console.log(`${evBetter(r, evRef[k], EVALS[k][2]) ? '✅' : '  '} Lucid ${k.padEnd(9)} ${name.padEnd(38)} ${fmtE(r, EVALS[k][2])}`);
    console.log(`   FTMO actuel ${fmt(refF)}`);
    // 1. Verrou du jour : positions fermées quand le gain du jour atteint X
    console.log('-- 1. Fermer les positions quand la journée atteint +X');
    for (const p of [3, 4, 5]) lineF(`verrou du jour à +${p} % (${p * 1000} $)`, evaluate('ftmo', LIST('ftmo'), { dayLockUsd: p * 1000 }));
    for (const x of [900, 1200]) for (const k of ['intraday', 'combined', 'daily']) lineL(k, `verrou du jour à +${x} $`, evalStats(EVALS[k][0], { ...EVALS[k][1], dayLockUsd: x }));
    fLine('financé : verrou du jour à +1 000 $', funded(FLD, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? 1 / 3 : 1), dayLockUsd: 1000 }));
    // 2. Filtre de tendance journalière pour l'intraday
    console.log('-- 2. Intraday seulement dans le sens de la tendance journalière (veille)');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {};
    const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) {
      const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0);
      const c = d.map((k) => k.c), e50 = emaOf(c, 50), e200 = emaOf(c, 200);
      TR[m] = { t: d.map((k) => k.t), c, e50, e200 };
    }
    const trendAt = (m, t, mode) => {
      const T = TR[m]; if (!T) return 0;
      let lo = 0, hi = T.t.length - 1, i = -1;
      while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0;
      const up = mode === '200' ? T.c[i] > T.e200[i] : mode === '50/200' ? T.e50[i] > T.e200[i] : T.c[i] > T.e50[i] && T.e50[i] > T.e200[i];
      const dn = mode === '200' ? T.c[i] < T.e200[i] : mode === '50/200' ? T.e50[i] < T.e200[i] : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i];
      return up ? 1 : dn ? -1 : 0;
    };
    const trendF = (l, mode, neutral) => l.filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT, mode); return tr === 0 ? neutral : (tr === 1) === (t.side === 'long'); });
    for (const mode of ['200', '50/200', 'les deux']) for (const neutral of [true, false]) {
      const nm = `tendance ${mode}${neutral ? '' : ', rien si neutre'}`;
      lineF(nm, evaluate('ftmo', trendF(LIST('ftmo'), mode, neutral)));
      for (const k of ['intraday', 'combined']) lineL(k, nm, evalStats(trendF(EVALS[k][0], mode, neutral), EVALS[k][1]));
    }
    // 3. Stratégies faibles : chaque stratégie intraday retirée une à une
    console.log('-- 3. Retirer une stratégie intraday (une à une)');
    const intraIds = (l) => [...new Set(l.filter((t) => t.intraday).map((t) => t.sid))];
    for (const sid of intraIds(LIST('ftmo'))) lineF(`sans ${sid}`, evaluate('ftmo', LIST('ftmo').filter((t) => t.sid !== sid)));
    for (const sid of intraIds(INTRA)) lineL('intraday', `sans ${sid}`, evalStats(INTRA.filter((t) => t.sid !== sid), {}));
    // 4. Plus de poids sur le journalier (FTMO)
    console.log('-- 4. Journalières FTMO plus fortes');
    for (const m2 of [1.25, 1.5]) lineF(`journalières × ${m2}`, evaluate('ftmo', LIST('ftmo').map((t) => (t.intraday ? t : { ...t, riskPct: t.riskPct * m2 }))));
    for (const m2 of [1.25, 1.5]) lineF(`journalières × ${m2}, intraday × 0,75`, evaluate('ftmo', LIST('ftmo').map((t) => ({ ...t, riskPct: t.riskPct * (t.intraday ? 0.75 : m2) }))));
    console.log('');
  }
  /* ---------- 17. FTMO : combinaison des gagnants de la section 16 (ajout un à un, gardé si mieux) ---------- */
  if (want(17)) {
    console.log('=== 17. FTMO : combinaison (verrou +5 %, tendance, retraits de stratégies) ===');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const steps = {
      'verrou +5 %': { o: { dayLockUsd: 5000 } },
      'tendance (les deux)': { f: (l) => l.filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr === 0 || (tr === 1) === (t.side === 'long'); }) },
      'tendance (les deux), rien si neutre': { f: (l) => l.filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); }) },
      ...Object.fromEntries(['gold:g_orb30', 'gold:g_nypdl', 'tlt:n_crabel7_15', 'lly:n_orb5s', 'nas100:n_orb5s'].map((sid) => [`sans ${sid}`, { f: (l) => l.filter((t) => t.sid !== sid) }])),
    };
    const apply = (keys) => { let l = LIST('ftmo'); let o = {}; for (const k of keys) { if (steps[k].f) l = steps[k].f(l); if (steps[k].o) o = { ...o, ...steps[k].o }; } return evaluate('ftmo', l, o); };
    let cur = []; let best = evaluate('ftmo', LIST('ftmo'));
    console.log(`   actuel ${fmt(best)}`);
    const score = (r) => r.per.reduce((a, b) => a + b, 0);
    for (;;) {
      const tries = Object.keys(steps).filter((k) => !cur.includes(k) && !(k.startsWith('tendance') && cur.some((c) => c.startsWith('tendance')))).map((k) => ({ k, r: apply([...cur, k]) })).filter((x) => better(x.r, best, 'ftmo'));
      if (!tries.length) break;
      tries.sort((a, b) => score(b.r) - score(a.r));
      cur = [...cur, tries[0].k]; best = tries[0].r;
      console.log(`✅ + ${tries[0].k.padEnd(40)} ${fmt(best)}`);
    }
    console.log(`   retenu : ${cur.join(' · ') || 'rien'}`);
    // Contrôle : le même ensemble sur des départs décalés (années impaires / paires), pour voir si c'est stable
    console.log('');
  }
  /* ---------- 18. Test de résistance : chaque trade perd h R (frais, glissement, avantage surestimé) ---------- */
  if (want(18)) {
    console.log('=== 18. Test de résistance : avantage réduit de h R par trade ===');
    const hc = (l, h) => (h ? l.map((t) => ({ ...t, pnlPct: t.pnlPct - h * stopPct(t) })) : l);
    const avgR = (l) => l.reduce((a2, t) => a2 + R(t), 0) / Math.max(1, l.length);
    // FTMO réglage actuel : filtre de tendance (les deux, rien si neutre) + verrou du jour à +5 %
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const CUR = { sizer: (t, st) => baseSizer(t, st) * (st.paid ? 1 / 3 : 1) };
    for (const h of [0, 0.02, 0.03, 0.05, 0.1]) {
      console.log(`-- h = ${h} R par trade (R moyen : Lucid intraday ${avgR(hc(INTRA, h)).toFixed(3)} · journalières ${avgR(hc(DAILY, h)).toFixed(3)} · FTMO ${avgR(hc(FTL, h)).toFixed(3)})`);
      console.log(`   FTMO (réglage actuel)         ${fmt(evaluate('ftmo', hc(FTL, h), { dayLockUsd: 5000 }))}`);
      for (const [k, [l, o, intraOnly]] of Object.entries(EVALS)) console.log(`   Lucid ${k.padEnd(9)}               ${fmtE(evalStats(hc(l, h), o), intraOnly)}`);
      console.log(`   Lucid deux évaluations        ${multi([hc(INTRA, h), hc(DAILY, h)])}`);
      fline('Lucid financé', funded(hc(FLD, h), CUR));
    }
    console.log('');
  }
  /* ---------- 19. Compte FTMO + cassure 4 h crypto (BTC, ETH : volume + vrai delta, src/crypto4h.js) ---------- */
  if (want(19)) {
    console.log('=== 19. FTMO (réglage actuel) + cassure 4 h BTC / ETH ===');
    const { loadKlines, loadFunding, backtest4h } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = { ...RF.levCap, btc: 3, eth: 3 };
    const ref = evaluate('ftmo', FTL, { dayLockUsd: 5000, levCap: LEV });
    console.log(`   FTMO actuel ${fmt(ref)}`);
    const cr = (o, side) => ['BTCUSDT', 'ETHUSDT'].flatMap((s) => backtest4h(loadKlines(s), { ...o, side, funding: loadFunding(s) })
      .map((t) => ({ ...t, sid: `${s.slice(0, 3).toLowerCase()}:x_brk4h`, market: s.slice(0, 3).toLowerCase(), intraday: false })));
    const SETS = { 'N 40, volume + delta ≥ 1 σ (choisi sur 2020–23)': { n: 40, kVol: 1, kDelta: 1 }, 'N 20, volume + delta ≥ 0,5 σ (proposé)': { n: 20, kVol: 0.5, kDelta: 0.5 }, 'N 20, cassure seule': { n: 20, useVol: false, useDelta: false } };
    for (const [nm, o] of Object.entries(SETS)) for (const side of ['both', 'long']) for (const risk of [0.25, 0.5, 1]) {
      const add = cr(o, side).map((t) => ({ ...t, riskPct: risk }));
      const r = evaluate('ftmo', [...FTL, ...add].sort((a2, b) => a2.entryT - b.entryT), { dayLockUsd: 5000, levCap: LEV });
      console.log(`${better(r, ref, 'ftmo') ? '✅' : '  '} + ${nm}${side === 'long' ? ', achats seuls' : ''} à ${risk} % (${add.length} trades)`.padEnd(86) + fmt(r));
    }
    console.log('');
  }
  /* ---------- 20. FTMO + règles exactes de l'ami (orderflow-lab), BTC/ETH puis 11 cryptos ---------- */
  if (want(20)) {
    console.log('=== 20. FTMO (réglage actuel v5.45) + règles de l\'ami ===');
    const { loadKlines, loadFunding, backtest4h, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const tag = (l, s, sid, risk) => l.map((t) => ({ ...t, sid: `${s}:${sid}`, market: s, intraday: false, riskPct: risk }));
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const run = (add) => evaluate('ftmo', [...FTL, ...add].sort((a2, b) => a2.entryT - b.entryT || String(a2.sid).localeCompare(String(b.sid))), { dayLockUsd: 5000, levCap: LEV });
    const cur = ['BTCUSDT', 'ETHUSDT'].flatMap((s) => tag(backtest4h(loadKlines(s), { side: 'long', funding: loadFunding(s) }), s.slice(0, -4).toLowerCase(), 'x_brk4h', 0.25));
    const base = run([]); const ref = run(cur);
    console.log(`   sans crypto ${fmt(base)}\n   v5.45 (BTC/ETH, nos règles, achats, 0,25 %) ${fmt(ref)}`);
    const fr = (syms, side, risk) => syms.flatMap((s) => { let bars; try { bars = loadKlines(s); } catch { return []; } return bars.length > 500 ? tag(backtestFriend(bars, { side, funding: loadFunding(s) }), s.slice(0, -4).toLowerCase(), 'x_flow4h', risk) : []; });
    const ALL11 = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LTCUSDT', 'LINKUSDT', 'DOTUSDT', 'BCHUSDT', 'AVAXUSDT'];
    for (const [nm, syms] of [['BTC + ETH', ['BTCUSDT', 'ETHUSDT']], ['11 cryptos', ALL11]]) for (const side of ['long', 'both']) for (const risk of [0.1, 0.15, 0.25]) {
      const add = fr(syms, side, risk); const r = run(add);
      console.log(`${better(r, ref, 'ftmo') ? '✅' : '  '} règles de l'ami, ${nm}, ${side === 'long' ? 'achats seuls' : 'achats + ventes'}, ${risk} % (${add.length} trades)`.padEnd(80) + fmt(r));
    }
    console.log('');
  }
  /* ---------- 21. FTMO v5.46 + ventes de cassure en tendance baissière (A) et tendance journalière à l'achat (C) ---------- */
  if (want(21)) {
    console.log('=== 21. FTMO (v5.46) + nouvelles stratégies crypto ===');
    const { loadKlines, loadFunding, backtestFriend, simGeneric, features4h } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const run = (add) => evaluate('ftmo', [...FTL, ...add].sort((a2, b) => a2.entryT - b.entryT || String(a2.sid).localeCompare(String(b.sid))), { dayLockUsd: 5000, levCap: LEV });
    const tag = (l, s, sid, risk) => l.map((t) => ({ ...t, sid: `${s}:${sid}`, market: s, intraday: false, riskPct: risk }));
    const D = {}; for (const s of ['BTCUSDT', 'ETHUSDT']) { const bars = loadKlines(s); D[s] = { bars, funding: loadFunding(s), ft: features4h(bars) }; }
    const cur = ['BTCUSDT', 'ETHUSDT'].flatMap((s) => tag(backtestFriend(D[s].bars, { side: 'long', funding: D[s].funding }), s.slice(0, -4).toLowerCase(), 'x_flow4h', 0.25));
    const A = (risk) => ['BTCUSDT', 'ETHUSDT'].flatMap((s) => { const { bars, funding, ft } = D[s];
      return tag(backtestFriend(bars, { side: 'short', funding }).filter((t) => { let lo = 0, hi = bars.length - 1; while (lo < hi) { const md = (lo + hi) >> 1; if (bars[md].t < t.entryT) lo = md + 1; else hi = md; } const d = ft.dIdx[lo - 1]; return d >= 200 && ft.e50[d] < ft.e200[d]; }), s.slice(0, -4).toLowerCase(), 'x_flow4h_s', risk); });
    const C = (risk) => ['BTCUSDT', 'ETHUSDT'].flatMap((s) => { const { bars, funding, ft } = D[s];
      const side = (i) => { const d = ft.dIdx[i]; if (d < 200 || !Number.isFinite(ft.sma200[d])) return 0; return ft.dCloses[d].c > ft.sma200[d] ? 1 : -1; };
      return tag(simGeneric(bars, (i) => { if (i < 7 || side(i) !== 1) return null; const isDayEnd = Math.floor(bars[i + 1].t / 86400) !== Math.floor(bars[i].t / 86400); if (!isDayEnd || side(i - 6) === 1) return null; return { dir: 1, risk: 3 * 6 * ft.atr[i] / Math.sqrt(6), maxBars: 180, exit: (j, dir) => side(j) === -dir }; }, { funding }), s.slice(0, -4).toLowerCase(), 'x_sma200d', risk); });
    const ref = run(cur);
    console.log(`   v5.46 ${fmt(ref)}`);
    for (const risk of [0.15, 0.25]) {
      const rA = run([...cur, ...A(risk)]); console.log(`${better(rA, ref, 'ftmo') ? '✅' : '  '} + A ventes en tendance baissière à ${risk} %`.padEnd(60) + fmt(rA));
      const rC = run([...cur, ...C(risk)]); console.log(`${better(rC, ref, 'ftmo') ? '✅' : '  '} + C tendance journalière (achats) à ${risk} %`.padEnd(60) + fmt(rC));
      const rAC = run([...cur, ...A(risk), ...C(risk)]); console.log(`${better(rAC, ref, 'ftmo') ? '✅' : '  '} + A + C à ${risk} %`.padEnd(60) + fmt(rAC));
    }
    console.log('');
  }
  /* ---------- 22. Délai pour réussir un challenge avec chaque stratégie SEULE ---------- */
  if (want(22)) {
    console.log('=== 22. Chaque stratégie seule : réussite < 1 an et délai médian (2009–19 | 2020–26 | nov. 24–26) ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s) => backtestFriend(loadKlines(s), { side: 'long', funding: loadFunding(s) }).map((t) => ({ ...t, sid: `${s.slice(0, 3).toLowerCase()}:x_flow4h`, market: s.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const ALLF = [...FTL, ...crypto];
    const cell = (r, i) => (Number.isFinite(r.per[i]) ? `${String(r.per[i].toFixed(0)).padStart(3)} %${r.days?.[i] ? ` ${String(r.days[i].toFixed(0)).padStart(3)} j` : '      '}` : '   —      ');
    const row = (nm, r) => console.log(`   ${nm.padEnd(30)} ${[0, 1, 2].map((i) => cell(r, i)).join(' | ')}`);
    console.log('-- FTMO 100K, 1 étape (+10 %), réglage actuel ; chaque stratégie à son risque du compte');
    row('COMPTE ENTIER', evaluate('ftmo', ALLF.sort((a2, b) => a2.entryT - b.entryT), { dayLockUsd: 5000, levCap: LEV }));
    for (const sid of [...new Set(ALLF.map((t) => t.sid))].sort()) row(sid, evaluate('ftmo', ALLF.filter((t) => t.sid === sid), { dayLockUsd: 5000, levCap: LEV }));
    console.log('-- Lucid 50K (+3 000 $), évaluation combinée (toutes ses stratégies) puis chacune seule');
    row('COMPTE ENTIER', evaluate('lucid', L));
    for (const sid of [...new Set(L.map((t) => t.sid))].sort()) row(sid, evaluate('lucid', L.filter((t) => t.sid === sid)));
    console.log('');
  }
  /* ---------- 23. Nasdaq : zone d'accumulation de volume (Trader Dale) HORS séance de New York ---------- */
  if (want(23)) {
    console.log('=== 23. Nasdaq VP1 hors séance (QQQ avant 9 h 30 / après 16 h, objectif 2 R) ===');
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30); const lv = findLevels(b30, D30, new Set(['VP1']));
    const inNy = (t) => nySession([{ t }]).length === 1;
    const vp = (slF) => execute(raw, lv, D30, { slF, rr: 2, cost: 0.02, maxSec: 86400 }).filter((t) => !inNy(t.entryT))
      .map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5 }));
    for (const slF of [0.15, 0.2]) {
      const T = vp(slF);
      console.log(`  stop ${slF * 100} % ATR : ${T.length} trades, ${(T.reduce((a2, t) => a2 + t.r, 0) / T.length).toFixed(2)} R`);
      for (const k of ['intraday', 'combined']) {
        const [l, o, intraOnly] = EVALS[k];
        const risk = (cfg.lucidIntradayRisk ?? 0.45) * (cfg.lucidEvalIntradayMul ?? 3);
        const r = evalStats([...l, ...T.map((t) => ({ ...t, riskPct: risk }))].sort((a2, b) => a2.entryT - b.entryT), o);
        console.log(`${evBetter(r, evRef[k], intraOnly) ? '✅' : '  '}   Lucid ${k.padEnd(9)} + VP1 hors séance ${fmtE(r, intraOnly)}   (sans : ${fmtE(evRef[k], intraOnly)})`);
      }
      const refF = evaluate('ftmo', LIST('ftmo'));
      for (const risk of [0.15, 0.3, 0.5]) {
        const r = evaluate('ftmo', [...LIST('ftmo'), ...T.map((t) => ({ ...t, riskPct: risk }))].sort((a2, b) => a2.entryT - b.entryT));
        console.log(`${better(r, refF, 'ftmo') ? '✅' : '  '}   FTMO + VP1 hors séance à ${risk} %  ${fmt(r)}   (sans : ${fmt(refF)})`);
      }
    }
    console.log('');
  }
  /* ---------- 24. Vitesse réelle : jours jusqu'au 1er compte financé, en rachetant l'évaluation après chaque échec ---------- */
  if (want(24)) {
    console.log("=== 24. Jours jusqu'au 1er compte financé (évaluation rachetée le jour ouvré suivant chaque échec), nov. 24–26 ===");
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => {
      let s = s0, bought = 0;
      while (s < s0 + horizon * DAY) {
        bought++;
        const r = runPhase(l.filter((t) => t.entryT >= s && t.entryT < s + 200 * DAY), { ...o, from: s });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open') return { d: Infinity, bought };
        s = nextWd(r.at);
      }
      return { d: Infinity, bought };
    };
    const SPAN = L[L.length - 1].entryT - 130 * DAY;
    const S0 = starts(A0, SPAN);
    // chains : liste de [trades, options] lancées en même temps (plusieurs évaluations en parallèle, chacune rachetée)
    const speed = (chains) => {
      let n = 0, d14 = 0, d30 = 0, d60 = 0, bought = 0, funded = 0; const ds = [];
      for (const s0 of S0) {
        n++; let first = Infinity;
        for (const [l, o] of chains) { const r = chain(l, o, s0); bought += r.bought; if (Number.isFinite(r.d)) funded++; first = Math.min(first, r.d); }
        if (first <= 14) d14++; if (first <= 30) d30++; if (first <= 60) d60++; ds.push(first);
      }
      const med = median(ds);
      return { d14: d14 / n, d30: d30 / n, d60: d60 / n, med, evals: bought / n, perFunded: bought / Math.max(1, funded) };
    };
    const fmtS = (r, price) => `1er financé ≤ 14 j ${pc(r.d14)} · ≤ 30 j ${pc(r.d30)} · ≤ 60 j ${pc(r.d60)} · médiane ${Number.isFinite(r.med) ? r.med.toFixed(0).padStart(3) : ' — '} j · évaluations achetées ${r.evals.toFixed(1)}${price ? ` (${usd(r.evals * price)})` : ''}`;
    const show = (name, r, price = PRICE50) => console.log(`   ${name.padEnd(52)} ${fmtS(r, price)}`);
    const RLI = { ...RL }, RLD = { ...RL, ...NODM };
    // VP1 Nasdaq hors séance (idée 23), au risque intraday Lucid
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL }));
    const withVp = (l) => [...l, ...VP].sort((x, y) => x.entryT - y.entryT);
    console.log('  Lucid, chaque évaluation seule :');
    show('intraday (actuel : risque × 3, stop à +750 $ ou 1 perte)', speed([[INTRA, RLI]]));
    show('journalière (actuel)', speed([[DAILY, RLD]]));
    show('combinée (actuel)', speed([[L, RL]]));
    console.log('  Lucid, les 3 évaluations en même temps (comme en direct) :');
    const ref3 = speed([[INTRA, RLI], [DAILY, RLD], [L, RL]]);
    show('actuel', ref3);
    const v = (name, chains) => show(name, speed(chains));
    for (const m of [2 / 3, 4 / 3, 5 / 3]) v(`intraday risque × ${(m * 3).toFixed(0)} (au lieu de × 3)`, [[scale(INTRA, m), RLI], [DAILY, RLD], [L, RL]]);
    for (const m of [2 / 3, 4 / 3, 5 / 3]) v(`intraday ET combinée risque × ${(m * 3).toFixed(0)} sur l'intraday`, [[scale(INTRA, m), RLI], [DAILY, RLD], [L.map((t) => (t.intraday ? { ...t, riskPct: t.riskPct * m } : t)), RL]]);
    for (const m of [1.5, 2]) v(`journalière risque × ${m}`, [[INTRA, RLI], [scale(DAILY, m), RLD], [L, RL]]);
    for (const cap of [1000, 1500, Infinity]) v(`intraday : journée finie à +${cap === Infinity ? '∞' : cap} $ (au lieu de +750 $)`, [[INTRA, { ...RLI, dayProfitCapUsd: cap }], [DAILY, RLD], [L, RL]]);
    v('intraday : journée finie après 2 pertes (au lieu de 1)', [[INTRA, { ...RLI, maxLossesPerDay: 2 }], [DAILY, RLD], [L, RL]]);
    v('+ VP1 Nasdaq hors séance sur l\'intraday', [[withVp(INTRA), RLI], [DAILY, RLD], [L, RL]]);
    v('+ VP1 Nasdaq hors séance sur l\'intraday et la combinée', [[withVp(INTRA), RLI], [DAILY, RLD], [withVp(L), RL]]);
    v('2 évaluations intraday en même temps (au lieu de la journalière)', [[INTRA, RLI], [INTRA, RLI], [L, RL]]);
    v('4 évaluations (2e intraday en plus)', [[INTRA, RLI], [INTRA, RLI], [DAILY, RLD], [L, RL]]);
    console.log('  FTMO 1-step 100K :');
    const FL0 = LIST('ftmo');
    show('actuel', speed([[FL0, RF]]), 0);
    for (const m of [1.25, 1.5, 2]) show(`risque × ${m}`, speed([[scale(FL0, m), RF]]), 0);
    show('verrou du jour +5 % → +3 %', speed([[FL0, { ...RF, dayLockUsd: 3000 }]]), 0);
    console.log('');
  }
  /* ---------- 26. Vitesse, combinaisons : jours jusqu'au 1er compte financé, en rachetant l'évaluation après chaque échec ---------- */
  if (want(26)) {
    console.log("=== 26. Combinaisons : jours jusqu'au 1er compte financé (évaluation rachetée le jour ouvré suivant chaque échec), nov. 24–26 ===");
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => {
      let s = s0, bought = 0;
      while (s < s0 + horizon * DAY) {
        bought++;
        const r = runPhase(l.filter((t) => t.entryT >= s && t.entryT < s + 200 * DAY), { ...o, from: s });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open') return { d: Infinity, bought };
        s = nextWd(r.at);
      }
      return { d: Infinity, bought };
    };
    const SPAN = L[L.length - 1].entryT - 130 * DAY;
    const S0 = starts(A0, SPAN);
    // chains : liste de [trades, options] lancées en même temps (plusieurs évaluations en parallèle, chacune rachetée)
    const speed = (chains) => {
      let n = 0, d14 = 0, d30 = 0, d60 = 0, bought = 0, funded = 0; const ds = [];
      for (const s0 of S0) {
        n++; let first = Infinity;
        for (const [l, o] of chains) { const r = chain(l, o, s0); bought += r.bought; if (Number.isFinite(r.d)) funded++; first = Math.min(first, r.d); }
        if (first <= 14) d14++; if (first <= 30) d30++; if (first <= 60) d60++; ds.push(first);
      }
      const med = median(ds);
      return { d14: d14 / n, d30: d30 / n, d60: d60 / n, med, evals: bought / n, perFunded: bought / Math.max(1, funded) };
    };
    const fmtS = (r, price) => `1er financé ≤ 14 j ${pc(r.d14)} · ≤ 30 j ${pc(r.d30)} · ≤ 60 j ${pc(r.d60)} · médiane ${Number.isFinite(r.med) ? r.med.toFixed(0).padStart(3) : ' — '} j · évaluations achetées ${r.evals.toFixed(1)}${price ? ` (${usd(r.evals * price)})` : ''}`;
    const show = (name, r, price = PRICE50) => console.log(`   ${name.padEnd(52)} ${fmtS(r, price)}`);
    const RLI = { ...RL }, RLD = { ...RL, ...NODM };
    // VP1 Nasdaq hors séance (idée 23), au risque intraday Lucid
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL }));
    const withVp = (l) => [...l, ...VP].sort((x, y) => x.entryT - y.entryT);
    const ref = speed([[INTRA, RLI], [DAILY, RLD], [L, RL]]);
    show('actuel (3 évaluations)', ref);
    const V = (name, intraL, intraO, combL = L, combO = RL) => show(name, speed([[intraL, intraO], [DAILY, RLD], [combL, combO]]));
    for (const k of [2, 3, Infinity]) V(`intraday : ${k === Infinity ? 'pas de limite de pertes' : `${k} pertes`} par jour`, INTRA, { ...RLI, maxLossesPerDay: k });
    V('intraday 2 pertes + combinée 2 pertes', INTRA, { ...RLI, maxLossesPerDay: 2 }, L, { ...RL, maxLossesPerDay: 2 });
    V('intraday 2 pertes + VP1', withVp(INTRA), { ...RLI, maxLossesPerDay: 2 });
    V('intraday 2 pertes + VP1, combinée 2 pertes + VP1', withVp(INTRA), { ...RLI, maxLossesPerDay: 2 }, withVp(L), { ...RL, maxLossesPerDay: 2 });
    V('intraday 3 pertes + VP1', withVp(INTRA), { ...RLI, maxLossesPerDay: 3 });
    for (const m of [4 / 3, 5 / 3]) V(`intraday 2 pertes + VP1, risque × ${(m * 3).toFixed(0)}`, scale(withVp(INTRA), m), { ...RLI, maxLossesPerDay: 2 });
    V('intraday 2 pertes + VP1, sans stop à +750 $', withVp(INTRA), { ...RLI, maxLossesPerDay: 2, dayProfitCapUsd: Infinity });
    // contrôle : la même chose jugée sur la réussite d'une seule évaluation (règle « rien ne baisse »)
    console.log('  Une seule évaluation intraday (réussite < 1 an nov. 24–26, ≤ 14 / 30 j, échecs ≤ 14 j) :');
    for (const [nm, l, o] of [['actuel', INTRA, {}], ['2 pertes', INTRA, { maxLossesPerDay: 2 }], ['+ VP1', withVp(INTRA), {}], ['2 pertes + VP1', withVp(INTRA), { maxLossesPerDay: 2 }]]) console.log(`   ${nm.padEnd(20)} ${fmtE(evalStats(l, o), true)}`);
    console.log('');
  }
  /* ---------- 27. Vitesse Lucid, suite : jours jusqu'au 1er compte financé, en rachetant l'évaluation après chaque échec ---------- */
  if (want(27)) {
    console.log("=== 27. Lucid, suite : jours jusqu'au 1er compte financé (évaluation rachetée le jour ouvré suivant chaque échec), nov. 24–26 ===");
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => {
      let s = s0, bought = 0;
      while (s < s0 + horizon * DAY) {
        bought++;
        const r = runPhase(l.filter((t) => t.entryT >= s && t.entryT < s + 200 * DAY), { ...o, from: s });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open') return { d: Infinity, bought };
        s = nextWd(r.at);
      }
      return { d: Infinity, bought };
    };
    const SPAN = L[L.length - 1].entryT - 130 * DAY;
    const S0 = starts(A0, SPAN);
    // chains : liste de [trades, options] lancées en même temps (plusieurs évaluations en parallèle, chacune rachetée)
    const speed = (chains) => {
      let n = 0, d14 = 0, d30 = 0, d60 = 0, bought = 0, funded = 0; const ds = [];
      for (const s0 of S0) {
        n++; let first = Infinity;
        for (const [l, o] of chains) { const r = chain(l, o, s0); bought += r.bought; if (Number.isFinite(r.d)) funded++; first = Math.min(first, r.d); }
        if (first <= 14) d14++; if (first <= 30) d30++; if (first <= 60) d60++; ds.push(first);
      }
      const med = median(ds);
      return { d14: d14 / n, d30: d30 / n, d60: d60 / n, med, evals: bought / n, perFunded: bought / Math.max(1, funded) };
    };
    const fmtS = (r, price) => `1er financé ≤ 14 j ${pc(r.d14)} · ≤ 30 j ${pc(r.d30)} · ≤ 60 j ${pc(r.d60)} · médiane ${Number.isFinite(r.med) ? r.med.toFixed(0).padStart(3) : ' — '} j · évaluations achetées ${r.evals.toFixed(1)}${price ? ` (${usd(r.evals * price)})` : ''}`;
    const show = (name, r, price = PRICE50) => console.log(`   ${name.padEnd(52)} ${fmtS(r, price)}`);
    const RLI = { ...RL }, RLD = { ...RL, ...NODM };
    // VP1 Nasdaq hors séance (idée 23), au risque intraday Lucid
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL }));
    const withVp = (l) => [...l, ...VP].sort((x, y) => x.entryT - y.entryT);
    const I2 = { ...RLI, maxLossesPerDay: 2 }; const IV = withVp(INTRA);
    const nasOnly = IV.filter((t) => t.market === 'nas100'), other = IV.filter((t) => t.market !== 'nas100' || t.sid === 'nas100:x_vp1x');
    console.log('  Base actuelle (v5.49) et remplacements de l\'évaluation journalière :');
    show('actuel v5.49 : intraday (2 pertes + VP1) + journalière + combinée', speed([[IV, I2], [DAILY, RLD], [L, RL]]));
    show('sans la journalière (2 évaluations)', speed([[IV, I2], [L, RL]]));
    show('journalière → 2e intraday à risque × 5', speed([[IV, I2], [scale(IV, 5 / 3), I2], [L, RL]]));
    show('journalière → 2e intraday à risque × 2', speed([[IV, I2], [scale(IV, 2 / 3), I2], [L, RL]]));
    show('journalière → 2e intraday sans limite de pertes ni stop du jour', speed([[IV, I2], [IV, { ...RLI, maxLossesPerDay: Infinity, dayProfitCapUsd: Infinity }], [L, RL]]));
    show('journalière → 2e intraday Nasdaq seul', speed([[IV, I2], [nasOnly, I2], [L, RL]]));
    show('journalière → 2e intraday sans le Nasdaq (argent, Dow, S&P, VP1)', speed([[IV, I2], [other, I2], [L, RL]]));
    show('2e intraday à risque × 5 EN PLUS (4 évaluations)', speed([[IV, I2], [scale(IV, 5 / 3), I2], [DAILY, RLD], [L, RL]]));
    console.log('  Réglages de la journée de l\'intraday (avec 2 pertes + VP1) :');
    for (const cap of [500, 1000, 1250]) show(`stop du jour à +${cap} $ (au lieu de +750 $)`, speed([[IV, { ...I2, dayProfitCapUsd: cap }], [DAILY, RLD], [L, RL]]));
    console.log('');
  }
  /* ---------- 28. Vitesse Lucid, risque plus haut : jours jusqu'au 1er compte financé, en rachetant l'évaluation après chaque échec ---------- */
  if (want(28)) {
    console.log("=== 28. Lucid, risque plus haut : jours jusqu'au 1er compte financé (évaluation rachetée le jour ouvré suivant chaque échec), nov. 24–26 ===");
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => {
      let s = s0, bought = 0;
      while (s < s0 + horizon * DAY) {
        bought++;
        const r = runPhase(l.filter((t) => t.entryT >= s && t.entryT < s + 200 * DAY), { ...o, from: s });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open') return { d: Infinity, bought };
        s = nextWd(r.at);
      }
      return { d: Infinity, bought };
    };
    const SPAN = L[L.length - 1].entryT - 130 * DAY;
    const S0 = starts(A0, SPAN);
    // chains : liste de [trades, options] lancées en même temps (plusieurs évaluations en parallèle, chacune rachetée)
    const speed = (chains) => {
      let n = 0, d14 = 0, d30 = 0, d60 = 0, bought = 0, funded = 0; const ds = [];
      for (const s0 of S0) {
        n++; let first = Infinity;
        for (const [l, o] of chains) { const r = chain(l, o, s0); bought += r.bought; if (Number.isFinite(r.d)) funded++; first = Math.min(first, r.d); }
        if (first <= 14) d14++; if (first <= 30) d30++; if (first <= 60) d60++; ds.push(first);
      }
      const med = median(ds);
      return { d14: d14 / n, d30: d30 / n, d60: d60 / n, med, evals: bought / n, perFunded: bought / Math.max(1, funded) };
    };
    const fmtS = (r, price) => `1er financé ≤ 14 j ${pc(r.d14)} · ≤ 30 j ${pc(r.d30)} · ≤ 60 j ${pc(r.d60)} · médiane ${Number.isFinite(r.med) ? r.med.toFixed(0).padStart(3) : ' — '} j · évaluations achetées ${r.evals.toFixed(1)}${price ? ` (${usd(r.evals * price)})` : ''}`;
    const show = (name, r, price = PRICE50) => console.log(`   ${name.padEnd(52)} ${fmtS(r, price)}`);
    const RLI = { ...RL }, RLD = { ...RL, ...NODM };
    // VP1 Nasdaq hors séance (idée 23), au risque intraday Lucid
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL }));
    const withVp = (l) => [...l, ...VP].sort((x, y) => x.entryT - y.entryT);
    const I2 = { ...RLI, maxLossesPerDay: 2 }; const IV = withVp(INTRA);
    show('actuel v5.49 (intraday × 3 + journalière + combinée)', speed([[IV, I2], [DAILY, RLD], [L, RL]]));
    for (const k of [5, 7, 10]) show(`intraday × 3 + 2e intraday × ${k} + combinée`, speed([[IV, I2], [scale(IV, k / 3), I2], [L, RL]]));
    for (const k of [5, 7, 10]) show(`intraday × ${k} + 2e intraday × ${k} + combinée`, speed([[scale(IV, k / 3), I2], [scale(IV, k / 3), I2], [L, RL]]));
    for (const k of [5, 7]) show(`intraday × 3 + 2e intraday × ${k} + combinée × 1,5`, speed([[IV, I2], [scale(IV, k / 3), I2], [scale(L, 1.5), RL]]));
    for (const k of [5, 7]) show(`intraday × 3 + 2e intraday × ${k} (sans la combinée)`, speed([[IV, I2], [scale(IV, k / 3), I2]]));
    console.log('');
  }
  /* ---------- 29. Vitesse Lucid, UNE seule évaluation : jours jusqu'au 1er compte financé, en rachetant l'évaluation après chaque échec ---------- */
  if (want(29)) {
    console.log("=== 29. Lucid, une seule évaluation : jours jusqu'au 1er compte financé (évaluation rachetée le jour ouvré suivant chaque échec), nov. 24–26 ===");
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => {
      let s = s0, bought = 0;
      while (s < s0 + horizon * DAY) {
        bought++;
        const r = runPhase(l.filter((t) => t.entryT >= s && t.entryT < s + 200 * DAY), { ...o, from: s });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open') return { d: Infinity, bought };
        s = nextWd(r.at);
      }
      return { d: Infinity, bought };
    };
    const SPAN = L[L.length - 1].entryT - 130 * DAY;
    const S0 = starts(A0, SPAN);
    // chains : liste de [trades, options] lancées en même temps (plusieurs évaluations en parallèle, chacune rachetée)
    const speed = (chains) => {
      let n = 0, d14 = 0, d30 = 0, d60 = 0, bought = 0, funded = 0; const ds = [];
      for (const s0 of S0) {
        n++; let first = Infinity;
        for (const [l, o] of chains) { const r = chain(l, o, s0); bought += r.bought; if (Number.isFinite(r.d)) funded++; first = Math.min(first, r.d); }
        if (first <= 14) d14++; if (first <= 30) d30++; if (first <= 60) d60++; ds.push(first);
      }
      const med = median(ds);
      return { d14: d14 / n, d30: d30 / n, d60: d60 / n, med, evals: bought / n, perFunded: bought / Math.max(1, funded) };
    };
    const fmtS = (r, price) => `1er financé ≤ 14 j ${pc(r.d14)} · ≤ 30 j ${pc(r.d30)} · ≤ 60 j ${pc(r.d60)} · médiane ${Number.isFinite(r.med) ? r.med.toFixed(0).padStart(3) : ' — '} j · évaluations achetées ${r.evals.toFixed(1)}${price ? ` (${usd(r.evals * price)})` : ''}`;
    const show = (name, r, price = PRICE50) => console.log(`   ${name.padEnd(52)} ${fmtS(r, price)}`);
    const RLI = { ...RL }, RLD = { ...RL, ...NODM };
    // VP1 Nasdaq hors séance (idée 23), au risque intraday Lucid
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL }));
    const withVp = (l) => [...l, ...VP].sort((x, y) => x.entryT - y.entryT);
    const I2 = { ...RLI, maxLossesPerDay: 2 }; const IV = withVp(INTRA);
    for (const k of [3, 4, 5, 7, 10]) show(`intraday seule × ${k} (2 pertes + VP1)`, speed([[scale(IV, k / 3), I2]]));
    show('intraday seule × 3, 3 pertes par jour', speed([[IV, { ...RLI, maxLossesPerDay: 3 }]]));
    show('intraday seule × 5, sans stop du jour ni limite de pertes', speed([[scale(IV, 5 / 3), { ...RLI, maxLossesPerDay: Infinity, dayProfitCapUsd: Infinity }]]));
    show('combinée seule (actuelle)', speed([[L, RL]]));
    show('combinée seule, intraday 2 pertes + VP1', speed([[withVp(L), { ...RL, maxLossesPerDay: 2 }]]));
    for (const k of [5, 7]) show(`combinée seule, intraday × ${k}, 2 pertes + VP1`, speed([[withVp(L).map((t) => (t.intraday ? { ...t, riskPct: t.riskPct * k / 3 } : t)), { ...RL, maxLossesPerDay: 2 }]]));
    console.log('');
  }
  /* ---------- 30. UNE évaluation achetée : réglage qui maximise la réussite (sans rachat) ---------- */
  if (want(30)) {
    console.log('=== 30. Une seule évaluation achetée : réussite (< 1 an) et délai médian, grille de réglages ===');
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL }));
    const withVp = (l) => [...l, ...VP].sort((x, y) => x.entryT - y.entryT);
    const quick = (l, o) => evaluate('lucid', l, { ...o, noSpeed: true }); // réussite < 1 an seulement (sans la boucle ≤ 14 j)
    const rows = [];
    const add = (kind, name, l, o, intraOnly) => { const r = quick(l, o); rows.push({ kind, name, r, intraOnly }); };
    for (const k of [1, 1.5, 2, 3]) for (const ml of [1, 2, Infinity]) for (const cap of [750, 1500, Infinity]) for (const vp of [false, true])
      add('intraday', `risque × ${k}, ${ml === Infinity ? 'pertes ∞' : `${ml} perte(s)`}, stop ${cap === Infinity ? '∞' : `+${cap} $`}${vp ? ', + VP1' : ''}`, scale(vp ? withVp(INTRA) : INTRA, k / 3), { maxLossesPerDay: ml, dayProfitCapUsd: cap }, true);
    for (const ki of [1, 2, 3]) for (const kd of [0.5, 1, 1.5]) for (const ml of [1, 2]) for (const vp of [false, true])
      add('combinée', `intraday × ${ki}, journalières × ${kd}, ${ml} perte(s)${vp ? ', + VP1' : ''}`, (vp ? withVp(L) : L).map((t) => ({ ...t, riskPct: t.riskPct * (t.intraday ? ki / 3 : kd) })), { maxLossesPerDay: ml }, false);
    for (const kd of [0.5, 0.75, 1, 1.25, 1.5, 2]) add('journalière', `journalières × ${kd}`, scale(DAILY, kd), NODM, false);
    const cell = (r, i) => (Number.isFinite(r.per[i]) ? `${r.per[i].toFixed(0).padStart(3)} %${r.days?.[i] ? ` ${r.days[i].toFixed(0).padStart(3)} j` : '      '}` : '   —      ');
    for (const kind of ['intraday', 'combinée', 'journalière']) {
      const xs = rows.filter((x) => x.kind === kind).sort((a2, b) => b.r.per[2] - a2.r.per[2] || (a2.r.days[2] || 1e9) - (b.r.days[2] || 1e9));
      console.log(`-- ${kind} (2009–19 | 2020–26 | nov. 24–26 ; réussite et délai médian), 12 meilleurs sur nov. 24–26 :`);
      for (const x of xs.slice(0, 12)) console.log(`   ${x.name.padEnd(56)} ${x.intraOnly ? `nov. 24–26 ${cell(x.r, 2)}` : [0, 1, 2].map((i) => cell(x.r, i)).join(' | ')}`);
      const cur = rows.find((x) => x.kind === kind && (kind === 'intraday' ? x.name === 'risque × 3, 2 perte(s), stop +750 $, + VP1' : kind === 'combinée' ? x.name === 'intraday × 3, journalières × 1, 1 perte(s)' : x.name === 'journalières × 1'));
      if (cur) console.log(`   (actuel) ${cur.name.padEnd(47)} ${cur.intraOnly ? `nov. 24–26 ${cell(cur.r, 2)}` : [0, 1, 2].map((i) => cell(cur.r, i)).join(' | ')}`);
    }
    console.log('');
  }
  /* ---------- 31. Compte financé Lucid, réglage actuel : combien par mois ---------- */
  if (want(31)) {
    console.log('=== 31. Compte financé Lucid, réglage actuel (journalières, risque × 3 jusqu\'au 1er retrait puis × 1), part du trader 90 % ===');
    const after = cfg.lucidFundedRiskMulAfter ?? 1, mul = cfg.lucidFundedRiskMul ?? 3;
    const cur = funded(FLD, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? after / mul : 1) });
    fline('actuel', cur);
    for (const [k, v] of Object.entries(cur)) if (v) console.log(`   ${k} : ${usd(v.paid)} sur 12 mois → ${usd(v.paid / 12)} par mois en moyenne · ${(v.nPays).toFixed(1)} retraits · compte perdu dans l'année ${pc(v.lost)}`);
    fline('risque × 3 tout le temps', fRef);
    console.log('');
  }
  /* ---------- 32. Compte financé Lucid : retraits mois par mois depuis le passage en financé ---------- */
  if (want(32)) {
    console.log('=== 32. Compte financé Lucid (réglage actuel) : retraits mois par mois depuis le passage en financé (part du trader 90 %) ===');
    const after = cfg.lucidFundedRiskMulAfter ?? 1, mul = cfg.lucidFundedRiskMul ?? 3;
    const o = { sizer: (t, st) => baseSizer(t, st) * (st.paid ? after / mul : 1) };
    for (const [k, [a0, intra, step]] of Object.entries(FP)) {
      const xs = FLD.filter((t) => (intra || !t.intraday) && t.entryT >= a0).sort((x, y) => x.entryT - y.entryT);
      const b = intra ? xs[xs.length - 1].entryT - 365 * DAY : Y(2025);
      const M = new Array(12).fill(0), alive = new Array(12).fill(0), any = new Array(12).fill(0); let n = 0;
      for (const s0 of starts(a0, b, step)) {
        n++;
        const r = runPhase(xs, { ...RLF, ...o, from: s0, until: s0 + 365 * DAY, payout: payoutWith({}) });
        const end = r.outcome === 'maxloss' ? r.at : s0 + 365 * DAY;
        for (const p2 of r.paid) { const m = Math.min(11, Math.floor((p2.t - s0) / (30.4 * DAY))); M[m] += p2.amount * 0.9; any[m]++; }
        for (let m = 0; m < 12; m++) if (s0 + m * 30.4 * DAY < end) alive[m]++;
      }
      console.log(`-- ${k} (${n} départs)`);
      let cum = 0;
      for (let m = 0; m < 12; m++) { cum += M[m] / n; console.log(`   mois ${String(m + 1).padStart(2)} : ${usd(M[m] / n).padStart(7)} en moyenne · un retrait ce mois-ci dans ${pc(any[m] / n)} des cas · compte encore en vie ${pc(alive[m] / n)} · cumul ${usd(cum)}`); }
    }
    console.log('');
  }
  /* ---------- 33. Trades par jour de bourse, chaque compte (nov. 24–26, comptes qui continuent sans objectif ni perte max) ---------- */
  if (want(33)) {
    console.log('=== 33. Trades pris par jour de bourse, chaque compte (nov. 24–26) ===');
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL }));
    const IV = [...INTRA, ...VP].sort((x, y) => x.entryT - y.entryT);
    const end = L[L.length - 1].entryT; const wd = starts(A0, end).length;
    const forever = { target: Infinity, maxLossUsd: 1e12, maxPct: 1e9, dailyPct: Infinity, until: end + DAY };
    const per = (name, l, o) => { const r = runPhase(l.filter((t) => t.entryT >= A0), { ...o, ...forever, from: A0 }); const sig = l.filter((t) => t.entryT >= A0).length;
      console.log(`   ${name.padEnd(46)} ${(r.taken / wd).toFixed(2)} trade(s) par jour (${r.taken} sur ${wd} jours ; signaux de ses stratégies ${(sig / wd).toFixed(2)} / jour) · jours avec au moins 1 trade : ${r.days} (${pc(r.days / wd)})`); };
    per('Lucid intraday (× 3, 2 pertes, + VP1)', IV, { ...RL, maxLossesPerDay: 2 });
    per('Lucid intraday ×5', scale(IV, 5 / 3), { ...RL, maxLossesPerDay: 2 });
    per('Lucid intraday safe (× 1,5, 1 perte)', scale(IV, 0.5), { ...RL, maxLossesPerDay: 1 });
    per('Lucid combinée', L, RL);
    const after = cfg.lucidFundedRiskMulAfter ?? 1, mul = cfg.lucidFundedRiskMul ?? 3;
    per('Lucid financé (journalières)', FLD, { ...RLF, sizer: (t, st) => baseSizer(t, st) * (st.paid ? after / mul : 1) });
    per('FTMO 100K (avant filtre de tendance et crypto)', LIST('ftmo'), { ...RF, dayLockUsd: 5000 });
    console.log('');
  }
  /* ---------- 34. Compte PERSO (ton argent, sans règles de prop firm) avec les stratégies du compte FTMO ---------- */
  if (want(34)) {
    console.log('=== 34. Compte perso : stratégies du compte FTMO (tendance, crypto, VP1), intérêts composés, sans règles ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }));
    const ALL = [...BASE, ...VP].filter((t) => Number.isFinite(t.pnlPct) && stopPct(t) > 0).sort((a2, b) => a2.exitT - b.exitT);
    // vrai simulateur (levier max, tailles, positions simultanées), taille fixe sur le capital de départ (pas d'intérêts
    // composés), chaque année civile repartie de zéro ; compte de 10 000 $
    const CAP = 10_000;
    const OP = { ...RF, capital: CAP, target: Infinity, maxPct: 1e9, dailyPct: Infinity, trailingMax: false, bestDayPct: 0, minDays: 0, dayLockUsd: Infinity, dayProfitCapUsd: Infinity, maxLossesPerDay: Infinity, levCap: LEV };
    const PER = { '2009–19 (journalières + or intraday)': [2009, 2019, false], '2020–23 (journalières + crypto)': [2020, 2023, false], '2025 (tout)': [2025, 2025, true] };
    for (const m of [1, 2, 3]) {
      console.log(`-- risque × ${m} (taille FTMO × ${m}) sur un compte perso de 10 000 $`);
      for (const [k, [y0, y1, intra]] of Object.entries(PER)) {
        const l = ALL.filter((t) => intra || !(t.intraday && t.market !== 'gold')).map((t) => ({ ...t, riskPct: t.riskPct * m })).sort((a2, b) => a2.entryT - b.entryT);
        const ys = [];
        for (let y = y0; y <= y1; y++) { const a = Y(y), b = Y(y + 1); const r = runPhase(l.filter((t) => t.entryT >= a && t.entryT < b), { ...OP, from: a, until: b }); ys.push({ y, g: (r.balance - CAP) / CAP, dd: r.maxDd / CAP }); }
        const avg = ys.reduce((x, z) => x + z.g, 0) / ys.length;
        console.log(`   ${k.padEnd(36)} moyenne ${(avg * 100).toFixed(0).padStart(4)} % par an (${usd(avg * CAP)}) · pire année ${(Math.min(...ys.map((z) => z.g)) * 100).toFixed(0)} % · pire baisse dans une année ${(Math.max(...ys.map((z) => z.dd)) * 100).toFixed(0)} % · années négatives ${ys.filter((z) => z.g < 0).length}/${ys.length}`);
      }
    }
    console.log('');
  }
  /* ---------- 35. Examen de g_orb30 et g_mom8 (or intraday) ---------- */
  if (want(35)) {
    console.log('=== 35. g_orb30 et g_mom8 : résultats par période, par année, par sens, et apport au compte FTMO ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const PERS = [['2009–12', Y(2009), Y(2013)], ['2013–16', Y(2013), Y(2017)], ['2017–19', Y(2017), Y(2020)], ['2020–23', Y(2020), Y(2024)], ['2024–26', Y(2024), Infinity]];
    const st = (l) => { const n = l.length; if (!n) return '—'; const r = l.map(R); const s2 = r.reduce((a2, b) => a2 + b, 0); return `${String(n).padStart(4)} trades · ${(100 * r.filter((x) => x > 0).length / n).toFixed(0).padStart(2)} % gagnants · ${(s2 / n >= 0 ? '+' : '') + (s2 / n).toFixed(2)} R/trade · total ${(s2 >= 0 ? '+' : '') + s2.toFixed(0)} R`; };
    const allG = LIST('ftmo').filter((t) => t.market === 'gold');
    for (const sid of ['gold:g_orb30', 'gold:g_mom8']) {
      const raw = allG.filter((t) => t.sid === sid), kept = BASE.filter((t) => t.sid === sid);
      console.log(`\n-- ${sid} (risque FTMO ${raw[0]?.riskPct ?? '—'} %)`);
      console.log(`   tout, sans filtre de tendance    ${st(raw)}`);
      console.log(`   avec le filtre de tendance (actuel) ${st(kept)}  · trades écartés par le filtre : ${st(raw.filter((t) => !kept.includes(t)))}`);
      for (const [k, a, b] of PERS) console.log(`   ${k.padEnd(9)} avec filtre ${st(kept.filter((t) => t.entryT >= a && t.entryT < b))}`);
      for (const side of ['long', 'short']) console.log(`   ${side === 'long' ? 'achats ' : 'ventes '}          ${st(kept.filter((t) => t.side === side))}`);
      const ys = {}; for (const t of kept) { const y = new Date(t.entryT * 1000).getUTCFullYear(); (ys[y] ??= []).push(R(t)); }
      console.log(`   par année (R) : ${Object.entries(ys).map(([y, r]) => `${y} ${(r.reduce((a2, b) => a2 + b, 0) >= 0 ? '+' : '')}${r.reduce((a2, b) => a2 + b, 0).toFixed(0)}`).join(' · ')}`);
      const ex = [...new Set(kept.map((t) => t.reason))].slice(0, 5); void ex;
    }
    console.log('\n-- Compte FTMO (réglages actuels) : réussite < 1 an (2009–19 | 2020–26 | nov. 24–26)');
    const run = (l) => evaluate('ftmo', l, OF);
    const ref = run(BASE);
    console.log(`   actuel                         ${fmt(ref)}`);
    for (const [nm, drop] of [['sans g_orb30', ['gold:g_orb30']], ['sans g_mom8', ['gold:g_mom8']], ['sans les deux', ['gold:g_orb30', 'gold:g_mom8']]]) {
      const r = run(BASE.filter((t) => !drop.includes(t.sid))); console.log(`${better(r, ref, 'ftmo') ? '✅' : '  '} ${nm.padEnd(30)} ${fmt(r)}`);
    }
    for (const m of [0.5, 1.5, 2]) { const r = run(BASE.map((t) => (t.sid === 'gold:g_mom8' ? { ...t, riskPct: t.riskPct * m } : t))); console.log(`${better(r, ref, 'ftmo') ? '✅' : '  '} g_mom8 risque × ${String(m).padEnd(16)} ${fmt(r)}`); }
    for (const m of [0.5, 1.5, 2]) { const r = run(BASE.map((t) => (t.sid === 'gold:g_orb30' ? { ...t, riskPct: t.riskPct * m } : t))); console.log(`${better(r, ref, 'ftmo') ? '✅' : '  '} g_orb30 risque × ${String(m).padEnd(15)} ${fmt(r)}`); }
    console.log('');
  }
  /* ---------- 36. g_orb30 (or) sur les évaluations Lucid, réglages actuels : jours jusqu'au 1er compte financé, en rachetant l'évaluation après chaque échec ---------- */
  if (want(36)) {
    console.log("=== 36. g_orb30 sur Lucid : jours jusqu'au 1er compte financé (évaluation rachetée le jour ouvré suivant chaque échec), nov. 24–26 ===");
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => {
      let s = s0, bought = 0;
      while (s < s0 + horizon * DAY) {
        bought++;
        const r = runPhase(l.filter((t) => t.entryT >= s && t.entryT < s + 200 * DAY), { ...o, from: s });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open') return { d: Infinity, bought };
        s = nextWd(r.at);
      }
      return { d: Infinity, bought };
    };
    const SPAN = L[L.length - 1].entryT - 130 * DAY;
    const S0 = starts(A0, SPAN);
    // chains : liste de [trades, options] lancées en même temps (plusieurs évaluations en parallèle, chacune rachetée)
    const speed = (chains) => {
      let n = 0, d14 = 0, d30 = 0, d60 = 0, bought = 0, funded = 0; const ds = [];
      for (const s0 of S0) {
        n++; let first = Infinity;
        for (const [l, o] of chains) { const r = chain(l, o, s0); bought += r.bought; if (Number.isFinite(r.d)) funded++; first = Math.min(first, r.d); }
        if (first <= 14) d14++; if (first <= 30) d30++; if (first <= 60) d60++; ds.push(first);
      }
      const med = median(ds);
      return { d14: d14 / n, d30: d30 / n, d60: d60 / n, med, evals: bought / n, perFunded: bought / Math.max(1, funded) };
    };
    const fmtS = (r, price) => `1er financé ≤ 14 j ${pc(r.d14)} · ≤ 30 j ${pc(r.d30)} · ≤ 60 j ${pc(r.d60)} · médiane ${Number.isFinite(r.med) ? r.med.toFixed(0).padStart(3) : ' — '} j · évaluations achetées ${r.evals.toFixed(1)}${price ? ` (${usd(r.evals * price)})` : ''}`;
    const show = (name, r, price = PRICE50) => console.log(`   ${name.padEnd(52)} ${fmtS(r, price)}`);
    const show2 = (name, r) => console.log(`   ${name.padEnd(52)} ${fmtE(r, true)}`);
    const RLI = { ...RL }, RLD = { ...RL, ...NODM };
    // VP1 Nasdaq hors séance (idée 23), au risque intraday Lucid
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL }));
    const withVp = (l) => [...l, ...VP].sort((x, y) => x.entryT - y.entryT);
    const I2 = { ...RLI, maxLossesPerDay: 2 }; const IV = withVp(INTRA);
    const YS = { gold: 'GC=F' }; const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, k = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { k = md; lo = md + 1; } else hi = md - 1; }
      if (k < 200) return 0; return T.c[k] > T.e50[k] && T.e50[k] > T.e200[k] ? 1 : T.c[k] < T.e50[k] && T.e50[k] < T.e200[k] ? -1 : 0; };
    const G0 = all.filter((t) => t.sid === 'gold:g_orb30' && t.intraday);
    const GT = G0.filter((t) => { const tr = trendAt('gold', t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    console.log(`   g_orb30 : ${G0.length} trades (${GT.length} dans le sens de la tendance) ; exemple de contrat : ${G0[0]?.contractUsd ? 'MGC' : 'CFD'}`);
    const withG = (l, G, risk) => [...l, ...G.map((t) => ({ ...t, riskPct: risk }))].sort((x, y) => x.entryT - y.entryT);
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL; // risque intraday d'évaluation (× 3)
    console.log('  Une seule évaluation intraday (réussite nov. 24–26, ≤ 14 / 30 j, échecs ≤ 14 j) :');
    show2('actuelle (2 pertes + VP1)', evalStats(IV, { maxLossesPerDay: 2 }));
    for (const [gn, G] of [['', G0], [' (tendance)', GT]]) for (const risk of [0.2, 0.45, EVR]) show2(`+ g_orb30${gn} à ${risk.toFixed(2)} %`, evalStats(withG(IV, G, risk), { maxLossesPerDay: 2 }));
    console.log('  Vitesse : 3 évaluations en parallèle (intraday × 3, intraday × 5, combinée), rachat après chaque échec :');
    show('actuel', speed([[IV, I2], [scale(IV, 5 / 3), I2], [L, RL]]));
    for (const [gn, G] of [['', G0], [' (tendance)', GT]]) for (const risk of [0.2, 0.45, EVR]) {
      const a = withG(IV, G, risk), b = withG(scale(IV, 5 / 3), G, risk * 5 / 3);
      show(`+ g_orb30${gn} à ${risk.toFixed(2)} % sur les 2 intraday`, speed([[a, I2], [b, I2], [L, RL]]));
    }
    show('+ g_orb30 (tendance) à 0,45 % sur les 2 intraday ET la combinée', speed([[withG(IV, GT, 0.45), I2], [withG(scale(IV, 5 / 3), GT, 0.75), I2], [withG(L, GT, 0.45), RL]]));
    console.log('  Évaluation « sûre » (× 1,5, 1 perte par jour), une seule achetée : réussite < 1 an nov. 24–26');
    const SAFE = scale(IV, 0.5);
    show2('actuelle', evalStats(SAFE, { maxLossesPerDay: 1 }));
    for (const risk of [0.2, 0.45, 0.68]) show2(`+ g_orb30 (tendance) à ${risk} %`, evalStats(withG(SAFE, GT, risk), { maxLossesPerDay: 1 }));
    console.log('');
  }
  /* ---------- 37. Statistiques des comptes actuels (v5.54) sur les données historiques ---------- */
  if (want(37)) {
    console.log('=== 37. Comptes actuels (v5.54) sur les données historiques ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // ADD_TSLA=1 (03/12/2026) : + gap-and-go Tesla (levier action FTMO 1:5), même risque que les autres intraday du compte
    if (process.env.ADD_TSLA) { const tsla = nyRun(await pg('TSLA'), strat('nas100:n_gapgo')[1], 'tsla:n_gapgo', 'tsla', 1, 0, 0.005).map((t) => ({ ...t, riskPct: fIntra })); LEV.tsla = 5; FTMO_TOP.push(...tsla); FTMO_TOP.sort((a2, b) => a2.entryT - b.entryT); console.log('   + Tesla gap-and-go : ' + tsla.length + ' trades, risque ' + fIntra + ' %'); }
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    const LTOP = [...goldTop(cfg.lucidEvalGoldRisk ?? 0.2), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, EVR, 82, 2.5))].sort((x, y) => x.entryT - y.entryT);
    if (process.env.DBG) {
      const per = (l, nm) => { const by = {}; for (const t of l.filter((x) => x.entryT >= A0)) { (by[t.sid] ??= []).push(R(t)); }
        console.log(nm); for (const [k, r] of Object.entries(by)) console.log(`   ${k.padEnd(26)} ${String(r.length).padStart(4)} trades nov. 24–26 · ${(r.reduce((x, y) => x + y, 0) / r.length).toFixed(2)} R/trade · ${(100 * r.filter((x) => x > 0).length / r.length).toFixed(0)} % gagnants · risque ${l.find((t) => t.sid === k).riskPct}`); };
      per(FTMO_TOP, 'FTMO top 6'); per(LTOP, 'Lucid top 6'); per(FTMO_MAIN.filter((t) => TOP.includes(t.sid)), 'mêmes stratégies dans le compte FTMO principal');
      per(INTRA.filter((t) => TOP.includes(t.sid)), 'mêmes stratégies dans les listes Lucid');
    }
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => { let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) { bought++; const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < s2 + 200 * DAY), { ...o, from: s2 });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought }; if (r.outcome === 'open') return { d: Infinity, bought }; s2 = nextWd(r.at); }
      return { d: Infinity, bought }; };
    const speed = (l, o) => { let n = 0, d14 = 0, d30 = 0, d60 = 0, b = 0; const ds = [];
      for (const s0 of starts(A0, l[l.length - 1].entryT - 130 * DAY)) { n++; const r = chain(l, o, s0); b += r.bought; if (r.d <= 14) d14++; if (r.d <= 30) d30++; if (r.d <= 60) d60++; ds.push(r.d); }
      const md = median(ds); return `avec rachats : 1er financé ≤ 14 j ${pc(d14 / n)} · ≤ 30 j ${pc(d30 / n)} · ≤ 60 j ${pc(d60 / n)} · médiane ${Number.isFinite(md) ? md.toFixed(0) : '—'} j · ${(b / n).toFixed(1)} achetés`; };
    const cell = (r, i2) => (Number.isFinite(r.per[i2]) ? `${r.per[i2].toFixed(0).padStart(3)} %${r.days?.[i2] ? ` en ${r.days[i2].toFixed(0)} j` : ''}` : '—');
    const tr = (l) => l.length;
    console.log(`\n-- FTMO 100K 1 étape (+10 %, perte du jour 3 %, perte max 10 % suiveuse) : réussite < 1 an et délai médian`);
    for (const [nm, l] of [['FTMO principal', FTMO_MAIN], ['FTMO top 6', FTMO_TOP]]) {
      const r = evaluate('ftmo', l, OF);
      console.log(`   ${nm.padEnd(16)} 2009–19 ${cell(r, 0)} · 2020–26 ${cell(r, 1)} · nov. 24–26 ${cell(r, 2)}   (${tr(l)} trades)`);
      console.log(`   ${''.padEnd(16)} ${speed(l, { ...RF, ...OF })}`);
    }
    console.log('\n-- Lucid 50K (+3 000 $, perte max 2 000 $ suiveuse en fin de journée) : nov. 24–26');
    for (const [nm, l, o] of [['Lucid sûre', SAFE, { maxLossesPerDay: 1 }], ['Lucid top 6', LTOP, { maxLossesPerDay: 2 }]]) {
      const r = evalStats(l, o);
      console.log(`   ${nm.padEnd(16)} réussite < 1 an ${pc(r.per[2] / 100)} · ≤ 14 j ${pc(r.p14 / 100)} · ≤ 30 j ${pc(r.p30 / 100)} · échec ≤ 14 j ${pc(r.f14 / 100)}   (${tr(l.filter((t) => t.entryT >= A0))} trades)`);
      console.log(`   ${''.padEnd(16)} ${speed(l, { ...RL, ...o })}`);
    }
    console.log('\n-- Lucid financé (journalières, × 3 jusqu\'au 1er retrait puis × 1), part du trader 90 %, sur 12 mois');
    const after = cfg.lucidFundedRiskMulAfter ?? 1, mul = cfg.lucidFundedRiskMul ?? 3;
    fline('Lucid financé', funded(FLD, { sizer: (t, st) => baseSizer(t, st) * (st.paid ? after / mul : 1) }));
    console.log('');
  }
  /* ---------- 38. Limite de positions ouvertes dans le même sens (même marché / même groupe) ---------- */
  if (want(38)) {
    console.log('=== 38. Limite de positions dans le même sens : 1 / 2 / 3, par marché ou par groupe (indices ensemble) ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    const LTOP = [...goldTop(cfg.lucidEvalGoldRisk ?? 0.2), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, EVR, 82, 2.5))].sort((x, y) => x.entryT - y.entryT);
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => { let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) { bought++; const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < s2 + 200 * DAY), { ...o, from: s2 });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought }; if (r.outcome === 'open') return { d: Infinity, bought }; s2 = nextWd(r.at); }
      return { d: Infinity, bought }; };
    const speed = (l, o) => { let n = 0, d14 = 0, d30 = 0, d60 = 0, b = 0; const ds = [];
      for (const s0 of starts(A0, l[l.length - 1].entryT - 130 * DAY)) { n++; const r = chain(l, o, s0); b += r.bought; if (r.d <= 14) d14++; if (r.d <= 30) d30++; if (r.d <= 60) d60++; ds.push(r.d); }
      const md = median(ds); return `avec rachats : 1er financé ≤ 14 j ${pc(d14 / n)} · ≤ 30 j ${pc(d30 / n)} · ≤ 60 j ${pc(d60 / n)} · médiane ${Number.isFinite(md) ? md.toFixed(0) : '—'} j · ${(b / n).toFixed(1)} achetés`; };
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    const VARS = [['sans limite', {}], ...[1, 2, 3].flatMap((k) => [[`${k} par marché`, { maxSameDir: k }], [`${k} par groupe`, { maxSameDir: k, sameDirKey: byGroup }]])];
    const I2 = { maxLossesPerDay: 2 };
    const LUC = [['intraday × 3 (arrêtée)', IV, I2], ['intraday × 5 (arrêtée)', scale(IV, 5 / 3), I2], ['combinée (arrêtée)', L, {}], ['sûre', SAFE, { maxLossesPerDay: 1 }], ['top 6', LTOP, I2]];
    console.log('\n-- Lucid, une évaluation (nov. 24–26) : réussite < 1 an · ≤ 14 j · ≤ 30 j · échec ≤ 14 j ; puis avec rachats');
    for (const [nm, l, o] of LUC) {
      console.log(`  ${nm}`);
      for (const [vn, vo] of VARS) {
        const r = evalStats(l, { ...o, ...vo });
        console.log(`   ${vn.padEnd(14)} réussite ${pc(r.per[2] / 100)} · ≤ 14 j ${pc(r.p14 / 100)} · ≤ 30 j ${pc(r.p30 / 100)} · échec ≤ 14 j ${pc(r.f14 / 100)} || ${speed(l, { ...RL, ...o, ...vo })}`);
      }
    }
    console.log('\n-- FTMO principal (2009–19 | 2020–26 | nov. 24–26)');
    for (const [vn, vo] of VARS) { const r = evaluate('ftmo', FTMO_MAIN, { ...OF, ...vo }); console.log(`   ${vn.padEnd(14)} ${fmt(r)}`); }
    console.log('');
  }
  /* ---------- 39. Autres prop firms futures (règles nov. 2026, sources secondaires) ---------- */
  if (want(39)) {
    console.log('=== 39. Prop firms futures 50K : réussite, vitesse et coût jusqu\'au 1er compte financé (nov. 24–26) ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    // règles 50K (sources secondaires nov. 2026, à vérifier sur chaque site) ; dayStopUsd = perte du jour qui arrête la
    // journée (pas un échec) ; window = jours calendaires pour réussir ; price = [prix catalogue, prix avec code promo]
    const FIRMS = {
      Lucid: { maxLossUsd: 2000, lockAt: 100, bestDayPct: cfg.lucidConsistency ?? 40, minDays: 2, maxContracts: 40, price: [136, 136] },
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: [175, 19] },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: [49, 49], monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: [249, 60] },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: [145, 99] },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: [153, 92] },
    };
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    // évaluation rachetée après chaque échec ; fenêtre (Apex) : pas réussie à temps = échec
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    const firmStats = (l, o, F) => {
      let n = 0, d14 = 0, d30 = 0, d60 = 0, b = 0, cost = 0; const ds = [];
      for (const s0 of starts(A0, l[l.length - 1].entryT - 130 * DAY)) {
        n++; const r = chainW(l, o, F, s0); b += r.bought;
        // Topstep : abonnement mensuel tant qu'on n'est pas financé
        cost += F.monthly ? Math.ceil((Number.isFinite(r.d) ? r.d : 120) / 30) * F.price[0] : r.bought * F.price[1];
        if (r.d <= 14) d14++; if (r.d <= 30) d30++; if (r.d <= 60) d60++; ds.push(r.d);
      }
      const md = median(ds);
      return `≤ 14 j ${pc(d14 / n)} · ≤ 30 j ${pc(d30 / n)} · ≤ 60 j ${pc(d60 / n)} · médiane ${Number.isFinite(md) ? md.toFixed(0).padStart(3) : '  —'} j · ${(b / n).toFixed(1)} éval. · coût moyen ${usd(cost / n)}`;
    };
    const single = (l, o, F) => { // réussite d'une seule évaluation (< 1 an, ou dans la fenêtre)
      let n = 0, ok = 0; const days = [];
      for (const s0 of starts(A0, l[l.length - 1].entryT - 130 * DAY)) {
        n++;
        const until = F.window ? s0 + F.window * DAY : s0 + 365 * DAY;
        const r = runPhase(l.filter((t) => t.entryT >= s0 && t.entryT < until), { ...o, from: s0, until });
        if (r.outcome === 'target') { ok++; days.push((r.at - s0) / DAY); }
      }
      return `réussite ${pc(ok / n)} (${days.length ? median(days).toFixed(0) : '—'} j)`;
    };
    const SET = { 'sûre (× 1,5, 1 perte)': [SAFE, { maxLossesPerDay: 1 }], 'rapide (× 3, 2 pertes + VP1)': [IV, { maxLossesPerDay: 2 }] };
    for (const [fn, F] of Object.entries(FIRMS)) {
      console.log(`-- ${fn} (perte max ${F.maxLossUsd} $${F.dayStopUsd ? `, arrêt du jour ${F.dayStopUsd} $` : ''}${F.bestDayPct ? `, meilleur jour ≤ ${F.bestDayPct} %` : ''}${F.window ? `, ${F.window} j pour réussir` : ''} ; prix ${F.monthly ? `${F.price[0]} $/mois` : `${F.price[0]} $ (${F.price[1]} $ avec code)`})`);
      for (const [sn, [l, o0]] of Object.entries(SET)) {
        const o = { ...optsOf(F), ...o0 };
        console.log(`   ${sn.padEnd(30)} ${single(l, o, F).padEnd(22)} || avec rachats ${firmStats(l, o, F)}`);
      }
    }
    console.log('');
  }
  /* ---------- 40. Filtre « jours d'annonces » (Fed, inflation CPI, emploi NFP) ---------- */
  if (want(40)) {
    console.log('=== 40. Pas de trade intraday les jours d\'annonces (Fed, CPI, NFP) ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    const LTOP = [...goldTop(cfg.lucidEvalGoldRisk ?? 0.2), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, EVR, 82, 2.5))].sort((x, y) => x.entryT - y.entryT);
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => { let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) { bought++; const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < s2 + 200 * DAY), { ...o, from: s2 });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought }; if (r.outcome === 'open') return { d: Infinity, bought }; s2 = nextWd(r.at); }
      return { d: Infinity, bought }; };
    const speed = (l, o) => { let n = 0, d14 = 0, d30 = 0, d60 = 0, b = 0; const ds = [];
      for (const s0 of starts(A0, l[l.length - 1].entryT - 130 * DAY)) { n++; const r = chain(l, o, s0); b += r.bought; if (r.d <= 14) d14++; if (r.d <= 30) d30++; if (r.d <= 60) d60++; ds.push(r.d); }
      const md = median(ds); return `avec rachats : 1er financé ≤ 14 j ${pc(d14 / n)} · ≤ 30 j ${pc(d30 / n)} · ≤ 60 j ${pc(d60 / n)} · médiane ${Number.isFinite(md) ? md.toFixed(0) : '—'} j · ${(b / n).toFixed(1)} achetés`; };
    const { eventsOn } = require('./src/econEvents');
    // trades intraday retirés si leur entrée tombe un jour d'annonce (les journalières et le crypto ne changent pas)
    const VARS = [['sans filtre', null], ['Fed (FOMC)', ['fomc']], ['inflation (CPI)', ['cpi']], ['emploi (NFP)', ['nfp']], ['les 3', ['fomc', 'cpi', 'nfp']]];
    const filt = (l, kinds) => (kinds ? l.filter((t) => !(t.intraday && eventsOn(t.entryT, kinds).length)) : l);
    // combien d'intraday tombent ces jours-là, et ce qu'ils rapportent
    const share = (l, kinds) => { const x = l.filter((t) => t.intraday && t.entryT >= A0 && eventsOn(t.entryT, kinds).length); const all = l.filter((t) => t.intraday && t.entryT >= A0);
      const r = x.map(R); return `${x.length} / ${all.length} trades intraday nov. 24–26 (${pc(x.length / Math.max(1, all.length))}) · ${(r.reduce((a2, b) => a2 + b, 0) / Math.max(1, r.length)).toFixed(2)} R/trade ces jours-là contre ${(all.map(R).reduce((a2, b) => a2 + b, 0) / Math.max(1, all.length)).toFixed(2)} en tout`; };
    for (const [nm, k] of VARS.slice(1)) console.log(`   ${nm.padEnd(16)} ${share(FTMO_MAIN, k)}`);
    console.log('\n-- FTMO principal (2009–19 | 2020–26 | nov. 24–26) ; avec rachats sur nov. 24–26');
    for (const [nm, k] of VARS) { const l = filt(FTMO_MAIN, k); const r = evaluate('ftmo', l, OF); console.log(`${k && better(r, evaluate('ftmo', FTMO_MAIN, OF), 'ftmo') ? '✅' : '  '} ${nm.padEnd(16)} ${fmt(r)} || ${speed(l, { ...RF, ...OF })}`); }
    const LUC = [['Lucid sûre', SAFE, { maxLossesPerDay: 1 }], ['Lucid / prop firms rapide', IV, { maxLossesPerDay: 2 }]];
    for (const [nm0, l0, o] of LUC) {
      console.log(`\n-- ${nm0} (nov. 24–26) : réussite · ≤ 14 j · ≤ 30 j · échec ≤ 14 j || avec rachats`);
      for (const [nm, k] of VARS) {
        const l = filt(l0, k); const r = evalStats(l, o);
        console.log(`   ${nm.padEnd(16)} réussite ${pc(r.per[2] / 100)} · ≤ 14 j ${pc(r.p14 / 100)} · ≤ 30 j ${pc(r.p30 / 100)} · échec ≤ 14 j ${pc(r.f14 / 100)} || ${speed(l, { ...RL, ...o })}`);
      }
    }
    console.log('');
  }
  /* ---------- 41. Réglages et stratégies propres à chaque prop firm futures ---------- */
  if (want(41)) {
    console.log('=== 41. Prop firms : meilleurs réglages et stratégies par firme (nov. 24–26, rachat après chaque échec) ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    // Recherche par prop firm : réglages puis stratégies, jugés sur le 1er compte financé (rachat après chaque échec)
    const FIRMS = {
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: 19 },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: 49, monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: 60 },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: 99 },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: 92 },
    };
    const ONLYF = process.env.FIRM ? process.env.FIRM.split(',') : Object.keys(FIRMS);
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    // départs tous les 2 jours ouvrés (assez pour comparer, 2 fois plus rapide)
    const S0 = starts(A0, L[L.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const measure = (l, o, F) => {
      let n = 0, d30 = 0, cost = 0; const ds = [];
      for (const s0 of S0) {
        n++; const r = chainW(l, o, F, s0);
        cost += F.monthly ? Math.ceil((Number.isFinite(r.d) ? r.d : 120) / 30) * F.price : r.bought * F.price;
        if (r.d <= 30) d30++; ds.push(r.d);
      }
      return { d30: d30 / n, med: median(ds), cost: cost / n };
    };
    const fmtM = (m) => `financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · coût moyen ${usd(m.cost)}`;
    const score = (m) => m.d30 * 1000 - (Number.isFinite(m.med) ? m.med : 999) * 5 - m.cost * 0.05;
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    // listes de stratégies
    const EXTRA_NAS = ['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_mom10', 'nas100:n_orb5s'];
    const extraNas = EXTRA_NAS.flatMap((sid) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, 82, 2.5).map((t) => ({ ...t, riskPct: EVR })); });
    const noGold = (l) => l.filter((t) => t.market !== 'gold');
    const LISTS = {
      'actuelles (Lucid intraday + VP1 + or g_nypdl)': (k) => scale(IV, k / 3),
      'sans l\'or': (k) => scale(noGold(IV), k / 3),
      '+ 4 Nasdaq du compte FTMO (n_noise, n_orb15, n_mom10, n_orb5s)': (k) => [...scale(IV, k / 3), ...scale(extraNas, k / 3)].sort((a2, b) => a2.entryT - b.entryT),
      '+ journalières (comme la combinée)': (k) => [...scale(IV, k / 3), ...DAILY].sort((a2, b) => a2.entryT - b.entryT),
    };
    for (const fn of ONLYF) {
      const F = FIRMS[fn];
      console.log(`\n-- ${fn}`);
      const ref = measure(scale(IV, 1), { ...optsOf(F), maxLossesPerDay: 2 }, F);
      console.log(`   actuel (× 3, 2 pertes, stop +750 $)            ${fmtM(ref)}`);
      // étape 1 : réglages
      const res = [];
      for (const k of [2, 3, 4, 5]) for (const ml of [1, 2, 3]) for (const cap of [750, Infinity]) for (const sd of [Infinity, 2]) {
        const o = { ...optsOf(F), maxLossesPerDay: ml, dayProfitCapUsd: cap, ...(sd < Infinity ? { maxSameDir: sd, sameDirKey: byGroup } : {}) };
        const m = measure(scale(IV, k / 3), o, F);
        res.push({ k, ml, cap, sd, o, m, name: `× ${k}, ${ml} perte(s), stop ${cap === Infinity ? 'aucun' : `+${cap} $`}${sd < Infinity ? `, ${sd} pos. même sens/groupe` : ''}` });
      }
      res.sort((a2, b) => score(b.m) - score(a2.m));
      console.log('   étape 1, 5 meilleurs réglages :');
      for (const x of res.slice(0, 5)) console.log(`   ${x.name.padEnd(48)} ${fmtM(x.m)}`);
      const best = res[0];
      // étape 2 : stratégies, avec le meilleur réglage
      console.log(`   étape 2, stratégies (réglage ${best.name}) :`);
      for (const [ln, mk] of Object.entries(LISTS)) {
        const m = measure(mk(best.k), best.o, F);
        console.log(`   ${ln.padEnd(62)} ${fmtM(m)}`);
      }
    }
    console.log('');
  }
  /* ---------- 42. Réglages et stratégies de la Lucid sûre et du compte FTMO principal ---------- */
  if (want(42)) {
    console.log('=== 42. Lucid sûre (une seule évaluation) et FTMO principal : meilleurs réglages et stratégies ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    const { eventsOn } = require('./src/econEvents');
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    const noFomc = (l) => l.filter((t) => !(t.intraday && eventsOn(t.entryT, ['fomc']).length));
    const EXTRA_NAS = ['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_mom10', 'nas100:n_orb5s'];
    const PART = process.env.PART || 'lucid,ftmo';
    if (PART.includes('lucid')) {
      // ---- Lucid sûre : réussite d'UNE évaluation (< 1 an), puis délai ----
      console.log('\n-- Lucid sûre (nov. 24–26) : réussite < 1 an d\'une seule évaluation');
      const base = (k) => noFomc(scale(IV, k / 3)); // actuelle : × 1,5, filtre Fed
      const q = (l, o) => evaluate('lucid', l, { ...o, noSpeed: true });
      const res = [];
      for (const k of [1, 1.25, 1.5, 2]) for (const ml of [1, 2]) for (const cap of [750, Infinity]) for (const sd of [Infinity, 2, 1]) {
        const o = { maxLossesPerDay: ml, dayProfitCapUsd: cap, ...(sd < Infinity ? { maxSameDir: sd, sameDirKey: byGroup } : {}) };
        const r = q(base(k), o);
        res.push({ k, o, r, name: `× ${k}, ${ml} perte(s), stop ${cap === Infinity ? 'aucun' : `+${cap} $`}${sd < Infinity ? `, ${sd} pos./groupe` : ''}` });
      }
      res.sort((a2, b) => (b.r.per[2] - a2.r.per[2]) || ((a2.r.days[2] || 999) - (b.r.days[2] || 999)));
      const cur = res.find((x) => x.k === 1.5 && x.o.maxLossesPerDay === 1 && x.o.dayProfitCapUsd === 750 && !x.o.maxSameDir);
      console.log(`   actuel ${cur.name.padEnd(44)} réussite ${pc(cur.r.per[2] / 100)} en ${cur.r.days[2]?.toFixed(0)} j`);
      console.log('   8 meilleurs réglages :');
      for (const x of res.slice(0, 8)) console.log(`   ${x.name.padEnd(51)} réussite ${pc(x.r.per[2] / 100)} en ${x.r.days[2]?.toFixed(0)} j`);
      const best = res[0];
      const extraNas = EXTRA_NAS.flatMap((sid) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, 82, 2.5).map((t) => ({ ...t, riskPct: EVR })); });
      const LISTS = {
        actuelles: base(best.k),
        'sans l\'or': base(best.k).filter((t) => t.market !== 'gold'),
        'sans le Nasdaq hors séance (VP1)': base(best.k).filter((t) => t.sid !== 'nas100:x_vp1x'),
        '+ 4 Nasdaq du compte FTMO': noFomc([...base(best.k), ...scale(extraNas, best.k / 3)]).sort((a2, b) => a2.entryT - b.entryT),
        '+ journalières': [...base(best.k), ...DAILY].sort((a2, b) => a2.entryT - b.entryT),
      };
      console.log(`   stratégies, avec ${best.name} :`);
      for (const [ln, l] of Object.entries(LISTS)) { const r = evalStats(l, best.o); console.log(`   ${ln.padEnd(40)} réussite ${pc(r.per[2] / 100)} · ≤ 30 j ${pc(r.p30 / 100)} · échec ≤ 14 j ${pc(r.f14 / 100)}`); }
    }
    if (PART.includes('ftmo')) {
      // ---- FTMO principal : réussite < 1 an sur les 3 périodes, puis délai ----
      console.log('\n-- FTMO principal : réussite < 1 an (2009–19 | 2020–26 | nov. 24–26), délai médian');
      const avg = (r) => r.per.reduce((a2, b) => a2 + b, 0) / 3;
      const res = [];
      for (const k of [0.75, 1, 1.25, 1.5]) for (const sd of [Infinity, 2, 1]) for (const lock of [5000, 3000, Infinity]) {
        const o = { ...OF, dayLockUsd: lock, ...(sd < Infinity ? { maxSameDir: sd, sameDirKey: byGroup } : {}) };
        const r = evaluate('ftmo', scale(FTMO_MAIN, k), o);
        res.push({ k, o, r, name: `risque × ${k}${sd < Infinity ? `, ${sd} pos./groupe` : ''}, verrou ${lock === Infinity ? 'aucun' : `+${lock / 1000} %`}` });
      }
      res.sort((a2, b) => avg(b.r) - avg(a2.r) || ((a2.r.days[2] || 999) - (b.r.days[2] || 999)));
      const cur = res.find((x) => x.k === 1 && !x.o.maxSameDir && x.o.dayLockUsd === 5000);
      console.log(`   actuel  ${cur.name.padEnd(40)} ${fmt(cur.r)} (moyenne ${avg(cur.r).toFixed(0)} %)`);
      console.log('   8 meilleurs réglages (moyenne des 3 périodes) :');
      for (const x of res.slice(0, 8)) console.log(`${better(x.r, cur.r, 'ftmo') ? '✅' : '  '} ${x.name.padEnd(46)} ${fmt(x.r)} (moyenne ${avg(x.r).toFixed(0)} %)`);
      const best = res[0];
      const L0 = scale(FTMO_MAIN, best.k);
      const LISTS = {
        actuelles: L0,
        'sans g_mom8': L0.filter((t) => t.sid !== 'gold:g_mom8'),
        'sans la crypto': L0.filter((t) => !['btc', 'eth'].includes(t.market)),
        'sans le Nasdaq hors séance (VP1)': L0.filter((t) => t.sid !== 'nasx:x_vp1x'),
        'sans les actions (TLT, GOOGL, PLTR, LLY, BA)': L0.filter((t) => !['tlt', 'googl', 'pltr', 'lly', 'ba'].includes(t.market)),
        'sans l\'or intraday': L0.filter((t) => !(t.market === 'gold' && t.intraday)),
      };
      console.log(`   stratégies, avec ${best.name} :`);
      for (const [ln, l] of Object.entries(LISTS)) { const r = evaluate('ftmo', l, best.o); console.log(`${better(r, evaluate('ftmo', L0, best.o), 'ftmo') ? '✅' : '  '} ${ln.padEnd(46)} ${fmt(r)} (moyenne ${avg(r).toFixed(0)} %)`); }
    }
    console.log('');
  }
  /* ---------- 43. FTMO : départage des meilleurs réglages (avec délais, avec / sans g_mom8) ---------- */
  if (want(43)) {
    console.log('=== 43. FTMO : départage (2009–19 | 2020–26 | nov. 24–26) ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    const avg = (r) => r.per.reduce((a2, b) => a2 + b, 0) / 3;
    console.log('   réglage                                         réussite (délai médian)                         moyenne');
    for (const k of [0.75, 1]) for (const sd of [1, 2]) for (const dropMom of [false, true]) {
      const l = scale(FTMO_MAIN, k).filter((t) => !dropMom || t.sid !== 'gold:g_mom8');
      const r = evaluate('ftmo', l, { ...OF, maxSameDir: sd, sameDirKey: byGroup });
      console.log(`   × ${k}, ${sd} pos./groupe${dropMom ? ', sans g_mom8' : ''}`.padEnd(48) + ` ${r.per.map((p, i) => `${p.toFixed(0).padStart(3)} % (${(r.days[i] || 0).toFixed(0)} j)`).join(' | ')}   ${avg(r).toFixed(0)} %`);
    }
    const r0 = evaluate('ftmo', FTMO_MAIN, OF);
    console.log(`   actuel`.padEnd(48) + ` ${r0.per.map((p, i) => `${p.toFixed(0).padStart(3)} % (${(r0.days[i] || 0).toFixed(0)} j)`).join(' | ')}   ${avg(r0).toFixed(0)} %`);
    console.log('');
  }
  /* ---------- 44. FTMO réglé pour la vitesse (rachat du challenge après chaque échec) ---------- */
  if (want(44)) {
    console.log('=== 44. FTMO : réglages les plus rapides jusqu\'au 1er compte financé (nov. 24–26) ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    // FTMO réglé pour la VITESSE : 1er compte financé en rachetant le challenge après chaque échec (nov. 24–26)
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < s2 + 200 * DAY), { ...o, from: s2 });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open') return { d: Infinity, bought };
        s2 = nextWd2(r.at);
      }
      return { d: Infinity, bought };
    };
    const S0 = starts(A0, FTMO_MAIN[FTMO_MAIN.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const measure = (l, o) => { let n = 0, d30 = 0, d60 = 0, b = 0; const ds = []; for (const s0 of S0) { n++; const r = chain(l, o, s0); b += r.bought; if (r.d <= 30) d30++; if (r.d <= 60) d60++; ds.push(r.d); } return { d30: d30 / n, d60: d60 / n, med: median(ds), b: b / n }; };
    const fmtM = (m) => `financé ≤ 30 j ${pc(m.d30)} · ≤ 60 j ${pc(m.d60)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · ${m.b.toFixed(1)} challenges`;
    const res = [];
    for (const k of [1, 1.5, 2, 2.5, 3]) for (const sd of [Infinity, 2, 1]) for (const lock of [5000, Infinity]) for (const drop of [false, true]) {
      const l = scale(FTMO_MAIN, k).filter((t) => !drop || t.sid !== 'gold:g_mom8');
      const o = { ...RF, ...OF, dayLockUsd: lock, ...(sd < Infinity ? { maxSameDir: sd, sameDirKey: byGroup } : {}) };
      res.push({ m: measure(l, o), name: `risque × ${k}${sd < Infinity ? `, ${sd} pos./groupe` : ''}, verrou ${lock === Infinity ? 'aucun' : '+5 %'}${drop ? ', sans g_mom8' : ''}`, k, sd, lock, drop });
    }
    const cur = res.find((x) => x.k === 1 && x.sd === Infinity && x.lock === 5000 && !x.drop);
    const now = res.find((x) => x.k === 1 && x.sd === 1 && x.lock === 5000 && x.drop);
    console.log(`   avant v5.60 ${cur.name.padEnd(48)} ${fmtM(cur.m)}`);
    console.log(`   v5.60       ${now.name.padEnd(48)} ${fmtM(now.m)}`);
    res.sort((a2, b) => (b.m.d30 - a2.m.d30) || ((a2.m.med || 999) - (b.m.med || 999)));
    console.log('   12 plus rapides (financé ≤ 30 j, puis médiane) :');
    for (const x of res.slice(0, 12)) console.log(`   ${x.name.padEnd(60)} ${fmtM(x.m)}`);
    console.log('');
  }
  /* ---------- 45. Prop firms : limite du risque total ouvert ---------- */
  if (want(45)) {
    console.log('=== 45. Prop firms : limite du risque total ouvert (positions simultanées), nov. 24–26, rachat après chaque échec ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    // Recherche par prop firm : réglages puis stratégies, jugés sur le 1er compte financé (rachat après chaque échec)
    const FIRMS = {
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: 19 },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: 49, monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: 60 },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: 99 },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: 92 },
    };
    const ONLYF = process.env.FIRM ? process.env.FIRM.split(',') : Object.keys(FIRMS);
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    // départs tous les 2 jours ouvrés (assez pour comparer, 2 fois plus rapide)
    const S0 = starts(A0, L[L.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const measure = (l, o, F) => {
      let n = 0, d30 = 0, cost = 0; const ds = [];
      for (const s0 of S0) {
        n++; const r = chainW(l, o, F, s0);
        cost += F.monthly ? Math.ceil((Number.isFinite(r.d) ? r.d : 120) / 30) * F.price : r.bought * F.price;
        if (r.d <= 30) d30++; ds.push(r.d);
      }
      return { d30: d30 / n, med: median(ds), cost: cost / n };
    };
    const fmtM = (m) => `financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · coût moyen ${usd(m.cost)}`;
    const score = (m) => m.d30 * 1000 - (Number.isFinite(m.med) ? m.med : 999) * 5 - m.cost * 0.05;
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    // listes de stratégies
    const EXTRA_NAS = ['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_mom10', 'nas100:n_orb5s'];
    const extraNas = EXTRA_NAS.flatMap((sid) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, 82, 2.5).map((t) => ({ ...t, riskPct: EVR })); });
    const noGold = (l) => l.filter((t) => t.market !== 'gold');
    const LISTS = {
      'actuelles (Lucid intraday + VP1 + or g_nypdl)': (k) => scale(IV, k / 3),
      'sans l\'or': (k) => scale(noGold(IV), k / 3),
      '+ 4 Nasdaq du compte FTMO (n_noise, n_orb15, n_mom10, n_orb5s)': (k) => [...scale(IV, k / 3), ...scale(extraNas, k / 3)].sort((a2, b) => a2.entryT - b.entryT),
      '+ journalières (comme la combinée)': (k) => [...scale(IV, k / 3), ...DAILY].sort((a2, b) => a2.entryT - b.entryT),
    };
    // Limite du risque total ouvert (positions simultanées) pour chaque prop firm, au réglage actuel (FIRM_RULES)
    const CUR = { Bulenox: [5, 2], Topstep: [5, 3], Apex: [5, 2], Tradeify: [5, 2], MFFU: [4, 3] }; // [× risque, pertes par jour]
    const measure2 = (l, o, F) => {
      let n = 0, d30 = 0, cost = 0, b = 0; const ds = [];
      for (const s0 of S0) {
        n++; const r = chainW(l, o, F, s0); b += r.bought;
        cost += F.monthly ? Math.ceil((Number.isFinite(r.d) ? r.d : 120) / 30) * F.price : r.bought * F.price;
        if (r.d <= 30) d30++; ds.push(r.d);
      }
      return { d30: d30 / n, med: median(ds), cost: cost / n, b: b / n };
    };
    const fmt2 = (m) => `financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · ${m.b.toFixed(2)} éval. achetées · coût ${usd(m.cost)}`;
    for (const fn of ONLYF) {
      const F = FIRMS[fn]; const [k0, ml] = CUR[fn];
      console.log(`\n-- ${fn} (perte max ${usd(F.maxLossUsd)}${F.dayStopUsd ? `, perte du jour ${usd(F.dayStopUsd)}` : ', pas de perte du jour'})`);
      for (const k of (process.env.KS ? process.env.KS.split(',').map(Number) : [k0, 4, 3]).filter((x, i, a) => a.indexOf(x) === i)) {
        for (const cap of (process.env.NOCAP ? [Infinity] : [Infinity, 1500, 1250, 1000, 750, 500])) {
          const o = { ...optsOf(F), maxLossesPerDay: ml, ...(cap < Infinity ? { maxOpenRiskUsd: cap } : {}) };
          const m = measure2(scale(IV, k / 3), o, F);
          console.log(`   × ${k}${k === k0 ? ' (actuel)' : '         '} risque ouvert max ${cap === Infinity ? 'aucun ' : usd(cap).padStart(6)}  ${fmt2(m)}`);
        }
      }
    }
    console.log('');
  }
  /* ---------- 46. Jour de Fed sur les comptes ---------- */
  if (want(46)) {
    console.log('=== 46. Jour de Fed (Nasdaq, clôture veille → clôture du jour) sur les comptes ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    // Recherche par prop firm : réglages puis stratégies, jugés sur le 1er compte financé (rachat après chaque échec)
    const FIRMS = {
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: 19 },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: 49, monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: 60 },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: 99 },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: 92 },
    };
    const ONLYF = process.env.FIRM ? process.env.FIRM.split(',') : Object.keys(FIRMS);
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    // départs tous les 2 jours ouvrés (assez pour comparer, 2 fois plus rapide)
    const S0 = starts(A0, L[L.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const measure = (l, o, F) => {
      let n = 0, d30 = 0, cost = 0; const ds = [];
      for (const s0 of S0) {
        n++; const r = chainW(l, o, F, s0);
        cost += F.monthly ? Math.ceil((Number.isFinite(r.d) ? r.d : 120) / 30) * F.price : r.bought * F.price;
        if (r.d <= 30) d30++; ds.push(r.d);
      }
      return { d30: d30 / n, med: median(ds), cost: cost / n };
    };
    const fmtM = (m) => `financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · coût moyen ${usd(m.cost)}`;
    const score = (m) => m.d30 * 1000 - (Number.isFinite(m.med) ? m.med : 999) * 5 - m.cost * 0.05;
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    // listes de stratégies
    const EXTRA_NAS = ['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_mom10', 'nas100:n_orb5s'];
    const extraNas = EXTRA_NAS.flatMap((sid) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, 82, 2.5).map((t) => ({ ...t, riskPct: EVR })); });
    const noGold = (l) => l.filter((t) => t.market !== 'gold');
    const LISTS = {
      'actuelles (Lucid intraday + VP1 + or g_nypdl)': (k) => scale(IV, k / 3),
      'sans l\'or': (k) => scale(noGold(IV), k / 3),
      '+ 4 Nasdaq du compte FTMO (n_noise, n_orb15, n_mom10, n_orb5s)': (k) => [...scale(IV, k / 3), ...scale(extraNas, k / 3)].sort((a2, b) => a2.entryT - b.entryT),
      '+ journalières (comme la combinée)': (k) => [...scale(IV, k / 3), ...DAILY].sort((a2, b) => a2.entryT - b.entryT),
    };
    // Trades « jour de Fed » : Nasdaq acheté à la clôture de la veille, revendu à la clôture du jour de l'annonce (stop s %)
    const NDXd = require('./data/research/yahoo-_NDX-1d-all.json').filter((k) => k.c > 0);
    const FOMCset = new Set(require('fs').readFileSync('./src/econEvents.js', 'utf8').split("const FOMC = '")[1].split("'")[0].split(','));
    const fedTrades = (s, riskPct) => {
      const out = [];
      for (let i = 1; i < NDXd.length; i++) {
        const day = new Date(NDXd[i].t * 1000).toISOString().slice(0, 10);
        if (!FOMCset.has(day)) continue;
        const e = NDXd[i - 1].c, sl = e * (1 - s / 100), hit = NDXd[i].l <= sl;
        const exit = hit ? sl : NDXd[i].c;
        out.push({ sid: 'nas100:x_fedday', market: 'nas100', side: 'long', intraday: false, entry: e, initSl: sl, exit, entryT: NDXd[i - 1].t + 20 * 3600, exitT: NDXd[i].t + 20 * 3600,
          pnlPct: (exit / e - 1) * 100 - 0.02, worstPct: (Math.min(NDXd[i].l, exit) / e - 1) * 100 - 0.02, riskPct, contractUsd: e * 2, contractFee: 2.5 });
      }
      return out;
    };
    const medRisk = (l) => median(l.filter((t) => !t.intraday).map((t) => t.riskPct).filter((x) => x > 0)) || 0.5;
    const withFed = (l, s, rk) => [...l, ...fedTrades(s, rk)].sort((a2, b) => a2.entryT - b.entryT);
    console.log(`   ${fedTrades(2, 1).length} jours de Fed dans les données (${NDXd.length} jours)`);
    const fr = fedTrades(2, 1); console.log(`   trade seul : ${fr.filter((t) => t.pnlPct > 0).length}/${fr.length} gagnants, moyenne ${(fr.reduce((a2, t) => a2 + t.pnlPct, 0) / fr.length).toFixed(2)} % (stop 2 %)`);
    // FTMO principal et Lucid (réussite < 1 an 2009–19 | 2020–26 | nov. 24–26)
    for (const id of ['ftmo', 'lucid']) {
      const base = LIST(id); const rk = medRisk(base);
      line(id, 'actuel', ref[id]);
      for (const s of [1.5, 3]) for (const m of [1, 2]) line(id, `+ jour de Fed (stop ${s} %, risque × ${m})`, evaluate(id, withFed(base, s, rk * m), { noSpeed: false }));
    }
    // Prop firms : 1er compte financé, rachat après chaque échec (comme la section 45)
    const CUR = { Bulenox: [5, 2], Topstep: [5, 3], Apex: [5, 2], Tradeify: [5, 2], MFFU: [4, 3] };
    const measure2 = (l, o, F) => {
      let n = 0, d30 = 0, b = 0; const ds = [];
      for (const s0 of S0) { n++; const r = chainW(l, o, F, s0); b += r.bought; if (r.d <= 30) d30++; ds.push(r.d); }
      return { d30: d30 / n, med: median(ds), b: b / n };
    };
    const fmt2 = (m) => `financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · ${m.b.toFixed(2)} éval. achetées`;
    for (const fn of ONLYF) {
      const F = FIRMS[fn]; const [k0, ml] = CUR[fn]; const o = { ...optsOf(F), maxLossesPerDay: ml };
      const l0 = scale(IV, k0 / 3); const rk = median(l0.map((t) => t.riskPct));
      console.log(`\n-- ${fn}`);
      console.log(`   actuel                                  ${fmt2(measure2(l0, o, F))}`);
      for (const s of [1.5, 3]) console.log(`   + jour de Fed (stop ${s} %)                ${fmt2(measure2(withFed(l0, s, rk), o, F))}`);
    }
    console.log('');
  }
  /* ---------- 47. Monte Carlo des prop firms ---------- */
  if (want(47)) {
    console.log('=== 47. Monte Carlo des comptes prop firms ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    // Recherche par prop firm : réglages puis stratégies, jugés sur le 1er compte financé (rachat après chaque échec)
    const FIRMS = {
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: 19 },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: 49, monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: 60 },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: 99 },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: 92 },
    };
    const ONLYF = process.env.FIRM ? process.env.FIRM.split(',') : Object.keys(FIRMS);
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    // départs tous les 2 jours ouvrés (assez pour comparer, 2 fois plus rapide)
    const S0 = starts(A0, L[L.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const measure = (l, o, F) => {
      let n = 0, d30 = 0, cost = 0; const ds = [];
      for (const s0 of S0) {
        n++; const r = chainW(l, o, F, s0);
        cost += F.monthly ? Math.ceil((Number.isFinite(r.d) ? r.d : 120) / 30) * F.price : r.bought * F.price;
        if (r.d <= 30) d30++; ds.push(r.d);
      }
      return { d30: d30 / n, med: median(ds), cost: cost / n };
    };
    const fmtM = (m) => `financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · coût moyen ${usd(m.cost)}`;
    const score = (m) => m.d30 * 1000 - (Number.isFinite(m.med) ? m.med : 999) * 5 - m.cost * 0.05;
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    // listes de stratégies
    const EXTRA_NAS = ['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_mom10', 'nas100:n_orb5s'];
    const extraNas = EXTRA_NAS.flatMap((sid) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, 82, 2.5).map((t) => ({ ...t, riskPct: EVR })); });
    const noGold = (l) => l.filter((t) => t.market !== 'gold');
    const LISTS = {
      'actuelles (Lucid intraday + VP1 + or g_nypdl)': (k) => scale(IV, k / 3),
      'sans l\'or': (k) => scale(noGold(IV), k / 3),
      '+ 4 Nasdaq du compte FTMO (n_noise, n_orb15, n_mom10, n_orb5s)': (k) => [...scale(IV, k / 3), ...scale(extraNas, k / 3)].sort((a2, b) => a2.entryT - b.entryT),
      '+ journalières (comme la combinée)': (k) => [...scale(IV, k / 3), ...DAILY].sort((a2, b) => a2.entryT - b.entryT),
    };
    // ---------- Monte Carlo : 1 000 historiques synthétiques par compte (jours rééchantillonnés par blocs de 5) ----------
    const LTOP = [...goldTop(cfg.lucidEvalGoldRisk ?? 0.2), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, EVR, 82, 2.5))].sort((x, y) => x.entryT - y.entryT);
    const mulberry = (a2) => () => { a2 |= 0; a2 = (a2 + 0x6D2B79F5) | 0; let t2 = Math.imul(a2 ^ (a2 >>> 15), 1 | a2); t2 = (t2 + Math.imul(t2 ^ (t2 >>> 7), 61 | t2)) ^ t2; return ((t2 ^ (t2 >>> 14)) >>> 0) / 4294967296; };
    const N_PATHS = Number(process.env.PATHS || 1000), BLOCK = 5, PATH_DAYS = 200;
    const MC0 = Date.UTC(2030, 0, 7) / 1000; // un lundi
    const dayStart = (t) => Math.floor(t / DAY) * DAY;
    // pour chaque liste : trades regroupés par jour ouvré d'entrée, sur nov. 24 → nov. 26
    const byWeekday = (list) => {
      const l = list.filter((t) => t.entryT >= A0).sort((x, y) => x.entryT - y.entryT);
      const first = dayStart(l[0].entryT), last = dayStart(l[l.length - 1].entryT);
      const days = []; for (let d0 = first; d0 <= last; d0 += DAY) { const wd = new Date(d0 * 1000).getUTCDay(); if (wd !== 0 && wd !== 6) days.push({ d0, trades: [] }); }
      const idx = new Map(days.map((x, i) => [x.d0, i]));
      for (const t of l) { const k = idx.get(dayStart(t.entryT)); if (k !== undefined) days[k].trades.push(t); }
      return days;
    };
    const synth = (days, rnd) => {
      const out = []; let k = 0;
      while (k < PATH_DAYS) {
        const s0 = Math.floor(rnd() * (days.length - BLOCK + 1));
        for (let b = 0; b < BLOCK && k < PATH_DAYS; b++, k++) {
          const src = days[s0 + b]; const dst = MC0 + (Math.floor(k / 5) * 7 + (k % 5)) * DAY;
          for (const t of src.trades) out.push({ ...t, entryT: dst + (t.entryT - src.d0), exitT: dst + (t.exitT - src.d0) });
        }
      }
      return out.sort((x, y) => x.entryT - y.entryT);
    };
    const pct = (arr, q) => { const s2 = [...arr].sort((x, y) => x - y); return s2[Math.min(s2.length - 1, Math.floor(q * s2.length))]; };
    const mc = (name, list, o, F) => {
      const days = byWeekday(list); const rnd = mulberry(12345);
      const ds = [], bought = []; let f30 = 0, f60 = 0, never = 0, first = 0, nFail = 0;
      for (let i = 0; i < N_PATHS; i++) {
        const l = synth(days, rnd);
        // 1re évaluation seule (réussie / échouée / en cours), puis chaîne avec rachat
        const r1 = runPhase(l.filter((t) => t.entryT >= MC0 && t.entryT < MC0 + 200 * DAY), { ...o, from: MC0, until: F.window ? MC0 + F.window * DAY : Infinity });
        if (r1.outcome === 'target') first++; else if (r1.outcome === 'daily' || r1.outcome === 'maxloss') nFail++;
        const r = chainW(l, o, F, MC0);
        bought.push(r.bought); ds.push(r.d);
        if (r.d <= 30) f30++; if (r.d <= 60) f60++; if (!Number.isFinite(r.d)) never++;
      }
      const cost = bought.map((b) => b * F.price);
      const fin = ds.filter(Number.isFinite);
      console.log(`   ${name.padEnd(22)} 1re éval. réussie ${pc(first / N_PATHS)} · ratée ${pc(nFail / N_PATHS)} | financé ≤ 30 j ${pc(f30 / N_PATHS)} · ≤ 60 j ${pc(f60 / N_PATHS)} · jamais (120 j) ${pc(never / N_PATHS)}`);
      console.log(`   ${''.padEnd(22)} jours pour être financé : médiane ${median(fin).toFixed(0)} · 10 % les plus rapides ${pct(fin, 0.1).toFixed(0)} · 10 % les plus lents ${pct(fin, 0.9).toFixed(0)} | évaluations achetées : médiane ${median(bought)} · 90 % ≤ ${pct(bought, 0.9)} · max ${Math.max(...bought)} | coût médian ${usd(median(cost))} · 90 % ≤ ${usd(pct(cost, 0.9))}`);
    };
    const CUR = { Bulenox: [5, 2], Topstep: [5, 3], Apex: [5, 2], Tradeify: [5, 2], MFFU: [4, 3] };
    console.log(`   ${N_PATHS} historiques de ${PATH_DAYS} jours ouvrés (blocs de ${BLOCK} jours tirés au hasard dans nov. 24 → nov. 26, jours entiers : les trades d'un même jour restent ensemble), réglage actuel de chaque compte, rachat après chaque échec\n`);
    for (const fn of ONLYF) {
      const F = FIRMS[fn]; const [k0, ml] = CUR[fn]; const o = { ...optsOf(F), maxLossesPerDay: ml };
      console.log(`-- ${fn}`);
      // DROPI / KEEPI (04/12/2026) : stratégies d'évaluation retirées / seules gardées (sous-chaînes de sid)
      const IVF = IV.filter((t) => !(process.env.DROPI && process.env.DROPI.split(',').some((k) => t.sid.includes(k))) && (!process.env.KEEPI || process.env.KEEPI.split(',').some((k) => t.sid.includes(k))));
      if (process.env.DROPI || process.env.KEEPI) console.log(`   (évaluation avec ${[...new Set(IVF.map((t) => t.sid))].join(', ')})`);
      // SLIPBPS (04/12/2026) : glissement par côté en points de base du prix (entrée + sortie = 2 fois) retiré du rendement de chaque trade ; simule aussi le délai d'exécution
      const SLIPBPS = Number(process.env.SLIPBPS || 0); const slipL = (l) => (SLIPBPS ? l.map((t) => ({ ...t, pnlPct: t.pnlPct - (2 * SLIPBPS) / 100 })) : l);
      if (SLIPBPS) console.log(`   (glissement ${SLIPBPS} point(s) de base par côté)`);
      mc('stratégies actuelles', slipL(scale(IVF, k0 / 3)), o, F);
      if (fn === 'Bulenox') mc('Bulenox top 6', scale(LTOP, 1), { ...o, maxLossesPerDay: 2 }, F);
      // TOPK=1,1.111,1.333 (04/12/2026) : risque Nasdaq du top 6 (1,35 % = × 1) ; l'or reste à 0,2 %
      if (fn === 'Bulenox' && process.env.TOPK) for (const k of process.env.TOPK.split(',').map(Number)) {
        const lk = LTOP.map((t) => (t.market === 'nas100' ? { ...t, riskPct: t.riskPct * k } : t)); const o2 = { ...o, maxLossesPerDay: 2 };
        mc(`top 6 Nasdaq × ${k.toFixed(3)} (${(1.35 * k).toFixed(2)} %)`, lk, o2, F);
        let n = 0, d30 = 0, b2 = 0; const dd = []; for (const s0 of S0) { n++; const r = chainW(lk, o2, F, s0); b2 += r.bought; if (r.d <= 30) d30++; dd.push(r.d); }
        console.log(`   ${''.padEnd(22)} départs historiques (nov. 24–26) : financé ≤ 30 j ${pc(d30 / n)} · médiane ${Number.isFinite(median(dd)) ? median(dd).toFixed(0) : '—'} j · ${(b2 / n).toFixed(2)} éval. achetées`);
      }
    }
    console.log('');
  }
  /* ---------- 48. Infinite RR ---------- */
  if (want(48)) {
    console.log('=== 48. Stop suiveur « Infinite RR » (fiche MT5) sur les prop firms ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    // Recherche par prop firm : réglages puis stratégies, jugés sur le 1er compte financé (rachat après chaque échec)
    const FIRMS = {
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: 19 },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: 49, monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: 60 },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: 99 },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: 92 },
    };
    const ONLYF = process.env.FIRM ? process.env.FIRM.split(',') : Object.keys(FIRMS);
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    // départs tous les 2 jours ouvrés (assez pour comparer, 2 fois plus rapide)
    const S0 = starts(A0, L[L.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const measure = (l, o, F) => {
      let n = 0, d30 = 0, cost = 0; const ds = [];
      for (const s0 of S0) {
        n++; const r = chainW(l, o, F, s0);
        cost += F.monthly ? Math.ceil((Number.isFinite(r.d) ? r.d : 120) / 30) * F.price : r.bought * F.price;
        if (r.d <= 30) d30++; ds.push(r.d);
      }
      return { d30: d30 / n, med: median(ds), cost: cost / n };
    };
    const fmtM = (m) => `financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · coût moyen ${usd(m.cost)}`;
    const score = (m) => m.d30 * 1000 - (Number.isFinite(m.med) ? m.med : 999) * 5 - m.cost * 0.05;
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    // listes de stratégies
    const EXTRA_NAS = ['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_mom10', 'nas100:n_orb5s'];
    const extraNas = EXTRA_NAS.flatMap((sid) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, 82, 2.5).map((t) => ({ ...t, riskPct: EVR })); });
    const noGold = (l) => l.filter((t) => t.market !== 'gold');
    const LISTS = {
      'actuelles (Lucid intraday + VP1 + or g_nypdl)': (k) => scale(IV, k / 3),
      'sans l\'or': (k) => scale(noGold(IV), k / 3),
      '+ 4 Nasdaq du compte FTMO (n_noise, n_orb15, n_mom10, n_orb5s)': (k) => [...scale(IV, k / 3), ...scale(extraNas, k / 3)].sort((a2, b) => a2.entryT - b.entryT),
      '+ journalières (comme la combinée)': (k) => [...scale(IV, k / 3), ...DAILY].sort((a2, b) => a2.entryT - b.entryT),
    };
    // ---------- « Infinite RR » (fiche MT5) : point mort à +act R, puis stop derrière les 3 dernières bougies de 5 min, sans objectif ----------
    const TSIDS = accts.lucid.sids.filter((k) => { const [m, s] = strat(k); return s.tf && s.tf !== '1d' && NYB[m]; });
    const infRR = ({ act = 2, buf = 0.05, bars = 3, keepTp = false } = {}) => (s) => ({ ...s,
      evaluate: (ind, i) => { const g = s.evaluate(ind, i); return g && g.entry && !keepTp ? { ...g, tp: null } : g; },
      trail: (pos, ind, i) => {
        const risk = Math.abs(pos.entry - pos.initSl); if (!(risk > 0) || i < bars) return NaN;
        const move = pos.side === 'long' ? pos.best - pos.entry : pos.entry - pos.best; if (move < act * risk) return NaN;
        const c = ind.candles; let lo = Infinity, hi = -Infinity; for (let j = 1; j <= bars; j++) { lo = Math.min(lo, c[i - j].l); hi = Math.max(hi, c[i - j].h); }
        return pos.side === 'long' ? Math.max(pos.entry + buf * risk, lo) : Math.min(pos.entry - buf * risk, hi);
      } });
    const rebuild = (wrap) => [...IV.filter((t) => !TSIDS.includes(t.sid)), ...TSIDS.flatMap((k) => { const m = k.split(':')[0]; const [b, mult, fee, fp] = NYB[m];
      const sg = strat(k)[1]; return nyRun(b, wrap ? wrap(sg) : sg, k, m, mult, fee, fp).map((t) => ({ ...t, riskPct: accts.lucid.A.riskOf(...strat(k), 'eval') })); })].sort((x, y) => x.entryT - y.entryT);
    const same = rebuild(null);
    console.log(`   contrôle : liste d'origine ${IV.length} trades, reconstruite ${same.length} (${TSIDS.length} stratégies Nasdaq / argent / indices rejouées)`);
    const VARS = { 'actuel (objectifs fixes)': null,
      'Infinite RR : +2 R, 3 bougies (fiche)': infRR({ act: 2, bars: 3 }), 'Infinite RR : +1,5 R, 3 bougies': infRR({ act: 1.5, bars: 3 }),
      'Infinite RR : +2 R, 6 bougies (plus large)': infRR({ act: 2, bars: 6 }), 'point mort à +1 R, objectif gardé': infRR({ act: 1, bars: 3, keepTp: true }) };
    const lists = Object.fromEntries(Object.entries(VARS).map(([k, w]) => [k, w ? rebuild(w) : same]));
    // trades pris un par un (nov. 24–26, sans les journalières ni l'or) : gain moyen en R, gagnants, plus gros gain
    console.log('\n   Trades des stratégies rejouées, nov. 24–26 :');
    for (const [k, l] of Object.entries(lists)) {
      const x = l.filter((t) => TSIDS.includes(t.sid) && t.entryT >= A0).map((t) => R(t));
      console.log(`   ${k.padEnd(44)} ${String(x.length).padStart(4)} trades · ${pc(x.filter((v) => v > 0).length / x.length)} gagnants · ${sgn(x.reduce((a2, v) => a2 + v, 0) / x.length)} R/trade · total ${sgn(x.reduce((a2, v) => a2 + v, 0), 1)} R · meilleur ${sgn(Math.max(...x), 1)} R · pire ${sgn(Math.min(...x), 1)} R`);
    }
    const CUR = { Bulenox: [5, 2], Topstep: [5, 3], Apex: [5, 2], Tradeify: [5, 2], MFFU: [4, 3] };
    const measure2 = (l, o, F) => {
      let n = 0, d30 = 0, b = 0, cost = 0; const ds = [];
      for (const s0 of S0) { n++; const r = chainW(l, o, F, s0); b += r.bought; cost += r.bought * F.price; if (r.d <= 30) d30++; ds.push(r.d); }
      return { d30: d30 / n, med: median(ds), b: b / n, cost: cost / n };
    };
    const fmt2 = (m) => `financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · ${m.b.toFixed(2)} éval. achetées · coût ${usd(m.cost)}`;
    for (const fn of ONLYF) {
      const F = FIRMS[fn]; const [k0, ml] = CUR[fn]; const o = { ...optsOf(F), maxLossesPerDay: ml };
      console.log(`\n-- ${fn}`);
      for (const [k, l] of Object.entries(lists)) console.log(`   ${k.padEnd(44)} ${fmt2(measure2(scale(l, k0 / 3), o, F))}`);
    }
    console.log('');
  }
  /* ---------- 49. Compte financé ---------- */
  if (want(49)) {
    console.log('=== 49. Monte Carlo du compte financé (retraits et risque de perdre le compte), par prop firm ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const inTrend = (t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); };
    const TOP = cfg.top6Strategies;
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    // trades des stratégies Nasdaq du top 6 sur la séance de New York (QQQ 2024–2026), comme le reste du banc d'essai
    const nyTrades = (sid, risk, mult, fee) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, mult, fee).map((t) => ({ ...t, riskPct: risk })); };
    const goldTop = (risk) => all.filter((t) => ['gold:g_mom8', 'gold:g_orb30'].includes(t.sid) && t.intraday).map((t) => ({ ...t, riskPct: risk }));
    // FTMO
    const FTMO_MAIN = [...BASE, ...VPx.map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: 0.3 }))].sort((a2, b) => a2.entryT - b.entryT);
    const fIntra = accountOf(cfg, 'ftmo6').riskOf('nas100', strat('nas100:n_noise')[1], 1); // risque réel du compte en évaluation (0,375 %)
    const FTMO_TOP = [...goldTop(fIntra), ...['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_or60_t05', 'nas100:n_crabel4_t05'].flatMap((sid) => nyTrades(sid, fIntra, 82, 2.5))]
      .filter(inTrend).sort((a2, b) => a2.entryT - b.entryT);
    // Lucid
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const SAFE = scale(IV, (cfg.lucidSafeEvalMul ?? 1.5) / EV_MUL);
    // Recherche par prop firm : réglages puis stratégies, jugés sur le 1er compte financé (rachat après chaque échec)
    const FIRMS = {
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: 19 },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: 49, monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: 60 },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: 99 },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: 92 },
    };
    const ONLYF = process.env.FIRM ? process.env.FIRM.split(',') : Object.keys(FIRMS);
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    // départs tous les 2 jours ouvrés (assez pour comparer, 2 fois plus rapide)
    const S0 = starts(A0, L[L.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const measure = (l, o, F) => {
      let n = 0, d30 = 0, cost = 0; const ds = [];
      for (const s0 of S0) {
        n++; const r = chainW(l, o, F, s0);
        cost += F.monthly ? Math.ceil((Number.isFinite(r.d) ? r.d : 120) / 30) * F.price : r.bought * F.price;
        if (r.d <= 30) d30++; ds.push(r.d);
      }
      return { d30: d30 / n, med: median(ds), cost: cost / n };
    };
    const fmtM = (m) => `financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · coût moyen ${usd(m.cost)}`;
    const score = (m) => m.d30 * 1000 - (Number.isFinite(m.med) ? m.med : 999) * 5 - m.cost * 0.05;
    const GRP = { nas100: 'idx', spx: 'idx', dow: 'idx', russell: 'idx', nasx: 'idx' };
    const byGroup = (tr) => GRP[tr.market] || tr.market;
    // listes de stratégies
    const EXTRA_NAS = ['nas100:n_noise', 'nas100:n_orb15', 'nas100:n_mom10', 'nas100:n_orb5s'];
    const extraNas = EXTRA_NAS.flatMap((sid) => { const [m] = sid.split(':'); const [b] = NYB[m]; return nyRun(b, strat(sid)[1], sid, m, 82, 2.5).map((t) => ({ ...t, riskPct: EVR })); });
    const noGold = (l) => l.filter((t) => t.market !== 'gold');
    const LISTS = {
      'actuelles (Lucid intraday + VP1 + or g_nypdl)': (k) => scale(IV, k / 3),
      'sans l\'or': (k) => scale(noGold(IV), k / 3),
      '+ 4 Nasdaq du compte FTMO (n_noise, n_orb15, n_mom10, n_orb5s)': (k) => [...scale(IV, k / 3), ...scale(extraNas, k / 3)].sort((a2, b) => a2.entryT - b.entryT),
      '+ journalières (comme la combinée)': (k) => [...scale(IV, k / 3), ...DAILY].sort((a2, b) => a2.entryT - b.entryT),
    };
    // ---------- Compte financé : Monte Carlo d'une année par firme (journalières seulement, règles de retrait de FIRM_RULES) ----------
    const { FIRM_RULES: FR0 } = require('./src/ftmoAccount');
    const FR = { ...FR0, lucid: { maxUsd: 2000, lockAt: 100, maxContracts: 40, split: 90, payout: { rule: 'lucid', cycleDays: 5, minDay: 150, share: 0.5, cap: 2000, min: 500, max: 5 } } };
    const FKEY = { Lucid: 'lucid', Bulenox: 'bulenox', Topstep: 'topstep', Apex: 'apex', Tradeify: 'tradeify', MFFU: 'mffu' };
    const afterMul = require('./src/ftmoAccount').lucidAfterPayoutMul(cfg);
    const FUNDED_LIST = L.filter((t) => !t.intraday && (!process.env.KEEP || process.env.KEEP.split(',').some((k) => t.sid.includes(k))) && !(process.env.DROP && process.env.DROP.split(',').some((k) => t.sid.includes(k)))).map((t) => ({ ...t, riskPct: accts.lucid.A.riskOf(...strat(t.sid), 'funded') })).filter((t) => t.riskPct > 0).sort((x, y) => x.entryT - y.entryT).map((t) => (Number(process.env.SLIPBPS) ? { ...t, pnlPct: t.pnlPct - (2 * Number(process.env.SLIPBPS)) / 100 } : t));
    const payFn = (R) => { let good = 0, nPay = 0, cycleStart = -Infinity;
      return ({ day, balance, capital, dayPnl }) => {
        if ((dayPnl.get(day) || 0) >= R.minDay) good++;
        const gain = balance - capital;
        if ((R.max && nPay >= R.max) || good < R.cycleDays || gain <= 0 || balance <= cycleStart) return 0;
        const amt = Math.min(gain * R.share, R.cap); if (amt < (R.min || 0)) return 0;
        good = 0; nPay++; cycleStart = balance - amt; return amt; }; };
    // FM / AM (04/12/2026) : facteurs sur le risque financé avant / après le 1er retrait ; KEEP : stratégies gardées (sous-chaînes)
    const FM = Number(process.env.FM || 1), AM = Number(process.env.AM || 1), KEEP = process.env.KEEP ? process.env.KEEP.split(',') : null;
    // CUSH (ex. 0.5) : risque réduit proportionnellement quand la marge avant la perte max passe sous CUSH (plancher 0,25) ; DAYCAP : plus de trade après +X $ dans la journée ; LOSSD : max pertes par jour ; DROP : stratégies retirées
    const CUSH = Number(process.env.CUSH || 0), DAYCAP = Number(process.env.DAYCAP || Infinity), LOSSD = Number(process.env.LOSSD || Infinity);
    const sizerF = (t, st) => (RULES[cfg.ftmoSizing] || RULES.fixe)(t, st) * (st.paid > 0 ? afterMul * AM : FM) * (st.paid > 0 ? FM : 1) * (CUSH ? Math.min(1, Math.max(0.25, st.room / CUSH)) : 1);
    const mulberry = (a2) => () => { a2 |= 0; a2 = (a2 + 0x6D2B79F5) | 0; let t2 = Math.imul(a2 ^ (a2 >>> 15), 1 | a2); t2 = (t2 + Math.imul(t2 ^ (t2 >>> 7), 61 | t2)) ^ t2; return ((t2 ^ (t2 >>> 14)) >>> 0) / 4294967296; };
    const N_PATHS = Number(process.env.PATHS || 1000), BLOCK = 20, PATH_DAYS = 270; // ≈ 13 mois ouvrés
    const MC0 = Date.UTC(2030, 0, 7) / 1000;
    const dayStart0 = (t) => Math.floor(t / DAY) * DAY;
    const wdays = (() => { const l = FUNDED_LIST.filter((t) => t.entryT >= Y(2010)); const first = dayStart0(l[0].entryT), last = dayStart0(l[l.length - 1].entryT);
      const days = []; for (let d0 = first; d0 <= last; d0 += DAY) { const wd = new Date(d0 * 1000).getUTCDay(); if (wd !== 0 && wd !== 6) days.push({ d0, trades: [] }); }
      const idx = new Map(days.map((x, i) => [x.d0, i])); for (const t of l) { const k = idx.get(dayStart0(t.entryT)); if (k !== undefined) days[k].trades.push(t); } return days; })();
    const synthF = (rnd) => { const out = []; let k = 0;
      while (k < PATH_DAYS) { const s0 = Math.floor(rnd() * (wdays.length - BLOCK + 1));
        for (let b = 0; b < BLOCK && k < PATH_DAYS; b++, k++) { const src = wdays[s0 + b]; const dst = MC0 + (Math.floor(k / 5) * 7 + (k % 5)) * DAY;
          for (const t of src.trades) out.push({ ...t, entryT: dst + (t.entryT - src.d0), exitT: dst + (t.exitT - src.d0) }); } }
      return out.sort((x, y) => x.entryT - y.entryT); };
    const pct = (arr, q) => { const s2 = [...arr].sort((x, y) => x - y); return s2[Math.min(s2.length - 1, Math.floor(q * s2.length))]; };
    console.log(`   ${FUNDED_LIST.length} trades journaliers du compte financé (${[...new Set(FUNDED_LIST.map((t) => t.sid))].length} stratégies), risque financé × ${cfg.lucidFundedRiskMul} puis × ${cfg.lucidFundedRiskMulAfter} après le 1er retrait ; ${N_PATHS} années synthétiques (blocs de ${BLOCK} jours tirés dans 2010–2026)\n`);
    // coût moyen pour obtenir le compte financé (évaluation intraday actuelle, rachat après chaque échec) : même mesure que la section 47
    const CUR = { Bulenox: [5, 2], Topstep: [5, 3], Apex: [5, 2], Tradeify: [5, 2], MFFU: [4, 3] };
    const evalCost = (fn) => { const F = FIRMS[fn]; const [k0, ml] = CUR[fn]; const o = { ...optsOf(F), maxLossesPerDay: ml }; const l0 = scale(IV, k0 / 3); let c = 0, n = 0;
      for (const s0 of S0) { n++; const r = chainW(l0, o, F, s0); c += F.monthly ? Math.ceil((Number.isFinite(r.d) ? r.d : 120) / 30) * F.price : r.bought * F.price; } return c / n; };
    for (const fn of ONLYF) {
      const R = FR[FKEY[fn]]; const rnd = mulberry(777);
      const paidAll = [], nPays = [], lost = []; let any60 = 0, any12 = 0, ruin = 0;
      for (let i = 0; i < N_PATHS; i++) {
        const l = synthF(rnd);
        const r = runPhase(l, { ...RLF, maxLossUsd: R.maxUsd, lockAt: R.lockAt, maxContracts: R.maxContracts, sizer: sizerF, dayProfitCapUsd: DAYCAP, maxLossesPerDay: LOSSD, from: MC0, until: MC0 + 365 * DAY, payout: payFn(R.payout) });
        const tot = r.paid.reduce((a2, p) => a2 + p.amount, 0) * (R.split / 100);
        paidAll.push(tot); nPays.push(r.paid.length);
        if (r.paid.length && r.paid[0].t - MC0 <= 60 * DAY) any60++; if (r.paid.length) any12++; if (r.outcome === 'maxloss') ruin++;
      }
      const cost = fn === 'Lucid' ? 0 : evalCost(fn);
      const net = paidAll.map((p) => p - cost);
      console.log(`-- ${fn} (perte max ${usd(R.maxUsd)}, retrait tous les ${R.payout.cycleDays} jours gagnants ≥ ${usd(R.payout.minDay)}, ${Math.round(R.payout.share * 100)} % du gain, plafond ${usd(R.payout.cap)}, part du trader ${R.split} %)`);
      console.log(`   1er retrait ≤ 60 j ${pc(any60 / N_PATHS)} · ≤ 1 an ${pc(any12 / N_PATHS)} · compte perdu dans l'année ${pc(ruin / N_PATHS)} · retraits : médiane ${median(nPays)} (max ${Math.max(...nPays)})`);
      console.log(`   gagné dans l'année (part du trader) : médiane ${usd(median(paidAll))} · 10 % les pires ${usd(pct(paidAll, 0.1))} · 90 % ≤ ${usd(pct(paidAll, 0.9))} · moyenne ${usd(paidAll.reduce((a2, p) => a2 + p, 0) / paidAll.length)}`);
      console.log(`   coût moyen pour obtenir le compte ${usd(cost)} → net la 1re année : médiane ${usd(median(net))} · 10 % les pires ${usd(pct(net, 0.1))} · perdant dans ${pc(net.filter((x) => x < 0).length / net.length)} des cas\n`);
    }
    // SPLIT="a,b|c,d" (04/12/2026) : deux comptes sur le même historique, l'un avec les stratégies a,b, l'autre c,d (sous-chaînes de sid), contre deux comptes identiques
    if (process.env.SPLIT) for (const fn of ONLYF) {
      const R = FR[FKEY[fn]]; const [sa, sb] = process.env.SPLIT.split('|').map((x) => x.split(','));
      const pick = (l, ks) => l.filter((t) => ks.some((k) => t.sid.includes(k)));
      const cfgRun = (l) => runPhase(l, { ...RLF, maxLossUsd: R.maxUsd, lockAt: R.lockAt, maxContracts: R.maxContracts, sizer: sizerF, dayProfitCapUsd: DAYCAP, maxLossesPerDay: LOSSD, from: MC0, until: MC0 + 365 * DAY, payout: payFn(R.payout) });
      const tot = (r) => r.paid.reduce((a2, p) => a2 + p.amount, 0) * (R.split / 100);
      for (const mode of ['deux comptes identiques', 'deux comptes séparés']) {
        const rnd = mulberry(777); const pay = []; let both = 0, one = 0;
        for (let i = 0; i < N_PATHS; i++) {
          const l = synthF(rnd); const A = cfgRun(mode.includes('identiques') ? l : pick(l, sa)); const B = mode.includes('identiques') ? A : cfgRun(pick(l, sb));
          const lostA = A.outcome === 'maxloss', lostB = B.outcome === 'maxloss';
          pay.push(tot(A) + tot(B)); if (lostA && lostB) both++; else if (lostA || lostB) one++;
        }
        console.log(`   ${fn} ${mode.padEnd(24)} gains cumulés : médiane ${usd(median(pay))} · moyenne ${usd(pay.reduce((a2, p) => a2 + p, 0) / pay.length)} · 10 % les pires ${usd(pct(pay, 0.1))} · les 2 comptes perdus ${pc(both / N_PATHS)} · un seul perdu ${pc(one / N_PATHS)}`);
      }
    }
  }
  /* ---------- 25. FTMO avec les réglages ACTUELS (filtre de tendance, verrou +5 %, crypto) : VP1 hors séance + vitesse ---------- */
  if (want(25)) {
    console.log('=== 25. FTMO réglages actuels (tendance, verrou +5 %, crypto) : VP1 Nasdaq hors séance, puis vitesse avec rachats ===');
    const { loadKlines, loadFunding, backtestFriend } = require('./src/crypto4h');
    const YS = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', russell: '^RUT', silver: 'SI=F', gold: 'GC=F', tlt: 'TLT', googl: 'GOOGL', pltr: 'PLTR', lly: 'LLY', ba: 'BA', eurusd: 'EURUSD=X' };
    const TR = {}; const emaOf = (c, n) => { const k = 2 / (n + 1); let e = c[0]; return c.map((x) => (e = x * k + e * (1 - k))); };
    for (const [m, sym] of Object.entries(YS)) { const d = DLY?.[m]?.c?.length ? DLY[m].c : (await cachedYahoo(CACHE, sym, '1d', {}, 72)).filter((k) => k.c > 0); const c = d.map((k) => k.c); TR[m] = { t: d.map((k) => k.t), c, e50: emaOf(c, 50), e200: emaOf(c, 200) }; }
    const trendAt = (m, t) => { const T = TR[m]; if (!T) return 0; let lo = 0, hi = T.t.length - 1, i = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (T.t[md] + 86400 <= t) { i = md; lo = md + 1; } else hi = md - 1; }
      if (i < 200) return 0; return T.c[i] > T.e50[i] && T.e50[i] > T.e200[i] ? 1 : T.c[i] < T.e50[i] && T.e50[i] < T.e200[i] ? -1 : 0; };
    const FTL = LIST('ftmo').filter((t) => { if (!t.intraday) return true; const tr = trendAt(t.market, t.entryT); return tr !== 0 && (tr === 1) === (t.side === 'long'); });
    const LEV = new Proxy({ ...RF.levCap }, { get: (o, k) => (k in o ? o[k] : 3) });
    const crypto = ['BTCUSDT', 'ETHUSDT'].flatMap((s2) => backtestFriend(loadKlines(s2), { side: 'long', funding: loadFunding(s2) }).map((t) => ({ ...t, sid: `${s2.slice(0, 3).toLowerCase()}:x_flow4h`, market: s2.slice(0, 3).toLowerCase(), intraday: false, riskPct: 0.25 })));
    const BASE = [...FTL, ...crypto].sort((a2, b) => a2.entryT - b.entryT);
    const OF = { dayLockUsd: 5000, levCap: LEV };
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VP = (risk) => execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length)
      .map((t) => ({ ...t, sid: 'nasx:x_vp1x', market: 'nas100', intraday: true, riskPct: risk }));
    const refF = evaluate('ftmo', BASE, OF);
    console.log(`   sans VP1                     ${fmt(refF)}`);
    for (const risk of [0.15, 0.3, 0.5]) { const r = evaluate('ftmo', [...BASE, ...VP(risk)].sort((a2, b) => a2.entryT - b.entryT), OF); console.log(`${better(r, refF, 'ftmo') ? '✅' : '  '} + VP1 à ${risk} %                ${fmt(r)}`); }
    const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chain = (l, o, s0, horizon = 120) => { let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) { bought++; const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < s2 + 200 * DAY), { ...o, from: s2 });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought }; if (r.outcome === 'open') return { d: Infinity, bought }; s2 = nextWd(r.at); }
      return { d: Infinity, bought }; };
    const speed = (l, o) => { let n = 0, d14 = 0, d30 = 0, d60 = 0, b = 0; const ds = [];
      for (const s0 of starts(A0, l[l.length - 1].entryT - 130 * DAY)) { n++; const r = chain(l, o, s0); b += r.bought; if (r.d <= 14) d14++; if (r.d <= 30) d30++; if (r.d <= 60) d60++; ds.push(r.d); }
      const md = median(ds); return `1er financé ≤ 14 j ${pc(d14 / n)} · ≤ 30 j ${pc(d30 / n)} · ≤ 60 j ${pc(d60 / n)} · médiane ${Number.isFinite(md) ? md.toFixed(0) : '—'} j · challenges achetés ${(b / n).toFixed(1)}`; };
    const BV = [...BASE, ...VP(0.3)].sort((a2, b) => a2.entryT - b.entryT);
    console.log('  Vitesse (nov. 24–26, challenge racheté après chaque échec) :');
    console.log(`   actuel (avec VP1 0,3 %)                 ${speed(BV, { ...RF, ...OF })}`);
    for (const m of [1.25, 1.5, 2]) console.log(`   risque × ${String(m).padEnd(4)}                         ${speed(scale(BV, m), { ...RF, ...OF })}`);
    for (const lk of [3000, 4000, Infinity]) console.log(`   verrou du jour ${lk === Infinity ? 'aucun' : `+${lk / 1000} %`}                   ${speed(BV, { ...RF, ...OF, dayLockUsd: lk })}`);
    console.log('');
  }
  /* ---------- 50. Le dollar mène l'or (09/12/2026) ---------- */
  if (want(50)) {
    console.log('=== 50. Le dollar mène l\'or : EUR/USD de la 1re heure de New York → or jusqu\'à 15 h 55 ===');
    const fs = require('fs');
    const G = require('./data/research/xauusd-5m.json'); const GT = G.map((b) => b[0]);
    const EU = new Map();
    for (const f of fs.readdirSync(CACHE).filter((f) => /^EURUSDT-1h-\d{4}-\d\d\.json$/.test(f)).sort()) for (const b of require(path.join(CACHE, f))) EU.set(b.t, b.c);
    const bs = (a, x) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; };
    const nyAt = (d0, h, m) => { const off = nyOff(d0 + 12 * 3600); return d0 + h * 3600 + m * 60 - off; };
    const eTs = [...EU.keys()].sort((a, b) => a - b);
    const dayList = [];
    for (let d0 = Math.floor(eTs[0] / DAY) * DAY; d0 <= eTs[eTs.length - 1]; d0 += DAY) { const wd = new Date(d0 * 1000).getUTCDay(); if (wd && wd !== 6) dayList.push(d0); }
    const sig = dayList.map((d0) => { const a = EU.get(nyAt(d0, 9, 0) - 3600), b = EU.get(nyAt(d0, 10, 0) - 3600); return { d0, r: a && b ? (b / a - 1) * 100 : null }; });
    const usdTrades = (zmin, stop, tgt, riskPct) => {
      const out = [];
      for (let i = 0; i < sig.length; i++) {
        const { d0, r } = sig[i]; if (r === null) continue;
        const past = sig.slice(Math.max(0, i - 60), i).map((x) => x.r).filter((x) => x !== null);
        if (past.length < 20) continue;
        const mu = past.reduce((a, b) => a + b, 0) / past.length; const sd = Math.sqrt(past.reduce((a, b) => a + (b - mu) ** 2, 0) / past.length);
        if (!sd || Math.abs(r / sd) < zmin) continue;
        const side = r > 0 ? 1 : -1; const t0 = nyAt(d0, 10, 0); const tEnd = nyAt(d0, 15, 55);
        let j = bs(GT, t0); if (j >= G.length || G[j][0] - t0 > 600 || j === 0) continue;
        const e = G[j - 1][4]; const risk = e * stop / 100; const sl = e - side * risk; const tp = tgt ? e + side * tgt * risk : null;
        let exit = null, worst = e, xt = null;
        for (; j < G.length; j++) {
          const [t, o, h, l] = G[j];
          if (t >= tEnd) { exit = o; xt = t; break; }
          worst = side > 0 ? Math.min(worst, l) : Math.max(worst, h);
          if ((side > 0 && l <= sl) || (side < 0 && h >= sl)) { exit = sl; xt = t + 300; break; }
          if (tp && ((side > 0 && h >= tp) || (side < 0 && l <= tp))) { exit = tp; xt = t + 300; break; }
        }
        if (exit === null) continue;
        out.push({ sid: 'gold:g_usdlead', market: 'gold', side: side > 0 ? 'long' : 'short', intraday: true, entry: e, initSl: sl, exit, entryT: t0, exitT: xt,
          pnlPct: side * (exit / e - 1) * 100 - 0.01, worstPct: side * (worst / e - 1) * 100 - 0.01, riskPct, contractUsd: e * 10, contractFee: 3.5 });
      }
      return out;
    };
    const VARS = [['stop 0,6 %, sortie 15 h 55', 1, 0.6, null], ['stop 0,6 %, objectif 1 R', 1, 0.6, 1], ['stop 0,4 %, objectif 1 R', 1, 0.4, 1], ['|z| ≥ 1,5, stop 0,6 %, objectif 1 R', 1.5, 0.6, 1]];
    for (const [nm, z, s, tg] of VARS) { const tr = usdTrades(z, s, tg, 1); const rr = tr.map(R); console.log(`   ${nm.padEnd(36)} ${tr.length} trades (${new Date(tr[0].entryT * 1000).toISOString().slice(0, 7)} → ${new Date(tr[tr.length - 1].entryT * 1000).toISOString().slice(0, 7)}), ${(rr.filter((x) => x > 0).length / rr.length * 100).toFixed(0)} % gagnants, ${sgn(rr.reduce((a, b) => a + b, 0) / rr.length)} R par trade`); }
    const goldRisk = (l) => median(l.filter((t) => t.market === 'gold' && t.intraday).map((t) => t.riskPct).filter((x) => x > 0)) || median(l.map((t) => t.riskPct).filter((x) => x > 0));
    const withUsd = (l, v, k) => { const rk = goldRisk(l) * k; return [...l, ...usdTrades(v[1], v[2], v[3], rk)].sort((a2, b) => a2.entryT - b.entryT); };
    for (const id of ['ftmo', 'lucid']) {
      const base = LIST(id);
      console.log(`\n   ${id} : risque de l'or ${goldRisk(base).toFixed(2)} % par trade`);
      line(id, 'actuel', ref[id]);
      for (const v of VARS) for (const k of [1, 2]) line(id, `+ ${v[0]} (risque × ${k})`, evaluate(id, withUsd(base, v, k), { noSpeed: false }));
    }
    // prop firms (comme la section 46)
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const FIRMS = {
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: 19 },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: 49, monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: 60 },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: 99 },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: 92 },
    };
    const ONLYF = process.env.FIRM ? process.env.FIRM.split(',') : Object.keys(FIRMS);
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    const S0 = starts(A0, L[L.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const CUR = { Bulenox: [5, 2], Topstep: [5, 3], Apex: [5, 2], Tradeify: [5, 2], MFFU: [4, 3] };
    const measure2 = (l, o, F) => {
      let n = 0, d30 = 0, b = 0, first = 0; const ds = [];
      for (const s0 of S0) { n++; const r = chainW(l, o, F, s0); b += r.bought; if (r.bought === 1 && r.d < Infinity) first++; if (r.d <= 30) d30++; ds.push(r.d); }
      return { d30: d30 / n, med: median(ds), b: b / n, first: first / n };
    };
    const fmt2 = (m) => `1re éval réussie ${pc(m.first)} · financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · ${m.b.toFixed(2)} éval. achetées`;
    for (const fn of ONLYF) {
      const F = FIRMS[fn]; const [k0, ml] = CUR[fn]; const o = { ...optsOf(F), maxLossesPerDay: ml };
      const l0 = scale(IV, k0 / 3);
      console.log(`\n-- ${fn} (risque de l'or ${goldRisk(l0).toFixed(2)} %)`);
      console.log(`   ${'actuel'.padEnd(46)} ${fmt2(measure2(l0, o, F))}`);
      for (const v of VARS) for (const k of [1, 2]) console.log(`   ${`+ ${v[0]} (× ${k})`.padEnd(46)} ${fmt2(measure2(withUsd(l0, v, k), o, F))}`);
    }
    console.log('');
  }
  /* ---------- 52. L'argent mène l'or (09/12/2026), seul et avec le dollar ---------- */
  if (want(52)) {
    console.log('=== 52. L\'argent mène l\'or : argent au comptant de 9 h à 10 h NY → or de 10 h à 15 h 55 (seul, puis avec le dollar mène l\'or) ===');
    const fs = require('fs');
    const G = require('./data/research/xauusd-5m.json'); const GT = G.map((b) => b[0]);
    const EU = new Map();
    for (const f of fs.readdirSync(CACHE).filter((f) => /^EURUSDT-1h-\d{4}-\d\d\.json$/.test(f)).sort()) for (const b of require(path.join(CACHE, f))) EU.set(b.t, b.c);
    const bs = (a, x) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; };
    const nyAt = (d0, h, m) => { const off = nyOff(d0 + 12 * 3600); return d0 + h * 3600 + m * 60 - off; };
    const eTs = [...EU.keys()].sort((a, b) => a - b);
    const dayList = [];
    for (let d0 = Math.floor(eTs[0] / DAY) * DAY; d0 <= eTs[eTs.length - 1]; d0 += DAY) { const wd = new Date(d0 * 1000).getUTCDay(); if (wd && wd !== 6) dayList.push(d0); }
    const XS = new Map(require('./data/research/xagusd-1h.json').map((b) => [b[0], b[4]])); // argent : clôture de la bougie 1 h qui commence à t
    const xTs = [...XS.keys()].sort((a, b) => a - b); const xDays = [];
    for (let d0 = Math.floor(xTs[0] / DAY) * DAY; d0 <= xTs[xTs.length - 1]; d0 += DAY) { const wd = new Date(d0 * 1000).getUTCDay(); if (wd && wd !== 6) xDays.push(d0); }
    const SIGS = {
      usd: { sid: 'gold:g_usdlead', sign: 1, list: dayList.map((d0) => { const a = EU.get(nyAt(d0, 9, 0) - 3600), b = EU.get(nyAt(d0, 10, 0) - 3600); return { d0, r: a && b ? (b / a - 1) * 100 : null }; }) },
      ag: { sid: 'gold:g_aglead', sign: 1, list: xDays.map((d0) => { const a = XS.get(nyAt(d0, 9, 0) - 3600), b = XS.get(nyAt(d0, 10, 0) - 3600); return { d0, r: a && b ? (b / a - 1) * 100 : null }; }) },
    };
    let sig = SIGS.ag.list, SID = SIGS.ag.sid;
    const leadTrades = (which, zmin, stop, tgt, riskPct) => { sig = SIGS[which].list; SID = SIGS[which].sid; return usdTrades(zmin, stop, tgt, riskPct); };
    const usdTrades = (zmin, stop, tgt, riskPct) => {
      const out = [];
      for (let i = 0; i < sig.length; i++) {
        const { d0, r } = sig[i]; if (r === null) continue;
        const past = sig.slice(Math.max(0, i - 60), i).map((x) => x.r).filter((x) => x !== null);
        if (past.length < 20) continue;
        const mu = past.reduce((a, b) => a + b, 0) / past.length; const sd = Math.sqrt(past.reduce((a, b) => a + (b - mu) ** 2, 0) / past.length);
        if (!sd || Math.abs(r / sd) < zmin) continue;
        const side = r > 0 ? 1 : -1; const t0 = nyAt(d0, 10, 0); const tEnd = nyAt(d0, 15, 55);
        let j = bs(GT, t0); if (j >= G.length || G[j][0] - t0 > 600 || j === 0) continue;
        const e = G[j - 1][4]; const risk = e * stop / 100; const sl = e - side * risk; const tp = tgt ? e + side * tgt * risk : null;
        let exit = null, worst = e, xt = null;
        for (; j < G.length; j++) {
          const [t, o, h, l] = G[j];
          if (t >= tEnd) { exit = o; xt = t; break; }
          worst = side > 0 ? Math.min(worst, l) : Math.max(worst, h);
          if ((side > 0 && l <= sl) || (side < 0 && h >= sl)) { exit = sl; xt = t + 300; break; }
          if (tp && ((side > 0 && h >= tp) || (side < 0 && l <= tp))) { exit = tp; xt = t + 300; break; }
        }
        if (exit === null) continue;
        out.push({ sid: SID, market: 'gold', side: side > 0 ? 'long' : 'short', intraday: true, entry: e, initSl: sl, exit, entryT: t0, exitT: xt,
          pnlPct: side * (exit / e - 1) * 100 - 0.01, worstPct: side * (worst / e - 1) * 100 - 0.01, riskPct, contractUsd: e * 10, contractFee: 3.5 });
      }
      return out;
    };
    // [nom, signaux, |z| min, stop %, objectif R]
    const VARS = [['argent, stop 0,6 %, sortie 15 h 55', ['ag'], 1, 0.6, null], ['argent, stop 0,6 %, objectif 1 R', ['ag'], 1, 0.6, 1], ['argent |z| ≥ 1,5, sortie 15 h 55', ['ag'], 1.5, 0.6, null],
      ['argent + dollar, sortie 15 h 55', ['ag', 'usd'], 1, 0.6, null]];
    for (const [nm, ws, z, s, tg] of VARS) { const tr = ws.flatMap((w) => leadTrades(w, z, s, tg, 1)).sort((a2, b) => a2.entryT - b.entryT); const rr = tr.map(R); console.log(`   ${nm.padEnd(36)} ${tr.length} trades (${new Date(tr[0].entryT * 1000).toISOString().slice(0, 7)} → ${new Date(tr[tr.length - 1].entryT * 1000).toISOString().slice(0, 7)}), ${(rr.filter((x) => x > 0).length / rr.length * 100).toFixed(0)} % gagnants, ${sgn(rr.reduce((a, b) => a + b, 0) / rr.length)} R par trade`); }
    const goldRisk = (l) => median(l.filter((t) => t.market === 'gold' && t.intraday).map((t) => t.riskPct).filter((x) => x > 0)) || median(l.map((t) => t.riskPct).filter((x) => x > 0));
    const withUsd = (l, v, k) => { const rk = goldRisk(l) * k; return [...l, ...v[1].flatMap((w) => leadTrades(w, v[2], v[3], v[4], rk))].sort((a2, b) => a2.entryT - b.entryT); };
    for (const id of ['ftmo', 'lucid']) {
      const base = LIST(id);
      console.log(`\n   ${id} : risque de l'or ${goldRisk(base).toFixed(2)} % par trade`);
      line(id, 'actuel', ref[id]);
      for (const v of VARS) for (const k of [1, 2]) line(id, `+ ${v[0]} (risque × ${k})`, evaluate(id, withUsd(base, v, k), { noSpeed: false }));
    }
    // prop firms (comme la section 46)
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const FIRMS = {
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: 19 },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: 49, monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: 60 },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: 99 },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: 92 },
    };
    const ONLYF = process.env.FIRM ? process.env.FIRM.split(',') : Object.keys(FIRMS);
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    const S0 = starts(A0, L[L.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const CUR = { Bulenox: [5, 2], Topstep: [5, 3], Apex: [5, 2], Tradeify: [5, 2], MFFU: [4, 3] };
    const measure2 = (l, o, F) => {
      let n = 0, d30 = 0, b = 0, first = 0; const ds = [];
      for (const s0 of S0) { n++; const r = chainW(l, o, F, s0); b += r.bought; if (r.bought === 1 && r.d < Infinity) first++; if (r.d <= 30) d30++; ds.push(r.d); }
      return { d30: d30 / n, med: median(ds), b: b / n, first: first / n };
    };
    const fmt2 = (m) => `1re éval réussie ${pc(m.first)} · financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · ${m.b.toFixed(2)} éval. achetées`;
    for (const fn of ONLYF) {
      const F = FIRMS[fn]; const [k0, ml] = CUR[fn]; const o = { ...optsOf(F), maxLossesPerDay: ml };
      const l0 = scale(IV, k0 / 3);
      console.log(`\n-- ${fn} (risque de l'or ${goldRisk(l0).toFixed(2)} %)`);
      console.log(`   ${'actuel'.padEnd(46)} ${fmt2(measure2(l0, o, F))}`);
      for (const v of VARS) for (const k of [1, 2]) console.log(`   ${`+ ${v[0]} (× ${k})`.padEnd(46)} ${fmt2(measure2(withUsd(l0, v, k), o, F))}`);
    }
    console.log('');
  }
  /* ---------- 51. Limite de perte du jour plus faible, tous les comptes (09/12/2026) ---------- */
  if (want(51)) {
    console.log('=== 51. Limite de perte du jour plus faible (plus de nouveau trade dans la journée après −X %) ===');
    console.log(`   actuel : FTMO et Lucid ${cfg.ftmoDayStop} % + ${cfg.ftmoMaxLossesDay} perte max par jour ; prop firms : limite de la firme seulement (Bulenox 1 100 $, Apex 1 000 $, Tradeify 1 250 $, Topstep et MFFU aucune) + 2 ou 3 pertes max par jour`);
    for (const id of ['ftmo', 'lucid']) {
      line(id, `actuel (${cfg.ftmoDayStop} %)`, ref[id]);
      for (const x of [1.5, 1, 0.75, 0.5]) line(id, `limite du jour ${x} %`, evaluate(id, LIST(id), { dayStopPct: x }));
    }
    // prop firms (comme la section 46)
    const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
    const raw = aggregate(await polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60).filter((b) => b.c > 0);
    const b30 = to30(raw); const D30 = dailyAtr(b30);
    const VPx = execute(raw, findLevels(b30, D30, new Set(['VP1'])), D30, { slF: 0.15, rr: 2, cost: 0.02, maxSec: DAY }).filter((t) => !nySession([{ t: t.entryT }]).length);
    const EVR = (cfg.lucidIntradayRisk ?? 0.45) * EV_MUL;
    const IV = [...INTRA, ...VPx.map((t) => ({ ...t, sid: 'nas100:x_vp1x', market: 'nas100', intraday: true, contractUsd: t.entry * 82, contractFee: 2.5, riskPct: EVR }))].sort((x, y) => x.entryT - y.entryT);
    const FIRMS = {
      Bulenox: { maxLossUsd: 2500, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, price: 19 },
      Topstep: { maxLossUsd: 2000, lockAt: 0, bestDayPct: 50, minDays: 2, maxContracts: 50, price: 49, monthly: true },
      Apex: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, window: 30, price: 60 },
      Tradeify: { maxLossUsd: 2000, lockAt: null, bestDayPct: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, price: 99 },
      MFFU: { maxLossUsd: 2000, lockAt: 100, bestDayPct: 50, minDays: 1, maxContracts: 50, price: 92 },
    };
    const ONLYF = process.env.FIRM ? process.env.FIRM.split(',') : Object.keys(FIRMS);
    const optsOf = (F) => ({ ...RL, maxLossUsd: F.maxLossUsd, lockAt: F.lockAt, bestDayPct: F.bestDayPct, minDays: F.minDays, maxContracts: F.maxContracts,
      dayStopPct: F.dayStopUsd ? (F.dayStopUsd / 50000) * 100 : 0 });
    const nextWd2 = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
    const chainW = (l, o, F, s0, horizon = 120) => {
      let s2 = s0, bought = 0;
      while (s2 < s0 + horizon * DAY) {
        bought++;
        const until = F.window ? s2 + F.window * DAY : Infinity;
        const r = runPhase(l.filter((t) => t.entryT >= s2 && t.entryT < Math.min(until, s2 + 200 * DAY)), { ...o, from: s2, until });
        if (r.outcome === 'target') return { d: (r.at - s0) / DAY, bought };
        if (r.outcome === 'open' && !F.window) return { d: Infinity, bought };
        s2 = nextWd2(r.outcome === 'open' ? until : r.at);
      }
      return { d: Infinity, bought };
    };
    const S0 = starts(A0, L[L.length - 1].entryT - 130 * DAY).filter((_, k) => k % 2 === 0);
    const CUR = { Bulenox: [5, 2], Topstep: [5, 3], Apex: [5, 2], Tradeify: [5, 2], MFFU: [4, 3] };
    const measure2 = (l, o, F) => {
      let n = 0, d30 = 0, b = 0, first = 0; const ds = [];
      for (const s0 of S0) { n++; const r = chainW(l, o, F, s0); b += r.bought; if (r.bought === 1 && r.d < Infinity) first++; if (r.d <= 30) d30++; ds.push(r.d); }
      return { d30: d30 / n, med: median(ds), b: b / n, first: first / n };
    };
    const fmt2 = (m) => `1re éval réussie ${pc(m.first)} · financé ≤ 30 j ${pc(m.d30)} · médiane ${Number.isFinite(m.med) ? m.med.toFixed(0).padStart(3) : '  —'} j · ${m.b.toFixed(2)} éval. achetées`;
    for (const fn of ONLYF) {
      const F = FIRMS[fn]; const [k0, ml] = CUR[fn]; const o = { ...optsOf(F), maxLossesPerDay: ml };
      const l0 = scale(IV, k0 / 3);
      console.log(`\n-- ${fn}`);
      console.log(`   ${'actuel'.padEnd(34)} ${fmt2(measure2(l0, o, F))}`);
      for (const usdL of [1000, 750, 500, 400]) {
        const pct = (usdL / 50000) * 100; const firm = o.dayStopPct || Infinity;
        console.log(`   ${`limite du jour ${usdL} $`.padEnd(34)} ${fmt2(measure2(l0, { ...o, dayStopPct: Math.min(firm, pct) }, F))}`);
      }
    }
    console.log('');
  }
  console.log('\n✅ = rien ne baisse et au moins un chiffre monte (évaluations : réussite, ≤ 14 j, ≤ 30 j, échecs ≤ 14 j ; financé : retraits, comptes perdus)');
})().catch((e) => { console.error(e); process.exit(1); });
