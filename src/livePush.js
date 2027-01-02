/**
 * État en direct pour la catégorie « Bot » du site (marches-eight.vercel.app) : comptes FTMO et Lucid simulés,
 * positions ouvertes (entrée, SL, TP), derniers trades, refus de l'IA. Envoyé à la fonction Supabase « bot » à chaque
 * passage (au plus toutes les 15 s), sans bloquer le bot. Aucun secret dans l'état.
 * Clé d'écriture : générée par le bot au 1er envoi (data/bot-push-key.json) ; la fonction n'en garde que l'empreinte.
 */
const crypto = require('crypto');
const { activeMarkets } = require('./markets');

const URL_DEFAULT = 'https://glvxxxoxcxsxdnbofgqf.supabase.co/functions/v1/bot';
const SYMBOL = { btc: 'BTC-USD', eth: 'ETH-USD', gold: 'GC=F', nas100: '^NDX', spx: '^GSPC', eurusd: 'EURUSD=X', silver: 'SI=F', dow: '^DJI', russell: '^RUT',
  ...Object.fromEntries(Object.entries(require('./stocks').STOCKS).map(([k, v]) => [k, v.symbol])) };
const r6 = (v) => (Number.isFinite(v) ? Number(v.toPrecision(8)) : null);

/** Compte FTMO / Lucid simulé → objet compact pour le site. */
/** Calls Discord postés (300 derniers), champs publics seulement. */
function callsView(store) {
  const r6 = (v) => (Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null);
  return (store.getMeta?.('discordCalls') || []).filter((c) => c.ok).slice(-300)
    .map((c) => ({ market: c.market, side: c.side, entry: r6(c.entry), sl: r6(c.sl), tp: r6(c.tp), t: c.t, ...(c.end ? { exit: r6(c.exit), r: c.r, why: c.why, end: c.end } : {}) }));
}

