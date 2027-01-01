/**
 * Compte « LucidDaily 50K vote » (31/12/2026, demande de l'utilisateur), en paper seulement.
 *
 * Signal : 12 variantes de 4 cassures sur le Nasdaq 100 (3 par famille) votent à chaque bougie de 5 min de la séance de New York, +1 à l'achat,
 * −1 à la vente. La position suit le total des voix, en MNQ entiers, une minute après la bougie ; tout est fermé à 15 h 55 et autour des
 * annonces USD fortes (interdites une fois financé). Les variantes ont été choisies sur 2011 → 2026 pour l'année 2027.
 *
 * Plan : une petite évaluation à 85 $ rachetée si elle est perdue, 5 par année civile au plus, puis compte financé et retraits.
 * Simulation (docs/lucid-petites-evals-2026-12-31.txt, blitz-lab/lucid/petites.py), 12 mois et 5 évaluations au plus : financé au moins une fois
 * 91 %, année dans le vert 56 % (test à l'aveugle) à 73 % (réglages de 2027), 1 année sur 10 à −425 $. Une journée peut perdre 1 200 $.
 *
 * Les votes se recalculent entièrement à partir des bougies : rien à mémoriser, un redémarrage du bot ne change pas la position voulue.
 * Ce fichier comparé à la simulation, jour par jour : blitz-lab/lucid/direct_vote.js (votes) et direct_compte.js (compte entier).
 */
const { ctx, score, halfDay, holiday } = require('./blitz');
const { nyParts, offsetSec } = require('./nytime');
const news = require('./newsCal');

const FILE = 'lucid-vote.json';
const OPEN = 9 * 60 + 30, CLOSE = 16 * 60;

/** Règles LucidDaily 50K (support.lucidtrading.com, relues le 31/12/2026 : perte max suivie en fin de journée pendant l'évaluation, en séance une
 *  fois financé, limite de perte du jour) et réglages du plan. Montants en dollars. */
const R = {
  capital: 50_000, target: 3000, maxLoss: 2000, lock: 100, dayLoss: 1200, bestDay: 0.4,
  split: 0.9, payMin: 500, payMax: 15_000, // payMax : Lucid peut passer le compte en réel et ne paie alors que 15 000 $ de gains simulés
  price: 85, maxEvals: 5, lastBuy: 30, lastDays: 21, wait: 2, // séances : pas de rachat dans les 30 dernières de l'année, tout retirer dans les 21 dernières
  size: { eval: 1.5, best: 0.75, start: 0.5, full: 3 }, // MNQ pour 3 voix : évaluation, objectif atteint mais meilleur jour > 40 %, financé, coussin plein
  dayGain: 1500, evalDayGain: 0.38 * 3000, // journée arrêtée à +1 500 $ × la taille, et à +1 140 $ pendant l'évaluation
};

/* ------------------------------------------------------------------ */
/* Les 12 votes                                                        */
/* ------------------------------------------------------------------ */

/** Bougies 5 min de la séance → repères communs (minute, jour et jour de semaine de New York ; le reste vient de ctx, src/blitz.js). */
function frame(candles) {
  const x = { candles, closes: candles.map((c) => c.c), min: [], day: [], wd: [], barSec: 300 };
  for (const c of candles) {
    const t = c.t + offsetSec(c.t), day = Math.floor(t / 86400);
    x.min.push(Math.floor((t % 86400) / 60)); x.day.push(day); x.wd.push((day + 4) % 7);
  }
  return x;
}

/** Rang (dans la séance) de la bougie où un trade pris à la clôture de la bougie `p` se termine : stop, objectif (k fois le stop), règle, ou
 *  5 min avant la clôture. null : encore ouvert. sp : distance du stop en %. */
function exitAt(d, x, p, side, sp, k, rule) {
  const e = x.closes[d.idx[p]];
  for (let q = p + 1; q < d.idx.length; q++) {
    const i = d.idx[q], c = x.candles[i], pct = (v) => side * (v / e - 1) * 100;
    if (pct(side > 0 ? c.l : c.h) <= -sp + 1e-7 || (k && pct(side > 0 ? c.h : c.l) >= k * sp - 1e-7) || x.min[i] + 5 >= d.close - 5 || (rule && rule(i))) return q;
  }
  return null;
}
const trade = (d, x, p, side, risk, min, k, rule) => {
  const c = x.closes[d.idx[p]], sp = (risk / c) * 100;
  return { p, q: exitAt(d, x, p, side, sp, k, rule), side, sp, entry: c, sl: c * (1 - (side * sp) / 100), ok: score(d, side) >= min };
};

/** Sortie de la zone de bruit × mult, contrôlée toutes les heures dès 10 h 30, plusieurs fois par jour ; objectif 3 × le stop.
 *  back : sortie aussi quand le cours rentre dans la zone (ou repasse le prix moyen du jour) à l'un de ces contrôles. */
