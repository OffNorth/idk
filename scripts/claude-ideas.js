#!/usr/bin/env node
/**
 * 5 idées pour le compte « Claude » (LucidFlex 50K, 09/12/2026), Monte Carlo du moteur Time Machine (journées de
 * src/mcDays.json, déc. 2024 → nov. 2026, tirées au hasard) avec les règles et risques actuels du compte :
 *   1. + « le dollar mène l'or » (g_usdlead) au risque or du compte (0,4 %)
 *   2. une seule position Nasdaq à la fois
 *   3. gain du jour qui arrête la journée : 500 / 750 (actuel) / 1 000 / 1 200 $ / aucun
 *   4. risque réduit près du plancher (moins de 700 ou 1 000 $ de marge → Nasdaq 1 % au lieu de 1,75 %)
 *   5. compte financé : risque × 1 / 0,5 / 0,33 (compte en vie et gain sur 12 mois)
 * Critères (évaluation) : réussite en 30 jours ou moins, échec en 30 jours, réussite sur 1 an ; tout / calibrage (300
 * premiers jours) / vérification (200 derniers).
 *   node scripts/claude-ideas.js            (PATHS=2000 par défaut)
 */
const path = require('path');
const cfg0 = require('../src/config');
const { runPhase, ftmoDay } = require('../src/ftmo');
const { accountOf, createFtmo } = require('../src/ftmoAccount');
const { rng, businessDays, phaseOptions } = require('../src/timeMachine');
const sizing = require('../src/sizing');
const U = require('../src/usdlead');
const { backtest } = require('../src/gold');

const PATHS = Number(process.env.PATHS || 2000);
const store = { loadJson: (k, d) => d, saveJson: () => {}, getMeta: () => null, setMeta: () => {} };
const MC = require('../src/mcDays.json');
const R = path.join(__dirname, '..', 'data', 'research');

// dates des journées de mcDays (jours ouvrés depuis `from`)
const dates = [];
for (let t = Date.parse(`${MC.from}T00:00:00Z`) / 1000; dates.length < MC.days.length; t += 86400) {
  const wd = new Date(t * 1000).getUTCDay(); if (wd !== 0 && wd !== 6) dates.push(new Date(t * 1000).toISOString().slice(0, 10));
}

// trades g_usdlead sur la même période (moteur du bot, EUR/USDT 1 h des données de recherche)
function usdDays() {
  const fs = require('fs');
  for (const f of fs.readdirSync(R).filter((x) => /^EURUSDT-1h-/.test(x))) for (const b of require(path.join(R, f))) U.state.bars.set(b.t, b.c);
  U.state.at = 2e9;
  const from = Date.parse(`${MC.from}T00:00:00Z`) / 1000 - 40 * 86400, to = Date.parse(`${MC.to}T23:59:59Z`) / 1000;
  const c = require(path.join(R, 'xauusd-5m.json')).filter((b) => b[0] >= from && b[0] <= to).map(([t, o, h, l, cl, v]) => ({ t, o, h, l, c: cl, v }));
  const list = backtest(U.STRATEGY, c, { size: 1000, feePct: 0.005, barSec: 300, market: 'gold' }).list;
  const by = new Map();
  for (const t of list) {
    const d = ftmoDay(t.entryT), base = Date.parse(`${d}T00:00:00Z`) / 1000;
    if (!by.has(d)) by.set(d, []);
    by.get(d).push({ s: 'gold:g_usdlead', i: 1, o: t.entryT - base, d: Math.max(60, t.exitT - t.entryT), e: t.entry, l: t.initSl ?? t.sl, p: t.pnlPct, w: t.worstPct ?? Math.min(0, t.pnlPct), c: t.entry * 10, f: 3.5 });
  }
  return { by, n: list.length, last: list.length ? new Date(list[list.length - 1].entryT * 1000).toISOString().slice(0, 10) : null };
}

const oneNas = (days) => days.map((day) => {
  const out = []; let end = -Infinity;
  for (const x of [...day].sort((a, b) => a.o - b.o)) {
    if (x.s.startsWith('nas100:') && x.i) { if (x.o < end) continue; end = x.o + x.d; }
    out.push(x);
  }
  return out;
});

