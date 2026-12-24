#!/usr/bin/env node
/** Strategies intraday du Nasdaq (et S&P 500) rejouees par le moteur du bot sur 2011-2026 (HistData, heures corrigees).
 *  node scripts/audit-16y.js <NSXUSD|SPXUSD> <marche> <strategie> [...]   (pas de volume dans ces donnees : VWAP = moyenne simple) */
const { backtest } = require('../src/gold'); const { selectStrategies } = require('../src/strategies');
const [f, market, ...ids] = process.argv.slice(2);
const c = require(`../data/research/${f}-ny.json`).map(([t, o, h, l, k]) => ({ t, o, h, l, c: k, v: 1 }));
const P = [['2011-16', 0, 2016], ['2017-21', 2017, 2021], ['2022-24', 2022, 2024], ['2025-26', 2025, 2099]];
for (const id of ids) {
  const s = selectStrategies([id])[0]; if (!s) { console.log(id, 'inconnue'); continue; }
  const list = backtest({ ...s, compute: s.compute && ((a, b) => s.compute(a, b, 'nas100')) }, c, { size: 1000, feePct: Number(process.env.FEE || 0.0035), financingPct: 0, barSec: 300, market }).list;
  const R = list.map((t) => ({ y: new Date(t.entryT * 1000).getUTCFullYear(), r: t.pnlPct / (Math.abs(t.entry - (t.initSl ?? t.sl)) / t.entry * 100) })).filter((x) => Number.isFinite(x.r));
  const out = P.map(([n, a, b]) => { const x = R.filter((t) => t.y >= a && t.y <= b).map((t) => t.r), m = x.reduce((p, q) => p + q, 0) / x.length, sd = Math.sqrt(x.reduce((p, q) => p + (q - m) ** 2, 0) / x.length); return `${String(x.length).padStart(4)} ${m >= 0 ? '+' : ''}${m.toFixed(2)}R ${(100 * x.filter((r) => r > 0).length / x.length).toFixed(0)}% t${(m / sd * Math.sqrt(x.length)).toFixed(1).padStart(4)}`; });
  console.log(`${market}:${id}`.padEnd(30), out.join(' | '));
}
