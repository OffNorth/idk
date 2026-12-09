/**
 * « L'argent mène l'or » (g_aglead, recherche du 09/12/2026 : scripts/newstrats4-screen.py, newstrats4-check.py).
 * Si l'argent bouge fort de 9 h 35 à 10 h 30 NY (|z| ≥ 1 par rapport aux 60 séances précédentes), l'or est acheté (argent en hausse)
 * ou vendu (argent en baisse) à 10 h 30 NY, stop 0,6 %, sortie à 15 h 55 NY.
 * Nov. 2024 → nov. 2026 (SLV 5 min) : +0,63 R puis +0,42 R par trade (74 / 64 % gagnants), achats et ventes positifs, aussi les jours sans
 * signal du dollar ; l'or qui suit sa propre 1re heure ≈ 0. Seulement 2 ans de données : à l'essai en paper trading (pas sur les comptes).
 * Argent : bougies 5 min Yahoo (SI=F).
 */
const { offsetSec } = require('./nytime');
const { computeFor, withNyx } = require('./sessions');

const st = { bars: new Map(), at: 0 }; // bougies 5 min COMPLÈTES de l'argent : début (s) → clôture

const nyKey = (t) => new Date((t + offsetSec(t)) * 1000).toISOString().slice(0, 10);
const nyMin = (t) => { const d = new Date((t + offsetSec(t)) * 1000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

/** Début (s UTC) de la bougie qui commence à h:m heure de New York, le jour 'AAAA-MM-JJ'. */
function barStart(day, h, m) {
  const noon = Date.parse(`${day}T12:00:00Z`) / 1000;
  return Date.parse(`${day}T00:00:00Z`) / 1000 + h * 3600 + m * 60 - offsetSec(noon);
}

const yahooLoad = async (range) => {
  const { fetchYahoo } = require('./yahoo');
  return fetchYahoo('SI=F', '5m', { range, attempts: 2, timeoutMs: 15_000 });
};

/** Met les bougies à jour : toutes les 30 min, et à chaque passage entre 10 h 30 et 10 h 50 NY tant que la bougie 10 h 25 manque. */
async function refresh({ load = yahooLoad, now = Math.floor(Date.now() / 1000), force = false } = {}) {
  const m = nyMin(now);
  const needToday = m >= 630 && m < 650 && !st.bars.has(barStart(nyKey(now), 10, 25));
  const age = now - st.at;
  if (!force && st.bars.size && age < 1800 && !(needToday && age > 20)) return st;
  const bars = await load(st.bars.size ? '5d' : '60d');
  for (const b of bars || []) if (b && b.c > 0 && b.t % 300 === 0 && b.t + 300 <= now) st.bars.set(b.t, b.c);
  const keep = now - 120 * 86400;
  for (const t of st.bars.keys()) if (t < keep) st.bars.delete(t);
  st.at = now;
  return st;
}

/** Variation de l'argent de 9 h 35 à 10 h 30 NY (en %), ou null. */
function move(day) {
  const a = st.bars.get(barStart(day, 9, 30)); const b = st.bars.get(barStart(day, 10, 25)); // clôtures à 9 h 35 et à 10 h 30
  return a && b ? (b / a - 1) * 100 : null;
}

const zCache = new Map();
/** { r, z } du jour 'AAAA-MM-JJ' (z par rapport aux 60 séances précédentes, au moins 20), ou null. */
function signal(day) {
  const r = move(day);
  if (r === null) return null;
  const key = `${day}:${st.at}:${st.bars.size}:${r}`;
  if (zCache.has(key)) return zCache.get(key);
  const past = [];
  let d = Date.parse(`${day}T12:00:00Z`);
  for (let k = 0; k < 120 && past.length < 60; k++) {
    d -= 86400_000;
    const wd = new Date(d).getUTCDay(); if (wd === 0 || wd === 6) continue;
    const x = move(new Date(d).toISOString().slice(0, 10)); if (x !== null) past.push(x);
  }
  let out = null;
  if (past.length >= 20) {
    const mu = past.reduce((s, x) => s + x, 0) / past.length;
    const sd = Math.sqrt(past.reduce((s, x) => s + (x - mu) ** 2, 0) / past.length);
    if (sd > 0) out = { r, z: r / sd };
  }
  if (zCache.size > 500) zCache.clear();
  zCache.set(key, out);
  return out;
}

const Z_MIN = 1, STOP_PCT = 0.6, ENTRY = [625, 645], EXIT = 950; // bougies 5 min commençant à 10 h 25 → 10 h 45 ; sortie à 15 h 55
const STRATEGY = {
  id: 'g_aglead', name: 'Or : l’argent mène l’or (1re heure de New York)',
  desc: 'Si l’argent bouge fort de 9 h 35 à 10 h 30 NY (|z| ≥ 1 par rapport aux 60 séances précédentes), achat de l’or si l’argent monte, vente s’il baisse, à 10 h 30 NY ; stop 0,6 %, sortie à 15 h 55 NY. Nov. 2024 → nov. 2026 : +0,63 R puis +0,42 R par trade (74 / 64 % gagnants), achats et ventes positifs, aussi sans signal du dollar ; l’or qui suit sa propre 1re heure ≈ 0. À l’essai en paper trading.',
  tf: '5m', onlyTf: ['5m'], scalp: true, warmup: 300, markets: ['gold'], needsSilver: true,
  compute: (candles) => computeFor(candles, 'gold'),
  evaluate(x0, i) {
    const x = withNyx(x0);
    const m = x.tz.ny.min[i];
    const wd = new Date(x.candles[i].t * 1000).getUTCDay();
    const exit = wd === 0 || wd === 6 || m >= EXIT || m < ENTRY[0];
    const out = { entry: null, exitLong: exit, exitShort: exit, sl: 0, tp: null };
    if (exit || m >= ENTRY[1]) return out;
    const s = signal(nyKey(x.candles[i].t));
    if (!s || Math.abs(s.z) < Z_MIN) return out;
    return { ...out, entry: s.z > 0 ? 'long' : 'short', sl: (STOP_PCT / 100) * x.closes[i] };
  },
};

module.exports = { STRATEGY, refresh, signal, move, barStart, state: st };
