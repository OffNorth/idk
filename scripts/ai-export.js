// Export des trades (stratégies suivies) + caractéristiques de l'IA validatrice pour scripts/ai-gbm.py
// Usage : node --max-old-space-size=12288 scripts/ai-export.js data/research/ai-trades.json
const fs = require('fs');
const path = require('path');
const cfg = require('../src/config');
const { buildTrades } = require('../src/ftmoTrades');
const { featurize, contextOf, NAMES, CTX_NAMES, rOf } = require('../src/aiFilter');
const CACHE = path.join(__dirname, '..', 'data', 'research');
(async () => {
  const ftmo = await buildTrades(cfg, CACHE);
  const both = await buildTrades(cfg, CACHE, { withLucid: true });
  const ctx = contextOf(Object.fromEntries(Object.entries(both.daily).map(([k, d]) => [k, d.c])), both.vix);
  featurize(both.all, ctx);
  const ft = new Set(ftmo.all.map((t) => t.sid));
  const rows = both.all.filter((t) => t.x).map((t) => [t.entryT, t.exitT, t.market, t.sid, t.intraday ? 1 : 0, ft.has(t.sid) ? 1 : 0, +rOf(t).toFixed(4), t.pnlPct > 0 ? 1 : 0, t.x.map((v) => +(+v).toFixed(5))]);
  fs.writeFileSync(process.argv[2], JSON.stringify({ names: [...NAMES, ...CTX_NAMES], q5: both.q5 ? both.q5[0].t : null, rows }));
  console.log(`${rows.length} trades, ${rows[0][8].length} caractéristiques`);
})().catch((e) => { console.error(e); process.exit(1); });
