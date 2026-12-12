#!/usr/bin/env node
/**
 * Recherche « objectif de gain par stratégie » (12/12/2026) : rejoue toutes les stratégies du Monte Carlo (mêmes entrées, même stop)
 * avec le gain pris à K × le risque, pour K = 0,5 / 0,75 / 1 / 1,5 / 2. Écrit data/research/mc-tp-<K>.json (date → trades, même
 * format compact que src/mcDays.json). Utilisé par `TPV=sid=K,… node scripts/year-mc.js`.
 */
const fs = require('fs');
const path = require('path');
const cfg = require('../src/config');
const { ftmoDay } = require('../src/ftmo');
const { buildTrades } = require('../src/ftmoTrades');
const CACHE = path.join(__dirname, '..', 'data', 'research');
const r = (v, k = 5) => (Number.isFinite(v) ? +v.toPrecision(k) : undefined);
const KS = (process.env.KS || '0.5,0.75,1,1.5,2').split(',').map(Number);

(async () => {
  for (const K of KS) {
    const wrap = (s) => ({ ...s, evaluate: (x, i) => { const o = s.evaluate(x, i); return o.entry && o.sl > 0 ? { ...o, tp: K * o.sl } : o; } });
    const { all } = await buildTrades(cfg, CACHE, { withLucid: true, wrap });
    const byDay = {};
    for (const t of all) {
      const d = ftmoDay(t.entryT), base = Date.parse(`${d}T00:00:00Z`) / 1000;
      (byDay[d] ||= []).push({ s: t.sid, i: t.intraday ? 1 : 0, o: t.entryT - base, d: Math.max(60, t.exitT - t.entryT),
        e: r(t.entry, 7), l: r(t.initSl ?? t.sl, 7), p: r(t.pnlPct, 5), w: r(t.worstPct, 5), c: r(t.contractUsd, 6), f: t.contractFee });
    }
    fs.writeFileSync(path.join(CACHE, `mc-tp-${K}.json`), JSON.stringify(byDay));
    console.log(`K ${K} : ${all.length} trades`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