const noise = ({ mult, back = false, min = 2 }) => (d, X, x) => {
  const out = [], top = Math.max(d.O, d.pc), low = Math.min(d.O, d.pc), hour = (i) => (x.min[i] + 5 - OPEN) % 60 === 0;
  for (let p = 0; p < d.idx.length; p++) {
    const i = d.idx[p], s = X.sig[i], c = x.closes[i];
    if (!hour(i) || !s || x.min[i] + 5 >= d.close - 10) continue;
    const up = top * (1 + mult * s), dn = low * (1 - mult * s), side = c > up ? 1 : c < dn ? -1 : 0;
    if (!side) continue;
    const line = side > 0 ? Math.max(up, X.avg[i]) : Math.min(dn, X.avg[i]);
    const rule = back && ((q) => {
      if (!hour(q)) return false;
      const z = mult * (X.sig[q] || s);
      return side > 0 ? x.closes[q] < Math.max(top * (1 + z), X.avg[q]) : x.closes[q] > Math.min(low * (1 - z), X.avg[q]);
    });
    const t = trade(d, x, p, side, Math.max(Math.abs(c - line), c * 0.002), min, 3, rule);
    out.push(t);
    if (t.q === null) break;
    p = t.q - 1; // la bougie de sortie peut donner le signal suivant
  }
  return out;
};
/** 1re heure cassée par le haut avant 15 h, stop à une demi-hauteur ; gap : seulement si la séance a ouvert au-dessus de la veille. */
const orb = ({ gap = false, min = 2 }) => (d, X, x) => {
  let hi = -Infinity, lo = Infinity, full = false;
  for (let p = 0; p < d.idx.length; p++) {
    const i = d.idx[p], end = x.min[i] + 5, c = x.closes[i];
    if (end <= OPEN + 60) { hi = Math.max(hi, x.candles[i].h); lo = Math.min(lo, x.candles[i].l); full = end === OPEN + 60; continue; }
    if (!full || end > 15 * 60) return [];
    if (c <= hi) continue;
    return gap && !(d.O > d.pc) ? [] : [trade(d, x, p, 1, Math.max((c - lo) / 2, c * 0.0015), min)];
  }
  return [];
};
/** 1re clôture à plus de 0,3 × l'amplitude (moyenne de 14 séances, ou celle de la veille) de l'ouverture ; stop : une part de cette distance. */
const away = ({ prev = false, stop, min = 2 }) => (d, X, x) => {
  const w = 0.3 * (prev ? d.prange : d.atr * d.O);
  for (let p = 0; p < d.idx.length; p++) {
    const i = d.idx[p], c = x.closes[i], side = c > d.O + w ? 1 : c < d.O - w ? -1 : 0;
    if (x.min[i] + 5 > d.close - 30) return [];
    if (side) return [trade(d, x, p, side, Math.max(stop * w, c * 0.0015), min)];
  }
  return [];
};
/** À une heure fixe, suivre le mouvement depuis l'ouverture s'il dépasse le mouvement moyen à cette heure ; stop à la moitié ; pas les jours courts. */
const push = ({ at, k = null, min = 2 }) => (d, X, x) => {
  const p = d.close < CLOSE ? -1 : d.idx.findIndex((i) => x.min[i] + 5 === at), i = d.idx[p], s = X.sig[i], c = x.closes[i];
  if (p < 0 || !s || Math.abs(c / d.O - 1) < s || c === d.O) return [];
  return [trade(d, x, p, Math.sign(c - d.O), Math.max(0.5 * Math.abs(c - d.O), c * 0.0015, 0.1 * d.atr * c), min, k)];
};

const VOTERS = [
  { id: 'noise1', name: 'Noise zone × 1', find: noise({ mult: 1 }) },
  { id: 'noise2', name: 'Noise zone × 1, out when back inside', find: noise({ mult: 1, back: true }) },
  { id: 'noise3', name: 'Noise zone × 0.8, out when back inside', find: noise({ mult: 0.8, back: true }) },
  { id: 'hour1', name: 'First hour breakout, gap up', find: orb({ gap: true, min: 0 }) },
  { id: 'hour2', name: 'First hour breakout, gap up, best days', find: orb({ gap: true }) },
  { id: 'hour3', name: 'First hour breakout, best days', find: orb({}) },
  { id: 'open1', name: 'Open ± 0.3 × average range', find: away({ stop: 1 }) },
  { id: 'open2', name: 'Open ± 0.3 × average range, tight stop', find: away({ stop: 0.5 }) },
  { id: 'open3', name: 'Open ± 0.3 × previous range', find: away({ prev: true, stop: 1 }) },
  { id: 'push1', name: '11:30 push', find: push({ at: 690 }) },
  { id: 'push2', name: '10:30 push, 2 R target', find: push({ at: 630, k: 2 }) },
  { id: 'push3', name: '11:30 push, 2 R target', find: push({ at: 690, k: 2 }) },
];

/** Trades de chaque variante dans la séance de la bougie `j` (12 listes), ou null si le contexte manque (moins de 14 séances de bougies). */
function tradesOf(x, j) {
  const X = ctx(x), d = X.dayOf[j];
  return d && d.ready ? { d, list: VOTERS.map((v) => v.find(d, X, x).filter((t) => t.ok)) } : null;
}
/** Voix à la clôture de la bougie `j` : { net, up, down, list }. price : cours une minute après ; un trade déjà au-delà de son stop ne vote pas. */
function votes(x, j, price = null, T = tradesOf(x, j)) {
  const out = { net: 0, up: 0, down: 0, list: [] };
  if (!T) return out;
  const p = j - T.d.idx[0]; // bougies d'une séance : toujours à la suite dans la liste
  T.list.forEach((l, n) => {
    const t = l.find((z) => z.p <= p && (z.q === null || z.q > p));
    if (!t || (price !== null && t.p === p && t.side * (price - t.sl) <= 0)) return;
    out.list.push({ id: VOTERS[n].id, name: VOTERS[n].name, side: t.side });
    out[t.side > 0 ? 'up' : 'down']++;
  });
  out.net = out.up - out.down;
  return out;
}

