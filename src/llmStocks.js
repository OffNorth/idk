/**
 * IA bourse (test paper, argent fictif) : le même trader LLM que pour les cryptos (src/llmTrader.js), sur l'or, le Nasdaq 100,
 * le S&P 500, NVDA, TSLA et AAPL. Données : contrats perpétuels HIP-3 publics de Hyperliquid (dex « xyz », sans clé),
 * qui suivent ces marchés en temps réel. Ils cotent 24 h / 24, mais le vrai marché non : le modèle n'est interrogé que
 * pendant la séance, et les positions sont fermées avant la clôture (actions et indices : 15 h 45 New York ;
 * or : vendredi 16 h 45 New York). Compte à part : llm-stocks.json. Aucun ordre réel.
 *
 *   LLM_STOCKS=0          coupe l'IA bourse (active par défaut dès qu'une clé NVIDIA existe)
 *   LLM_STOCKS_MARKETS    xyz:GOLD,xyz:XYZ100,xyz:SP500,xyz:NVDA,xyz:TSLA,xyz:AAPL
 *   LLM_STOCKS_FEE        frais par côté (défaut 0,0009 = 0,09 %, estimation prudente des frais HIP-3)
 * Le modèle, la clé, le risque, l'objectif en R, le délai entre deux passages et l'arrêt de sécurité sont ceux de l'IA crypto.
 */
const { nyParts } = require('./nytime');

const NAMES = { 'xyz:GOLD': 'Gold', 'xyz:XYZ100': 'Nasdaq 100', 'xyz:SP500': 'S&P 500', 'xyz:SILVER': 'Silver', 'xyz:CL': 'Oil' };
const nameOf = (coin) => NAMES[coin] || String(coin).replace(/^xyz:/, '');
const METALS = new Set(['xyz:GOLD', 'xyz:SILVER', 'xyz:PLATINUM', 'xyz:PALLADIUM', 'xyz:COPPER']);

