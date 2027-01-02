/**
 * IA validatrice « marché » (02/01/2027) : elle regarde ce que fait le marché au moment du signal (la veille, la tendance, la journée en cours),
 * au lieu des derniers résultats de la stratégie (src/aiGbm.js), et prévoit le gain attendu en R, pas la chance de gagner.
 * Un modèle pour les indices US et l'argent, un pour l'or : moyenne de petits arbres de décision et d'une droite, appris sur 16 ans de signaux
 * (blitz-lab/ia, docs/ia-marche-2027-01-02.txt). Les mesures sont calculées ICI pour l'entraînement comme en direct : mêmes chiffres des deux côtés.
 *
 * Note d'un signal (rang) : part des prévisions des deux dernières années plus faibles que la sienne, de 0 (le pire) à 1 (le meilleur) ;
 * sur l'or, comparée aux signaux de la même stratégie. Refusé si la note est sous `min` (30 % les plus faibles).
 */
const fs = require('fs');
const path = require('path');
const { offsetSec } = require('./nytime');

const FILE = path.join(__dirname, 'aiMarket.json');
/** Séance en minutes de New York : indices, argent 9 h 30 → 16 h ; or 18 h la veille → 17 h. */
const SESSION = { gold: [-360, 1020] }, RTH = [570, 960];
const GROUP = { nas100: 'us', spx: 'us', dow: 'us', silver: 'us', gold: 'gold' };
const NAMES = ['gap', 'posPrev', 'retPrev', 'ibsPrev', 'bodyPrev', 'narrow', 'mom5', 'mom20', 'mom60', 'mom200', 'stop', 'minute', 'fromOpen', 'first30', 'range', 'rangeRel', 'fromMean', 'bar', 'side'];
const groupOf = (market) => GROUP[market] || null;

/** Séances d'une suite de bougies 5 min : { d, o, h, l, c, bars: [{ t, slot, o, c, hh, ll, mean, rg }] } (hh, ll, mean : depuis l'ouverture). */
function sessionsOf(bars, market) {
  const [lo, hi] = SESSION[market] || RTH, out = [];
  let cur = null, sum = 0;
  for (const b of bars) {
    const loc = b.t + offsetSec(b.t);
    let d = Math.floor(loc / 86400), m = Math.floor((loc % 86400) / 60);
    if (lo < 0 && m >= 1440 + lo) { d++; m -= 1440; }
    const wd = (d + 4) % 7; // 0 = dimanche
    if (m < lo || m >= hi || wd < 1 || wd > 5) continue;
    if (!cur || cur.d !== d) { cur = { d, o: b.o, h: b.h, l: b.l, c: b.c, bars: [] }; sum = 0; out.push(cur); }
    cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; sum += b.c;
    cur.bars.push({ t: b.t, slot: Math.floor((m - lo) / 5), o: b.o, c: b.c, hh: cur.h, ll: cur.l, mean: sum / (cur.bars.length + 1), rg: (cur.h - cur.l) / b.c });
  }
  return out;
}