function accountView(cfg, store, id, prices, full = false) {
  const { createFtmo, accountOf } = require('./ftmoAccount');
  const A = accountOf(cfg, id);
  if (!A.enabled) return null;
  const f = createFtmo({ cfg, store, account: id });
  if (f.asleep()) return null; // compte Lucid financé à part : seulement quand il existe
  const st = f.status(prices);
  const s = st.s;
  const P = st.program || {};
  const papers = {};
  const tpOf = (p) => {
    papers[p.market] ??= store.loadJson(`${p.market}.json`, null);
    const pos = papers[p.market]?.accounts?.[p.sid]?.position;
    return pos && Math.abs(pos.entryT - p.entryT) < 2 ? pos.tp ?? null : null;
  };
  const rep = cfg.ftmoAi === 'block' ? f.refusedReport(prices) : { n: 0, rows: [] };
  return {
    id: A.id === 'gold' || A.id === 'nas100' ? 'ftmo' : A.id,
    firm: A.firm || 'FTMO',
    tag: A.tag || null,
    ...(require('./ftmoAccount').botsOf(A.firm) ? { bots: require('./ftmoAccount').botsOf(A.firm) } : {}), // Apex : « bots interdits » sur le site
    label: A.label,
    program: P.label || '',
    attempt: s.attempt,
    phase: s.phase,
    capital: s.capital,
    balance: r6(s.balance),
    equity: r6(st.equity),
    realized: r6(st.realized),
    unrealized: r6(st.unrealized),
    target: r6(st.target),
    targetPct: st.targetPct ?? null,
    progress: r6(st.progress),
    dailyLimitPct: Number.isFinite(P.daily) ? P.daily : null,
    dailyFloor: Number.isFinite(P.daily) ? r6(s.dayStart - (s.capital * P.daily) / 100) : null,
    dailyUsed: r6(st.dailyUsed),
    // prop firms : perte du jour qui arrête la journée sans échec (Bulenox, Apex, Tradeify) et délai pour réussir (Apex)
    dayStopUsd: s.phase !== 'funded' && P.dayStopUsd ? P.dayStopUsd : null,
    dayStopFloor: s.phase !== 'funded' && P.dayStopUsd ? r6(s.dayStart - P.dayStopUsd) : null,
    dayStopUsed: s.phase !== 'funded' && P.dayStopUsd ? r6(Math.min(1, Math.max(0, (s.dayStart - st.equity) / P.dayStopUsd))) : null,
    dayStopped: !!(P.dayStopUsd && s.dayStopDay && s.dayStopDay === s.day),
    windowDays: s.phase !== 'funded' && P.windowDays ? P.windowDays : null,
    daysLeft: s.phase !== 'funded' && P.windowDays ? Math.max(0, Math.ceil(P.windowDays - (Date.now() / 1000 - s.startedAt) / 86400)) : null,
    maxLoss: P.maxUsd ? P.maxUsd : (s.capital * (P.max || 10)) / 100,
    maxFloor: r6(st.floor),
    maxUsed: r6(st.maxUsed),
    trailing: !!(P.trailing || P.eod),
    days: (s.days || []).length,
    minDays: P.minDays ?? 4,
    bestDayPct: P.bestDay || 0,
    payoutsMax: P.payout?.max || null,
    maxContracts: st.maxContracts || null,
    split: P.split || 80,
    payouts: s.phase === 'funded' ? { n: s.funded?.payouts?.length || 0, paid: Math.round(s.funded?.paid || 0), trader: Math.round(s.funded?.traderPaid || 0), list: (s.funded?.payouts || []).slice(-20) } : null,
    fillDelaySec: cfg.fillDelaySec || 0,
    open: Object.values(s.open || {}).map((p) => ({
      market: p.market, sid: p.sid, name: p.name, side: p.side, entry: r6(p.entry), sl: r6(p.sl), sl0: r6(p.sl0 ?? p.sl), tp: r6(tpOf(p) ?? p.tp0), entryT: p.entryT, signal: p.signal ? r6(p.signal) : null,
      notional: Math.round(p.notional), n: p.n || null, contract: p.contract || null, risk: Math.round(p.risk || 0),
      pnl: r6(st.openPnl(p)), ai: p.ai ? require('./aiMarket').pctOf(p.ai) : null, ...(Number.isFinite(p.ai?.rank) ? { aiS: 1 } : {}), // aiS : note sur 100 (IA « marché »), sinon chance de gagner en %
    })),
    closed: (s.closed || []).slice(full ? 0 : -150).map((t) => ({
      market: t.market, sid: t.sid, name: t.name, side: t.side, entry: r6(t.entry), exit: r6(t.exit), sl: r6(t.sl), sl0: r6(t.sl0 ?? t.sl), tp: r6(t.tp0), entryT: t.entryT, exitT: t.exitT,
      pnl: Math.round(t.pnl), risk: t.risk ? Math.round(t.risk) : null, reason: t.reason, n: t.n || null,
    })),
    history: (s.history || []).slice(-5),
    // Trades des challenges précédents (archive), les plus récents
    archive: f.archived().slice(full ? 0 : -300).map((t) => ({
      market: t.market, sid: t.sid, name: t.name, side: t.side, entry: r6(t.entry), exit: r6(t.exit), sl: r6(t.sl), sl0: r6(t.sl0 ?? t.sl), tp: r6(t.tp0), entryT: t.entryT, exitT: t.exitT,
      pnl: Math.round(t.pnl), risk: t.risk ? Math.round(t.risk) : null, reason: t.reason, n: t.n || null, attempt: t.attempt,
    })),
    refused: rep.n ? { n: rep.n, closed: rep.closed, closedPnl: Math.round(rep.closedPnl), wins: rep.wins, open: rep.open, openPnl: Math.round(rep.openPnl),
      last: rep.rows.slice(-15).map((r) => ({ market: r.market, sid: r.sid, side: r.side, entry: r6(r.entry), entryT: r.entryT, state: r.state, pnl: Math.round(r.pnl), p: require('./aiMarket').pctOf(r.ai), ...(Number.isFinite(r.ai.rank) ? { s: 1 } : {}) })) } : null,
  };
}

/**
 * Diagnostic (sans secret) : groupe configuré ou non (ID masqué), dernier envoi réussi, dernière erreur, pause,
 * réglages des messages, copies en privé, signaux sautés par les comptes. Permet de trouver d'où vient un souci
 * de notifications sans accès au serveur.
 */
