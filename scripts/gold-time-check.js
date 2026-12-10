// Stratégies intraday de l'or : ancien fichier (en avance d'1 h l'été) vs heure corrigée, 2009–2026 en 3 tranches, R par trade
// (frais 0,005 % + 0,01 % comme scripts/backtest-r.js). Usage : node --max-old-space-size=8192 scripts/gold-time-check.js
const path = require('path');
const { backtest } = require('../src/gold');
const { STRATEGIES } = require('../src/strategies');
const R = path.join(__dirname, '..', 'data', 'research');
const IDS = (process.env.IDS || 'g_orb30,g_orb30_t2,g_orb60,g_gap,g_asiabrk,g_nypdl,g_mom8,g_yieldfall').split(',');
const CUTS = [Date.UTC(2015, 0, 1) / 1000, Date.UTC(2021, 0, 1) / 1000];
const load = (f) => require(path.join(R, f)).map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
const run = (S, bars) => {
  const tr = backtest(S, bars, { barSec: 300, feePct: 0.005, market: 'gold', ind: S.compute ? S.compute(bars, 300, 'gold') : undefined }).list;
  const z = [[], [], []]; const sum = [0, 0];
  for (const t of tr) {
    const risk = Math.abs(t.entry - (t.initSl ?? t.sl)); if (!(risk > 0)) continue;
    const x = (t.side === 'long' ? t.exit - t.entry : t.entry - t.exit) / risk - 0.0001 * t.entry / risk;
    const et = t.entryT ?? t.t; z[et < CUTS[0] ? 0 : et < CUTS[1] ? 1 : 2].push(x);
  }
  const f = (a) => a.length ? `${(a.reduce((p, q) => p + q, 0) / a.length >= 0 ? '+' : '')}${(a.reduce((p, q) => p + q, 0) / a.length).toFixed(3)} (${a.length})` : '—';
  const all = z.flat(); const m = all.reduce((p, q) => p + q, 0) / all.length; const sd = Math.sqrt(all.reduce((p, q) => p + (q - m) ** 2, 0) / all.length);
  return `${z.map(f).map((s) => s.padEnd(16)).join('')} total ${f(all).padEnd(16)} t ${(m / sd * Math.sqrt(all.length)).toFixed(1)}`;
};
for (const [lab, file] of [['ANCIEN (décalé)', 'xauusd-5m-raw.json'], ['CORRIGÉ', 'xauusd-5m.json']]) {
  const bars = load(file);
  console.log(`\n=== ${lab} — R par trade (nb) : 2009–2014 · 2015–2020 · 2021–2026`);
  for (const id of IDS) { const S = STRATEGIES.find((s) => s.id === id); if (!S) { console.log(`${id} : introuvable`); continue; } console.log(`${id.padEnd(12)} ${run(S, bars)}`); }
}
