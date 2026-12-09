/**
 * « Le dollar mène l'or » (g_usdlead, recherche du 09/12/2026 : scripts/newstrats3-*.py, ONLY=50 npm run lucid-ideas3).
 * Si l'EUR/USD bouge fort pendant la 1re heure de New York (9 h → 10 h NY, |z| ≥ 1 par rapport aux 60 séances précédentes),
 * l'or est acheté (dollar en baisse) ou vendu (dollar en hausse) à 10 h NY, stop 0,6 %, sortie à 15 h 55 NY.
 * Sept. 2020 → oct. 2026 : 374 trades, 59 % gagnants, +0,25 R par trade, positif sur les 3 tranches, achats et ventes.
 * Seulement à l'essai en paper trading (pas sur les comptes).
 * EUR/USD : bougies 1 h publiques de Binance (EURUSDT au comptant, data-api.binance.vision, sans compte ni clé),
 * Yahoo (EURUSD=X) si Binance ne répond pas.
 */
const { offsetSec } = require('./nytime');
const { computeFor, withNyx } = require('./sessions');

const HOST = 'https://data-api.binance.vision';
const st = { bars: new Map(), at: 0, src: null }; // bougies 1 h COMPLÈTES : début (s) → clôture

const nyKey = (t) => new Date((t + offsetSec(t)) * 1000).toISOString().slice(0, 10);
const nyMin = (t) => { const d = new Date((t + offsetSec(t)) * 1000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

async function binancePage(fetcher, { limit = 1000, endMs } = {}) {
  const q = new URLSearchParams({ symbol: 'EURUSDT', interval: '1h', limit: String(limit) });
  if (endMs) q.set('endTime', String(endMs));
  const res = await fetcher(`${HOST}/api/v3/klines?${q}`, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Binance EURUSDT ${res.status}`);
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : []).map((r) => ({ t: Math.floor(Number(r[0]) / 1000), c: +r[4] })).filter((b) => b.c > 0);
}

/** Met les bougies à jour : toutes les heures, et à chaque passage entre 9 h 58 et 10 h 40 NY tant que l'heure 9 h → 10 h manque. */
async function refresh({ fetcher = fetch, now = Math.floor(Date.now() / 1000), force = false } = {}) {
  const m = nyMin(now);
  const needToday = m >= 598 && m < 640 && !st.bars.has(hourStart(nyKey(now), 9));
  const age = now - st.at;
  if (!force && st.bars.size && age < 3300 && !(needToday && age > 20)) return st;
  let bars = [];
  try {
    if (st.bars.size) bars = await binancePage(fetcher, { limit: 48 });
    else {
      const p1 = await binancePage(fetcher);
      const p2 = p1.length ? await binancePage(fetcher, { endMs: p1[0].t * 1000 - 1 }) : [];
      bars = [...p2, ...p1];
    }
    st.src = 'binance';
  } catch (err) {
    const { fetchYahoo } = require('./yahoo');
    const y = await fetchYahoo('EURUSD=X', '1h', { range: '6mo', attempts: 2, timeoutMs: 15_000 });
    bars = y.filter((b) => b.c > 0 && b.t % 3600 === 0).map((b) => ({ t: b.t, c: b.c }));
    st.src = 'yahoo';
  }
  for (const b of bars) if (b.t + 3600 <= now) st.bars.set(b.t, b.c); // seulement les heures terminées
  const keep = now - 150 * 86400;
  for (const t of st.bars.keys()) if (t < keep) st.bars.delete(t);
  st.at = now;
  return st;
}

/** Début (s UTC) de l'heure `h` h → h+1 h, heure de New York, du jour 'AAAA-MM-JJ'. */
function hourStart(day, h) {
  const noon = Date.parse(`${day}T12:00:00Z`) / 1000;
  return Date.parse(`${day}T00:00:00Z`) / 1000 + h * 3600 - offsetSec(noon);
}

/** Variation de l'EUR/USD de 9 h à 10 h NY (en %), ou null. */
function move(day) {
  const a = st.bars.get(hourStart(day, 8)); const b = st.bars.get(hourStart(day, 9)); // clôtures à 9 h et à 10 h NY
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

const Z_MIN = 1, STOP_PCT = 0.6, ENTRY = [595, 610], EXIT = 950; // bougies 5 min commençant à 9 h 55 → 10 h 05 ; sortie à 15 h 55
const STRATEGY = {
  id: 'g_usdlead', name: 'Or : le dollar mène l’or (1re heure de New York)',
  desc: 'Si l’EUR/USD bouge fort de 9 h à 10 h NY (|z| ≥ 1 par rapport aux 60 séances précédentes), achat de l’or si le dollar baisse, vente s’il monte, à 10 h NY ; stop 0,6 %, sortie à 15 h 55 NY. Sept. 2020 → oct. 2026 : 374 trades, 59 % gagnants, +0,25 R par trade, positif sur les 3 tranches, achats et ventes ; l’or qui suit sa propre 1re heure ne fait ≈ 0 R. À l’essai en paper trading.',
  tf: '5m', onlyTf: ['5m'], scalp: true, warmup: 300, markets: ['gold'], needsEurUsd: true,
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

module.exports = { STRATEGY, refresh, signal, move, hourStart, state: st };
