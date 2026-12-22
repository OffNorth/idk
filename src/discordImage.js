/**
 * Image d'un call Discord (22/12/2026, demande de zig) : bougies de 5 minutes avec l'entrée, le SL et le TP.
 * Le call ne dépend jamais d'elle : cours indisponibles, trop lents ou à une autre échelle que l'entrée → null, le call part sans image.
 */
const BARS = 72; // bougies de 5 min montrées : 6 h
const WAIT_MS = 8000; // au-delà, le call part sans image

/** PNG du call, ou null. p : position ouverte ; fetchFn(market) : bougies de 5 min [{t,o,h,l,c}] (tests). */
async function callImage(cfg, p, { fetchFn, waitMs = WAIT_MS } = {}) {
  let timer;
  try {
    const market = require('./markets').marketById(cfg, p.market);
    if (!market) return null;
    const load = fetchFn ? fetchFn(market) : market.fetch(['5m']).then((d) => d.series?.['5m'] || d.stops);
    const list = await Promise.race([load, new Promise((ok) => { timer = setTimeout(() => ok(null), waitMs); })]);
    const candles = (list || []).filter((c) => [c.o, c.h, c.l, c.c].every(Number.isFinite)).slice(-BARS);
    if (candles.length < 12) return null;
    // Cours d'une autre source que l'entrée (indice / contrat à terme, or au comptant / PAXG) : les niveaux seraient mal placés
    const last = candles[candles.length - 1];
    if (Math.abs(last.c - p.entry) > Math.max(Math.abs(p.entry - p.sl) * 0.5, p.entry * 0.001)) return null;
    if (p.entryT - last.t > 3600) return null; // cours arrêtés depuis plus d'une heure : graphique périmé
    const { Canvas, THEME } = require('./draw');
    const { drawCandles, header } = require('./cards');
    const long = p.side === 'long', tp = Number.isFinite(p.tp0) ? p.tp0 : Number.isFinite(p.tp) ? p.tp : null;
    const cv = new Canvas(1000, 560, THEME.bg);
    header(cv, { market: null, title: `${long ? 'BUY' : 'SELL'} · ${require('./discord').NAMES[p.market] || market.name}`, subtitle: '5-minute candles · times in UTC' });
    drawCandles(cv, candles, { x: 16, y: 96, w: 968, h: 448 }, {
      levels: [
        { price: p.sl, label: 'SL', rgb: THEME.down, dash: true },
        ...(tp === null ? [] : [{ price: tp, label: 'TP', rgb: THEME.up, dash: true }]),
        { price: p.entry, label: 'Entry', rgb: THEME.accent },
      ],
      markers: [{ t: p.entryT, price: p.entry, rgb: THEME.accent }],
    });
    return cv.png();
  } catch (err) {
    console.warn(`[discord] image du call : ${err.message}`);
    return null;
  } finally { clearTimeout(timer); }
}

module.exports = { callImage };
