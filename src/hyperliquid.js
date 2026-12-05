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

/** Financement, intérêt ouvert, prime, volume du jour de tous les contrats (un seul appel) : { BTC: { funding, openInterest, premium, dayNtlVlm, markPx, prevDayPx } }. */
async function assetCtxs(fetcher = fetch) {
  const [meta, ctxs] = await post({ type: 'metaAndAssetCtxs' }, fetcher);
  const out = {};
  (meta?.universe || []).forEach((u, i) => { const c = ctxs?.[i]; if (c) out[u.name] = { funding: +c.funding, openInterest: +c.openInterest, premium: +c.premium, dayNtlVlm: +c.dayNtlVlm, markPx: +c.markPx, prevDayPx: +c.prevDayPx }; });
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
async function mids(fetcher = fetch) {
  const d = await post({ type: 'allMids' }, fetcher), out = {};
  for (const [k, v] of Object.entries(d || {})) if (Number.isFinite(+v) && +v > 0) out[k] = +v;
  return out;
}

module.exports = { candles, assetCtxs, book, mids, INTERVAL };
