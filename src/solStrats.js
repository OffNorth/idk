/**
 * Solana (contrat perpétuel Binance SOLUSDT, bougies 5 min) : compte paper à part de 100 €, demande de l'utilisateur
 * (30/11/2026, idée « stop serré, objectif lointain »). Testé par npm run rr (sept. 2020 → oct. 2026, frais « taker »
 * 0,05 % par côté + glissement 0,02 % sur les stops) :
 *   cassure du range des 30 premières minutes de New York (9 h 30 → 10 h), 1re cassure entre 10 h et 13 h 30, entrée au
 *   niveau cassé (ordre stop), dans le sens de la cassure ; sortie au stop, à l'objectif ou à minuit UTC.
 *   x_solorb15 : stop 1 % / objectif 5 % → +0,02 R par trade (2 187 trades, 10 % gagnants), positif sur les 3 périodes
 *                (+0,01 / +0,02 / +0,02) : à peine au-dessus de zéro ;
 *   x_solorb021 : stop 0,2 % / objectif 1 % (la version de l'utilisateur) → −0,14 R par trade (+0,06 / −0,14 / −0,21).
 * Risque 1 % du compte par trade : position = 1 × le compte (stop 1 %) ou 5 × le compte (stop 0,2 %). Aucun compte FTMO /
 * Lucid ne suit ces stratégies.
 */
const { nyParts } = require('./nytime');

function compute(candles) {
  const n = candles.length;
  const entry = new Array(n).fill(null), dayEnd = new Array(n).fill(false);
  let day = null, hi = -Infinity, lo = Infinity, done = false;
  for (let i = 0; i < n; i++) {
    const b = candles[i]; const p = nyParts(b.t); const m = p.min;
    if (p.day !== day) { day = p.day; hi = -Infinity; lo = Infinity; done = false; }
    dayEnd[i] = (b.t + 300) % 86400 === 0; // dernière bougie 5 min avant minuit UTC
    if (m >= 570 && m < 600) { hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); continue; }
    if (done || m < 600 || m > 810 || !(hi > lo)) continue;
    if (b.h > hi) { entry[i] = { dir: 1, level: Math.max(hi, b.o), t: b.t }; done = true; } else if (b.l < lo) { entry[i] = { dir: -1, level: Math.min(lo, b.o), t: b.t }; done = true; }
  }
  return { entry, dayEnd };
}

const make = (id, slPct, tpPct, positionPct, name) => ({
  id, name, tf: '5m', markets: ['sol'], warmup: 300, positionPct,
  desc: `Solana opening-range breakout: range of the first 30 minutes of New York (9:30–10:00 ET), first break between 10:00 and 13:30, entry at the broken level, stop ${slPct}%, target ${tpPct}%, out at midnight UTC. 1% of the account at risk per trade (position ${positionPct / 100}× the account). Separate €100 paper account, no FTMO / Lucid account follows it.`,
  compute: (candles) => compute(candles),
  evaluate(ind, i) {
    const e = ind.entry[i];
    const out = { entry: null, exitLong: ind.dayEnd[i], exitShort: ind.dayEnd[i], sl: 0, tp: null };
    if (!e || ind.dayEnd[i]) return out;
    const risk = (e.level * slPct) / 100;
    return { ...out, entry: e.dir > 0 ? 'long' : 'short', price: e.level, fromT: e.t, sl: risk, tp: (e.level * tpPct) / 100 };
  },
});

const SOL = [
  make('x_solorb15', 1, 5, 100, 'Solana: NY opening-range breakout, stop 1% / target 5%'),
  make('x_solorb021', 0.2, 1, 500, 'Solana: NY opening-range breakout, stop 0.2% / target 1% (tight)'),
];

module.exports = { SOL, compute };