function diagOf(cfg, store) {
  const id = String(cfg.channelId || '');
  const counters = (file) => {
    const s = store.loadJson(file, null);
    return s ? { tooBig: s.tooBig || 0, tooBigBy: s.tooBigBy || {}, tooSmall: s.tooSmall || 0, missed: s.missed || 0, aiRefused: s.aiRefused || 0, skippedHedge: s.skipped || 0, skippedCross: s.skippedCross || 0 } : null;
  };
  return {
    group: {
      set: !!id, id: id ? `${id.slice(0, 4)}…${id.slice(-3)}` : null, lastOk: store.getMeta('channelLastOk') || null,
      lastError: store.getMeta('channelLastError') || null, htmlFallback: store.getMeta('channelHtmlFallback') || null, skippedNoId: store.getMeta('channelSkipped') || 0, moved: !!store.getMeta('channelMoved'),
    },
    paused: !!store.getMeta('paused'),
    tradeMessages: cfg.ftmoTradeMessages !== false,
    publishFtmoOnly: !!cfg.publishFtmoOnly,
    tradeDm: cfg.tradeDm || 'fallback',
    dmTargets: cfg.allowedUserIds?.size || (store.getMeta('firstPrivateUser') ? 1 : 0),
    dmLastOk: store.getMeta('dmLastOk') || null,
    lucidIntradayRisk: cfg.lucidIntradayRisk,
    orderbook: store.getMeta('orderbook') || null,
    server: require('./life').view(store), // mémoire, dernier arrêt imprévu (src/life.js)
    reel: store.getMeta('reelLast') || null, reelLevel: store.getMeta('reelLevel')?.n || 0, // dernière vidéo, et taille réduite ou non (src/tradeReel.js)
    // compteurs de chaque compte simulé (même liste que le recalage des positions : aucun compte oublié)
    ...Object.fromEntries(require('./ftmoAccount').ACCOUNT_FILES.map((f) => [f === 'lucid-funded.json' ? 'lucidFunded' : f === 'ftmo.json' ? 'ftmo' : f.replace(/\.json$/, ''), counters(f)])),
  };
}

/**
 * Le site trace les trades sur des bougies Yahoo : un marché dont les bougies viennent d'OANDA ou de Binance cote
 * avec un écart (or Binance ≈ GC=F − 20 $…). Les prix des trades passés par cette source sont ramenés à l'échelle
 * Yahoo (positions ouvertes : toutes, elles ont été décalées au changement de source ; trades clos : depuis le changement).
 */
function feedOffsets(store, markets) {
  const out = {};
  for (const m of markets) {
    const st = store.loadJson(m.file, {});
    const feed = st.feed || 'yahoo';
    const b = st.feedBasis?.[feed];
    if (feed !== 'yahoo' && Number.isFinite(b) && b) out[m.id] = { b, since: st.feedSwitch?.at || 0 };
  }
  return out;
}
function toChartScale(list, off, open = false) {
  for (const t of list || []) {
    const o = off[t.market];
    if (!o || (!open && !((t.exitT ?? t.entryT) >= o.since))) continue;
    for (const k of ['entry', 'exit', 'sl', 'sl0', 'tp', 'signal']) if (Number.isFinite(t[k])) t[k] = r6(t[k] - o.b);
  }
}