/* ------------------------------------------------------------------ */
/* Le compte : évaluation, compte financé, retraits, rachats           */
/* ------------------------------------------------------------------ */

const dayNo = (iso) => Date.parse(`${iso}T00:00:00Z`) / 864e5;
const isoOf = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
const isSession = (n) => (n + 4) % 7 >= 1 && (n + 4) % 7 <= 5 && !holiday(n);
/** Séances de New York qui restent dans l'année, celle du jour comprise. */
function sessionsLeft(iso) {
  let k = 0;
  for (let n = dayNo(iso); isoOf(n).slice(0, 4) === iso.slice(0, 4); n++) k += isSession(n);
  return k;
}
function nextSession(iso) { let n = dayNo(iso) + 1; while (!isSession(n)) n++; return isoOf(n); }

/** MNQ : 2 $ par point ; frais et glissement 0,003 % par sens (≈ 1,70 $ : commission 0,50 $ + un peu plus de deux ticks). blitz-lab/lucid/direct_compte.js
 *  remplace ces deux fonctions par celles de la simulation. point : $ par point (src/ftmoVote.js : des lots à 1 $). */
const UNIT = { point: 2, pnl: (n, from, to) => n * 2 * (to - from), fee: (n, price) => Math.abs(n) * 2 * price * 0.00003 };
const fresh = (t) => ({ v: 1, startedAt: t, year: null, evals: 0, attempt: 0, phase: 'off', done: false, balance: R.capital, peak: R.capital, best: 0, days: 0, wait: 0,
  withdrawn: 0, payouts: [], money: { fees: 0, paid: 0 }, pos: 0, trip: null, d: null, last: null, closed: [], history: [] });

const floorOf = (st) => Math.min(st.peak - R.maxLoss, R.capital + R.lock);
/** Résultat de la journée au cours `price`, position ouverte comprise. */
const dayPnl = (st, price, U = UNIT) => (st.d?.eq || 0) + (st.pos ? U.pnl(st.pos, st.d.px, price) : 0);
/** Taille du jour (MNQ pour 3 voix), décidée une fois avant la séance d'après le solde. */
function sizeOf(st) {
  if (st.phase === 'eval') return st.balance - R.capital >= R.target ? R.size.best : R.size.eval;
  return st.peak >= R.capital + R.maxLoss + R.lock && st.balance - floorOf(st) >= 2 * R.maxLoss - 1 ? R.size.full : R.size.start;
}
const contracts = (size, net) => Math.sign(net) * Math.floor(Math.abs(size * net) / 3 + 0.5);

/** Début de séance : achat d'une évaluation, attente après une réussite, retrait, taille du jour. left : séances restantes dans l'année. */
function startDay(st, day, left, t) {
  const out = [], year = day.slice(0, 4);
  if (st.year !== year) Object.assign(st, { year, evals: 0, done: false });
  st.last = day;
  st.d = { day, off: true };
  if (st.phase === 'off') {
    if (st.done || st.evals >= R.maxEvals || left < R.lastBuy) return out;
    st.evals++; st.attempt++; st.money.fees += R.price;
    Object.assign(st, { phase: 'eval', balance: R.capital, peak: R.capital, best: 0, days: 0, wait: 0, withdrawn: 0, payouts: [], since: t });
    out.push({ type: 'buy' });
  }
  if (st.wait > 0) { st.wait--; return out; }
  if (st.phase === 'funded') {
    const gain = st.balance - R.capital - R.maxLoss - R.lock, keep = left <= R.lastDays ? 0 : R.maxLoss;
    const w = gain >= keep + R.payMin ? gain - keep : !st.payouts.length && gain >= R.payMin ? R.payMin : 0;
    if (w > 0) {
      const amount = Math.min(w, R.payMax - st.withdrawn), trader = amount * R.split;
      st.balance -= w; st.withdrawn += amount; st.money.paid += trader;
      st.payouts.push({ t, amount, trader });
      out.push({ type: 'payout', n: st.payouts.length, amount, trader });
      if (st.withdrawn >= R.payMax) {
        note(st, 'moved to a live account', t);
        Object.assign(st, { phase: 'off', done: true });
        out.push({ type: 'live' });
        return out;
      }
    }
  }
  const size = sizeOf(st);
  st.d = { day, size, cap: Math.min(R.dayGain * size, st.phase === 'eval' ? R.evalDayGain : Infinity), eq: 0, px: null, orders: 0, stop: null };
  return out;
}
const note = (st, outcome, t, extra = {}) => { st.history = [...st.history, { attempt: st.attempt, phase: st.phase === 'funded' ? 'funded' : 1, outcome, at: t, balance: st.balance, days: st.days, ...extra }].slice(-40); };

