// Expected R per trade of the paper strategies (QQQ / TSLA / UNG 5-min Polygon data Nov 2024 → Nov 2026, fees 0.02 %; gold: spot 5-min 2009–2026, fees 0.005 %), for the site's
// "live vs backtest" column. Usage: node scripts/backtest-r.js > /home/user/app/public/data/backtest-r.json
const path = require('path');
const { backtest } = require('../src/gold');
const oanda = require('../src/oanda');
const { STRATEGIES } = require('../src/strategies');
const R = path.join(__dirname, '..', 'data', 'research');
const agg = (bars, sec, step) => { const out = []; for (const b of bars) { const k = Math.floor(b.t / sec); const o = out[out.length - 1]; if (o && o.k === k) { o.h = Math.max(o.h, b.h); o.l = Math.min(o.l, b.l); o.c = b.c; o.v += b.v; } else out.push({ k, t: k * sec, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }); } return out; };
const LOAD = {
  QQQ: () => agg(require(path.join(R, 'polygon-QQQ-1m-2024-11-18.json')), 300),
  TSLA: () => require(path.join(R, 'polygon-TSLA-5m-2024-11-18.json')),
  XAU: () => require(path.join(R, 'xauusd-5m.json')).map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v })),
  UNG: () => require(path.join(R, 'polygon-UNG-5m-2024-11-18.json')),
};
const JOBS = [['n_noise', 'QQQ'], ['n_or60_t05', 'QQQ'], ['n_crabel4_t05', 'QQQ'], ['n_orb15_t05', 'QQQ'], ['n_mom10_t05', 'QQQ'], ['n_crabel7_15_t075', 'QQQ'], ['n_wvb05_t075', 'QQQ'], ['n_wvb07_t05', 'QQQ'],
  ['g_orb30', 'XAU'], ['g_orb60', 'XAU'], ['g_gap', 'XAU'], ['g_asiabrk', 'XAU'], ['g_nypdl', 'XAU'], ['g_mom8', 'XAU'],
  ['n_mom10', 'QQQ'], ['n_orb15', 'QQQ'], ['n_orb5s', 'QQQ'], ['n_crabel7_15', 'QQQ'], ['n_crabel7_30', 'QQQ'], ['n_crabel4_30', 'QQQ'], ['n_wvb05', 'QQQ'], ['n_gapgo', 'TSLA', 'UNG']];
const out = {};
for (const [sid, ...syms] of JOBS) {
  const S = STRATEGIES.find((s) => s.id === sid); if (!S) continue;
  let n = 0, r = 0, w = 0;
  for (const sym of syms) {
    const g = sym === 'XAU'; const bars = g ? LOAD[sym]() : oanda.nySession(LOAD[sym]());
    const tr = backtest(S, bars, { barSec: 300, feePct: g ? 0.005 : 0.02, market: g ? 'gold' : 'tsla', ind: g && S.compute ? S.compute(bars, 300, 'gold') : undefined }).list;
    for (const t of tr) { const risk = Math.abs(t.entry - (t.initSl ?? t.sl)); if (!(risk > 0)) continue; const x = (t.side === 'long' ? t.exit - t.entry : t.entry - t.exit) / risk - (g ? 0.0001 : 0.0002) * t.entry / risk; n++; r += x; if (x > 0) w++; }
  }
  if (n) out[sid] = { n, r: +(r / n).toFixed(3), w: +(w / n).toFixed(2), src: syms.join('+') };
}
console.log(JSON.stringify({ updated: new Date().toISOString().slice(0, 10), note: 'Backtest Nov 2024 → Nov 2026, fees included', s: out }, null, 1));