/** Compte « trader LLM » (test paper BTC / ETH / SOL, src/llmTrader.js) au même format que les comptes simulés ; null si le test n'a jamais tourné. */
function llmAccountView(cfg, store, prices, marks = {}, stocks = false, full = false) {
  const L = require('./llmTrader');
  const cfgP = stocks ? require('./llmStocks').stocksCfg(cfg) : cfg;
  const c = { ...L.settings(cfgP, store), ...(cfgP.llmAfter || {}) };
  const st = store.loadJson(stocks ? 'llm-stocks.json' : 'llm.json', null);
  if (!st || !st.startedAt) return null;
  const SHORT = { 'xyz:GOLD': 'gold', 'xyz:XYZ100': 'nas100', 'xyz:SP500': 'spx', 'xyz:SILVER': 'silver' }; // mêmes noms que les graphiques du site : les trades s'y affichent
  const mid = (coin) => (stocks ? SHORT[coin] || coin.replace(/^xyz:/, '').toLowerCase() : coin.toLowerCase());
  if (stocks) prices = {}; // jamais le prix d'un autre marché pour valoriser un contrat Hyperliquid
  const open = Object.entries(st.positions || {}).map(([coin, p]) => {
    const px = marks[coin] || prices[mid(coin)] || p.entry; // prix Hyperliquid (celui des entrées, sorties et stops de l'IA), pas le prix spot Binance des autres comptes
    const pnl = (p.side === 'long' ? px - p.entry : p.entry - px) * p.qty;
    return { market: mid(coin), sid: p.strat?.slug || 'llm', name: p.strat?.name || 'LLM trader', side: p.side, entry: r6(p.entry), sl: r6(p.sl), sl0: r6(p.sl), tp: r6(p.tp), entryT: p.entryT, signal: null, notional: Math.round(p.qty * p.entry), n: null, contract: null, risk: Math.round(p.risk), pnl: r6(pnl), ai: p.conf ? Math.round(p.conf * 100) : null };
  });
  const closed = (st.closed || []).slice(full ? 0 : -150).map((t) => ({ market: mid(t.coin), sid: t.strat?.slug || 'llm', name: t.strat?.name || 'LLM trader', side: t.side, entry: r6(t.entry), exit: r6(t.exit), sl: null, sl0: null, tp: null, entryT: t.entryT, exitT: t.exitT, pnl: Math.round(t.pnl), risk: t.risk ? Math.round(t.risk) : null, reason: t.why, thesis: t.reason || null, idea: t.strat?.idea || null, conf: t.conf ?? null, second: t.second || null, n: null }));
  const unreal = open.reduce((x, p) => x + p.pnl, 0);
  const realized = st.balance - st.capital;
  // IA bourse : évaluation façon LucidFlex 50K (objectif, perte max suiveuse, jours, meilleur jour : src/llmStocks.js)
  const pv = stocks && st.prop ? require('./llmStocks').propView(st, unreal) : null;
  if (pv) return {
    id: 'llmstocks', firm: 'AI stocks', tag: null, label: `LucidFlex 50K · ${c.llmModel.split('/').pop()}`, program: 'LucidFlex evaluation (AI)', attempt: pv.attempt, phase: 'eval', capital: st.capital, balance: r6(st.balance), equity: r6(st.balance + unreal),
    realized: r6(realized), unrealized: r6(unreal), target: pv.target, targetPct: pv.targetPct, progress: r6(pv.progress), dailyLimitPct: null, dailyFloor: null, dailyUsed: 0, dayStopUsd: null, dayStopFloor: null, dayStopUsed: null, dayStopped: false, windowDays: null, daysLeft: null,
    maxLoss: pv.maxLoss, maxFloor: r6(pv.floor), maxUsed: r6(pv.maxUsed), trailing: true, days: pv.days, minDays: pv.minDays, bestDayPct: pv.bestDayPct, payoutsMax: null, maxContracts: null, split: 90, payouts: null, fillDelaySec: 0,
    open, closed: closed.filter((t) => t.exitT >= st.prop.startT), history: [], archive: closed.filter((t) => t.exitT < st.prop.startT), refused: null, enabled: !!c.llmTrader, model: c.llmModel, ai: true, evals: { passes: pv.passes, fails: pv.fails },
  };
  return {
    id: stocks ? 'llmstocks' : 'llm', firm: stocks ? 'AI stocks' : 'LLM', tag: null, label: `${c.llmModel.split('/').pop()} · ${c.llmCoins.map((x) => (c.llmName ? c.llmName(x) : x)).join('/')}`, program: 'Paper test', attempt: 1, phase: 'eval', capital: st.capital, balance: r6(st.balance), equity: r6(st.balance + unreal),
    realized: r6(realized), unrealized: r6(unreal), target: null, targetPct: null, progress: 0, dailyLimitPct: null, dailyFloor: null, dailyUsed: 0, dayStopUsd: null, dayStopFloor: null, dayStopUsed: null, dayStopped: false, windowDays: null, daysLeft: null,
    maxLoss: st.capital, maxFloor: 0, maxUsed: r6(Math.max(0, 1 - (st.balance + unreal) / st.capital)), trailing: false, days: 0, minDays: 0, bestDayPct: 0, payoutsMax: null, maxContracts: null, split: 100, payouts: null, fillDelaySec: 0,
    open, closed, history: [], archive: [], refused: null, enabled: !!c.llmTrader, model: c.llmModel,
  };
}

