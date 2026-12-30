/**
 * Compte « Blitz 200K » (30/12/2026, carte blanche de l'utilisateur : « rapporter le + possible le plus rapidement possible »).
 * 3 méthodes de cassure × 2 indices US (Nasdaq 100, S&P 500), bougies 5 min de la séance de New York, tout fermé à 15 h 55 :
 *  - zone de bruit (Zarattini, Aziz & Barbon 2024) élargie × 1,25 / × 1,5, 1re sortie du jour, stop à la distance du prix moyen du jour ;
 *  - range d'ouverture (60 min Nasdaq, 15 min S&P) cassé par le haut après une ouverture au-dessus de la veille, stop à un demi-range ;
 *  - ouverture ± 0,3 × l'amplitude de la veille (Williams), stop à la moitié de cette distance.
 * Filtre commun « score » : contexte connu dès l'ouverture (écart d'ouverture, veille), fait pour éviter les jours où la cassure s'essouffle.
 * Pas d'entrée 2 h ou moins avant la clôture (14 h, ou 11 h les jours courts) : FTMO l'interdit (« gap trading », v6.108).
 *
 * Mesuré sur 16 ans (HistData, 2011 → nov. 2026, frais 0,016 à 0,02 % par trade), stratégies choisies à l'aveugle année après année
 * (2016 → 2026) : +0,16 R par trade (+0,14 R en entrant 1 min après le signal) ; négatif en 2019, 2025 et 2026 ; rien sur 4 indices
 * européens. Détails : docs/blitz-2026-12-30.txt.
 *
 * En direct, les indicateurs sont calculés une seule fois par marché, par la 1re stratégie de la liste : tout ce qui est propre à ces
 * stratégies est donc calculé à la demande à partir des bougies (ctx), jamais dans `compute`.
 */
const { computeScalp2 } = require('./scalp2');
const { nyseHolidays } = require('./nas2');

const OPEN = 9 * 60 + 30;
const CLOSE = 16 * 60;
const LOOK = 14; // séances passées pour l'amplitude moyenne et le mouvement moyen par minute
const MIN_BARS = 40; // séance trop courte (férié, coupure) : ne compte pas comme « veille »
/** Séances courtes de la Bourse de New York (clôture 13 h → sortie à 12 h 55) : lendemain de Thanksgiving, 3 juillet et 24 décembre du lundi au jeudi. */
const halfDay = (day) => {
  const D = new Date(day * 864e5), mo = D.getUTCMonth(), n = D.getUTCDate(), wd = D.getUTCDay();
  return (mo === 10 && wd === 5 && n >= 23 && n <= 29) || (wd >= 1 && wd <= 4 && ((mo === 6 && n === 3) || (mo === 11 && n === 24)));
};
const closeOf = (day) => (halfDay(day) ? 13 * 60 : CLOSE);
/** FTMO interdit d'ouvrir un trade « two hours or less before a relevant financial market is closed for at least two hours » (forbidden-trading-practices). */
const LAST_ENTRY = 120;
/** Bourse de New York fermée : les CFD (MT5) cotent quand même le matin, l'indice (Yahoo) non → jour ignoré dans les deux cas. */
const holiday = (day) => nyseHolidays(new Date(day * 864e5).getUTCFullYear()).has(day * 864e5);

