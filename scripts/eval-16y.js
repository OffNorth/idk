#!/usr/bin/env node
/** Evaluation simplifiee « 1 trade par jour » sur 2011-2026, partie Nasdaq des comptes seulement (sans argent, Dow, S&P, x_vp1x ni IA).
 *  +10 % avant -10 %, un depart par jour de bourse, risque fixe RISK % (2). Compare les periodes entre elles ; pas une prevision du compte reel. */
const { backtest } = require('../src/gold'); const { selectStrategies } = require('../src/strategies'); const { noise } = require('../src/research2');
const RISK = Number(process.env.RISK || 2), c = require('../data/research/NSXUSD-ny.json').map(([t, o, h, l, k]) => ({ t, o, h, l, c: k, v: 1 }));
const run = (s) => backtest({ ...s, compute: s.compute && ((a, b) => s.compute(a, b, 'nas100')) }, c, { size: 1000, feePct: 0.0035, financingPct: 0, barSec: 300, market: 'nas100' }).list.map((t) => ({ t: t.entryT, r: t.pnlPct / (Math.abs(t.entry - (t.initSl ?? t.sl)) / t.entry * 100) }));
const P = [['2011-16', 2011, 2016], ['2017-21', 2017, 2021], ['2022-24', 2022, 2024], ['2025-26', 2025, 2026]];
const sets = { 'liste actuelle (9 Nasdaq)': ['n_mom10_t05', 'n_orb15_t05', 'n_orb10l_t075', 'n_orb30l_t075', 'n_or60_t05', 'n_crabel4_t05', 'n_crabel7_15_t075', 'n_wvb05_t075', 'n_wvb07_t05'].map((i) => selectStrategies([i])[0]), 'zone de bruit 30 j seule': [noise({ id: 'n30', look: 30, name: '', desc: '' })], 'zone de bruit 14 j seule (n_noise)': [selectStrategies(['n_noise'])[0]] };
const days = [...new Set(c.map((x) => Math.floor(x.t / 86400)))];
for (const [n, L] of Object.entries(sets)) {
  const first = new Map(); for (const t of L.flatMap(run).sort((a, b) => a.t - b.t)) { const d = Math.floor(t.t / 86400); if (!first.has(d)) first.set(d, t.r); }
  console.log(n.padEnd(36), P.map(([p, a, b]) => {
    const ds = days.filter((d) => { const y = new Date(d * 864e5).getUTCFullYear(); return y >= a && y <= b; }), r = ds.map((d) => first.get(d)), tr = r.filter((x) => x !== undefined);
    let ok = 0, ko = 0; for (let i = 0; i < r.length; i++) { let e = 0; for (let j = i; j < r.length; j++) { if (r[j] !== undefined) e += r[j] * RISK; if (e >= 10) { ok++; break; } if (e <= -10) { ko++; break; } } }
    return `${p} ${tr.length} trades ${(tr.reduce((x, y) => x + y, 0) / tr.length).toFixed(3)}R ${(100 * tr.filter((x) => x > 0).length / tr.length).toFixed(0)}% reussie ${(100 * ok / (ok + ko)).toFixed(0)}%`; }).join(' | '));
}
