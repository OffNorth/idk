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

module.exports = { candles, INTERVAL };