/** Monte Carlo : { pass, fail, med, alive, gainMed, gainPos } */
function sim(cfg, days, { horizon, funded = false, sizerMul = null, seed = 20261209, acct = 'lucidc' } = {}) {
  const A = accountOf(cfg, acct);
  const s0 = createFtmo({ cfg, store, account: acct }).load();
  const s = { ...s0, phase: funded ? 'funded' : s0.phase, balance: s0.capital, peak: s0.capital, eodPeak: s0.capital, dayPnl: {}, days: [], closed: [] };
  const D = days.map((day) => day.flatMap((x) => {
    const [m, id] = x.s.split(':'); const riskPct = A.riskOf(m, { id, tf: x.i ? '5m' : '1d' }, s.phase);
    return riskPct > 0 ? [{ ...x, m, riskPct }] : [];
  }));
  const base = phaseOptions(cfg, A, s);
  if (sizerMul) { const rule = base.sizer; base.sizer = (t, st) => rule(t, st) * sizerMul(t, st); }
  const start = { balance: s.balance, peak: s.balance, eodPeak: s.balance, dayPnl: {}, days: 0 };
  const now = Date.parse('2027-01-04T00:00:00Z') / 1000;
  const cal = businessDays(now, horizon); const rand = rng(seed);
  let pass = 0, fail = 0; const pd = [], gains = [];
  for (let k = 0; k < PATHS; k++) {
    const trades = [];
    for (const d of cal) {
      const day = D[Math.floor(rand() * D.length)];
      for (const x of day) { const entryT = d + x.o; trades.push({ entryT, exitT: entryT + x.d, entry: x.e, initSl: x.l, pnlPct: x.p, worstPct: x.w, riskPct: x.riskPct, market: x.m, sid: x.s, contractUsd: x.c, contractFee: x.f }); }
    }
    const r = runPhase(trades, { ...base, from: now, start });
    if (r.outcome === 'target') { pass++; pd.push((r.at - now) / 86400); } else if (r.outcome !== 'open') fail++;
    gains.push(r.outcome === 'open' ? r.balance - s.capital : r.outcome === 'target' ? r.balance - s.capital : -Infinity);
  }
  const med = (l) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) / 2)] : NaN);
  return { pass: (100 * pass) / PATHS, fail: (100 * fail) / PATHS, med: med(pd), alive: 100 - (100 * fail) / PATHS, gainMed: med(gains), gainPos: (100 * gains.filter((g) => g > 0).length) / PATHS };
}

const parts = (days) => ({ tout: days, calib: days.slice(0, 300), verif: days.slice(-200) });
const f0 = (x) => (Number.isFinite(x) ? x.toFixed(0) : '—');
function evalLine(name, cfg, days, o = {}) {
  const P = parts(days); const cells = [];
  for (const [k, d] of Object.entries(P)) { const r = sim(cfg, d, { ...o, horizon: 30 }); cells.push(`${k} ${r.pass.toFixed(1)} %`); if (k === 'tout') cells.push(`échec ≤ 30 j ${r.fail.toFixed(0)} %`); }
  const y = sim(cfg, days, { ...o, horizon: 365 });
  console.log(`${name.padEnd(44)} réussite ≤ 30 j : ${cells.join(' · ')} | sur 1 an ${y.pass.toFixed(1)} % (méd. ${f0(y.med)} j)`);
}
function fundedLine(name, cfg, days, o = {}) {
  const r = sim(cfg, days, { ...o, horizon: 365, funded: true });
  console.log(`${name.padEnd(44)} financé : en vie après 12 mois ${r.alive.toFixed(0)} % · gain médian ${r.gainMed === -Infinity ? 'compte perdu' : `${f0(r.gainMed)} $`} · gagnant ${r.gainPos.toFixed(0)} %`);
}

const days0 = MC.days;
const U1 = usdDays();
const daysUsd = days0.map((day, k) => [...day, ...(U1.by.get(dates[k]) || [])]);
const cfgUsd = { ...cfg0, claudeStrategies: [...cfg0.claudeStrategies, 'gold:g_usdlead'] };
console.log(`Compte Claude : ${cfg0.claudeStrategies.join(', ')} · Nasdaq ${cfg0.claudeRiskNasPct} % · ${MC.days.length} journées ${MC.from} → ${MC.to} · ${PATHS} trajectoires`);
console.log(`g_usdlead : ${U1.n} trades sur la période (dernier ${U1.last} ; EUR/USDT jusqu'à oct. 2026)\n`);

if (!process.env.AG) {
console.log('--- Évaluation ---');
evalLine('actuel', cfg0, days0);
evalLine('1. + le dollar mène l\'or (0,4 %)', cfgUsd, daysUsd);
evalLine('2. une seule position Nasdaq à la fois', cfg0, oneNas(days0));
for (const usd of [500, 1000, 1200, 0]) evalLine(`3. arrêt après un gain du jour ${usd ? `de ${usd} $` : ': aucun'}`, { ...cfg0, lucidDayProfitCapPct: (usd / 3000) * 100 }, days0);
for (const room of [700, 1000]) {
  evalLine(`4. Nasdaq 1 % si marge < ${room} $`, cfg0, days0, { sizerMul: (t, st) => (t.market === 'nas100' && st.room * 2000 < room ? 1 / 1.75 : 1) });
}
evalLine('1 + 2', cfgUsd, oneNas(daysUsd));
console.log('\n--- Compte financé (12 mois, intraday et journalières × k) ---');
for (const k of [1, 0.5, 0.33]) fundedLine(`5. risque financé × ${k}`, cfg0, days0, { sizerMul: () => k });
}