/** Ordre au marché : la position passe à `target` MNQ (ou lots) au cours `price`. Un aller-retour (de à plat à à plat) = un trade dans l'historique. */
function fill(st, target, price, t, reason, fees = 1, U = UNIT) {
  const d = st.d, from = st.pos, n = target - from, each = U.fee(1, price) * fees;
  d.eq = dayPnl(st, price, U); d.px = price;
  if (!n) return null;
  d.eq -= each * Math.abs(n); d.orders++; d.orderT = t;
  const cut = from && Math.sign(n) !== Math.sign(from) ? Math.min(Math.abs(n), Math.abs(from)) : 0, add = Math.abs(n) - cut;
  let done = null, q = st.trip;
  if (cut) { q.out += cut; q.outVal += cut * price; q.fees += each * cut; }
  if (cut && cut === Math.abs(from)) {
    done = { attempt: st.attempt, phase: st.phase, side: q.side > 0 ? 'long' : 'short', entry: q.inVal / q.in, exit: q.outVal / q.out, entryT: q.entryT, exitT: t, n: q.max, pnl: q.side * U.point * (q.outVal - q.inVal) - q.fees, reason };
    st.closed = [...st.closed, done].slice(-500);
    st.trip = q = null;
  }
  if (add) {
    q = st.trip ||= { side: Math.sign(n), entryT: t, in: 0, inVal: 0, out: 0, outVal: 0, fees: 0, max: 0 };
    q.in += add; q.inVal += add * price; q.fees += each * add;
  }
  st.pos = target;
  if (st.trip) st.trip.max = Math.max(st.trip.max, Math.abs(target));
  return done;
}

/** Position ouverte, extrêmes du cours depuis le dernier contrôle : null, 'loss' (limite du jour) ou 'lost' (perte max). Le plus haut de séance
 *  du compte financé est relevé avant de regarder la perte (ordre inconnu dans la minute : le cas défavorable). */
function watch(st, hi, lo) {
  if (!st.pos || st.d.stop) return null;
  const good = st.pos > 0 ? hi : lo, bad = st.pos > 0 ? lo : hi;
  if (st.phase === 'funded') st.peak = Math.max(st.peak, st.balance + dayPnl(st, good));
  const eq = dayPnl(st, bad), hit = eq <= -R.dayLoss;
  return st.balance + (hit ? -R.dayLoss - 2 * UNIT.fee(st.pos, bad) : eq) <= floorOf(st) ? 'lost' : hit ? 'loss' : null;
}
/** Position fermée par Lucid à la limite (perte du jour ou perte max) : cours où elle est atteinte, un sens de frais en plus pour le glissement. */
function cutAt(st, hit, t) {
  const d = st.d, eq = hit === 'loss' ? -R.dayLoss : Math.max(-R.dayLoss, floorOf(st) - st.balance);
  const price = d.px + (eq - d.eq) / UNIT.pnl(st.pos, d.px, d.px + 1);
  return fill(st, 0, price, t, hit === 'loss' ? 'daily loss limit' : 'max loss', 2);
}
/** Compte perdu : la suite (rachat ou non) est décidée au début de la séance suivante. */
function lose(st, t) {
  st.balance += st.d.eq;
  note(st, st.phase === 'funded' ? 'lost' : 'failed', t, { why: 'max loss hit', ...(st.phase === 'funded' ? { payouts: st.payouts.length, traderPaid: Math.round(st.payouts.reduce((s, p) => s + p.trader, 0)) } : {}) });
  const ev = { type: 'lost', phase: st.phase, balance: st.balance, more: R.maxEvals - st.evals };
  st.d.stop = 'lost'; st.phase = 'off';
  return ev;
}
/** Fin de séance, position fermée : solde, plus haut, évaluation réussie ou non. */
function endDay(st, t) {
  const d = st.d;
  st.d = null; st.pend = null;
  if (!d || d.off) return [];
  st.ended = { day: d.day, eq: d.eq }; // résultat du jour, encore affiché le soir
  if (d.stop === 'lost') return [];
  st.balance += d.eq; st.peak = Math.max(st.peak, st.balance);
  if (d.orders) st.days++;
  if (st.phase !== 'eval') return [];
  st.best = Math.max(st.best, d.eq);
  const gain = st.balance - R.capital;
  if (gain < R.target || st.best > R.bestDay * gain) return [];
  note(st, 'passed', t);
  const ev = { type: 'pass', days: st.days, balance: st.balance };
  Object.assign(st, { phase: 'funded', balance: R.capital, peak: R.capital, best: 0, days: 0, wait: R.wait, withdrawn: 0, payouts: [] });
  return [ev];
}

/* ------------------------------------------------------------------ */
/* En direct                                                           */
/* ------------------------------------------------------------------ */

const FILL_AFTER = 60; // s après la fin de la bougie, comme dans la simulation (le message part dès la bougie jugée)
/** Annonce USD forte pendant laquelle la position décidée à T (tenue de T + 1 min à T + 6 min) serait encore ouverte : à plat de 4 min avant à 6 min après. */
const newsAt = (events, T) => events.find((e) => T <= e.t && T >= e.t - 420) || null;

