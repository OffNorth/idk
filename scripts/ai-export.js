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
  // SEQ=fichier : 60 dernières journées du marché avant l'entrée (rendement et amplitude, orientés dans le sens du trade) pour les réseaux de séquence
  if (process.env.SEQ) {
    const L = 60;
    const seq = both.all.filter((t) => t.x).map((t) => {
      const c = both.daily[t.market]?.c || [];
      let lo = 0, hi = c.length - 1, i = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t + 86400 <= t.entryT) { i = m; lo = m + 1; } else hi = m - 1; }
      const sg = t.side === 'short' ? -1 : 1, out = [];
      for (let k = i - L + 1; k <= i; k++) out.push(k >= 1 ? [+(sg * (c[k].c / c[k - 1].c - 1) * 100).toFixed(3), +(((c[k].h - c[k].l) / c[k].c) * 100).toFixed(3)] : [0, 0]);
      return out;
    });
    fs.writeFileSync(process.env.SEQ, JSON.stringify(seq));
  }
  fs.writeFileSync(process.argv[2], JSON.stringify({ names: [...NAMES, ...CTX_NAMES], q5: both.q5 ? both.q5[0].t : null, rows }));
  console.log(`${rows.length} trades, ${rows[0][8].length} caractéristiques`);
})().catch((e) => { console.error(e); process.exit(1); });
