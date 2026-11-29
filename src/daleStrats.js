/**
 * Nasdaq 24 h (futures NQ, Yahoo NQ=F, bougies 5 min avec le volume) : zone d'accumulation de volume de Trader Dale
 * (« VP1 », livre « Volume Profile – The Insider's Guide to Trading »), HORS séance de New York seulement.
 * Demande de l'utilisateur (29/11/2026), vérifiée par npm run dale et npm run lucid-ideas3 (idée 23) :
 *   QQQ 2024–2026 hors séance, stop 15 % de l'ATR journalier, objectif 2 R : +0,66 R (79 trades, 4 trimestres positifs,
 *   presque tout avant 9 h 30) ; pendant la séance de New York, la même règle ne gagne rien.
 *   Compte FTMO à 0,3 % : réussite < 1 an 42/47/69 % → 43/47/73 % (2009–19 | 2020–26 | nov. 24–26), rien ne baisse.
 *   Comptes Lucid : réussite plus basse (67 → 55 % en intraday) → pas sur Lucid.
 * Règle : 6 bougies 30 min calmes (range ≤ 0,5 ATR journalier), puis une clôture au-delà du range d'au moins sa hauteur →
 * ordre limite au POC (prix au plus gros volume) des bougies 5 min de la zone, dans le sens de la sortie, valable 5 jours,
 * au premier retour du prix. Stop 15 % de l'ATR journalier (14 j), objectif 2 × le stop, 1 jour au plus.
 * Réserve : 2 ans de données seulement, volume hors séance de QQQ faible (les futures NQ en ont bien plus : le profil
 * peut différer), règle choisie après plusieurs variantes.
 */
const { to30, dailyAtr, findLevels } = require('./dale');
const { nySession } = require('./oanda');

const SL_F = 0.15;
const RR = 2;
const DAY = 86400;
const inNy = (t) => nySession([{ t }]).length === 1;

/** Pour chaque bougie 5 min : niveau touché pour la 1re fois à cette bougie (ordre limite rempli), sinon null. */
function compute(candles) {
  const n = candles.length;
  const entry = new Array(n).fill(null);
  if (n < 500) return { entry };
  const b30 = to30(candles); // la dernière bougie 30 min (en cours) n'arme rien : findLevels s'arrête avant
  const D = dailyAtr(b30);
  const levels = findLevels(b30, D, new Set(['VP1']));
  let k0 = 0;
  for (const L of levels) {
    const A = D.atrOf(L.t); if (!(A > 0)) continue;
    while (k0 < n && candles[k0].t < L.t) k0++;
    if (k0 >= n) break;
    // le prix doit revenir vers le niveau (achat : départ au-dessus du niveau), comme dans le test
    if (L.dir > 0 ? candles[k0].o <= L.level : candles[k0].o >= L.level) continue;
    for (let k = k0; k < n && candles[k].t < L.exp; k++) {
      if (L.dir > 0 ? candles[k].l <= L.level : candles[k].h >= L.level) {
        // niveau consommé au 1er contact ; pendant la séance de New York : pas d'entrée
        if (!entry[k] && !inNy(candles[k].t)) entry[k] = { dir: L.dir, level: L.level, risk: SL_F * A, t: candles[k].t };
        break;
      }
    }
  }
  return { entry };
}

const DALE = [{
  id: 'x_vp1x',
  name: 'Nasdaq: volume accumulation outside NY session',
  desc: 'Trader Dale volume accumulation (VP1) on Nasdaq futures, outside the New York session only (mostly before 9:30 ET). Six calm 30-minute candles (range at most half the daily ATR), then a close beyond the range by at least its height: limit order at the zone\'s point of control (price with the most volume), in the breakout direction, valid 5 days. Stop 15% of the daily ATR, target 2× the stop, 1 day at most. FTMO account only, 0.3% risk.',
  tf: '5m',
  markets: ['nasx'],
  warmup: 500,
  maxHoldSec: DAY,
  compute: (candles) => compute(candles),
  evaluate(ind, i) {
    const e = ind.entry[i];
    if (!e) return { entry: null, exitLong: false, exitShort: false, sl: 0, tp: null };
    // entrée au niveau (ordre limite) ; stops vérifiés dès la bougie d'entrée
    return { entry: e.dir > 0 ? 'long' : 'short', price: e.level, fromT: e.t, exitLong: false, exitShort: false, sl: e.risk, tp: RR * e.risk };
  },
}];

module.exports = { DALE, compute };