/** Extrêmes du cours : bougies 1 min depuis le dernier passage (MT5), sinon bougies 5 min commencées après le dernier ordre, et le cours du moment. */
function extremes(data, seenT, orderT, price) {
  const src = data.m1?.length ? data.m1.filter((c) => c.t >= Math.floor(seenT / 60) * 60) : (data.m5 || []).filter((c) => c.t >= orderT);
  return src.reduce((a, c) => ({ hi: Math.max(a.hi, c.h), lo: Math.min(a.lo, c.l) }), { hi: price, lo: price });
}

/** Ce qui change d'un compte à l'autre dans `run` ; le compte FTMO a les siennes (src/ftmoVote.js). wanted : position voulue pour `net` voix. */
const LUCID = { file: FILE, log: 'lucid vote', on: (cfg) => cfg.lucidVote, unit: UNIT, fresh, startDay, endDay, watch, cutAt, lose, floorOf, message, wanted: (st, net) => contracts(st.d.size, net) };

/**
 * Un passage du compte (appelé par src/cycle.js juste après les bougies du Nasdaq). data : { m5, m1, price, asOf } ou null (cours indisponibles).
 * quote : cours du moment (null si indisponible) ; left : séances restantes dans l'année. Retourne les événements annoncés.
 */
async function run({ cfg, store, channel, publish = true, data = null, now = Math.floor(Date.now() / 1000), quote = async () => null, left = sessionsLeft }, P = LUCID) {
  if (!P.on(cfg)) return [];
  const st = store.loadJson(P.file, null) || P.fresh(now), U = P.unit;
  const { day, min } = nyParts(now), n = dayNo(day), close = halfDay(n) ? 13 * 60 : CLOSE, out = [], say = (ev) => out.push({ ...ev, text: P.message(ev, st) }); // texte écrit tout de suite, avec les chiffres du moment
  const flat = (price, why) => { const done = fill(st, 0, price, now, why, 1, U); st.pend = null; return done; };
  const bust = () => {
    if (!st.d || st.d.off || st.d.stop || st.phase === 'off' || st.balance + st.d.eq > P.floorOf(st)) return;
    const done = st.pos ? flat(st.d.px, 'max loss') : null;
    say({ ...P.lose(st, now), done });
  };

  // Séance finie (ou bot arrêté pendant la clôture : position fermée au dernier cours de cette séance-là ; cours indisponibles : une heure de patience)
  if (st.d && (st.d.day !== day || (min >= close && (!st.pos || data?.m5?.length || min >= close + 60)))) {
    if (st.pos) {
      const end = (st.d.day === day ? close : halfDay(dayNo(st.d.day)) ? 13 * 60 : CLOSE) - 5;
      const c = (data?.m5 || []).filter((b) => { const p = nyParts(b.t); return p.day === st.d.day && p.min + 5 <= end; }).pop();
      const done = flat(c?.c ?? st.d.px, 'end of day');
      say({ type: 'late', done });
      bust();
    }
    P.endDay(st, now).forEach(say);
  }
  if (isSession(n) && !st.d && st.last !== day && min >= OPEN && min < close - 10) P.startDay(st, day, left(day), now).forEach(say);

  const d = st.d;
  if (d && !d.off && data?.price) {
    const price = data.price, asOf = Math.min(now, data.asOf ?? now);
    if (st.pos) {
      const { hi, lo } = extremes(data, st.seenT || now, d.orderT || now, price), hit = P.watch(st, hi, lo);
      if (hit) {
        const done = P.cutAt(st, hit, now);
        st.pend = null; d.stop = hit;
        say(hit === 'lost' ? { ...P.lose(st, now), done } : { type: hit === 'goal' ? 'goal' : 'dayLoss', done });
      }
    }
    st.seenT = now;
    // Nouvelle bougie finie : votes, position voulue, message tout de suite ; l'ordre part une minute après la bougie
    const c5 = (data.m5 || []).filter((c) => c.t + 300 <= asOf), last = c5[c5.length - 1];
    const T = last ? last.t + 300 : 0, e = last && newsAt(news.eventsNear(store, T).events, T), flatNow = e || min >= close - 4;
    const x = !d.stop && last && last.t > (st.barT || 0) && nyParts(last.t).day === day ? frame(c5) : null, all = x && tradesOf(x, c5.length - 1);
    if (all || (x && flatNow)) { // moins de 14 séances de bougies (source de secours incomplète) : position gardée, nouvel essai au passage suivant
      const v = votes(x, c5.length - 1, price, all), target = flatNow ? 0 : P.wanted(st, v.net, price, close - nyParts(T).min);
      st.barT = last.t;
      st.votes = { t: T, net: v.net, up: v.up, down: v.down, list: v.list.map(({ id, side }) => ({ id, side })), news: e?.title || null };
      st.pend = { target, at: T + FILL_AFTER, why: e ? 'news' : v.list.length ? 'votes changed' : min >= close - 6 ? 'end of day' : 'no more votes' };
      if (target !== st.pos) say({ type: 'order', from: st.pos, to: target, price, votes: v, news: e?.title || null, est: dayPnl(st, price, U), trip: st.pos && !target ? tripPnl(st, price, U) : null });
    }
    if (st.pend && now >= st.pend.at && !d.stop) {
      const p = (await quote()) ?? price;
      if (st.pos && d.cap && dayPnl(st, p, U) >= d.cap) {
        const done = flat(p, 'day target');
        d.stop = 'gain'; say({ type: 'dayGain', done, target: d.cap });
      } else { fill(st, st.pend.target, p, now, st.pend.why, 1, U); st.pend = null; }
      bust();
    }
    // Filet de sécurité : jamais de position après 15 h 57, même si la dernière bougie n'arrive pas
    if (st.pos && min >= close - 3) { const p = (await quote()) ?? price; say({ type: 'late', done: flat(p, 'end of day') }); bust(); }
    d.now = price;
  }
  store.saveJson(P.file, st);
  for (const ev of out) {
    console.log(`[${P.log}] ${ev.text.replace(/<[^>]+>/g, '').split('\n').slice(0, 2).join(' · ')}`);
    if (publish && channel && cfg.ftmoTradeMessages !== false) await channel.sendText(ev.text, {}, { dm: true }).catch((err) => console.error(`[${P.log}] envoi impossible : ${err.message}`));
  }
  return out;
}

