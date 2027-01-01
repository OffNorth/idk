/**
 * IA bourse (test paper, argent fictif) : le même trader LLM que pour les cryptos (src/llmTrader.js), sur l'or, le Nasdaq 100,
 * le S&P 500, NVDA, TSLA et AAPL. Données : contrats perpétuels HIP-3 publics de Hyperliquid (dex « xyz », sans clé),
 * qui suivent ces marchés en temps réel. Ils cotent 24 h / 24, mais le vrai marché non : le modèle n'est interrogé que
 * pendant la séance, et les positions sont fermées avant la clôture (actions et indices : 15 h 45 New York ;
 * or : 16 h 45 New York le vendredi et la veille d'un jour férié). Compte à part : llm-stocks.json. Aucun ordre réel.
 *
 *   LLM_STOCKS=0          coupe l'IA bourse (active par défaut dès qu'une clé NVIDIA existe)
 *   LLM_STOCKS_MARKETS    xyz:GOLD,xyz:XYZ100,xyz:SP500,xyz:NVDA,xyz:TSLA,xyz:AAPL
 *   LLM_STOCKS_FEE        frais par côté, les mêmes partout (défaut : les vrais frais de chaque contrat, 0,09 % sur l'or et 0,009 % ailleurs)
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

/**
 * Actions et indices : séance régulière de New York (9 h 30 → 15 h 45, dernier quart d'heure réservé à la fermeture).
 * Or : journées de 18 h à 17 h (celle qui commence à 18 h compte pour le lendemain), sauf samedi, dimanche et jours fériés ; arrêt à 16 h 45 quand
 * le lendemain est fermé (vendredi, veille de jour férié), ou à 13 h 45 si la séance est courte.
 */
function isOpen(coin, t) {
  const p = nyParts(t);
  if (METALS.has(coin)) return p.hour !== 17 && !goldOff(t);
  if (p.weekday === 'Sat' || p.weekday === 'Sun' || HOLIDAYS.has(p.day)) return false;
  return p.min >= OPEN && p.min < closeMin(p.day) - 15;
}
const closed = (p) => p.weekday === 'Sat' || p.weekday === 'Sun' || HOLIDAYS.has(p.day);
function goldOff(t) {
  const p = nyParts(t), session = nyParts(t + 6 * 3600), next = nyParts(t + 30 * 3600);
  return closed(session) || (p.hour < 18 && p.min >= closeMin(p.day) + 45 && closed(next));
}
/** Fermeture forcée : actions et indices à partir de 15 h 45 (ou dès que la séance est finie), or avant un week-end ou un jour férié et pendant. */
const forceClose = (coin, t) => (METALS.has(coin) ? goldOff(t) : !isOpen(coin, t));
/** Repères de séance pour le modèle. */
function sessionCtx(coin, t) {
  const p = nyParts(t);
  if (METALS.has(coin)) return { market_session: 'gold: trades Sunday 18:00 to Friday 17:00 New York, closed on US holidays; your position is closed automatically at 16:45 New York on Friday and on the eve of a holiday', new_york_time: `${p.weekday} ${String(p.hour).padStart(2, '0')}:${String(p.min % 60).padStart(2, '0')}` };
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
    + 'You are asked only while the real market is open. Stock and index positions are closed automatically 15 minutes before the US close (no overnight, no weekend); gold is closed at 16:45 New York on Friday and on the eve of a US holiday. '
    + 'So do not open a new stock or index trade when minutes_left_before_forced_close is small unless the target is close. '
    + 'Funding on these contracts is not crypto funding: treat it as a weak signal. Earnings dates are not given: big gaps or volume spikes on a stock can come from earnings or news.';
  const review = L.REVIEW_SYSTEM.replace('You are the same crypto strategist', 'You are the same stock, index and gold strategist');
  return { system, review };
}

/**
 * Compte façon LucidFlex 50K (demande de l'utilisateur, 09/12/2026), mêmes règles que les évaluations Lucid du bot
 * (src/ftmoAccount.js, lucidProgram) : objectif +6 % (3 000 $), pas de perte du jour, perte max 2 000 $ suiveuse en fin de
 * journée (séance CME, 17 h New York), bloquée à capital + 100 $, meilleur jour ≤ 40 % du gain, 2 jours de trading au moins.
 * Perte max touchée (solde + positions ouvertes) : échec, positions fermées, nouvelle évaluation à 50 000 $.
 * Objectif atteint avec les règles respectées : réussite, nouvelle évaluation. Contrôlé à chaque passage de l'IA (15 min).
 */