// AG=1 : « l'argent mène l'or » (g_aglead) sur le compte Claude, moteur du bot, argent = SLV 5 min (Polygon, nov. 2024 → nov. 2026)
if (process.env.AG) {
  const A = require('../src/aglead');
  for (const b of require(path.join(R, 'polygon-SLV-5m-2024-11-18.json'))) A.state.bars.set(b.t, b.c);
  A.state.at = 2e9;
  const from = Date.parse(`${MC.from}T00:00:00Z`) / 1000 - 40 * 86400, to = Date.parse(`${MC.to}T23:59:59Z`) / 1000;
  const c = require(path.join(R, 'xauusd-5m.json')).filter((b) => b[0] >= from && b[0] <= to).map(([t, o, h, l, cl, v]) => ({ t, o, h, l, c: cl, v }));
  const list = backtest(A.STRATEGY, c, { size: 1000, feePct: 0.005, barSec: 300, market: 'gold' }).list;
  const by = new Map();
  for (const t of list) {
    const d = ftmoDay(t.entryT), base = Date.parse(`${d}T00:00:00Z`) / 1000;
    if (!by.has(d)) by.set(d, []);
    by.get(d).push({ s: 'gold:g_aglead', i: 1, o: t.entryT - base, d: Math.max(60, t.exitT - t.entryT), e: t.entry, l: t.initSl ?? t.sl, p: t.pnlPct, w: t.worstPct ?? Math.min(0, t.pnlPct), c: t.entry * 10, f: 3.5 });
  }
  const rs = list.map((t) => t.pnlPct / (0.6 + 0.005));
  console.log(`g_aglead (moteur du bot) : ${list.length} trades, ${(100 * list.filter((t) => t.pnlPct > 0).length / list.length).toFixed(0)} % gagnants, ≈ ${(rs.reduce((x, y) => x + y, 0) / rs.length).toFixed(2)} R par trade\n`);
  const daysAg = daysUsd.map((day, k) => [...day, ...(by.get(dates[k]) || [])]);
  const cfgAg = { ...cfgUsd, claudeStrategies: [...cfgUsd.claudeStrategies, 'gold:g_aglead'] };
  console.log('--- Évaluation ---');
  evalLine('actuel (avec g_usdlead)', cfgUsd, daysUsd);
  evalLine('+ l\'argent mène l\'or (0,4 %)', cfgAg, daysAg);
  for (const g of [0.25, 0.6]) evalLine(`+ l'argent mène l'or, or à ${g} %`, { ...cfgAg, claudeRiskGoldPct: g }, daysAg);
  console.log(`\n--- Compte financé (12 mois, risque × ${cfg0.claudeFundedMul}) ---`);
  fundedLine('actuel (avec g_usdlead)', cfgUsd, daysUsd);
  fundedLine('+ l\'argent mène l\'or', cfgAg, daysAg);
  // top 6 et top 6+4 (Lucid, Bulenox) : + le dollar, + l'argent, + les deux (au risque de l'or du compte)
  const add = (ids) => ({ ...cfg0, top6LucidStrategies: [...cfg0.top6LucidStrategies, ...ids] });
  const daysBoth = daysAg, daysAgOnly = days0.map((day, k) => [...day, ...(by.get(dates[k]) || [])]);
  for (const acct of ['lucid6', 'bulenox6', 'lucid10', 'bulenox10']) {
    const g = accountOf(add(['gold:g_aglead']), acct).riskOf('gold', { id: 'g_aglead', tf: '5m' }, 'eval');
    console.log(`\n--- ${acct} (or ${g} % en évaluation, ${accountOf(add(['gold:g_aglead']), acct).riskOf('gold', { id: 'g_aglead', tf: '5m' }, 'funded')} % financé) ---`);
    evalLine('actuel', cfg0, days0, { acct });
    evalLine('+ le dollar mène l\'or', add(['gold:g_usdlead']), daysUsd, { acct });
    evalLine('+ l\'argent mène l\'or', add(['gold:g_aglead']), daysAgOnly, { acct });
    evalLine('+ les deux', add(['gold:g_usdlead', 'gold:g_aglead']), daysBoth, { acct });
    fundedLine('financé : actuel', cfg0, days0, { acct });
    fundedLine('financé : + les deux', add(['gold:g_usdlead', 'gold:g_aglead']), daysBoth, { acct });
  }
}