const avg = (l) => l.reduce((a, b) => a + b, 0) / l.length;
/** Dernière valeur d'amplitude connue à cette heure-là dans une séance passée. */
const rangeAt = (s, slot) => { let v = null; for (const b of s.bars) { if (b.slot > slot) break; v = b.rg; } return v; };
/** Dernière bougie journalière terminée à l'instant t (début + 24 h). */
const lastDaily = (daily, t) => { let lo = 0, hi = daily.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (daily[m].t + 86400 <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; };

/**
 * État du marché à la clôture de la bougie k de la séance g (en direct : la dernière de la dernière séance), ou null s'il manque 10 séances.
 * daily : clôtures journalières (tendance 60 et 200 jours). Tout ce qui suit est en prix ou en part d'amplitude, sans le sens du trade.
 */
function viewAt(S, g, k, daily = []) {
  const s = S[g], p = S[g - 1], bar = s?.bars[k];
  if (!bar || g < 11) return null;
  const tr = [];
  for (let i = Math.max(1, g - 14); i < g; i++) { const pc = S[i - 1].c; tr.push((Math.max(S[i].h, pc) - Math.min(S[i].l, pc)) / S[i].c); }
  const atr = avg(tr) * p.c; // amplitude moyenne d'une journée (14 séances)
  if (!(atr > 0) || !(p.h > p.l)) return null;
  const hist = S.slice(Math.max(0, g - 14), g).map((x) => rangeAt(x, bar.slot)).filter((v) => v !== null);
  const back = (n) => (g - 1 - n >= 0 ? (p.c - S[g - 1 - n].c) / (atr * Math.sqrt(n)) : null);
  const i = lastDaily(daily, bar.t + 300), rel = atr / p.c;
  const far = (n) => (i >= n ? (1 - daily[i - n].c / daily[i].c) / (rel * Math.sqrt(n)) : null);
  const width = (x) => x.h - x.l;
  return {
    t: bar.t, slot: bar.slot, atr, open: s.o, price: bar.c, mean: bar.mean, bar: bar.c - bar.o, day: bar.hh - bar.ll, rangeRel: hist.length >= 8 ? bar.rg / Math.max(1e-9, avg(hist)) : null,
    first30: k >= 5 ? s.bars[5].c - s.o : null, prev: { o: p.o, h: p.h, l: p.l, c: p.c }, prev2: S[g - 2].c,
    narrow: g >= 7 ? (width(p) <= Math.min(...S.slice(g - 7, g - 1).map(width)) ? 1 : 0) : null, mom: [back(5), back(20), far(60), far(200)],
  };
}
/** État actuel du marché à partir des bougies 5 min terminées (≈ 60 jours) et journalières. */
function viewOf(bars, daily, market) {
  if (!groupOf(market) || !bars?.length) return null;
  const S = sessionsOf(bars, market), g = S.length - 1;
  return g < 0 ? null : viewAt(S, g, S[g].bars.length - 1, daily || []);
}

/** En direct : état à garder dans le fichier du marché, recalculé à chaque nouvelle bougie 5 min finie (avant asOf). prev : état du passage d'avant. */
function refreshView(prev, m5, daily, market, asOf) {
  if (!groupOf(market) || !m5?.length) return null;
  let n = m5.length; while (n && m5[n - 1].t + 300 > asOf) n--;
  if (prev && n && prev.t === m5[n - 1].t) return prev;
  try { return viewOf(m5.slice(0, n), daily, market); } catch (err) { console.warn(`[${market}] état du marché pour l'IA impossible : ${err.message}`); return null; }
}

/** Les 19 mesures d'un signal { entry, sl, side } : dans le sens du trade, en part de l'amplitude moyenne d'une journée. null = inconnu. */
function features(v, sig) {
  const sg = sig.side === 'long' ? 1 : -1, A = v.atr, p = v.prev, w = p.h - p.l, e = sig.entry, or = (x, f) => (x === null || x === undefined ? null : f(x));
  const pos = (e - p.l) / w, ibs = (p.c - p.l) / w, flip = (x) => (sg > 0 ? x : 1 - x);
  return [(sg * (v.open - p.c)) / A, flip(pos), (sg * (p.c - v.prev2)) / A, flip(ibs), (sg * (p.c - p.o)) / A, v.narrow, ...v.mom.map((m) => or(m, (x) => sg * x)),
    Math.abs(e - sig.sl) / A, (v.slot + 1) * 5, (sg * (e - v.open)) / A, or(v.first30, (x) => (sg * x) / A), v.day / A, v.rangeRel, (sg * (e - v.mean)) / A, (sg * v.bar) / A, sg];
}

let cached;
/** Modèle (src/aiMarket.json) ou null s'il manque. */
function load() {
  if (cached === undefined) { try { cached = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { cached = null; } }
  return cached;
}
/** Valeur d'un arbre : nœuds [colonne, seuil, gauche, droite, sens si inconnu] ou [valeur]. */
function treeValue(nodes, x) {
  let n = nodes[0];
  while (n.length > 1) { const v = x[n[0]]; n = nodes[(v === null || v === undefined ? n[4] : v <= n[1]) ? n[2] : n[3]]; }
  return n[0];
}
/** Place d'une valeur parmi des valeurs rangées, de 0 à 1, interpolée (comme QuantileTransformer de scikit-learn, qui fait la moyenne des deux sens pour les égalités). */
function place(q, v) {
  const n = q.length - 1;
  if (v <= q[0]) return 0;
  if (v >= q[n]) return 1;
  let a = 0, b = n; while (b - a > 1) { const m = (a + b) >> 1; if (q[m] <= v) a = m; else b = m; } // q[a] <= v < q[b]
  const up = (a + (v - q[a]) / (q[b] - q[a])) / n;
  let c = 0, d = n; while (d - c > 1) { const m = (c + d) >> 1; if (q[m] < v) c = m; else d = m; } // q[c] < v <= q[d]
  const down = (c + (v - q[c]) / (q[d] - q[c])) / n;
  return (up + down) / 2;
}
const rankIn = (q, v) => { let a = 0, b = q.length; while (a < b) { const m = (a + b) >> 1; if (q[m] < v) a = m + 1; else b = m; } return a / q.length; };

/** Gain prévu (R) d'un signal. G : modèle d'un groupe ; x : les 19 mesures ; sid : « marché:stratégie ». */
function predict(G, x, sid) {
  const c = x.map((v, j) => (v === null || !Number.isFinite(v) ? null : Math.max(G.clip[j][0], Math.min(G.clip[j][1], v))));
  const s = G.sids.indexOf(sid);
  let trees = G.base;
  for (const t of G.trees) trees += treeValue(t, c);
  let line = G.line.bias + (s >= 0 ? G.line.sid[s] : 0);
  c.forEach((v, j) => { line += G.line.w[j] * (place(G.line.q[j], v === null ? G.line.med[j] : v) - 0.5); });
  return (trees + line) / 2;
}
/** Nom de la stratégie d'origine : la variante « objectif K R » (…_k1) a la même entrée. */
const origin = (sid) => String(sid).replace(/_k(05|075|1|15|2)$/, '');

/**
 * Avis sur un signal en direct { market, sid « marché:stratégie », entry, sl, side, entryT, intraday } : { p (gain prévu en R), rank, ok, min, x, version },
 * ou null si l'IA n'a pas d'avis (marché ou stratégie journalière qu'elle ne connaît pas, état du marché absent ou trop vieux) : jamais refusé.
 */
function judge(model, sig, view, min = model?.min) {
  const G = model?.groups?.[groupOf(sig.market)];
  if (!G || !sig.intraday || !view || !(Math.abs(sig.entry - sig.sl) > 0)) return null;
  if (sig.entryT && Math.abs(sig.entryT - (view.t + 300)) > 1800) return null;
  const sid = G.sids.includes(sig.sid) ? sig.sid : origin(sig.sid), q = G.ranks[sid] || G.ranks.all;
  if (!G.sids.includes(sid) || !q) return null; // stratégie jamais vue, ou (or) sans assez de passé pour la noter
  const x = features(view, sig), p = predict(G, x, sid);
  const rank = rankIn(q, p);
  return { p, rank, ok: rank >= min, min, kind: 'market', x: x.map((v) => (v === null ? null : +v.toFixed(4))), version: `market-${model.date}` };
}

/** Texte court d'un avis (Telegram) : note sur 100 et gain prévu pour l'IA « marché », chance de gagner pour les anciennes. */
const noteOf = (ai) => (Number.isFinite(ai.rank) ? `score ${Math.round(ai.rank * 100)}/100` : `estimated odds ${Math.round(ai.p * 100)}%`);
const minOf = (ai) => (Number.isFinite(ai.rank) ? `minimum ${Math.round(ai.min * 100)}` : `threshold ${Math.round(ai.min * 100)}%`);
/** Nombre affiché sur le site (0 à 100). */
const pctOf = (ai) => Math.round((Number.isFinite(ai.rank) ? ai.rank : ai.p) * 100);
/** Version du modèle en service, ou null si l'IA « marché » est coupée. */
const versionOf = (cfg) => (cfg?.aiMarket && load() ? `market-${load().date}` : null);

module.exports = { sessionsOf, viewAt, viewOf, refreshView, noteOf, minOf, pctOf, versionOf, features, predict, judge, load, groupOf, place, rankIn, origin, NAMES, FILE };