/** Gain de la position ouverte (frais d'entrée compris) si elle était fermée au cours `price`. */
function tripPnl(st, price, U = UNIT) {
  const q = st.trip;
  return q ? q.side * U.point * (q.outVal + (q.in - q.out) * price - q.inVal) - q.fees : 0;
}

/* ------------------------------------------------------------------ */
/* Messages, site, résumés                                             */
/* ------------------------------------------------------------------ */

const usd = (v, sign = false) => `${v < -0.5 ? '−' : sign && v > 0.5 ? '+' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
const px = (v) => v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const LABEL = 'LucidDaily 50K vote';
const HEAD = `🗳 <b>${LABEL}</b>`;
const SIM = '<i>Simulated account: play money, no real order.</i>';
const evalName = (st) => (st.evals ? `Evaluation ${st.evals} of ${R.maxEvals}` : 'Evaluation bought last year');
const held = (n) => (n ? `${n > 0 ? 'long' : 'short'} ${Math.abs(n)} MNQ` : 'flat');

function message(ev, st) {
  const b = ev.type === 'order' ? st.balance + ev.est : st.balance + (st.d?.eq || 0);
  const where = st.phase === 'funded' ? `Funded account: ${usd(b)}, max loss at ${usd(floorOf(st))}` : `${evalName(st)}: ${usd(b)}, target ${usd(R.capital + R.target)}, max loss at ${usd(floorOf(st))}`;
  const result = ev.done ? `Position closed: <b>${usd(ev.done.pnl, true)}</b> · today ${usd(st.d?.eq ?? ev.done.pnl, true)}` : null;
  switch (ev.type) {
    case 'order': {
      const k = ev.to - ev.from, v = ev.votes;
      return [`${HEAD} · ${ev.to ? (k > 0 ? '🟢' : '🔴') : '⚪'} <b>${k > 0 ? 'BUY' : 'SELL'} ${Math.abs(k)} MNQ</b> → ${held(ev.to)}`,
        `Nasdaq ${px(ev.price)} · ${ev.news ? `flat for the news: ${esc(ev.news)}` : `votes: ${v.up} up, ${v.down} down (12 strategies)`}`,
        ...(ev.trip !== null ? [`Position closed: ≈ <b>${usd(ev.trip, true)}</b> · today ≈ ${usd(ev.est, true)}`] : []), where, SIM].join('\n');
    }
    case 'buy': return [`${HEAD} · 🎟 <b>evaluation ${st.evals} of ${R.maxEvals} this year</b> bought (${usd(R.price)}, play money)`, `Target +${usd(R.target)}, max loss ${usd(R.maxLoss)}, best day at most ${Math.round(R.bestDay * 100)}% of the profit.`, SIM].join('\n');
    case 'pass': return [`${HEAD} · 🏆 <b>evaluation passed</b> in ${ev.days} trading days (${usd(ev.balance)})`, `The funded account starts in ${R.wait} trading days, with small sizes until ${usd(R.capital + 2 * R.maxLoss + R.lock)}.`, SIM].join('\n');
    case 'payout': return [`${HEAD} · 💸 <b>simulated payout #${ev.n}: ${usd(ev.amount)}</b> → ${usd(ev.trader)} for you (${R.split * 100}%)`, `Since the start: ${usd(st.money.paid)} paid out, ${usd(st.money.fees)} of evaluations.`, SIM].join('\n');
    case 'live': return [`${HEAD} · 🏁 <b>${usd(R.payMax)} of simulated payouts reached</b>`, 'Lucid can move the account to live trading at this point: the test stops here until next year.', SIM].join('\n');
    case 'lost': return [`${HEAD} · ❌ <b>${ev.phase === 'funded' ? 'funded account' : evalName(st).toLowerCase()} lost</b> (max loss reached, balance ${usd(ev.balance)})`, ...(result ? [result] : []),
      ev.more > 0 && sessionsLeft(st.last) > R.lastBuy ? `A new evaluation starts on the next trading day (${usd(R.price)}, ${ev.more} left this year).` : 'No new evaluation this year: next one in January.', SIM].join('\n');
    case 'dayLoss': return [`${HEAD} · 🛑 <b>daily loss limit (${usd(R.dayLoss)}) reached</b>: flat until tomorrow`, result, where, SIM].join('\n');
    case 'dayGain': return [`${HEAD} · 🎯 <b>day target reached</b> (${usd(ev.target, true)}): close everything, flat until tomorrow`, result, where, SIM].join('\n');
    default: return [`${HEAD} · ⚪ <b>position closed at the end of the day</b>`, result, where, SIM].join('\n'); // 'late'
  }
}
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/** Chiffres du moment, au cours `price` (null : dernier cours vu) ; null si le compte n'a jamais tourné. */
function status(store, price = null, now = Math.floor(Date.now() / 1000)) {
  const st = store.loadJson(FILE, null);
  if (!st) return null;
  const p = price || st.d?.now || st.d?.px, gone = st.phase === 'off' && !st.done, unrealized = st.pos ? tripPnl(st, p) : 0;
  const live = st.d && !st.d.off ? (st.pos ? dayPnl(st, p) : st.d.eq) : null; // compte perdu dans la journée : sa perte
  const today = live ?? (st.ended?.day === nyParts(now).day ? st.ended.eq : 0), base = gone ? R.capital : st.balance;
  const equity = gone ? base : base + (live || 0), floor = gone ? R.capital - R.maxLoss : floorOf(st);
  return { st, price: p, gone, live, today, base, equity, unrealized, floor, progress: st.phase === 'funded' || st.done ? null : (equity - R.capital) / R.target,
    used: Math.min(1, Math.max(0, 1 - (equity - floor) / R.maxLoss)), net: st.money.paid - st.money.fees };
}