/** Séances de New York (minutes locales x.min, jours x.day) avec ce qui est connu à l'ouverture ; par bougie : mouvement moyen, prix moyen du jour. */
function ctx(x) {
  if (x.blitz) return x.blitz;
  const C = x.candles, n = C.length, bar = Math.round((x.barSec || 300) / 60);
  const days = [], done = [], hist = new Map(), sig = new Array(n).fill(null), avg = new Array(n).fill(null), dayOf = new Array(n).fill(null);
  let cur = null, sum = 0, seen = null, off = false;
  const finish = (d) => {
    if (d.idx.length < MIN_BARS) return;
    done.push(d);
    for (const i of d.idx) { const h = hist.get(x.min[i]) || []; h.push(Math.abs(C[i].c / d.O - 1)); if (h.length > LOOK) h.shift(); hist.set(x.min[i], h); }
  };
  for (let i = 0; i < n; i++) {
    if (x.wd[i] < 1 || x.wd[i] > 5 || x.min[i] < OPEN || x.min[i] >= CLOSE) continue;
    if (seen !== x.day[i]) { seen = x.day[i]; off = holiday(seen); }
    if (off) continue;
    if (!cur || cur.k !== x.day[i]) {
      if (cur) finish(cur);
      const p = done[done.length - 1], q = done[done.length - 2], last = done.slice(-LOOK);
      cur = { k: x.day[i], O: C[i].o, H: -Infinity, L: Infinity, C: null, idx: [], close: closeOf(x.day[i]), ready: !!q && last.length === LOOK };
      if (cur.ready) {
        const range = p.H - p.L || 1;
        Object.assign(cur, { pc: p.C, prange: p.H - p.L, atr: last.reduce((a, d) => a + (d.H - d.L) / d.O, 0) / LOOK, r1: p.C / q.C - 1, pibs: (p.C - p.L) / range, body: Math.abs(p.C - p.O) / range });
      }
      days.push(cur); sum = 0;
    }
    const c = C[i];
    cur.H = Math.max(cur.H, c.h); cur.L = Math.min(cur.L, c.l); cur.C = c.c; cur.idx.push(i);
    sum += (c.h + c.l + c.c) / 3;
    avg[i] = sum / cur.idx.length;
    const h = hist.get(x.min[i]);
    sig[i] = h && h.length >= LOOK ? h.reduce((a, b) => a + b, 0) / LOOK : null;
    dayOf[i] = cur;
  }
  return (x.blitz = { days, dayOf, sig, avg, bar, signals: {} });
}

/** Score du contexte (−4 à +4), connu à l'ouverture. side = 1 (achat) ou −1 (vente). */
function score(d, side) {
  const gap = ((d.O / d.pc - 1) / d.atr) * side, r1 = (d.r1 / d.atr) * side, ib = side > 0 ? d.pibs : 1 - d.pibs;
  return (gap >= 0.1 ? 1 : gap < -0.1 ? -1 : 0) // ouverture déjà dans le sens du trade
    + (r1 > 0.8 ? -1 : 0) // la veille a déjà fait un grand mouvement dans ce sens
    + (ib < 0.4 ? 1 : ib > 0.8 ? -1 : 0) // la veille a clôturé loin de ce sens
    + (d.body < 0.5 ? 1 : d.body > 0.75 ? -1 : 0) // veille hésitante plutôt que journée de tendance
    + (side > 0 ? 1 : 0); // les indices montent plus souvent
}

/** Signaux d'une stratégie sur toutes les bougies (au plus un par jour), sans regarder l'avenir. find(d, X, x) → { i, side, stop % } ou null. */
function signalsOf(x, id, find) {
  const X = ctx(x);
  if (!X.signals[id]) {
    const m = new Map();
    for (const d of X.days) { if (!d.ready) continue; const s = find(d, X, x); if (s) m.set(s.i, s); }
    X.signals[id] = m;
  }
  return X.signals[id];
}

function strategy({ id, market, name, desc, find }) {
  return {
    id, name, desc, tf: '5m', onlyTf: ['5m'], markets: [market], scalp: true, blitz: true, warmup: 300,
    maxHoldSec: 7 * 3600, // jamais gardé d'un jour à l'autre, même si la fin de séance a été manquée
    compute: (c, s, m) => computeScalp2(c, s, m),
    evaluate(x, i) {
      const X = ctx(x), d = X.dayOf[i], end = x.min[i] + X.bar;
      const fl = !d || end >= d.close - 5;
      const out = { entry: null, exitLong: fl, exitShort: fl, sl: 0, tp: null };
      if (fl) return out;
      const s = end < d.close - LAST_ENTRY ? signalsOf(x, id, find).get(i) : null;
      return s ? { ...out, entry: s.side > 0 ? 'long' : 'short', sl: (x.closes[i] * s.stop) / 100 } : out;
    },
  };
}