// Jours fériés de la Bourse de New York (fermée) et séances courtes (clôture 13 h New York)
const HOLIDAYS = new Set(['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
const HALF_DAYS = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);
const OPEN = 9 * 60 + 30;
const closeMin = (day) => (HALF_DAYS.has(day) ? 13 * 60 : 16 * 60);

/** Actions et indices : séance régulière de New York (9 h 30 → 15 h 45, dernier quart d'heure réservé à la fermeture). Or : dimanche 18 h → vendredi 16 h 45, pause 17 h → 18 h. */
function isOpen(coin, t) {
  const p = nyParts(t);
  if (METALS.has(coin)) {
    if (p.weekday === 'Sat') return false;
    if (p.weekday === 'Sun') return p.hour >= 18;
    if (p.weekday === 'Fri') return p.min < 16 * 60 + 45;
    return p.hour !== 17;
  }
  if (p.weekday === 'Sat' || p.weekday === 'Sun' || HOLIDAYS.has(p.day)) return false;
  return p.min >= OPEN && p.min < closeMin(p.day) - 15;
}
/** Fermeture forcée : actions et indices à partir de 15 h 45 (ou dès que la séance est finie), or le vendredi à partir de 16 h 45 et le week-end. */
function forceClose(coin, t) {
  const p = nyParts(t);
  if (METALS.has(coin)) return (p.weekday === 'Fri' && p.min >= 16 * 60 + 45) || p.weekday === 'Sat' || (p.weekday === 'Sun' && p.hour < 18);
  return !isOpen(coin, t);
}
/** Repères de séance pour le modèle. */
function sessionCtx(coin, t) {
  const p = nyParts(t);
  if (METALS.has(coin)) return { market_session: 'gold: trades Sunday 18:00 to Friday 17:00 New York; your position is closed automatically on Friday at 16:45 New York', new_york_time: `${p.weekday} ${String(p.hour).padStart(2, '0')}:${String(p.min % 60).padStart(2, '0')}` };
  const left = closeMin(p.day) - 15 - p.min;
  return { market_session: `US regular session (9:30 to ${HALF_DAYS.has(p.day) ? '13:00, short day' : '16:00'} New York); any position is closed automatically 15 minutes before the close`, new_york_time: `${p.weekday} ${String(p.hour).padStart(2, '0')}:${String(p.min % 60).padStart(2, '0')}`, minutes_since_open: p.min - OPEN, minutes_left_before_forced_close: left };
}

const FEEDS = [['MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_topstories'], ['Investing.com', 'https://www.investing.com/rss/news_25.rss']];

/** Texte du modèle : celui de l'IA crypto, adapté aux actions, indices et à l'or. */
function systems() {
  const L = require('./llmTrader');
  const system = L.SYSTEM
    .replace('You are a crypto trader who DESIGNS', 'You are a stock, index and gold trader who DESIGNS')
    .replace('the other cryptos, your account, funding rate, open interest, order-book imbalance', 'the other markets you trade, your account, funding rate, open interest, order-book imbalance, the market session')
    .replace('what the classic strategies of the bot are doing on this coin, given only as context: you are NOT asked to validate them', 'the time in New York')
    .replace('If the snapshot has crypto_news_headlines_unverified', 'If the snapshot has market_news_headlines_unverified')
    .replace('(panic, liquidations, ETF or macro news)', '(earnings, macro data such as CPI, jobs or the Fed, sector news)')
    .replace('Relative strength: if BTC is flat and one coin outperforms strongly with rising order-book imbalance, follow it; if BTC dumps, avoid longs on the others.', 'Relative strength: if the Nasdaq 100 is flat and one stock outperforms strongly with rising order-book imbalance, follow it; if the index dumps, avoid longs on the stocks.')
    .replace('after the 00:00 UTC, 08:00 UTC (Europe) or 13:30 UTC (US) open', 'after the 9:30 New York open')
    + ' MARKETS: these are Hyperliquid perpetual contracts that track real markets: XYZ100 = Nasdaq 100 index, SP500 = S&P 500 index, GOLD = gold, NVDA / TSLA / AAPL = the US stocks. '
    + 'The contracts trade 24/7 but the real market does not: candles outside the session (nights, weekends) are thin and less reliable, the real move happens in the session (the first hour and the last hour are the most active). '
    + 'You are asked only while the real market is open. Stock and index positions are closed automatically 15 minutes before the US close (no overnight, no weekend); gold is closed on Friday at 16:45 New York. '
    + 'So do not open a new stock or index trade when minutes_left_before_forced_close is small unless the target is close. '
    + 'Funding on these contracts is not crypto funding: treat it as a weak signal. Earnings dates are not given: big gaps or volume spikes on a stock can come from earnings or news.';
  const review = L.REVIEW_SYSTEM.replace('You are the same crypto strategist', 'You are the same stock, index and gold strategist');
  return { system, review };
}

/** Configuration du profil bourse, à passer à runLlmTrader / report / closeManual de src/llmTrader.js. */
function stocksCfg(cfg) {
  const { system, review } = systems();
  const markets = (cfg.llmStocksMarkets && cfg.llmStocksMarkets.length ? cfg.llmStocksMarkets : ['xyz:GOLD', 'xyz:XYZ100', 'xyz:SP500', 'xyz:NVDA', 'xyz:TSLA', 'xyz:AAPL']);
  const after = {
    llmTrader: cfg.llmStocks !== false, llmCoins: markets, llmFile: 'llm-stocks.json', llmMarksFile: 'llm-stocks-marks.json', llmDex: 'xyz', llmFee: cfg.llmStocksFee ?? 0.0009,
    llmSystem: system, llmReviewSystem: review, llmAsset: 'a stock, index or gold perpetual', llmName: nameOf, llmPeers: markets,
    llmNewsFeeds: FEEDS, llmNewsKey: 'market_news_headlines_unverified', llmExtraCtx: sessionCtx, llmIsOpen: isOpen, llmForceClose: forceClose, llmCloseWhy: 'closed before the market close',
    llmTag: '📈 <b>AI stocks', llmTitle: '📈 <b>AI stocks decisions', llmCompare: [],
  };
  return { ...cfg, llmCoins: markets, llmAfter: after };
}

module.exports = { stocksCfg, isOpen, forceClose, sessionCtx, nameOf, FEEDS };