/** Compte au format de la page « Bot » du site (mêmes champs que accountView, src/livePush.js), plus les votes et l'argent du plan. */
function view(store, price = null, { full = false, now = Math.floor(Date.now() / 1000) } = {}) {
  const z = status(store, price, now);
  if (!z) return null;
  const { st } = z, funded = st.phase === 'funded' || st.done, attempt = st.attempt + (z.gone ? 1 : 0), q = st.trip, r2 = (v) => Math.round(v * 100) / 100, today = nyParts(now).day;
  const row = (t) => ({ market: 'nas100', sid: 'vote', name: 'Vote of 12 strategies', side: t.side, entry: r2(t.entry), exit: r2(t.exit), sl: null, sl0: null, tp: null, entryT: t.entryT, exitT: t.exitT, pnl: Math.round(t.pnl), risk: null, reason: t.reason, n: t.n });
  const mine = (t) => t.attempt === attempt && (t.phase === 'funded') === funded, last = (l, n) => (full ? l : l.slice(-n));
  return {
    id: 'lucidvote', firm: 'Lucid Trading', tag: 'vote', label: LABEL, program: 'Lucid Trading evaluation', attempt, phase: funded ? 'funded' : 1, capital: R.capital,
    balance: r2(z.equity - z.unrealized), equity: r2(z.equity), realized: r2(z.equity - z.unrealized - R.capital), unrealized: r2(z.unrealized),
    target: funded ? null : R.capital + R.target, targetPct: funded ? null : (R.target / R.capital) * 100, progress: z.progress, dailyLimitPct: null, dailyFloor: null, dailyUsed: 0,
    dayStopUsd: R.dayLoss, dayStopFloor: r2(z.base - R.dayLoss), dayStopUsed: Math.min(1, Math.max(0, -(z.live || 0) / R.dayLoss)), dayStopped: !!st.d?.stop, windowDays: null, daysLeft: null,
    maxLoss: R.maxLoss, maxFloor: r2(z.floor), maxUsed: z.used, trailing: true, days: st.days, minDays: Math.ceil(1 / R.bestDay), bestDayPct: funded ? 0 : R.bestDay * 100, payoutsMax: null, maxContracts: null, split: R.split * 100,
    payouts: funded ? { n: st.payouts.length, paid: Math.round(st.withdrawn), trader: Math.round(st.payouts.reduce((s, p) => s + p.trader, 0)), list: st.payouts.slice(-20) } : null, fillDelaySec: FILL_AFTER,
    open: st.pos ? [{ market: 'nas100', sid: 'vote', name: 'Vote of 12 strategies', side: st.pos > 0 ? 'long' : 'short', entry: r2(q.inVal / q.in), sl: null, sl0: null, tp: null, entryT: q.entryT, signal: null, notional: Math.round(Math.abs(st.pos) * 2 * z.price), n: Math.abs(st.pos), contract: 'MNQ', risk: null, pnl: r2(z.unrealized), ai: null }] : [],
    closed: last(st.closed.filter(mine), 150).map(row), history: st.history.slice(-5), archive: last(st.closed.filter((t) => !mine(t)), 300).map((t) => ({ ...row(t), attempt: t.attempt })), refused: null,
    plan: {
      state: st.phase === 'off' ? 'off' : st.wait > 0 ? 'wait' : 'on', next: st.phase === 'off' && !st.done && !isBuyable(st, today) ? firstBuy(today) : null, evals: st.evals, maxEvals: R.maxEvals, price: R.price,
      fees: st.money.fees, paid: Math.round(st.money.paid), net: Math.round(z.net), passed: st.history.filter((h) => h.outcome === 'passed').length, lost: st.history.filter((h) => ['failed', 'lost'].includes(h.outcome)).length,
      size: st.d?.size ?? null, stop: st.d?.stop || null, votes: st.d && !st.d.off && st.votes && nyParts(st.votes.t - 1).day === st.d.day ? st.votes : null, names: VOTERS.map(({ id, name }) => ({ id, name })),
    },
  };
}
const isBuyable = (st, day) => !(st.evals >= R.maxEvals && st.year === day.slice(0, 4)) && sessionsLeft(day) >= R.lastBuy;
/** 1re séance de l'année suivante (prochaine évaluation possible). */
const firstBuy = (day) => nextSession(`${day.slice(0, 4)}-12-31`);

