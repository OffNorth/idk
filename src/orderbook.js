/**
 * Enregistrement du carnet d'ordres (28/11/2026, demande de l'utilisateur) : Binance publie son carnet en direct mais
 * sans historique. Chaque minute, pour BTC, ETH, l'or et l'argent (contrats perpétuels), le bot garde un RÉSUMÉ :
 * prix moyen, écart achat / vente, volume en attente à l'achat et à la vente à moins de 2, 5 et 10 points de base du prix,
 * déséquilibre (achats − ventes) / (achats + ventes), plus gros ordre de chaque côté (taille en $, distance).
 * But : dans 2 à 3 mois, tester si ce déséquilibre prédit le prix (aucune donnée de ce type n'existe gratuitement sur le
 * passé). Rien n'est tradé avec. Fichiers : data/orderbook/AAAA-MM-JJ.csv (journée en cours), puis .csv.gz.
 * ORDERBOOK=0 pour couper ; si Binance est injoignable (pays bloqué), rien n'est enregistré.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SYMBOLS = { btc: 'BTCUSDT', eth: 'ETHUSDT', gold: 'XAUUSDT', silver: 'XAGUSDT' };
const HOST = 'https://fapi.binance.com';
const HEADER = 'time,market,mid,spread_bps,bid2,ask2,bid5,ask5,bid10,ask10,imb2,imb5,imb10,max_bid_usd,max_bid_bps,max_ask_usd,max_ask_bps,range_bps';
let lastAt = 0;
const dirOf = (cfg) => path.join(cfg.dataDir, 'orderbook');
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Résumé d'un carnet { bids: [[prix, qté]...], asks: [...] } (prix décroissants / croissants). */
function summarize(book) {
  const bids = (book.bids || []).map(([p, q]) => [+p, +q]).filter(([p, q]) => p > 0 && q > 0);
  const asks = (book.asks || []).map(([p, q]) => [+p, +q]).filter(([p, q]) => p > 0 && q > 0);
  if (!bids.length || !asks.length) return null;
  const mid = (bids[0][0] + asks[0][0]) / 2;
  const bps = (p) => (Math.abs(p - mid) / mid) * 10_000;
  const within = (side, b) => side.filter(([p]) => bps(p) <= b).reduce((s, [p, q]) => s + p * q, 0);
  const imb = (b, a) => (b + a > 0 ? (b - a) / (b + a) : 0);
  const out = { mid, spread: ((asks[0][0] - bids[0][0]) / mid) * 10_000 };
  for (const b of [2, 5, 10]) { out[`bid${b}`] = within(bids, b); out[`ask${b}`] = within(asks, b); out[`imb${b}`] = imb(out[`bid${b}`], out[`ask${b}`]); }
  const big = (side) => side.reduce((m, [p, q]) => (p * q > m.usd ? { usd: p * q, bps: bps(p) } : m), { usd: 0, bps: 0 });
  out.maxBid = big(bids); out.maxAsk = big(asks);
  out.range = Math.min(bps(bids[bids.length - 1][0]), bps(asks[asks.length - 1][0]));
  return out;
}

const r = (x, d = 2) => (Number.isFinite(x) ? Number(x.toFixed(d)) : '');
const line = (t, m, s) => [new Date(t).toISOString().slice(0, 19), m, r(s.mid, 4), r(s.spread, 3), ...[2, 5, 10].flatMap((b) => [Math.round(s[`bid${b}`]), Math.round(s[`ask${b}`])]),
  ...[2, 5, 10].map((b) => r(s[`imb${b}`], 4)), Math.round(s.maxBid.usd), r(s.maxBid.bps), Math.round(s.maxAsk.usd), r(s.maxAsk.bps), r(s.range)].join(',');

/** Compresse les journées terminées (.csv → .csv.gz). */
function compressOld(dir, today) {
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!/^\d{4}-\d{2}-\d{2}\.csv$/.test(f) || f.startsWith(today)) continue;
    const p = path.join(dir, f);
    fs.writeFileSync(`${p}.gz`, zlib.gzipSync(fs.readFileSync(p)));
    fs.unlinkSync(p);
  }
}

/** Un relevé (au plus un par minute). Retourne le nombre de marchés enregistrés ; ne lève jamais d'erreur. */
async function record(cfg, store, { now = Date.now(), fetcher = globalThis.fetch } = {}) {
  if (cfg.orderbook === false || !fetcher || now - lastAt < 55_000) return 0;
  lastAt = now;
  const dir = dirOf(cfg);
  let n = 0;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const today = dayOf(now);
    const file = path.join(dir, `${today}.csv`);
    const rows = [];
    for (const [m, sym] of Object.entries(SYMBOLS)) {
      try {
        const res = await fetcher(`${HOST}/fapi/v1/depth?symbol=${sym}&limit=100`, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) continue;
        const s = summarize(await res.json());
        if (s) { rows.push(line(now, m, s)); n++; }
      } catch { /* marché suivant */ }
    }
    if (rows.length) {
      if (!fs.existsSync(file)) { fs.writeFileSync(file, `${HEADER}\n`); compressOld(dir, today); }
      fs.appendFileSync(file, `${rows.join('\n')}\n`);
      store.setMeta('orderbook', { lastAt: now, markets: n, days: fs.readdirSync(dir).length });
    }
  } catch (err) {
    console.warn('[carnet] enregistrement impossible :', err.message);
  }
  return n;
}

module.exports = { record, summarize, SYMBOLS, HEADER, dirOf };