/** Actions tradées par l'IA bourse sans graphique sur le site (NVDA, AAPL…) : ajoutées à la liste des marchés (bougies Yahoo du site). */
function stockMarkets(markets, accounts, store) {
  const a = accounts.find((x) => x.id === 'llmstocks'); if (!a) return [];
  const have = new Set(markets.map((m) => m.id)), marks = freshMarks(store, 'llm-stocks-marks.json');
  const NAMES = { nvda: 'Nvidia', aapl: 'Apple', tsla: 'Tesla', msft: 'Microsoft', meta: 'Meta', amzn: 'Amazon', googl: 'Alphabet (Google)' };
  const ids = [...new Set([...a.open, ...a.closed].map((x) => x.market))].filter((id) => id && !have.has(id) && /^[a-z]{1,5}$/.test(id));
  return ids.map((id) => ({ id, name: NAMES[id] || id.toUpperCase(), symbol: id.toUpperCase(), price: r6(marks[`xyz:${id.toUpperCase()}`] || null), feed: 'yahoo' }));
}

/** État complet envoyé au site. */
function buildLive(cfg, store, version = '', { withArchive = false, marks = null, full = false } = {}) {
  const markets = activeMarkets(cfg);
  const prices = Object.fromEntries(markets.map((m) => [m.id, store.loadJson(m.file, {}).lastPrice || null]));
  const accounts = ['gold', 'ftmo6', 'ftmo1', 'prime26', 'prime27', 'blitz', 'the5ers1', 'lucid', 'lucid4', 'lucid5', 'lucid6', 'lucid2', 'lucid3', 'lucidf', ...require('./ftmoAccount').PROP_IDS].map((id) => accountView(cfg, store, id, prices, full)).filter(Boolean);
  accounts.push(...require('./votes').views(cfg, store, prices.nas100, { full })); // comptes « vote » : moteur à part
  { const la = llmAccountView(cfg, store, prices, marks || freshMarks(store), false, full); if (la) accounts.push(la); } // test paper du trader LLM (BTC / ETH / SOL)
  { const ls = llmAccountView(cfg, store, prices, freshMarks(store, 'llm-stocks-marks.json'), true, full); if (ls) accounts.push(ls); } // IA bourse (or, indices, actions : src/llmStocks.js)
  const adapt = cfg.autoAdapt ? require('./adapt').summary(cfg, store) : '';
  // Trades paper des stratégies suivies (tous marchés, depuis le démarrage), 500 les plus récents
  // (comptes FTMO et Lucid : l'analyse du dimanche lit aussi les stratégies propres à Lucid)
  const followed = new Set([...(cfg.ftmoStrategies || []), ...(cfg.ftmoNasStrategies || []), ...(cfg.lucidIntradayStrategies || []),
    ...(cfg.lucidDailyStrategies || []), ...(cfg.lucidFundedStrategies || []), ...(cfg.lucidEvalGold || []), ...(cfg.trialStrategies || [])]);
  const paper = [];
  for (const m of markets) {
    const st = store.loadJson(m.file, null);
    for (const [sid, acc] of Object.entries(st?.accounts || {})) {
      if (!followed.has(`${m.id}:${sid}`)) continue;
      for (const t of acc.closed || []) paper.push({ market: m.id, sid, side: t.side, entry: r6(t.entry), exit: r6(t.exit), sl: r6(t.initSl ?? t.sl), tp: r6(t.tp), entryT: t.entryT, exitT: t.exitT, pnlPct: r6(t.pnlPct), reason: t.reason });
    }
  }
  paper.sort((a, b) => a.exitT - b.exitT);
  const off = feedOffsets(store, markets);
  for (const a of accounts) {
    toChartScale(a.open, off, true);
    toChartScale(a.closed, off);
    toChartScale(a.archive, off);
    toChartScale(a.refused?.last, off);
  }
  toChartScale(paper, off);
  // Archive des challenges précédents : envoyée à part (buildArchive) ; ici seulement leur nombre par compte
  if (!withArchive) for (const a of accounts) { a.archiveN = a.archive.length; a.archive = []; }
  // Compte Solana à 100 € (paper) : un compte de 100 € par stratégie, gains réinvestis
  const solM = markets.find((m) => m.id === 'sol');
  const solSt = solM ? store.loadJson(solM.file, null) : null;
  const sol = solM && solSt ? {
    start: solM.startCapital, currency: solM.currency || '€', price: r6(solSt.lastPrice),
    strategies: solM.strategies.map((sid) => {
      const acc = solSt.accounts?.[sid] || {};
      const pos = acc.position;
      const cap = acc.capital ?? solM.startCapital;
      const unr = pos && solSt.lastPrice ? pos.size * (pos.side === 'long' ? 1 : -1) * (solSt.lastPrice / pos.entry - 1) : 0;
      const name = require('./solStrats').SOL.find((x) => x.id === sid)?.name || sid;
      return {
        sid, name, capital: r6(cap), equity: r6(cap + unr), unrealized: r6(unr),
        open: pos ? { side: pos.side, entry: r6(pos.entry), sl: r6(pos.sl), tp: r6(pos.tp), entryT: pos.entryT, size: r6(pos.size) } : null,
        closed: (acc.closed || []).slice(-100).map((t) => ({ side: t.side, entry: r6(t.entry), exit: r6(t.exit), entryT: t.entryT, exitT: t.exitT, pnl: r6(t.pnlUsd), pnlPct: r6(t.pnlPct), reason: t.reason })),
      };
    }),
  } : null;
  return {
    v: 1,
    at: Date.now(),
    version: version || require('./version').version(),
    diag: diagOf(cfg, store),
    markets: [...markets.map((m) => ({ id: m.id, name: m.id === 'nas100' ? 'Nasdaq 100' : m.name, symbol: SYMBOL[m.id] || null, price: r6(Number.isFinite(prices[m.id]) && off[m.id] ? prices[m.id] - off[m.id].b : prices[m.id]), feed: store.loadJson(m.file, {}).feed || 'yahoo', ...(off[m.id] ? { basis: r6(off[m.id].b) } : {}), ...(store.loadJson(m.file, {}).synthetic ? { synthetic: true } : {}) })), ...stockMarkets(markets, accounts, store)],
    accounts,
    ai: cfg.ftmoAi,
    adapt,
    paper: paper.slice(-500),
    aiScore: cfg.autoAdapt ? require('./adapt').aiScore(store.loadJson('ai-samples.json', []), require('./aiMarket').versionOf(cfg)) : null,
    sol,
    crypto: cfg.cryptoAcct ? require('./cryptoAcct').view(store) : null, // compte crypto à part (100 €, 24 h/24)
    portfolio: cfg.portfolioEnabled ? require('./personalPortfolio').view(store) : null,
    // Journal des calls Discord acceptés (src/discordFollow.js) pour l'onglet « Calls Discord » du site : sans numéro de message ni de salon
    calls: callsView(store),
  };
}