const LUCID = { capital: 50_000, target: 3000, maxLoss: 2000, lockAt: 100, bestDay: 0.4, minDays: 2 };
const { cmeDay } = require('./ftmo');
function freshProp(st, now) {
  return { attempt: (st.prop?.attempt || 0) + 1, startT: now, eodHigh: LUCID.capital, floor: LUCID.capital - LUCID.maxLoss, day: cmeDay(now), passes: st.prop?.passes || 0, fails: st.prop?.fails || 0, history: st.prop?.history || [] };
}
/** Gains réalisés par jour de séance CME depuis le début de l'évaluation en cours. */
function propDays(st) {
  const by = {};
  for (const t of st.closed || []) if (t.exitT >= (st.prop?.startT || 0)) { const d = cmeDay(t.exitT); by[d] = (by[d] || 0) + t.pnl; }
  return by;
}
/** État affichable de l'évaluation : { attempt, target, floor, progress, maxUsed, days, bestDayPct, … }. */
function propView(st, unreal = 0) {
  const p = st.prop; if (!p) return null;
  const eq = st.balance + unreal, profit = st.balance - LUCID.capital, days = propDays(st), vals = Object.values(days);
  const best = vals.length ? Math.max(...vals) : 0;
  return { attempt: p.attempt, target: LUCID.capital + LUCID.target, targetPct: 6, progress: Math.max(0, profit) / LUCID.target, floor: p.floor, maxLoss: LUCID.maxLoss,
    maxUsed: Math.max(0, Math.min(1, (p.eodHigh - eq) / LUCID.maxLoss)), days: vals.length, minDays: LUCID.minDays, bestDayPct: profit > 0 ? Math.round((best / profit) * 100) : 0, passes: p.passes, fails: p.fails, equity: eq };
}
async function propStep(st, now, { closePos, msgs, msgClose, mids }) {
  const hl = require('./hyperliquid');
  if (!st.prop) { // passage au compte façon Lucid : nouvelle évaluation à 50 000 $ (les trades d'avant restent dans l'historique)
    for (const c of Object.keys(st.positions || {})) { const px = (await (mids ? mids() : hl.mids(undefined, 'xyz')))[c]; if (px > 0) closePos(st, c, px, now, 'switch to the Lucid-style account'); }
    st.capital = LUCID.capital; st.balance = LUCID.capital; st.prop = freshProp(st, now); st.bench = null;
    msgs.push(`📈 <b>AI stocks</b> now trades a <b>LucidFlex-style 50K evaluation</b>: target +$3,000, max loss $2,000 trailing at the end of each day (locked at $50,100), no daily loss limit, best day ≤ 40% of the profit, 2 trading days minimum.`);
    return;
  }
  const p = st.prop, open = Object.entries(st.positions || {});
  let px = {}; if (open.length) { try { px = await (mids ? mids() : hl.mids(undefined, 'xyz')); } catch { /* positions valorisées à l'entrée */ } }
  const unreal = open.reduce((x, [c, q]) => x + (px[c] > 0 ? (q.side === 'long' ? px[c] - q.entry : q.entry - px[c]) * q.qty : 0), 0);
  // fin de journée (séance CME) : la perte max suit le plus haut solde de fin de journée, bloquée à capital + 100 $
  const day = cmeDay(now);
  if (day !== p.day) { p.eodHigh = Math.max(p.eodHigh, st.balance); p.floor = Math.min(p.eodHigh - LUCID.maxLoss, LUCID.capital + LUCID.lockAt); p.day = day; }
  const v = propView(st, unreal);
  const restart = (won, why) => {
    for (const [c, q] of Object.entries(st.positions || {})) { const tr = closePos(st, c, px[c] > 0 ? px[c] : q.entry, now, won ? 'evaluation passed' : 'max loss hit'); msgs.push(msgClose(tr)); }
    p.history = [...p.history, { attempt: p.attempt, startT: p.startT, endT: now, won, pnl: Math.round(st.balance - LUCID.capital), days: v.days, why }].slice(-30);
    if (won) p.passes++; else p.fails++;
    msgs.push(won ? `🏆 <b>AI stocks</b> passed its LucidFlex-style evaluation #${p.attempt}: ${why}. New evaluation at $50,000.` : `💥 <b>AI stocks</b> failed its LucidFlex-style evaluation #${p.attempt}: ${why}. New evaluation at $50,000.`);
    st.balance = LUCID.capital; st.prop = freshProp(st, now);
  };
  if (v.equity <= p.floor) return restart(false, `equity $${Math.round(v.equity).toLocaleString('en-US')} reached the max loss floor $${Math.round(p.floor).toLocaleString('en-US')}`);
  if (!open.length && st.balance - LUCID.capital >= LUCID.target && v.days >= LUCID.minDays && v.bestDayPct <= LUCID.bestDay * 100) return restart(true, `+$${Math.round(st.balance - LUCID.capital).toLocaleString('en-US')} in ${v.days} trading days, best day ${v.bestDayPct}% of the profit`);
}

