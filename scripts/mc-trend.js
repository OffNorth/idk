#!/usr/bin/env node
/**
 * Tendance journalière que le bot aurait vue chaque jour (dailyTrend de src/gold.js, bougies Yahoo des 2 années d'avant) sur les
 * journées de src/mcDays.json → src/mcTrend.json, lu par scripts/year-mc.js : le bot n'ouvre un trade intraday sur un compte CFD
 * (FTMO, The5ers) que dans le sens de cette tendance (FTMO_TREND_FILTER). Usage : node scripts/mc-trend.js
 */
const fs = require('fs');
const path = require('path');
const { fetchYahoo } = require('../src/yahoo');
const { dailyTrend } = require('../src/gold');
const MC = require('../src/mcDays.json');

(async () => {
  const out = { from: MC.from, to: MC.to, markets: {} };
  for (const [m, sym] of [['nas100', '^NDX'], ['gold', 'GC=F'], ['silver', 'SI=F'], ['spx', '^GSPC'], ['dow', '^DJI']]) {
    const daily = await fetchYahoo(sym, '1d', { range: '5y' }), r = {};
    for (let t = Date.parse(`${MC.from}T15:00:00Z`) / 1000; t <= Date.parse(`${MC.to}T15:00:00Z`) / 1000; t += 86400) {
      if ([0, 6].includes(new Date(t * 1000).getUTCDay())) continue;
      const x = dailyTrend(daily.filter((k) => k.t >= t - 731 * 86400), t);
      if (x) r[new Date(t * 1000).toISOString().slice(0, 10)] = x.dir;
    }
    out.markets[m] = r;
    console.log(m, Object.keys(r).length, 'jours');
  }
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'mcTrend.json'), JSON.stringify(out));
})().catch((e) => { console.error(e); process.exit(1); });
