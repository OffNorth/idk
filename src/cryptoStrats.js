/**
 * Crypto (BTC, ETH, contrats perpétuels Binance) : cassure 4 h confirmée par le volume et le VRAI delta (achats agressifs
 * − ventes agressives, champ « taker buy volume » des bougies Binance). Proposition de l'utilisateur (28/11/2026),
 * vérifiée par npm run crypto4h et npm run lucid-ideas3 (idée 19) :
 *   seule, frais et funding compris : BTC +0,36 R (397 trades 2020–2026), ETH +0,29 R ; achats +0,59 / +0,44 R,
 *   ventes ≈ +0,1 R (biais haussier du crypto) ;
 *   compte FTMO, ACHATS SEULS à 0,25 % : réussite < 1 an 51 / 53 / 84 % → 50 / 66 / 84 % (2009–19 | 2020–26 | nov. 24–26).
 * Règles exactes de l'ami (orderflow-lab, fusionné le 28/11/2026, npm run lucid-ideas3 idée 20) : bougie 4 h VERTE qui
 * clôture au-dessus du plus haut des 20 bougies précédentes, volume et delta / volume > moyenne + 0,5 écart-type des 100
 * bougies précédentes ; entrée juste après la clôture (= ouverture suivante). Stop 1,5 ATR(14), puis stop suiveur à 3 ATR
 * du meilleur cours de clôture ; 10 jours au plus. Nos coûts + funding : achats BTC +0,73 R, ETH +0,67 R (contre +0,59 /
 * +0,44 R avec la 1re version) ; compte FTMO 54/70/82 % → 54/71/84 %.
 */
const N = 20;
const K = 0.5;
const W = 100; // moyennes et écarts-types sur les 100 bougies précédentes (règles de l'ami, orderflow-lab)

function compute(candles) {
  const n = candles.length;
  const closes = candles.map((c) => c.c);
  const atr = []; let a = 0;
  candles.forEach((b, i) => { const tr = i ? Math.max(b.h - b.l, Math.abs(b.h - candles[i - 1].c), Math.abs(b.l - candles[i - 1].c)) : b.h - b.l; a = i < 14 ? (a * i + tr) / (i + 1) : (a * 13 + tr) / 14; atr.push(a); });
  const vol = candles.map((c) => c.v);
  // delta rapporté au volume ; sans « taker buy » (Yahoo) : pas de delta → pas d'entrée
  const dr = candles.map((c) => (Number.isFinite(c.bv) && c.v > 0 ? (2 * c.bv - c.v) / c.v : NaN));
  const z = (arr) => {
    const out = new Array(n).fill(NaN);
    for (let i = W; i < n; i++) {
      let s1 = 0, s2 = 0;
      for (let k = i - W; k < i; k++) { s1 += arr[k]; s2 += arr[k] * arr[k]; }
      const m = s1 / W, sd = Math.sqrt(Math.max(1e-18, s2 / W - m * m));
      out[i] = (arr[i] - m) / sd;
    }
    return out;
  };
  const hi = candles.map((_, i) => (i < N ? NaN : Math.max(...candles.slice(i - N, i).map((c) => c.h))));
  const green = candles.map((c) => c.c > c.o);
  return { closes, atr, hi, green, zVol: z(vol), zDelta: z(dr) };
}

const CRYPTO = [{
  id: 'x_brk4h',
  name: 'Crypto: 4h breakout with volume and delta',
  desc: 'Green 4-hour candle closing above the high of the previous 20, with volume and delta / volume (aggressive buys minus aggressive sells, from Binance) above their 100-candle average by 0.5 standard deviation. Buys only (the edge on sells is close to zero). Entry at the next open, stop 1.5 ATR, then trailing stop 3 ATR from the best close; 10 days at most. FTMO account only, 0.25% risk.',
  tf: '4h',
  markets: ['btc', 'eth'], // réservée au crypto (bougies Binance avec delta)
  warmup: W + 20,
  maxHoldSec: 10 * 86400,
  compute: (candles) => compute(candles),
  evaluate(ind, i) {
    const c = ind.closes[i];
    const go = c > ind.hi[i] && ind.green[i] && ind.zVol[i] > K && ind.zDelta[i] > K;
    return { entry: go ? 'long' : null, exitLong: false, exitShort: true, sl: 1.5 * ind.atr[i], tp: null };
  },
  trail(pos, ind, i) {
    return pos.side === 'long' ? pos.best - 3 * ind.atr[i] : pos.best + 3 * ind.atr[i];
  },
}];

module.exports = { CRYPTO, compute };