/** Zone de bruit × mult : contrôle toutes les 30 min dès 10 h, 1re sortie du jour seulement (après 13 h 30 : trop tard, LAST_ENTRY). */
const noiseX = ({ mult, min = 0 }) => (d, X, x) => {
  for (const i of d.idx) {
    const end = x.min[i] + X.bar, s = X.sig[i];
    if ((end - OPEN) % 30 !== 0 || end >= 15 * 60 + 30 || !s) continue;
    const c = x.closes[i], up = Math.max(d.O, d.pc) * (1 + mult * s), dn = Math.min(d.O, d.pc) * (1 - mult * s);
    const side = c > up ? 1 : c < dn ? -1 : 0;
    if (!side) continue;
    return score(d, side) >= min ? { i, side, stop: Math.max((Math.abs(c - X.avg[i]) / c) * 100, 0.2) } : null;
  }
  return null;
};
/** Range des `len` premières minutes cassé par le haut avant `until`, seulement si la séance a ouvert au-dessus de la veille. */
const orbUp = ({ len, until, min = 0 }) => (d, X, x) => {
  if (!(d.O > d.pc) || score(d, 1) < min) return null;
  let hi = -Infinity, lo = Infinity, full = false;
  for (const i of d.idx) {
    const end = x.min[i] + X.bar, c = x.closes[i];
    if (end <= OPEN + len) { hi = Math.max(hi, x.candles[i].h); lo = Math.min(lo, x.candles[i].l); full = end === OPEN + len; continue; }
    if (!full || end > until) return null;
    if (c > hi) return { i, side: 1, stop: (Math.max((c - lo) / 2, c * 0.0015) / c) * 100 };
  }
  return null;
};
/** Ouverture ± k × amplitude de la veille (1re clôture au-delà, prise si elle vient avant 14 h) ; longOnly : une cassure à la baisse termine la journée. */
const rangeBreak = ({ k, min = 0, longOnly = false }) => (d, X, x) => {
  const w = d.prange * k;
  for (const i of d.idx) {
    if (x.min[i] + X.bar > 15 * 60 + 30) return null;
    const c = x.closes[i], side = c > d.O + w ? 1 : c < d.O - w ? -1 : 0;
    if (!side) continue;
    if ((longOnly && side < 0) || score(d, side) < min) return null;
    return { i, side, stop: (Math.max(w / 2, c * 0.0015) / c) * 100 };
  }
  return null;
};

const FILTER = 'Filtre « score » : écart d’ouverture et séance de la veille.';
const BLITZ = [
  strategy({ id: 'z_noise', market: 'nas100', find: noiseX({ mult: 1.25 }), name: 'Blitz Nasdaq : sortie de la zone de bruit × 1,25',
    desc: `Toutes les 30 min de 10 h à 13 h 30 (New York), 1re sortie de la zone de bruit élargie × 1,25, dans les deux sens ; stop à la distance du prix moyen du jour (0,2 % au moins), sortie à 15 h 55. ${FILTER}` }),
  strategy({ id: 'z_orb60', market: 'nas100', find: orbUp({ len: 60, until: 15 * 60, min: 2 }), name: 'Blitz Nasdaq : cassure de la 1re heure',
    desc: `Séance ouverte au-dessus de la veille : achat à la 1re clôture au-dessus du plus haut des 60 premières minutes, avant 14 h ; stop à un demi-range, sortie à 15 h 55. ${FILTER}` }),
  strategy({ id: 'z_vb', market: 'nas100', find: rangeBreak({ k: 0.3, min: 2 }), name: 'Blitz Nasdaq : ouverture ± 0,3 × la veille',
    desc: `1re clôture à plus de 0,3 × l’amplitude de la veille depuis l’ouverture, avant 14 h, dans les deux sens ; stop à la moitié de cette distance (0,15 % au moins), sortie à 15 h 55. ${FILTER}` }),
  strategy({ id: 'z_noise15', market: 'spx', find: noiseX({ mult: 1.5 }), name: 'Blitz S&P 500 : sortie de la zone de bruit × 1,5',
    desc: `Toutes les 30 min de 10 h à 13 h 30 (New York), 1re sortie de la zone de bruit élargie × 1,5, dans les deux sens ; stop à la distance du prix moyen du jour (0,2 % au moins), sortie à 15 h 55. ${FILTER}` }),
  strategy({ id: 'z_orb15', market: 'spx', find: orbUp({ len: 15, until: 12 * 60 }), name: 'Blitz S&P 500 : cassure des 15 premières minutes',
    desc: `Séance ouverte au-dessus de la veille : achat à la 1re clôture au-dessus du plus haut des 15 premières minutes, avant midi ; stop à un demi-range (0,15 % au moins), sortie à 15 h 55. ${FILTER}` }),
  strategy({ id: 'z_vbl', market: 'spx', find: rangeBreak({ k: 0.3, min: 2, longOnly: true }), name: 'Blitz S&P 500 : ouverture + 0,3 × la veille (achat)',
    desc: `Achat à la 1re clôture à plus de 0,3 × l’amplitude de la veille au-dessus de l’ouverture, avant 14 h ; stop à la moitié de cette distance (0,15 % au moins), sortie à 15 h 55. ${FILTER}` }),
];

module.exports = { BLITZ, ctx, score, halfDay, holiday };
