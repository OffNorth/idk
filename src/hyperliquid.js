/**
 * Hyperliquid (API publique gratuite, sans compte ni clé) : bougies des contrats perpétuels.
 * POST https://api.hyperliquid.xyz/info { type: 'candleSnapshot', req: { coin, interval, startTime, endTime } }
 * → [{ t, T, s, i, o, c, h, l, v, n }] (prix en texte, temps en ms) ; 5 000 bougies au plus par demande.
 * Frais du contrat (niveau de base) : 0,045 % « taker », 0,015 % « maker ».
 */
const URL = 'https://api.hyperliquid.xyz/info';
const INTERVAL = { 60: '1m', 300: '5m', 900: '15m', 3600: '1h', 14400: '4h', 86400: '1d' };

/** Bougies { t (s), o, h, l, c, v } de coin ('SOL', 'BTC'…) sur l'unité sec, de from à to (secondes). */
async function candles(coin, sec, { from, to = Math.floor(Date.now() / 1000), timeoutMs = 15_000 } = {}, fetcher = fetch) {
  const interval = INTERVAL[sec];
  if (!interval) throw new Error(`Hyperliquid : unité ${sec} s non prise en charge`);
  const start = from ?? to - 500 * sec;
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetcher(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ type: 'candleSnapshot', req: { coin, interval, startTime: start * 1000, endTime: to * 1000 } }) });
    if (!res.ok) throw new Error(`Hyperliquid ${coin} ${interval} : HTTP ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error(`Hyperliquid ${coin} : réponse inattendue`);
    return rows.map((r) => ({ t: Math.floor(r.t / 1000), o: +r.o, h: +r.h, l: +r.l, c: +r.c, v: +r.v })).filter((r) => r.c > 0).sort((a, b) => a.t - b.t);
  } finally { clearTimeout(timer); }
}

const post = async (body, fetcher = fetch, timeoutMs = 15_000) => {
  const res = await fetcher(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(timeoutMs), body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Hyperliquid ${body.type} : HTTP ${res.status}`);
  return res.json();
};

/**
 * Frais « taker » d'un contrat, par côté (niveau de base). Contrats HIP-3 (dex « xyz ») : la part de leur créateur s'ajoute, et la plupart sont en
 * « growth mode » (frais divisés par 10, mais pas l'or). Formule de hyperliquid.gitbook.io/hyperliquid-docs/trading/fees.
 */
const TAKER = 0.00045;
const takerOf = ({ deployerFeeScale, growthMode }) => { const s = +(deployerFeeScale ?? NaN); return TAKER * (s >= 1 ? 2 * s : s >= 0 ? 1 + s : 1) * (growthMode === 'enabled' ? 0.1 : 1); };

/** Financement, intérêt ouvert, prime, volume du jour, frais de tous les contrats (un seul appel) : { BTC: { funding, openInterest, premium, dayNtlVlm, markPx, prevDayPx, taker } }. */
async function assetCtxs(fetcher = fetch, dex = '') {
  const [meta, ctxs] = await post({ type: 'metaAndAssetCtxs', ...(dex ? { dex } : {}) }, fetcher);
  const out = {};
  (meta?.universe || []).forEach((u, i) => { const c = ctxs?.[i]; if (c) out[u.name] = { funding: +c.funding, openInterest: +c.openInterest, premium: +c.premium, dayNtlVlm: +c.dayNtlVlm, markPx: +c.markPx, prevDayPx: +c.prevDayPx, taker: takerOf(u) }; });
  return out;
}

/** Carnet d'ordres : déséquilibre des 10 premiers niveaux (-1 = que des ventes, +1 = que des achats) et écart bid/ask en points de base. */
async function book(coin, fetcher = fetch) {
  const d = await post({ type: 'l2Book', coin }, fetcher);
  const [bids, asks] = (d?.levels || [[], []]).map((side) => side.slice(0, 10).map((l) => ({ px: +l.px, sz: +l.sz })));
  if (!bids?.length || !asks?.length) return null;
  const b = bids.reduce((s, l) => s + l.px * l.sz, 0), a = asks.reduce((s, l) => s + l.px * l.sz, 0);
  return { imbalance: (b - a) / (b + a), spreadBps: ((asks[0].px - bids[0].px) / bids[0].px) * 1e4 };
}

/** Prix du moment de tous les contrats (un seul appel léger) : { BTC: 42203.5, ... }. */
async function mids(fetcher = fetch, dex = '') {
  const d = await post({ type: 'allMids', ...(dex ? { dex } : {}) }, fetcher), out = {};
  for (const [k, v] of Object.entries(d || {})) if (Number.isFinite(+v) && +v > 0) out[k] = +v;
  return out;
}

/** Financement des dernières heures (taux horaire) : moyenne annualisée et tendance. null sans données. */
async function fundingHistory(coin, hours = 24, fetcher = fetch) {
  const d = await post({ type: 'fundingHistory', coin, startTime: Date.now() - hours * 3600_000 }, fetcher);
  if (!Array.isArray(d) || d.length < 3) return null;
  const r = d.map((x) => +x.fundingRate), ann = (v) => +(v * 24 * 365 * 100).toFixed(1), avg = r.reduce((a, b) => a + b, 0) / r.length, half = Math.floor(r.length / 2);
  const a1 = r.slice(0, half).reduce((a, b) => a + b, 0) / Math.max(1, half), a2 = r.slice(half).reduce((a, b) => a + b, 0) / Math.max(1, r.length - half);
  return { avg_annualized_pct: ann(avg), now_annualized_pct: ann(r[r.length - 1]), trend: Math.abs(a2 - a1) * 24 * 365 * 100 < 3 ? 'flat' : a2 > a1 ? 'rising' : 'falling', hours: r.length };
}
let predCache = { at: 0, v: null };
/** Financement prévu sur Hyperliquid, Binance et Bybit (annualisé, %) : { BTC: { hl, binance, bybit } }. Un seul appel pour toutes les cryptos, gardé 90 s. */
async function predictedFundings(fetcher = fetch) {
  if (predCache.v && Date.now() - predCache.at < 90_000) return predCache.v;
  const d = await post({ type: 'predictedFundings' }, fetcher), out = {};
  for (const [coin, venues] of d || []) {
    const o = {};
    for (const [name, x] of venues || []) { if (!x || !(+x.fundingIntervalHours > 0)) continue; const v = +(((+x.fundingRate) / +x.fundingIntervalHours) * 24 * 365 * 100).toFixed(1); if (name === 'HlPerp') o.hl = v; else if (name === 'BinPerp') o.binance = v; else if (name === 'BybitPerp') o.bybit = v; }
    out[coin] = o;
  }
  predCache = { at: Date.now(), v: out };
  return out;
}

module.exports = { candles, assetCtxs, takerOf, book, mids, fundingHistory, predictedFundings, resetCache: () => { predCache = { at: 0, v: null }; }, INTERVAL };