let lastPush = 0;
let lastError = '';
/** Clé d'écriture du bot (générée une fois). */
function keyOf(store) {
  let k = store.loadJson('bot-push-key.json', null)?.key;
  if (!k) {
    k = crypto.randomBytes(32).toString('base64url');
    store.saveJson('bot-push-key.json', { key: k, createdAt: new Date().toISOString() });
  }
  return k;
}

/** Prix Hyperliquid enregistrés par pushLive (moins de 3 min), pour valoriser les positions de l'IA au même prix que ses entrées. */
function freshMarks(store, file = 'llm-marks.json') {
  try { const m = store.loadJson(file, null); return m && Date.now() - m.at < 180_000 ? m.px : {}; } catch { return {}; }
}
/** Envoie l'état (au plus toutes les 15 s) ; ne lève jamais d'erreur. Retourne true si envoyé. */
async function pushLive(cfg, store, { now = Date.now(), version = '', fetchImpl = globalThis.fetch } = {}) {
  if (!cfg.livePush || !fetchImpl) return false;
  if (now - lastPush < 15_000) return false;
  lastPush = now;
  try {
    let marks = null;
    try { if (cfg.llmTrader || store.loadJson('llm.json', null)) { marks = await require('./hyperliquid').mids(); store.saveJson('llm-marks.json', { at: Date.now(), px: marks }); } } catch { /* repli : dernier prix connu */ }
    try { if (store.loadJson('llm-stocks.json', null)) store.saveJson('llm-stocks-marks.json', { at: Date.now(), px: await require('./hyperliquid').mids(undefined, 'xyz') }); } catch { /* repli : dernier prix connu */ }
    const live = buildLive(cfg, store, version, { marks });
    live.events = trackEvents(store, live.accounts, now);
    // diagnostic de l'envoi de l'archive (lisible sur le site, sans accès à la console du serveur)
    live.diag.archive = { ok: lastArchive > 0 && !lastArchiveError, at: lastArchive || null, error: lastArchiveError || null };
    live.diag.trades = { ok: lastTrades > 0 && !lastTradesError, error: lastTradesError || null };
    const body = JSON.stringify(live);
    const res = await fetchImpl(`${cfg.livePushUrl || URL_DEFAULT}?action=put&slot=main`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-bot-key': keyOf(store) }, body, signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 120)}`);
    // Archive : toutes les 10 minutes (emplacement à part, lu par le site seulement pour l'historique)
    if (now - lastArchive > 600_000) {
      let archBody;
      try { archBody = JSON.stringify(buildArchive(cfg, store, version)); } catch (err) { archBody = null; lastArchiveError = `construction : ${String(err.message || err).slice(0, 160)}`; lastArchive = now - 480_000; }
      if (archBody) {
      const ra = await fetchImpl(`${cfg.livePushUrl || URL_DEFAULT}?action=put&slot=archive`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-bot-key': keyOf(store) }, body: archBody, signal: AbortSignal.timeout(30000),
      }).catch((err) => ({ ok: false, status: 0, text: async () => String(err.message || err) }));
      if (ra.ok) { if (lastArchiveError) console.log('[interface] archive envoyée de nouveau'); lastArchiveError = ''; lastArchive = now; }
      else {
        // échec : message dans la console (une fois par erreur différente), nouvel essai dans 2 minutes
        const msg = `HTTP ${ra.status} ${(await ra.text().catch(() => '')).slice(0, 120)} (${Math.round(archBody.length / 1024)} Ko)`;
        if (msg !== lastArchiveError) console.warn(`[interface] envoi de l'archive impossible : ${msg}`);
        lastArchiveError = msg; lastArchive = now - 480_000;
      }
      }
    }
    // Historique complet (table des trades) : toutes les 5 minutes, seulement les nouveaux trades
    if (now - lastTrades > 300_000) {
      lastTrades = now;
      try { await pushTrades(cfg, store, { version, fetchImpl }); if (lastTradesError) console.log('[interface] historique des trades envoyé de nouveau'); lastTradesError = ''; }
      catch (err) { const msg = String(err.message || err).slice(0, 160); if (msg !== lastTradesError) console.warn(`[interface] envoi de l'historique des trades impossible : ${msg}`); lastTradesError = msg; lastTrades = now - 180_000; }
    }
    if (lastError) console.log('[interface] envoi rétabli');
    lastError = '';
    return true;
  } catch (err) {
    const msg = String(err.message || err);
    if (msg !== lastError) console.warn(`[interface] envoi de l'état impossible : ${msg}`);
    lastError = msg;
    return false;
  }
}
/**
 * Archive des trades des challenges précédents, par compte (emplacement « archive » de la fonction, ≤ 400 Ko) :
 * les plus récents d'abord gardés, réduits jusqu'à tenir dans la limite.
 */
