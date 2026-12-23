#!/usr/bin/env node
/**
 * Trades intraday d'un marché absent de src/mcDays.json (ex. l'argent, ajouté aux comptes après la construction du fichier),
 * au format des journées de la Monte Carlo, pour scripts/year-mc.js (EXTRA=fichier). Même calcul que markets-research.js :
 * Polygon 5 min depuis le 18/11/2024, séance de New York, stratégie calculée à l'horaire du Nasdaq, micro-contrat Lucid.
 *   POLYGON_API_KEY=… node scripts/mc-extra-intraday.js silver n_wvb05_t075 > data/research/mc-extra-silver.json
 */
const path = require('path');
const { backtest } = require('../src/gold');
const { ftmoDay } = require('../src/ftmo');
const { selectStrategies } = require('../src/strategies');
const { nySession } = require('../src/oanda');
const { polygonBars } = require('../src/polygon');

const MK = { silver: { poly: 'SLV', mult: 1075, fee: 3.5, fin: 4 }, oil: { poly: 'USO', mult: 80, fee: 2.5, fin: 4 }, dow: { poly: 'DIA', mult: 50, fee: 2.5, fin: 6 } };
const [market, ...sids] = process.argv.slice(2);
const M = MK[market];
if (!M || !sids.length) { console.error('usage : mc-extra-intraday.js <silver|oil|dow> <stratégie> [...]'); process.exit(1); }

(async () => {
  const bars = await polygonBars(path.join(__dirname, '..', 'data', 'research'), M.poly, 5, '2024-11-18', { maxAgeH: Infinity });
  const c5 = nySession(bars), out = {};
  let n = 0;
  for (const sid of sids) {
    const s = selectStrategies([sid])[0];
    if (!s) throw new Error(`stratégie inconnue : ${sid}`);
    const strat = { ...s, compute: (c, sec) => s.compute(c, sec, 'nas100') };
    for (const t of backtest(strat, c5, { size: 1000, feePct: 0.003, financingPct: M.fin, barSec: 300, market: 'nas100' }).list) {
      const d = ftmoDay(t.entryT), base = Date.parse(`${d}T00:00:00Z`) / 1000;
      (out[d] ||= []).push({ s: `${market}:${sid}`, i: 1, o: t.entryT - base, d: Math.max(60, t.exitT - t.entryT), e: t.entry, l: t.initSl ?? t.sl, p: t.pnlPct, w: t.worstPct ?? Math.min(0, t.pnlPct), c: t.entry * M.mult, f: M.fee });
      n++;
    }
  }
  console.error(`${M.poly} : ${bars.length} barres 5 min, ${n} trades sur ${Object.keys(out).length} jours`);
  process.stdout.write(JSON.stringify(out));
})().catch((e) => { console.error(e.message); process.exit(1); });