/** Ligne /llmstocks : où en est l'évaluation façon Lucid. */
/**
 * 15/12/2026 : marge de risque pour une nouvelle position : (solde − plancher de perte max) × part (LLM_STOCKS_ROOM, 0,9 :
 * 10 % gardés pour les frais et le glissement) moins le risque des positions déjà ouvertes. Avant, l'IA pouvait ouvrir
 * jusqu'à 6 positions dont les stops cumulés dépassaient la marge (111 % le 15/12).
 */
function riskRoom(st, part = 0.9) {
  if (!st.prop) return Infinity;
  const used = Object.values(st.positions || {}).reduce((x, q) => x + (q.risk || 0), 0);
  return (st.balance - st.prop.floor) * part - used;
}
function propLine(st) {
  const v = propView(st); if (!v) return null;
  return `🟣 LucidFlex-style evaluation #${v.attempt}: ${Math.round(v.progress * 100)}% of the +$3,000 target · max loss floor $${Math.round(v.floor).toLocaleString('en-US')} · ${v.days}/${v.minDays} days · best day ${v.bestDayPct}% (≤ 40%) · passed ${v.passes}, failed ${v.fails}`;
}

/** Frais par côté d'un contrat : ceux donnés par Hyperliquid, sinon les derniers connus (01/01/2027). */
const feeOf = (coin, ctx) => ctx?.[coin]?.taker ?? (coin === 'xyz:GOLD' ? 0.0009 : 0.00009);

/** Configuration du profil bourse, à passer à runLlmTrader / report / closeManual de src/llmTrader.js. */
function stocksCfg(cfg) {
  const { system, review } = systems();
  const markets = (cfg.llmStocksMarkets && cfg.llmStocksMarkets.length ? cfg.llmStocksMarkets : ['xyz:GOLD', 'xyz:XYZ100', 'xyz:SP500', 'xyz:NVDA', 'xyz:TSLA', 'xyz:AAPL']);
  const after = {
    llmTrader: cfg.llmStocks !== false, llmCoins: markets, llmFile: 'llm-stocks.json', llmMarksFile: 'llm-stocks-marks.json', llmDex: 'xyz', llmFeeOf: cfg.llmStocksFee >= 0 ? () => cfg.llmStocksFee : feeOf, llmCosts: true, llmMinConf: cfg.llmStocksMinConf ?? 0.45,
    llmSystem: system, llmReviewSystem: review, llmAsset: 'a stock, index or gold perpetual', llmName: nameOf, llmPeers: markets,
    llmNewsFeeds: FEEDS, llmNewsKey: 'market_news_headlines_unverified', llmExtraCtx: sessionCtx, llmIsOpen: isOpen, llmForceClose: forceClose, llmCloseWhy: 'closed before the market close',
    llmTag: '📈 <b>AI stocks', llmTitle: '📈 <b>AI stocks decisions', llmCompare: [], llmProp: propStep, llmPropLine: propLine, llmCapital: LUCID.capital,
    llmRiskRoom: cfg.llmStocksRoom > 0 ? (st) => riskRoom(st, cfg.llmStocksRoom) : null,
  };
  return { ...cfg, llmCoins: markets, llmAfter: after };
}

module.exports = { feeOf, riskRoom, propStep, propView, LUCID, stocksCfg, isOpen, forceClose, sessionCtx, nameOf, FEEDS };