function buildArchive(cfg, store, version = '') {
  const full = buildLive(cfg, store, version, { withArchive: true });
  let keep = 300, out;
  do {
    out = { v: 1, at: Date.now(), accounts: Object.fromEntries(full.accounts.map((a) => [a.id, a.archive.slice(-keep)])) };
    keep = Math.floor(keep * 0.7);
  } while (JSON.stringify(out).length > 380_000 && keep > 5);
  return out;
}

/**
 * Historique complet (table Supabase marches.bot_trades, lue par le site compte par compte) : tous les trades fermés,
 * sans les limites de l'état (150 derniers) ni de l'archive (380 Ko). Retourne [{ acct, t }].
 */
function buildTrades(cfg, store, version = '') {
  const full = buildLive(cfg, store, version, { withArchive: true, full: true });
  const out = [];
  for (const a of full.accounts) {
    for (const t of a.closed) out.push({ acct: a.id, t: { ...t, attempt: t.attempt ?? a.attempt } });
    for (const t of a.archive) out.push({ acct: a.id, t });
  }
  return out;
}
/**
 * Envoie les trades fermés depuis le dernier envoi réussi (curseur par compte dans data/trades-sync.json ; le 1er envoi
 * reprend tout l'historique), par paquets de 300 Ko au plus. Un trade déjà envoyé est seulement remplacé.
 */
