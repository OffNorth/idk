// Expected R per trade of the paper strategies (QQQ / SPY / DIA / TSLA / UNG 5-min Polygon data, about 2 years, fees 0.02 %; gold: spot 5-min 2010–2026, fees 0.005 %), for the site's
// "live vs backtest" column. Only bars before the live start (19 Nov 2026) are used, so the reference never contains live trades.
// Gold file: python3 scripts/histdata.py (summer hour fixed); a file one hour early in summer is refused. Polygon files: newest data/research/polygon-<SYM>-5m-<from>.json.
// Usage: node --max-old-space-size=8192 scripts/backtest-r.js > /home/user/app/public/data/backtest-r.json
const fs = require('fs');
const path = require('path');
const { backtest } = require('../src/gold');
const oanda = require('../src/oanda');
const { STRATEGIES } = require('../src/strategies');
const R = path.join(__dirname, '..', 'data', 'research');
const LIVE = Date.UTC(2026, 10, 19) / 1000; // premier trade en direct
const poly = (sym) => {
  const f = fs.readdirSync(R).filter((x) => x.startsWith(`polygon-${sym}-5m-`)).sort().pop();
  if (!f) throw new Error(`data/research/polygon-${sym}-5m-*.json manquant`);
  return require(path.join(R, f)).filter((b) => b.t < LIVE);
};
// L'or ouvre le dimanche à 18 h New York = 22 h UTC l'été : à 23 h, le fichier a l'erreur d'une heure trouvée le 10/12/2026
const gold = () => {
  const b = require(path.join(R, 'xauusd-5m.json')).filter((x) => x[0] < LIVE).map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
  const july = b.filter((x, i) => i && x.t - b[i - 1].t > 86400 && new Date(x.t * 1000).getUTCMonth() === 6).map((x) => new Date(x.t * 1000).getUTCHours());
  if (july.filter((h) => h === 23).length > july.length / 2) throw new Error("xauusd-5m.json est en avance d'une heure l'été : relancer scripts/histdata.py");
  return b;
};
const cache = {}, LOAD = (sym) => (cache[sym] ??= sym === 'XAU' ? gold() : oanda.nySession(poly(sym)));
const JOBS = [['n_noise', 'QQQ'], ['n_or60_t05', 'QQQ'], ['n_crabel4_t05', 'QQQ'], ['n_orb15_t05', 'QQQ'], ['n_mom10_t05', 'QQQ'], ['n_crabel7_15_t075', 'QQQ'], ['n_wvb05_t075', 'QQQ'], ['n_wvb07_t05', 'QQQ'],
  ['g_orb30', 'XAU'], ['g_orb60', 'XAU'], ['g_gap', 'XAU'], ['g_asiabrk', 'XAU'], ['g_nypdl', 'XAU'], ['g_mom8', 'XAU'],
  ['n_mom10', 'QQQ'], ['n_orb15', 'QQQ'], ['n_orb5s', 'QQQ'], ['n_crabel7_15', 'QQQ'], ['n_crabel7_30', 'QQQ'], ['n_crabel4_30', 'QQQ'], ['n_wvb05', 'QQQ'], ['n_gapgo', 'TSLA', 'UNG'],
  ['n_orb10l_t075', 'QQQ'], ['n_orb30l_t075', 'QQQ'], ['s_crabel7_30', 'SPY'], ['n_mom10_t1be', 'SPY', 'DIA'], ['g_orb30_t2', 'XAU']];
const COST = { XAU: 0.0001, UNG: 0.001 }; // round trip, share of the price (UNG: 1 cent of spread at about $10); 0.02 % elsewhere
const out = {};
for (const [sid, ...syms] of JOBS) {
  const S = STRATEGIES.find((s) => s.id === sid); if (!S) continue;
  let n = 0, r = 0, w = 0;
  for (const sym of syms) {
    const g = sym === 'XAU'; const bars = LOAD(sym); const cost = COST[sym] ?? 0.0002;
    const tr = backtest(S, bars, { barSec: 300, feePct: g ? 0.005 : 0.02, market: g ? 'gold' : 'tsla', ind: g && S.compute ? S.compute(bars, 300, 'gold') : undefined }).list;
    for (const t of tr) { const risk = Math.abs(t.entry - (t.initSl ?? t.sl)); if (!(risk > 0)) continue; const x = (t.side === 'long' ? t.exit - t.entry : t.entry - t.exit) / risk - cost * t.entry / risk; n++; r += x; if (x > 0) w++; }
  }
  if (n) out[sid] = { n, r: +(r / n).toFixed(3), w: +(w / n).toFixed(2), src: syms.join('+') };
}
console.log(JSON.stringify({ updated: new Date().toISOString().slice(0, 10), note: 'Backtest before the live start (about 2 years; gold 2010–2026), fees included', s: out }, null, 1));