/** Ligne pour les résumés, au format de todayStats : journée en cours (/today, /accounts, bilan du matin), ou trades et retraits de `from` à `now`
 *  (bilan de la semaine). null : aucun compte en cours et rien de fait sur la période. */
function row(store, price = null, { from = null, now = Math.floor(Date.now() / 1000) } = {}) {
  const z = status(store, price, now);
  if (!z) return null;
  const { st } = z, day = nyParts(now).day, inside = (t) => (from ? t >= from && t <= now : nyParts(t).day === day);
  const t = st.closed.filter((x) => inside(x.exitT)), pay = st.payouts.filter((x) => inside(x.t)), sum = (l, f) => l.reduce((s, x) => s + f(x), 0), total = !st.d || st.d.day === day ? z.today : 0;
  if (st.phase === 'off' && !total && !t.length && !pay.length) return null;
  return { a: { id: 'lucidvote', label: LABEL, firm: 'Lucid Trading', futures: true }, total, realized: total - z.unrealized, unrealized: z.unrealized, pnl: sum(t, (x) => x.pnl), trades: t.length, wins: t.filter((x) => x.pnl > 0).length,
    open: st.pos ? 1 : 0, capital: R.capital, equity: z.equity, gain: z.equity - R.capital, progress: z.progress, phase: st.phase === 'funded' ? 'funded' : 1, attempt: st.attempt, used: z.used, paid: sum(pay, (x) => x.trader), payoutN: pay.length };
}

/** /vote : votes du moment, position, compte et argent du plan. */
function report(cfg, store, price = null, now = Math.floor(Date.now() / 1000)) {
  if (!cfg.lucidVote) return `${LABEL}: off (LUCID_VOTE=0).`;
  const z = status(store, price, now), day = nyParts(now).day;
  if (!z) return `${HEAD}\nWaiting for its first pass.`;
  const { st } = z, v = st.d && !st.d.off ? st.votes : null, names = Object.fromEntries(VOTERS.map((x) => [x.id, x.name]));
  const lines = [HEAD, st.phase === 'off' ? (st.d?.stop === 'lost' ? 'Account lost today.' : 'No account running.') + ` Next evaluation: ${isBuyable(st, day) && !st.done ? 'next trading day' : firstBuy(day)}.`
    : `${st.phase === 'funded' ? `Funded account · ${st.payouts.length} payout(s)` : `Evaluation ${st.evals} of ${R.maxEvals} · target ${Math.round(Math.max(0, z.progress) * 100)}%`}: <b>${usd(z.equity)}</b> (today ${usd(z.today, true)}) · max loss at ${usd(z.floor)}`];
  if (st.wait > 0) lines.push(`Starts trading in ${st.wait} trading day(s).`);
  if (st.phase !== 'off' && !st.wait) {
    lines.push(`Position: <b>${held(st.pos)}</b>${st.pos ? ` (${usd(z.unrealized, true)})` : ''}${st.d?.stop ? ` · stopped for today (${{ loss: 'daily loss limit', gain: 'day target', lost: 'account lost' }[st.d.stop]})` : ''}`);
    if (v && nyParts(v.t - 1).day === day) lines.push(`Votes: ${v.up} up, ${v.down} down of ${VOTERS.length}${v.list.length ? `\n${v.list.map((x) => `${x.side > 0 ? '🟢' : '🔴'} ${names[x.id] || x.id}`).join('\n')}` : ''}${v.news ? `\n📰 Flat for the news: ${esc(v.news)}` : ''}`);
  }
  lines.push(`Money of the plan: ${usd(st.money.paid)} paid out − ${usd(st.money.fees)} of evaluations = <b>${usd(z.net, true)}</b>`, SIM);
  return lines.join('\n');
}

/** Changement de source des bougies du Nasdaq : la position ouverte est décalée de l'écart de cotation (comme les autres comptes). */
const isOpen = (store, file = FILE) => !!store.loadJson(file, null)?.pos;
function shift(store, by, file = FILE) {
  const st = store.loadJson(file, null);
  if (!st?.pos) return;
  st.d.px += by; st.trip.inVal += by * st.trip.in; st.trip.outVal += by * st.trip.out;
  store.saveJson(file, st);
}

module.exports = { FILE, LUCID, on: LUCID.on, FILL_AFTER, tripPnl, usd, px, esc, SIM, R, VOTERS, UNIT, frame, tradesOf, votes, contracts, sizeOf, fresh, startDay, endDay, fill, watch, cutAt, lose, dayPnl, floorOf, newsAt, sessionsLeft, nextSession, run, message, status, view, row, report, isOpen, shift };