async function pushTrades(cfg, store, { version = '', fetchImpl = globalThis.fetch } = {}) {
  const cur = store.loadJson('trades-sync.json', {}) || {};
  const todo = buildTrades(cfg, store, version).filter(({ acct, t }) => Number.isFinite(t.exitT) && t.exitT >= (cur[acct] || 0));
  if (!todo.length) return 0;
  const chunks = []; let c = [], size = 0;
  for (const x of todo) {
    const n = JSON.stringify(x).length + 1;
    if (c.length && size + n > 300_000) { chunks.push(c); c = []; size = 0; }
    c.push(x); size += n;
  }
  if (c.length) chunks.push(c);
  for (const part of chunks) {
    const r = await fetchImpl(`${cfg.livePushUrl || URL_DEFAULT}?action=trades_put`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-bot-key': keyOf(store) }, body: JSON.stringify({ trades: part }), signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text().catch(() => '')).slice(0, 120)}`);
    for (const { acct, t } of part) cur[acct] = Math.max(cur[acct] || 0, t.exitT);
    store.saveJson('trades-sync.json', cur);
  }
  return todo.length;
}

/**
 * Événements des comptes à annoncer (notifications du site) : évaluation réussie, compte perdu, retrait.
 * Comparaison avec l'état précédent gardé dans data/live-events.json ; les 30 derniers sont envoyés au site.
 */
function trackEvents(store, accounts, now = Date.now()) {
  const st = store.loadJson('live-events.json', { snap: {}, list: [] });
  const t = Math.floor(now / 1000);
  for (const a of accounts) {
    const cur = { phase: a.phase, attempt: a.attempt, payouts: a.payouts?.n || 0 };
    const prev = st.snap[a.id];
    st.snap[a.id] = cur;
    if (!prev) continue; // 1er passage : pas d'annonce
    const base = { acct: a.id, firm: a.firm, label: a.label, t };
    if (cur.attempt > prev.attempt) st.list.push({ ...base, kind: 'failed', id: `${a.id}-failed-${cur.attempt}`, attempt: prev.attempt });
    else if (cur.phase === 'funded' && prev.phase !== 'funded') st.list.push({ ...base, kind: 'funded', id: `${a.id}-funded-${cur.attempt}` });
    else if (cur.phase !== prev.phase) st.list.push({ ...base, kind: 'passed', id: `${a.id}-passed-${cur.attempt}-${cur.phase}`, phase: cur.phase });
    if (cur.payouts > prev.payouts) {
      const last = a.payouts?.list?.[a.payouts.list.length - 1];
      st.list.push({ ...base, kind: 'payout', id: `${a.id}-payout-${cur.payouts}`, amount: Math.round(last?.trader ?? last?.amount ?? 0) });
    }
  }
  st.list = st.list.slice(-30);
  store.saveJson('live-events.json', st);
  return st.list;
}

let lastArchive = 0;
let lastArchiveError = '';
let lastTrades = 0;
let lastTradesError = '';
const resetThrottle = () => { lastPush = 0; lastArchive = 0; lastTrades = 0; };

module.exports = { callsView, feedOffsets, toChartScale, buildLive, buildArchive, buildTrades, pushTrades, trackEvents, pushLive, keyOf, resetThrottle, SYMBOL };
