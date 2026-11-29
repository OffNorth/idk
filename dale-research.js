#!/usr/bin/env node
/**
 * Stratégies de Trader Dale (src/dale.js), npm run dale : chaque stratégie seule, par marché, avec frais, sur la 1re
 * moitié (réglage) et la 2e moitié (contrôle) de chaque historique. EUR/USD, GBP/USD, QQQ, SPY (Polygon, 2 ans, 5 min) ;
 * BTC, ETH (Binance, 2020–2026, 5 min, vrai volume).
 */
const path = require('path');
const { aggregate } = require('./src/history');
const { to30, dailyAtr, findLevels, execute } = require('./src/dale');
const { loadKlines } = require('./src/crypto4h');
const R = path.join(__dirname, 'data', 'research');
const MK = {
  EURUSD: { load: () => require(path.join(R, 'polygon-C:EURUSD-5m-2024-11-18.json')), cost: 0.008 },
  GBPUSD: { load: () => require(path.join(R, 'polygon-C:GBPUSD-5m-2024-11-18.json')), cost: 0.012 },
  QQQ: { load: () => aggregate(require(path.join(R, 'polygon-QQQ-1m-2024-11-18.json')), 300, 60), cost: 0.02 },
  SPY: { load: () => aggregate(require(path.join(R, 'polygon-SPY-1m-2024-11-18.json')), 300, 60), cost: 0.02 },
  BTC: { load: () => loadKlines('BTCUSDT', '5m'), cost: 0.08 },
  ETH: { load: () => loadKlines('ETHUSDT', '5m'), cost: 0.08 },
};
const SIDS = ['VP1', 'VP2', 'VP3', 'PA1', 'PA2', 'PA6'];
const st = (l) => ({ n: l.length, r: l.length ? l.reduce((a, t) => a + t.r, 0) / l.length : NaN, w: l.length ? (l.filter((t) => t.r > 0).length / l.length) * 100 : NaN });
const f = (s) => (s.n ? `${s.r >= 0 ? '+' : ''}${s.r.toFixed(2)} R (${s.n})` : '—');
const only = process.env.MK ? process.env.MK.split(',') : Object.keys(MK);
const all = {};
for (const m of only) {
  const b5 = MK[m].load().filter((b) => b.c > 0).sort((a, b) => a.t - b.t);
  const b30 = to30(b5); const D = dailyAtr(b30);
  const levels = findLevels(b30, D, new Set(SIDS));
  const mid = b5[Math.floor(b5.length / 2)].t;
  console.log(`\n=== ${m} : ${new Date(b5[0].t * 1000).toISOString().slice(0, 10)} → ${new Date(b5[b5.length - 1].t * 1000).toISOString().slice(0, 10)}, ${b30.length} bougies 30 min, ${levels.length} niveaux ===`);
  for (const [slF, rr] of [[0.15, 1], [0.15, 2], [0.1, 1], [0.2, 1]]) {
    const tr = execute(b5, levels, D, { slF, rr, cost: MK[m].cost });
    console.log(`  stop ${slF * 100} % ATR, objectif ${rr} R`);
    for (const sid of SIDS) {
      const l = tr.filter((t) => t.sid === sid);
      (all[`${sid}|${slF}|${rr}`] ??= { a: [], b: [] }).a.push(...l.filter((t) => t.entryT < mid)); all[`${sid}|${slF}|${rr}`].b.push(...l.filter((t) => t.entryT >= mid));
      console.log(`    ${sid}  ${f(st(l)).padEnd(20)} 1re moitié ${f(st(l.filter((t) => t.entryT < mid))).padEnd(20)} 2e moitié ${f(st(l.filter((t) => t.entryT >= mid)))}`);
    }
  }
}
console.log('\n=== Tous marchés ensemble ===');
for (const [k, v] of Object.entries(all)) { const [sid, slF, rr] = k.split('|'); console.log(`  ${sid} stop ${slF * 100} % / ${rr} R : 1re moitié ${f(st(v.a)).padEnd(20)} 2e moitié ${f(st(v.b))}`); }
