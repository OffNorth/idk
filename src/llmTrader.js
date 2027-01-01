/**
 * Trader LLM (test paper, argent fictif) : un modèle hébergé par NVIDIA (API NIM, compatible OpenAI) regarde BTC, ETH et
 * SOL toutes les LLM_EVERY_MIN minutes et répond en JSON : acheter, vendre, rien faire ou fermer, avec son stop (en ATR)
 * et son objectif (en R). Le bot applique la décision sur un compte simulé à part (frais Hyperliquid, risque fixe par trade,
 * stop et objectif contrôlés avec les bougies 5 min). Aucun ordre réel : aucune clé de courtier, aucun argent.
 *
 *   Clé de build.nvidia.com (nvapi-…) : commande Telegram /llmkey nvapi-… (le message est effacé, la clé est testée puis gardée dans
 *   llm-key.json sur le serveur, hors sauvegarde) ou NVIDIA_API_KEY dans le .env (prioritaire)
 *   LLM_TRADER=1     active le test (0 par défaut)
 *   LLM_MODEL        modèle (défaut mistralai/mistral-large-4-1t-a52b)
 *   LLM_COINS        BTC,ETH,SOL    LLM_EVERY_MIN 15    LLM_RISK_PCT 1    LLM_CAPITAL 50000    LLM_MIN_CONF 0.55
 *   LLM_UNTIL        date ISO de fin du test (ex. 2026-12-07T22:00:00Z) : plus de nouvelle position après
 * Données de marché : API publique Hyperliquid (sans clé). La clé n'est envoyée qu'à integrate.api.nvidia.com.
 */
const hl = require('./hyperliquid');

const URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const FILE = 'llm.json';
const fileOf = (cfg) => cfg.llmFile || FILE; // compte « bourse » : llm-stocks.json (src/llmStocks.js)
/** Nom lisible d'un marché : 'xyz:NVDA' → 'NVDA' (profil bourse : cfg.llmName). */
const nameOf = (cfg, coin) => (cfg && cfg.llmName ? cfg.llmName(coin) : coin);
const FEE = 0.00045; // taker Hyperliquid, à l'entrée et à la sortie
const SLIP = 0.0002;
const MAX_LEV = 3;
const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const usd = (v) => `${v < -0.005 ? '−' : v > 0.005 ? '+' : ''}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: v > 100 || v < -100 ? 0 : 2 })}`;
const fmtPx = (p) => (p >= 1000 ? p.toFixed(0) : p >= 100 ? p.toFixed(1) : p.toFixed(2));

const emaOf = (a, n) => { const k = 2 / (n + 1); let e = a[0]; for (const x of a) e = x * k + e * (1 - k); return e; };
function rsiOf(c, n = 14) {
  if (c.length <= n) return 50;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(0, d)) / n; l = (l * (n - 1) + Math.max(0, -d)) / n; }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
function atrOf(b, n = 14) {
  if (b.length < 2) return 0;
  const tr = b.slice(1).map((x, i) => Math.max(x.h - x.l, Math.abs(x.h - b[i].c), Math.abs(x.l - b[i].c)));
  return emaOf(tr.slice(-n * 3), n);
}

const EN = require('./strategies.en.json');
const MODEL_SKIP = /embed|rerank|clip|parse|guard|reward|retriev|safety|asr|tts|diffusion|stable|flux|vila|ising|riva|fuyu|paligemma|neva|kosmos|cosmos|segment|ocr|nv-|nemoretriever/i;
const KEYFILE = 'llm-key.json'; // clé saisie dans Telegram (/llmkey) : dossier data du serveur, exclue de la sauvegarde
/** Clé et interrupteur effectifs : le .env prime, sinon la clé enregistrée avec /llmkey. */
function settings(cfg, store) {
  const f = store.loadJson(KEYFILE, {}) || {};
  return { ...cfg, nvidiaKey: cfg.nvidiaKey || f.key || '', llmTrader: cfg.llmTrader || f.on === true, llmModel: f.model || cfg.llmModel, llmTimeoutSec: f.timeout || cfg.llmTimeoutSec, llmFallbackModel: f.fallback !== undefined ? f.fallback : cfg.llmFallbackModel, llmNotify: f.notify || cfg.llmNotify || 'all', llmSafety: f.safety !== undefined ? !!f.safety : cfg.llmSafety !== false, llmCompare: (Array.isArray(f.compare) ? f.compare : cfg.llmCompare || []).filter((m) => m && m !== (f.model || cfg.llmModel)).slice(0, 3) };
}
/** /llmkey : enregistre (après un essai réel auprès de NVIDIA), coupe ou efface la clé. Retourne le texte de réponse. */
async function setKey(cfg, store, arg, fetcher = fetch) {
  const a = String(arg || '').trim();
  const f = store.loadJson(KEYFILE, {}) || {};
  if (/^(off|stop)$/i.test(a)) { store.saveJson(KEYFILE, { ...f, on: false }); return '🧠 LLM trader <b>stopped</b> (open positions stay until their stop or target). /llmkey on to resume.'; }
  if (/^on$/i.test(a)) { if (!settings(cfg, store).nvidiaKey) return '🧠 No key saved yet: send <code>/llmkey nvapi-…</code>'; store.saveJson(KEYFILE, { ...f, on: true }); return '🧠 LLM trader <b>on</b>. /llm for the state.'; }
  if (/^reset$/i.test(a)) { // 06/12/2026 : compte IA remis à zéro (capital de départ, test archivé, stratégies de l'utilisateur gardées)
    const s0 = settings(cfg, store), old = loadState(s0, store); store.saveJson(`llm-archive-${Math.floor(Date.now() / 1000)}.json`, old);
    store.saveJson(FILE, { capital: s0.llmCapital, balance: s0.llmCapital, startedAt: 0, positions: {}, closed: [], decisions: [], lastTick: 0, lastError: null, userStrats: old.userStrats || [] });
    return `🧠 AI account reset: $${Math.round(s0.llmCapital)} again, no position, safety stop cleared, risk ${s0.llmRiskPct}% per trade (about $${Math.round(s0.llmCapital * s0.llmRiskPct / 100)}). Old results archived on the server (${old.closed?.length || 0} trades).`;
  }
  if (/^notify\s+(all|trades|off)$/i.test(a)) { const m = a.split(/\s+/)[1].toLowerCase(); store.saveJson(KEYFILE, { ...f, notify: m }); return `🧠 AI messages: <b>${m}</b> (${m === 'all' ? 'every decision with its reason, trade or not' : m === 'trades' ? 'only trades opened and closed' : 'no message from the AI trader except errors'}).`; }
  if (/^safety(\s+(on|off|resume))?$/i.test(a)) {
    const m = (a.split(/\s+/)[1] || '').toLowerCase(), s0 = settings(cfg, store);
    if (m === 'on' || m === 'off') { store.saveJson(KEYFILE, { ...f, safety: m === 'on' }); return m === 'on' ? `🛡 Safety stop <b>on</b>: pause until 00:00 UTC after a loss of ${s0.llmDayLossPct}% of the capital in a day, or ${s0.llmMaxLosses} losing trades in a row.` : '🛡 Safety stop <b>off</b>: the AI can keep losing without a pause.'; }
    // 09/12/2026 : la pause de l'IA bourse (llm-stocks.json) se lève aussi, l'état affiche les deux comptes
    const SF = 'llm-stocks.json', stS = store.loadJson(SF, null), now = Math.floor(Date.now() / 1000);
    if (m === 'resume') {
      const st = loadState(s0, store); st.pausedUntil = 0; st.pauseWhy = null; st.safetyResetT = now; store.saveJson(FILE, st);
      if (stS) { stS.pausedUntil = 0; stS.pauseWhy = null; stS.safetyResetT = now; store.saveJson(SF, stS); }
      return `🛡 Pause lifted${stS ? ' (AI crypto and AI stocks)' : ''}: the AI can open trades again (the loss count restarts from now).`;
    }
    const st = loadState(s0, store);
    const line = (name, x) => (x && x.pausedUntil > now ? `⏸ ${name} PAUSED until 00:00 UTC — ${esc(x.pauseWhy || '')}.` : `${name}: not paused.`);
    const paused = st.pausedUntil > now || (stS && stS.pausedUntil > now);
    return `🛡 Safety stop: <b>${s0.llmSafety ? 'on' : 'off'}</b> (${s0.llmDayLossPct}% daily loss or ${s0.llmMaxLosses} losses in a row). ${line('AI crypto', st)}${stS ? ` ${line('AI stocks', stS)}` : ''}${paused ? ' <code>/llmkey safety resume</code> to lift.' : ''}`;
  }
  if (/^compare(\s+.*)?$/i.test(a)) {
    const rest = a.replace(/^compare\s*/i, '').trim();
    if (!rest) { const c = settings(cfg, store).llmCompare; return c.length ? `🧠 Models compared with <code>${esc(settings(cfg, store).llmModel)}</code>: ${c.map((m) => `<code>${esc(m)}</code>`).join(', ')}. Results: /llm. Stop: <code>/llmkey compare off</code>` : '🧠 No model compared. <code>/llmkey compare model-a,model-b</code> (3 max): each one trades its own paper account on the same data, with no message, results in /llm and in the evening AI report.'; }
    if (/^(off|none|stop)$/i.test(rest)) { store.saveJson(KEYFILE, { ...f, compare: [] }); return '🧠 Model comparison off (their results stay in /llm).'; }
    const list = [...new Set(rest.split(/[\s,]+/).filter(Boolean))].slice(0, 3);
    store.saveJson(KEYFILE, { ...f, compare: list });
    return `🧠 Comparing ${list.map((m) => `<code>${esc(m)}</code>`).join(', ')} with the main model. Each one gets its own paper account and the same data every pass (more NVIDIA calls: ${list.length + 1}× per crypto). Results: /llm.`;
  }
  if (/^fallback\s+\S+/i.test(a)) { const m = a.split(/\s+/)[1]; store.saveJson(KEYFILE, { ...f, fallback: /^(off|none)$/i.test(m) ? '' : m }); return /^(off|none)$/i.test(m) ? '🧠 Backup model: off.' : `🧠 Backup model set to <code>${esc(m)}</code> (used when the main model is overloaded).`; }
  if (/^timeout\s+\d+$/i.test(a)) { const n = Math.min(900, Math.max(30, +a.split(/\s+/)[1])); store.saveJson(KEYFILE, { ...f, timeout: n }); return `🧠 Model timeout set to <b>${n} s</b> (30 to 900).`; }
  if (/^(test|speed|speedtest)$/i.test(a)) {
    const key = settings(cfg, store).nvidiaKey; if (!key) return '🧠 No key saved yet: send <code>/llmkey nvapi-…</code>';
    try {
      const r = await fetcher('https://integrate.api.nvidia.com/v1/models', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) return `❌ NVIDIA ${r.status} while listing the models.`;
      const ids = ((await r.json())?.data || []).map((m) => m.id).filter((id) => !MODEL_SKIP.test(id) && /instruct|chat|-it\b|nano|mini|small|flash|\d+b\b/i.test(id) && !/(70|72|90|120|235|253|340|405|480)b|\b1t\b|large|ultra|maverick|kimi|deepseek|r1\b/i.test(id)).slice(0, 12);
      if (!ids.length) return '🧠 No small chat model found on your key.';
      const t0 = () => Date.now();
      const out = await Promise.all(ids.map(async (id) => {
        const s0 = t0();
        try { const txt = await askModel({ ...settings(cfg, store), llmModel: id, llmTimeoutSec: 40 }, { ping: 'Reply with {"action":"flat","confidence":0}' }, fetcher, { strict: true, maxTokens: 300 }); return { id, ms: t0() - s0, ok: /\{[\s\S]*\}/.test(txt) }; }
        catch (e) { return { id, ms: t0() - s0, ok: false, err: e.status || (/abort|timeout/i.test(e.message) ? 'timeout' : 'error') }; }
      }));
      out.sort((x, y) => (y.ok - x.ok) || (x.ms - y.ms));
      return `🧠 <b>Speed test</b> (tiny question, 40 s max)\n${out.map((x) => `${x.ok ? '✅' : '❌'} <code>${esc(x.id)}</code> ${x.ok ? `${(x.ms / 1000).toFixed(1)} s` : esc(String(x.err || 'bad answer'))}`).join('\n')}\n\nPick: <code>/llmkey model &lt;name&gt;</code> then <code>/llmkey on</code>. Fast + valid JSON = good for a 15-minute decision.`;
    } catch (e) { return `❌ Speed test failed: ${esc(String(e.message).slice(0, 120))}`; }
  }
  if (/^models?$/i.test(a)) {
    const key = settings(cfg, store).nvidiaKey; if (!key) return '🧠 No key saved yet: send <code>/llmkey nvapi-…</code>';
    try {
      const r = await fetcher('https://integrate.api.nvidia.com/v1/models', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) return `❌ NVIDIA ${r.status} while listing the models.`;
      const ids = ((await r.json())?.data || []).map((m) => m.id).filter((id) => !MODEL_SKIP.test(id)).sort();
      return `🧠 <b>${ids.length} chat-type models</b> on your key (a few may still be slow or unavailable). Current: <code>${esc(settings(cfg, store).llmModel)}</code>\n<code>${ids.slice(0, 60).map(esc).join('\n')}</code>\n\nPick: <code>/llmkey model &lt;name&gt;</code> then <code>/llmkey on</code>`;
    } catch (e) { return `❌ Could not list the models: ${esc(String(e.message).slice(0, 120))}`; }
  }
  if (/^model\s+\S+/i.test(a)) { const m = a.split(/\s+/)[1]; store.saveJson(KEYFILE, { ...f, model: m }); return `🧠 Model set to <code>${esc(m)}</code>. Then <code>/llmkey on</code>. List of models: <code>/llmkey models</code>`; }
  if (/^(delete|remove|clear)$/i.test(a)) { store.saveJson(KEYFILE, { on: false, model: f.model }); return '🧠 Key deleted, LLM trader off.'; }
  if (!a) return `🧠 Key: ${settings(cfg, store).nvidiaKey ? 'saved ✅' : 'none'} · trader ${settings(cfg, store).llmTrader ? 'on' : 'off'}\nSend <code>/llmkey nvapi-…</code> to save it (your message is deleted right away), <code>/llmkey off</code>, <code>/llmkey on</code> or <code>/llmkey delete</code>.`;
  if (!/^nvapi-[\w-]{20,}$/.test(a)) return '❌ That does not look like an NVIDIA key (it starts with <code>nvapi-</code>). Nothing saved.';
  try { await askModel({ ...settings(cfg, store), nvidiaKey: a }, { ping: 'Reply with {"action":"flat","confidence":0}' }, fetcher); }
  catch (err) {
    // 404 / 410 : la clé passe mais le modèle n'existe plus → on garde la clé et on demande un autre modèle
    if (err.status === 404 || err.status === 410) { store.saveJson(KEYFILE, { ...f, key: a, on: false }); return `⚠️ Key saved, but the model <code>${esc(settings(cfg, store).llmModel)}</code> is no longer available. Pick one with <code>/llmkey model &lt;name&gt;</code> (list: <code>/llmkey models</code>), then <code>/llmkey on</code>.`; }
    return `❌ NVIDIA refused the key: ${esc(String(err.message).replace(a, '***').slice(0, 160))}\nNothing saved.`;
  }
  store.saveJson(KEYFILE, { ...f, key: a, on: true });
  return `✅ Key saved and tested. LLM trader <b>on</b> (${cfg.llmCoins.join(', ')}, every ${cfg.llmEveryMin} min, paper). /llm for the state, /llmkey off to stop.`;
}

const loadState = (cfg, store) => {
  const st = store.loadJson(fileOf(cfg), null) || { capital: cfg.llmCapital, balance: cfg.llmCapital, startedAt: 0, positions: {}, closed: [], decisions: [], lastTick: 0, lastError: null };
  // capital changé dans la configuration : le solde suit (historique gardé)
  if (cfg.llmCapital && st.capital !== cfg.llmCapital) { st.balance += cfg.llmCapital - st.capital; st.capital = cfg.llmCapital; }
  return st;
};

/** Résultats par stratégie nommée par le modèle (R moyen, nombre de trades), les plus tradées d'abord. */
function stratStats(st) {
  const by = new Map();
  for (const t of st.closed || []) { const k = t.strat?.slug || 'unnamed'; const x = by.get(k) || { name: t.strat?.name || 'unnamed', family: t.strat?.family || 'other', n: 0, r: 0, pnl: 0 }; x.n++; x.r += t.r; x.pnl += t.pnl; by.set(k, x); }
  return [...by.values()].map((x) => ({ ...x, avgR: x.r / x.n })).sort((a, b) => b.n - a.n);
}

/** Intérêt ouvert gardé à chaque passage (8 h) pour mesurer sa variation sur 1 h et 4 h : { open_interest_change_1h_pct, open_interest_change_4h_pct }. */
function oiTrack(store, coin, ctxAll, now) {
  const c = ctxAll?.[coin]; if (!c || !(c.openInterest > 0)) return {};
  const f = 'llm-oi.json', all = store.loadJson(f, {}) || {}, ser = (all[coin] || []).filter(([t]) => t > now - 8 * 3600);
  const out = {}, at = (sec) => ser.filter(([t]) => t <= now - sec * 0.85).slice(-1)[0];
  for (const [k, sec] of [['1h', 3600], ['4h', 14400]]) { const p = at(sec); if (p && p[1] > 0) out[`open_interest_change_${k}_pct`] = +(((c.openInterest / p[1]) - 1) * 100).toFixed(2); }
  if (!ser.length || now - ser[ser.length - 1][0] >= 240) { all[coin] = [...ser, [now, c.openInterest]]; try { store.saveJson(f, all); } catch { /* facultatif */ } }
  return out;
}
/** Positionnement du marché (public, Hyperliquid) : financement récent et des autres plateformes, variation de l'intérêt ouvert. Chaque morceau est facultatif. */
async function positioning(coin, ctxAll, store, now) {
  const out = { ...oiTrack(store, coin, ctxAll, now) };
  const [fh, pf] = await Promise.all([hl.fundingHistory(coin).catch(() => null), hl.predictedFundings().catch(() => null)]);
  if (fh) out.funding_last_24h = fh;
  const p = pf?.[coin]; if (p && (p.binance != null || p.bybit != null)) out.funding_other_venues_annualized_pct = { hyperliquid: p.hl, binance: p.binance, bybit: p.bybit };
  return out;
}

/** Données de marché en plus des bougies : financement, intérêt ouvert, prime, carnet (Hyperliquid, public) et stratégies classiques du bot sur la même crypto. */
function extrasOf(coin, ctxAll, bk, store) {
  const out = {};
  const c = ctxAll?.[coin];
  if (c) Object.assign(out, {
    funding_rate_per_hour_pct: +(c.funding * 100).toFixed(5), funding_annualized_pct: +(c.funding * 24 * 365 * 100).toFixed(1), funding_note: Math.abs(c.funding * 24 * 365 * 100 - 10.95) < 1.5 ? 'about 11% a year is the NEUTRAL default of Hyperliquid, not crowded longs: only a clearly higher or negative value is a signal' : 'away from the neutral 11% a year default', open_interest_usd_m: +((c.openInterest * c.markPx) / 1e6).toFixed(1),
    premium_vs_oracle_pct: +(c.premium * 100).toFixed(3), day_volume_usd_m: +(c.dayNtlVlm / 1e6).toFixed(0), change_vs_prev_day_pct: c.prevDayPx ? +((c.markPx / c.prevDayPx - 1) * 100).toFixed(2) : null });
  if (bk) Object.assign(out, { order_book_imbalance_top10: +bk.imbalance.toFixed(2), spread_bps: +bk.spreadBps.toFixed(2) });
  try {
    const classic = [];
    const accs = store.loadJson(`${coin.toLowerCase()}.json`, {})?.accounts || {};
    for (const [sid, a] of Object.entries(accs)) classic.push({ strategy: sid, ...(EN[sid] ? { name: EN[sid][0], rule: EN[sid][1] } : {}), open_position: a.position ? `${a.position.side} @ ${a.position.entry}` : null, last_trades_pct: (a.closed || []).slice(-3).map((t) => +(t.pnlPct ?? 0).toFixed(2)) });
    if (classic.length) out.bot_classic_strategies_for_context_only = classic;
  } catch { /* pas de stratégie classique sur cette crypto */ }
  return out;
}

/** /llmstrat : le patron donne une stratégie à tester au modèle (liste, ajout, effacement). */
function userStrat(cfg, store, arg) {
  const a = String(arg || '').trim(), st = loadState(cfg, store); st.userStrats = st.userStrats || [];
  const list = () => (st.userStrats.length ? st.userStrats.map((x, i) => `${i + 1}. ${esc(x)}`).join('\n') : 'none yet');
  if (/^(clear|delete|reset)$/i.test(a)) { st.userStrats = []; store.saveJson(fileOf(cfg), st); return '🧠 Your strategies for the LLM trader: cleared.'; }
  if (!a) return `🧠 <b>Strategies you gave the LLM trader</b>\n${list()}\n\nAdd one: <code>/llmstrat buy the first pullback to EMA20 after a 4h breakout</code> · <code>/llmstrat clear</code>`;
  if (a.length < 12) return '❌ Describe the rule in a full sentence (entry, when to avoid, stop idea).';
  st.userStrats.push(a.replace(/[<>]/g, '').slice(0, 300)); st.userStrats = st.userStrats.slice(-10); store.saveJson(fileOf(cfg), st);
  return `✅ Strategy added (${st.userStrats.length}/10). The model will test it when the market fits and say so in its reasoning.\n${list()}`;
}

const DAY_SYSTEM = 'You write the end-of-day summary of a PAPER-TRADING bot (fake money) for its owner, in English, for a Telegram message. You get the numbers of the day (simulated prop-firm accounts: result, trades, open positions, progress to target) and the night/day of an LLM crypto trader, plus BTC/ETH/SOL market data (mention a big crypto move if there is one). '
  + 'Write 5 to 9 short lines of plain text (no markdown, no HTML, no tables): the headline (total and mood), what carried or hurt the day (name accounts), what to watch tomorrow (accounts near target or near the max loss, open positions), and one honest sentence on the LLM trader. '
  + 'Use only the numbers you are given, never invent data, never give financial advice, say it is a simulation if results look lucky. Start with an emoji that matches the day.';

/** Résumé du jour écrit par le modèle (texte HTML sûr) ; null si pas de clé, erreur ou délai dépassé : l'appelant garde alors le résumé classique. */
async function aiDaySummary(cfg0, store, digest, deps = {}) {
  const cfg = settings(cfg0, store);
  if (!cfg.nvidiaKey || !cfg.llmTrader) return null;
  try {
    const L = store.loadJson(FILE, null), t1 = Math.floor(Date.now() / 1000);
    const llm = L && L.startedAt ? { balance: Math.round(L.balance), pnl_since_start: Math.round(L.balance - L.capital), trades_last_24h: (L.closed || []).filter((c) => c.exitT >= t1 - 86400).map((c) => `${c.coin} ${c.side} ${c.r >= 0 ? '+' : ''}${c.r.toFixed(2)}R (${c.strat?.name || 'setup'})`), open: Object.entries(L.positions || {}).map(([c, p]) => `${c} ${p.side}`) } : null;
    const ctx = { today_numbers: String(digest).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'), llm_trader: llm, crypto_market: await cryptoDigest(cfg, deps).catch(() => ({})), crypto_news_headlines: await newsDigest(deps).catch(() => []) };
    const ask = deps.ask || ((c) => askText(cfg, c, DAY_SYSTEM, 2500, cfg.llmTimeoutSec));
    const txt = String(await ask(ctx)).replace(/[*_`#]/g, '').replace(/\n{3,}/g, '\n\n').trim();
    return txt.length >= 40 ? esc(txt.slice(0, 850)) : null;
  } catch { return null; }
}

const SECOND_SYSTEM = 'You are the risk officer of a PAPER-TRADING desk (fake money), playing devil\'s advocate. A trader proposes a trade on a crypto perpetual. You get the market snapshot and the proposal. '
  + 'Look for what the trader missed: trend on 4h/daily against the trade, a key level right in front, crowded funding, low volume, stop too tight, late entry. Be strict but fair: agree only if the setup holds. '
  + 'Reply with ONLY a JSON object: {"verdict":"agree|disagree","why":"max 160 characters"}.';

/** 2e avis du modèle sur un trade proposé : { verdict: 'agree'|'disagree', why } ; null si indisponible. */
async function secondOpinion(cfg, ctx, d, deps = {}) {
  try {
    const ask = deps.second || ((c) => askText(cfg, c, cfg.llmAsset ? SECOND_SYSTEM.replace('a crypto perpetual', cfg.llmAsset) : SECOND_SYSTEM, 2000, cfg.llmTimeoutSec));
    const txt = await ask({ snapshot: ctx, proposal: { action: d.action, confidence: d.confidence, sl_atr: d.sl_atr, tp_r: d.tp_r, strategy: d.strat?.name, idea: d.strat?.idea, reasoning: d.reason } });
    const m = String(txt).match(/\{[\s\S]*\}/); if (!m) return null;
    const j = JSON.parse(m[0]); const v = String(j.verdict || '').toLowerCase();
    return v === 'agree' || v === 'disagree' ? { verdict: v, why: String(j.why || '').replace(/[<>]/g, '').slice(0, 180) } : null;
  } catch { return null; }
}

/** La confiance annoncée prédit-elle le résultat ? Par tranche de confiance : trades, % gagnants, R moyen. Idem selon le 2e avis. */
const confBand = (c) => (c == null ? null : c >= 0.8 ? '≥ 80%' : c >= 0.7 ? '70-79%' : c >= 0.6 ? '60-69%' : '< 60%');
function calibration(st) {
  const bucket = (t) => confBand(t.conf);
  const agg = (key) => {
    const m = new Map();
    for (const t of st.closed || []) { const k = key(t); if (!k) continue; const x = m.get(k) || { n: 0, w: 0, r: 0 }; x.n++; x.w += t.pnl > 0 ? 1 : 0; x.r += t.r; m.set(k, x); }
    return m;
  };
  const row = ([k, x]) => ({ label: k, n: x.n, win: Math.round((100 * x.w) / x.n), avgR: +(x.r / x.n).toFixed(2) });
  const order = ['< 60%', '60-69%', '70-79%', '≥ 80%'];
  return {
    confidence: [...agg(bucket)].map(row).sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label)),
    second: [...agg((t) => (t.second ? (t.second === 'agree' ? '2nd opinion agreed' : '2nd opinion disagreed') : null))].map(row),
    guard: [...agg((t) => (Array.isArray(t.guard) ? (t.guard.length ? 'guard flagged' : 'guard clean') : null))].map(row),
  };
}

/** Contrôle de cohérence d'une décision avec les chiffres qu'elle a sous les yeux (mode LLM_GUARD : record = noté seulement, block = refuse, off). */
function coherence(d, ctx) {
  const out = [], b = ctx.bollinger20_15m;
  if (d.action === 'short' && ctx.rsi15m < 22) out.push(`short with 15m RSI at ${ctx.rsi15m} (extremely oversold)`);
  if (d.action === 'long' && ctx.rsi15m > 78) out.push(`long with 15m RSI at ${ctx.rsi15m} (extremely overbought)`);
  if (b && d.action === 'short' && b.position_0_to_1 < 0.03) out.push('short below the lower Bollinger band (chasing the move)');
  if (b && d.action === 'long' && b.position_0_to_1 > 0.97) out.push('long above the upper Bollinger band (chasing the move)');
  if (ctx.low24h && d.action === 'short' && ctx.price < ctx.low24h * 0.995 && ctx.rsi1h < 25) out.push('short after a flush below the 24 h low with 1h RSI under 25');
  return out;
}

/** Taille du risque selon la confiance mesurée (LLM_SIZE_BY_CONF=1) : moitié si la tranche perd (8 trades ou plus), +25 % si elle gagne nettement. */
function sizeMult(cfg, st, conf) {
  if (!cfg.llmSizeByConf) return 1;
  const row = calibration(st).confidence.find((x) => x.label === confBand(conf));
  if (!row || row.n < 8) return 1;
  return row.avgR < 0 ? 0.5 : row.avgR > 0.3 ? 1.25 : 1;
}

const MISTAKE_SYSTEM = 'You are a crypto trader reviewing ONE of your own losing PAPER trades (fake money). Reply with ONE plain sentence (max 140 characters, no markdown) naming the concrete mistake and the rule you will follow next time (for example the entry was against the 4h trend, or the stop was inside normal noise).';
/** Après une perte nette : le modèle écrit en une phrase ce qu'il a raté ; les dernières leçons lui sont renvoyées avant chaque décision. */
async function noteMistake(cfg, st, tr, deps = {}) {
  try {
    const ask = deps.mistake || ((c) => askText(cfg, c, cfg.llmAsset ? MISTAKE_SYSTEM.replace('a crypto trader', 'a stock, index and gold trader') : MISTAKE_SYSTEM, 1200, Math.min(cfg.llmTimeoutSec || 90, 90)));
    const txt = String(await ask({ trade: { coin: tr.coin, side: tr.side, strategy: tr.strat?.name, family: tr.strat?.family, entry: tr.entry, exit: tr.exit, R: +tr.r.toFixed(2), exit_reason: tr.why, minutes_open: Math.round((tr.exitT - tr.entryT) / 60), your_reasoning_at_entry: tr.reason, guard_flags: tr.guard || [] } })).replace(/[*_`#<>]/g, '').replace(/\s+/g, ' ').trim();
    if (txt.length >= 15) st.mistakes = [...(st.mistakes || []), { t: tr.exitT, coin: tr.coin, strat: tr.strat?.name || 'setup', lesson: txt.slice(0, 160) }].slice(-12);
  } catch { /* facultatif */ }
}

/** Volatilité du moment (ATR 1 h) rapportée à sa médiane des dernières ~4 jours : 1 = normal, 2 = mouvements deux fois plus larges. null si pas assez de bougies. */
function volRatio(c1h) {
  if (c1h.length < 60) return null;
  const s = []; for (let i = 30; i <= c1h.length; i += 2) s.push(atrOf(c1h.slice(0, i)) / c1h[i - 1].c);
  const now = atrOf(c1h) / c1h[c1h.length - 1].c, med = [...s].sort((a, b) => a - b)[Math.floor(s.length / 2)];
  return med > 0 ? +(now / med).toFixed(2) : null;
}
/** Risque réduit quand la volatilité explose (stops plus larges, plus souvent touchés) ; jamais augmenté (LLM_VOL_SIZING=0 pour couper). */
function volMult(cfg, ratio) {
  if (cfg.llmVolSizing === false || !(ratio >= 1.5)) return 1;
  return ratio >= 2.5 ? 0.4 : ratio >= 2 ? 0.5 : 0.7;
}
/** Empreinte d'une situation de marché : tendance, RSI 1 h, volatilité, séance. Sert à retrouver les trades passés qui lui ressemblent. */
function sitOf(c) {
  const up1 = c.ema20_1h > c.ema50_1h, dn1 = c.ema20_1h < c.ema50_1h, above4 = c.ema20_4h ? c.price > c.ema20_4h : null;
  const trend = up1 && above4 !== false ? 'up' : dn1 && above4 !== true ? 'down' : 'mixed';
  const r = c.rsi1h, rsi = r < 30 ? 'oversold' : r < 45 ? 'weak' : r <= 55 ? 'mid' : r <= 70 ? 'strong' : 'overbought';
  const v = c.volatility_ratio_vs_recent_median, vol = v == null ? null : v >= 1.5 ? 'high' : v < 0.7 ? 'low' : 'normal';
  const h = +String(c.time_utc || '').slice(11, 13), session = Number.isFinite(h) && String(c.time_utc || '').length > 12 ? (h < 8 ? 'asia' : h < 13 ? 'europe' : h < 21 ? 'us' : 'late') : null;
  return { trend, rsi, vol, session };
}
/** Mes trades passés dans une situation proche (tendance et RSI comptent double) : les 4 plus proches et leur moyenne. null s'il n'y en a pas. */
function similarTrades(st, sit) {
  const sc = (a, b) => (a.trend === b.trend ? 2 : 0) + (a.rsi === b.rsi ? 2 : 0) + (a.vol && a.vol === b.vol ? 1 : 0) + (a.session && a.session === b.session ? 1 : 0);
  const m = (st.closed || []).filter((t) => t.sit).map((t) => ({ t, s: sc(sit, t.sit) })).filter((x) => x.s >= 4).sort((a, b) => b.s - a.s || b.t.exitT - a.t.exitT);
  if (!m.length) return null;
  const all = m.map((x) => x.t), avg = all.reduce((x, t) => x + t.r, 0) / all.length;
  return { situation_now: sit, n_similar: all.length, avg_R: +avg.toFixed(2), won_pct: Math.round((100 * all.filter((t) => t.pnl > 0).length) / all.length), closest: m.slice(0, 4).map(({ t }) => ({ coin: t.coin, side: t.side, strategy: t.strat?.name, R: +t.r.toFixed(2), exit: t.why, then: t.sit })), note: 'your own past trades in a similar situation (small samples are weak evidence)' };
}
/**
 * Contrôle des leçons : pour chaque leçon (après une perte, ou revue), on compare le R moyen des trades ouverts APRÈS elle à celui des trades d'avant.
 * 5 trades après au moins : −0,3 R ou moins = la leçon n'aide pas (elle n'est plus renvoyée au modèle), +0,3 R ou plus = elle marche.
 */
function judgeLessons(st) {
  const tr = st.closed || [];
  const judge = (t, minN = 5) => {
    const after = tr.filter((x) => x.entryT > t), before = tr.filter((x) => x.entryT <= t).slice(-Math.max(minN, Math.min(10, after.length)));
    if (after.length < minN || before.length < 3) return { status: 'waiting', after: after.length };
    const a = after.reduce((x, y) => x + y.r, 0) / after.length, b = before.reduce((x, y) => x + y.r, 0) / before.length, d = a - b;
    return { status: d <= -0.3 ? 'dropped' : d >= 0.3 ? 'kept' : 'neutral', after: after.length, delta: +d.toFixed(2) };
  };
  return { mistakes: (st.mistakes || []).map((m) => ({ ...m, ...judge(m.t) })), notes: (st.notes || []).map((n) => ({ ...n, ...judge(n.t, 6) })) };
}

/** Résumé chiffré d'un marché pour le modèle (pas de donnée personnelle). */
function context(coin, c15, c1h, pos, st) {
  const closes = c15.map((x) => x.c), h1 = c1h.map((x) => x.c);
  const last = closes[closes.length - 1], atr = atrOf(c15);
  const hi24 = Math.max(...c15.slice(-96).map((x) => x.h)), lo24 = Math.min(...c15.slice(-96).map((x) => x.l));
  const chg = (n) => (closes.length > n ? +((last / closes[closes.length - 1 - n] - 1) * 100).toFixed(2) : null);
  const recent = (st.closed || []).filter((t) => t.coin === coin).slice(-3).map((t) => `${t.side} ${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R`);
  return {
    coin, price: +last.toPrecision(7), atr15m: +atr.toPrecision(5), rsi15m: +rsiOf(closes).toFixed(1), rsi1h: +rsiOf(h1).toFixed(1),
    ema20_15m: +emaOf(closes.slice(-60), 20).toPrecision(7), ema50_15m: +emaOf(closes.slice(-120), 50).toPrecision(7), ema20_1h: +emaOf(h1.slice(-60), 20).toPrecision(7), ema50_1h: +emaOf(h1.slice(-100), 50).toPrecision(7),
    change_1h_pct: chg(4), change_4h_pct: chg(16), change_24h_pct: chg(96), high24h: +hi24.toPrecision(7), low24h: +lo24.toPrecision(7),
    last_24_candles_15m_ohlc: c15.slice(-24).map((x) => [x.o, x.h, x.l, x.c].map((v) => +v.toPrecision(6)).join('/')),
    open_position: pos ? { side: pos.side, entry: pos.entry, stop: pos.sl, target: pos.tp, since_min: Math.round((Date.now() / 1000 - pos.entryT) / 60) } : null,
    your_last_trades_on_this_coin: recent,
    ...(() => { const j = judgeLessons(st); return {
      your_notes_from_past_reviews: j.notes.filter((x) => x.status !== 'dropped').slice(-1)[0]?.lessons || null,
      your_recent_mistakes_to_avoid: j.mistakes.filter((x) => x.status !== 'dropped').slice(-5).map((m) => `${m.strat} ${m.coin}: ${m.lesson}${m.status === 'kept' ? ' (trades after this lesson did better: it works)' : ''}`),
    }; })(),
    your_results_by_strategy: stratStats(st).slice(0, 6).map((x) => `${x.name} (${x.family}): ${x.n} trades, avg ${x.avgR >= 0 ? '+' : ''}${x.avgR.toFixed(2)} R`),
  };
}

/** Beaucoup plus de données pour le modèle : bougies 1 h / 4 h / jour, MACD, Bollinger, volumes, niveaux clés, vue des autres cryptos, état du compte, heure. */
function richer(coin, c15, c1h, c4h, c1d, st, ctxAll, now, peers = null, nm = null) {
  const o = {}, r = (v, d = 6) => +Number(v).toPrecision(d), ohlc = (b) => b.map((x) => [x.o, x.h, x.l, x.c].map((v) => r(v)).join('/'));
  const last = c15[c15.length - 1].c, cl = c15.map((x) => x.c), h1 = c1h.map((x) => x.c);
  try {
    const macd = (c) => { const line = emaOf(c.slice(-60), 12) - emaOf(c.slice(-80), 26); return line; };
    o.macd_15m = r(macd(cl)); o.macd_1h = r(macd(h1));
    const w = cl.slice(-20), m = w.reduce((a, b) => a + b, 0) / w.length, sd = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / w.length);
    o.bollinger20_15m = { mid: r(m), upper: r(m + 2 * sd), lower: r(m - 2 * sd), width_pct: +((4 * sd / m) * 100).toFixed(2), position_0_to_1: sd ? +((last - (m - 2 * sd)) / (4 * sd)).toFixed(2) : 0.5 };
    o.atr1h = r(atrOf(c1h)); const vr = volRatio(c1h); if (vr != null) o.volatility_ratio_vs_recent_median = vr; o.atr_pct_of_price_15m = +((atrOf(c15) / last) * 100).toFixed(3);
    const v = c15.map((x) => x.v), vAvg = v.slice(-97, -1).reduce((a, b) => a + b, 0) / Math.max(1, v.slice(-97, -1).length);
    o.volume_last_candle_vs_24h_avg = vAvg ? +(v[v.length - 1] / vAvg).toFixed(2) : null;
    const day = c15.slice(-96), vw = day.reduce((a, x) => a + x.v, 0); o.vwap_24h = vw ? r(day.reduce((a, x) => a + ((x.h + x.l + x.c) / 3) * x.v, 0) / vw) : null;
    o.last_24_candles_1h_ohlc = ohlc(c1h.slice(-24));
    if (c4h.length) { o.last_12_candles_4h_ohlc = ohlc(c4h.slice(-12)); o.rsi_4h = +rsiOf(c4h.map((x) => x.c)).toFixed(1); o.ema20_4h = r(emaOf(c4h.map((x) => x.c).slice(-60), 20)); }
    const today = c1d.length && c1d[c1d.length - 1].t + 86400 > now ? c1d[c1d.length - 1] : null; // la journée en cours (bougie incomplète) : sans elle, les plus hauts / plus bas « 7 j » ratent le mouvement du jour
    if (today) { o.today_so_far_ohlc = ohlc([today])[0]; c1d = c1d.slice(0, -1); }
    if (c1d.length) {
      o.last_14_daily_candles_ohlc = ohlc(c1d.slice(-14)); const d7 = [...c1d.slice(-6), ...(today ? [today] : c1d.slice(-7, -6))].filter(Boolean), d14 = [...c1d.slice(-13), ...(today ? [today] : [])];
      Object.assign(o, { high_7d: r(Math.max(...d7.map((x) => x.h))), low_7d: r(Math.min(...d7.map((x) => x.l))), high_14d: r(Math.max(...d14.map((x) => x.h))), low_14d: r(Math.min(...d14.map((x) => x.l))), prev_day_high: r(c1d[c1d.length - 1].h), prev_day_low: r(c1d[c1d.length - 1].l), prev_day_close: r(c1d[c1d.length - 1].c) });
      if (c1d.length > 7) o.change_7d_pct = +((last / c1d[c1d.length - 8].c - 1) * 100).toFixed(2);
    }
    o.swing_high_4h_of_15m = r(Math.max(...c15.slice(-16).map((x) => x.h))); o.swing_low_4h_of_15m = r(Math.min(...c15.slice(-16).map((x) => x.l)));
  } catch { /* indicateurs facultatifs */ }
  try {
    if (ctxAll) o[peers ? 'other_markets_now' : 'other_cryptos_now'] = Object.fromEntries((peers || ['BTC', 'ETH', 'SOL']).filter((k) => ctxAll[k] && (!peers || k !== coin)).map((k) => [nm ? nm(k) : k, { change_vs_prev_day_pct: ctxAll[k].prevDayPx ? +((ctxAll[k].markPx / ctxAll[k].prevDayPx - 1) * 100).toFixed(2) : null, funding_annualized_pct: +(ctxAll[k].funding * 24 * 365 * 100).toFixed(1) }]));
    const open = Object.entries(st.positions || {}).filter(([c]) => c !== coin).map(([c, p]) => `${nm ? nm(c) : c} ${p.side}`);
    o.your_account = { balance: +st.balance.toFixed(0), start: st.capital, pnl_pct: +(((st.balance - st.capital) / st.capital) * 100).toFixed(2), trades_done: (st.closed || []).length, other_open_positions: open };
    const dt = new Date(now * 1000); o.time_utc = dt.toISOString().slice(0, 16).replace('T', ' ') + ` (${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()]})`;
  } catch { /* facultatif */ }
  return o;
}

// Bibliothèque de stratégies connues, donnée au modèle comme inspiration (il peut les utiliser, les adapter, les combiner ou en inventer d'autres).
const PLAYBOOK = [
  'Trend pullback: in a clear trend (EMA20 > EMA50 on 1h, price above), buy the dip to the 15m EMA20 when RSI 15m resets to 40-50 and the last candle closes back up; mirror for shorts. Stop under the pullback low.',
  'Donchian breakout: price closes above the 20-candle high (1h) with volume > 1.5x average and ATR rising: go long, stop under the breakout candle; mirror for shorts. Skip if the range is already > 4 ATR wide.',
  'Bollinger squeeze breakout: Bollinger width in the lowest part of its range, then a close outside the band with volume: trade the direction of the break, target 2R.',
  'Bollinger mean reversion: in a flat 1h (EMA20 and EMA50 close together), fade a close outside the 15m band back toward the middle; stop beyond the extreme. Never against a strong trend.',
  'RSI exhaustion fade: RSI 15m > 80 (or < 20) after a +3 ATR move in a few hours, with funding stretched the same way: fade it with a tight stop.',
  'Range fade: price inside a clear 4h range, sell near the top / buy near the bottom of the range, stop just outside it, target the middle.',
  'Opening-range / session breakout: after the 00:00 UTC, 08:00 UTC (Europe) or 13:30 UTC (US) open, trade the break of the first hour range in the direction of the 4h trend.',
  'Liquidity sweep reversal: price spikes beyond the previous day high/low (or the 7d level) then closes back inside within 1-2 candles: trade the reversal, stop beyond the wick.',
  'Funding squeeze: funding strongly positive + open interest rising + price stalling = longs crowded, look for a short on the first lower high; strongly negative funding = the mirror long.',
  'VWAP reclaim: price loses then retakes the 24h VWAP with volume: trade the side of the reclaim, stop beyond VWAP.',
  'Daily level bounce: first touch of the previous day high/low or the 7d high/low, reversal candle on 15m: trade the bounce with a small stop; if it breaks with volume, flip to a breakout.',
  'Momentum continuation: a strong 4h candle closing near its high with MACD 1h rising: buy the first 15m pullback of less than 0.5 ATR; mirror for shorts.',
  'Relative strength: if BTC is flat and one coin outperforms strongly with rising order-book imbalance, follow it; if BTC dumps, avoid longs on the others.',
  'Stand aside: very low volume, tiny ATR, mid-range price with no level nearby, or conflicting 15m/1h/4h trends. A flat decision is a valid, often best, decision.',
];

const FAMILIES = ['trend', 'breakout', 'pullback', 'mean_reversion', 'range_fade', 'momentum', 'volatility', 'other'];
// Le modèle n'est pas un filtre qui valide des signaux : il réfléchit lui-même aux stratégies (régime de marché, famille adaptée,
// règle précise, stop et objectif), les nomme, puis décide. Ses résultats par stratégie lui sont renvoyés (notes de revue).
const SYSTEM = 'You are a crypto trader who DESIGNS his own strategies, in a PAPER-TRADING test (fake money). You do not validate or reject signals made by someone else. '
  + 'You get a JSON snapshot of one perpetual contract (indicators, candles on 15m / 1h / 4h / daily, MACD, Bollinger, volume, key levels, the other cryptos, your account, funding rate, open interest, order-book imbalance, your open position, your recent trades, your own notes from past reviews, and what the classic strategies of the bot are doing on this coin, given only as context: you are NOT asked to validate them). '
  + 'Keep your own thinking SHORT (a few lines) and always finish with the JSON answer: a long reflection that runs out of space gives no answer at all. Think like a strategist: (1) read the market regime (trend, range, breakout, volatility squeeze, exhaustion), (2) list which strategy families could fit (trend, breakout, pullback, mean_reversion, range_fade, momentum, volatility) and which would be a mistake here, '
  + '(3) pick or invent ONE concrete named setup with a precise rule, (4) set its stop and target. Use your notes: repeat what worked, drop what failed. '
  + 'Decide ONE action: "long", "short", "flat" (stay out) or "close" (only if a position is open). If "flat", say which strategies you considered and why none is good now. Trade only setups you can explain; a stop must make sense. '
  + 'Reply with ONLY a JSON object, no text around it: {"regime":"max 60 chars","strategy":{"name":"short setup name","family":"trend|breakout|pullback|mean_reversion|range_fade|momentum|volatility|other","idea":"the rule in one sentence"},'
  + '"action":"long|short|flat|close","confidence":0..1,"sl_atr":0.8..3,"tp_r":1..3,"reasoning":"max 300 characters"}. '
  + 'sl_atr = stop distance in multiples of atr15m; tp_r = target in multiples of the stop distance. '
  + 'PLAYBOOK of known setups, for inspiration only (use, adapt, combine or invent your own; name what you actually apply): ' + PLAYBOOK.map((x, i) => `${i + 1}) ${x}`).join(' ') + ' If the snapshot has crypto_news_headlines_unverified, they are only recent headlines (titles from public feeds, not verified): use them as context for the regime (panic, liquidations, ETF or macro news), never trade on a headline alone, and confirm with the price action and the key levels. If the snapshot has strategies_from_the_boss_to_try, test them when the market fits and say so in your reasoning. If it has similar_past_trades_in_the_same_situation, those are your own earlier trades in a similar situation (trend, RSI, volatility, session): learn from what happened, but a small sample is weak evidence. volatility_ratio_vs_recent_median above 1.5 means moves are much wider than usual: use wider stops or stay out (the size is cut automatically). open_interest_change_*_pct with the price move tells new positions from closing ones (price down + open interest up = new shorts; price down + open interest down = longs closing), and funding_other_venues_annualized_pct compares Hyperliquid with Binance and Bybit. funding_last_24h shows whether funding is rising or falling. There is no liquidation or trade-flow data.';
const REVIEW_SYSTEM = 'You are the same crypto strategist, reviewing your own PAPER trades (fake money). You get your results by strategy name and family and your last trades. '
  + 'Think about WHY setups worked or failed (regime, stop distance, direction, timing), what to repeat, what to stop, and what new setup to try. '
  + 'Reply with ONLY a JSON object: {"lessons":"max 500 characters, concrete rules for your next decisions","favor":["family",...],"avoid":["family",...]}.';

/** Appel du modèle NVIDIA (compatible OpenAI). Retourne le texte de la réponse. */
async function askModel(cfg, ctx, fetcher = fetch, { system = SYSTEM, maxTokens = 2500, strict = false, direct = false } = {}) {
  if (direct) system = `/no_think\n${system}\nAnswer DIRECTLY now: no thinking out loud, no text before or after the answer.`; // 2e essai après une réponse vide : on demande de répondre sans réfléchir à voix haute
  const call = (noThink) => fetcher(URL, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${cfg.nvidiaKey}` }, signal: AbortSignal.timeout(cfg.llmTimeoutSec ? cfg.llmTimeoutSec * 1000 : 90_000),
    body: JSON.stringify({ model: cfg.llmModel, temperature: 0.4, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(ctx) }], ...(noThink ? { chat_template_kwargs: { enable_thinking: false, thinking: false } } : {}) }),
  });
  // 2e essai : on coupe aussi la réflexion côté serveur (option des modèles qui « réfléchissent ») ; un modèle qui refuse l'option (400 / 422) est réinterrogé sans
  let res = await call(direct);
  if (direct && (res.status === 400 || res.status === 422)) res = await call(false);
  if (!res.ok) { const body = await res.text().catch(() => ''); throw Object.assign(new Error(`NVIDIA API ${res.status}${res.status === 401 || res.status === 403 ? ' (invalid or unauthorized key)' : ''} ${body.slice(0, 120)}`.trim()), { status: res.status }); }
  const j = await res.json();
  const ch = j?.choices?.[0], m = ch?.message || {};
  const part = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : x?.text || '')).join('') : '');
  // Un modèle qui « réfléchit » peut épuiser sa limite avant la réponse : son texte de réflexion n'est JAMAIS pris pour la réponse (on réessaie plus large)
  let text = part(m.content).replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '').trim();
  if (strict && (ch?.finish_reason === 'length' || /^(here'?s a thinking process|thinking process|let me think|okay,? let'?s|1\.\s+\*{0,2}analy[sz]e (the )?(user|request|input))/i.test(text))) text = '';
  if (!text && strict) throw Object.assign(new Error(`the model returned no text (finish: ${ch?.finish_reason || 'unknown'})`), { empty: { finish: ch?.finish_reason || 'unknown', thinkChars: part(m.reasoning_content || m.reasoning).length + (part(m.content).match(/<think>[\s\S]*/i)?.[0].length || 0), tokens: j?.usage?.completion_tokens ?? null, max: maxTokens, model: cfg.llmModel, direct } });
  return text;
}

const TRANSIENT = new Set([429, 500, 502, 503, 504]);
// 15/12/2026 : panne passagère aussi pour « DEGRADED function » (NVIDIA renvoie alors un 400) et les coupures réseau (fetch failed…) :
// le modèle de secours prend le relais au lieu de laisser l'IA sans décision.
const isTransient = (e) => TRANSIENT.has(e?.status) || /abort|timeout|fetch failed|degraded|econnreset|enotfound|eai_again|socket hang up|network/i.test(String(e?.message || ''));
/** Appel du modèle ; si le principal est surchargé (503, 429…), un essai avec le modèle de secours. */
async function askWithFallback(cfg, ctx, opts = {}) {
  if (opts.meta) opts.meta.model = cfg.llmModel;
  try { return await askModel(cfg, ctx, fetch, opts); }
  catch (e) {
    if (isTransient(e) && cfg.llmFallbackModel && cfg.llmFallbackModel !== cfg.llmModel) { if (opts.meta) opts.meta.model = cfg.llmFallbackModel; return askModel({ ...cfg, llmModel: cfg.llmFallbackModel }, ctx, fetch, opts); }
    throw e;
  }
}

/** Extrait et valide la décision ; null si inutilisable. */
function parseDecision(text, hasPos) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return null;
  let d; try { d = JSON.parse(m[0]); } catch { return null; }
  const action = String(d.action || '').toLowerCase();
  if (!['long', 'short', 'flat', 'close'].includes(action)) return null;
  const clamp = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : def);
  const sg = d.strategy && typeof d.strategy === 'object' ? d.strategy : {};
  const name = String(sg.name || d.strategy_name || '').replace(/[<>]/g, '').trim().slice(0, 40);
  const family = FAMILIES.includes(String(sg.family).toLowerCase()) ? String(sg.family).toLowerCase() : 'other';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24);
  return { action: action === 'close' && !hasPos ? 'flat' : action, confidence: clamp(d.confidence, 0, 1, 0), sl_atr: clamp(d.sl_atr, 0.8, 3, 1.5), tp_r: clamp(d.tp_r, 1, 3, 1.5),
    reason: (() => { const r = String(d.reasoning || d.reason || ''); return r.length > 360 ? r.slice(0, 360).replace(/\s+\S*$/, '') + '…' : r; })(), regime: String(d.regime || '').slice(0, 80), strat: { name: name || 'unnamed setup', slug: slug || 'unnamed', family, idea: String(sg.idea || '').slice(0, 200) } };
}

/** Ferme la position au prix donné ; retourne le trade fermé. */
function closePos(st, coin, px, t, why) {
  const p = st.positions[coin]; delete st.positions[coin];
  const exit = p.side === 'long' ? px * (1 - SLIP) : px * (1 + SLIP);
  const gross = (p.side === 'long' ? exit - p.entry : p.entry - exit) * p.qty;
  const fees = p.fees + exit * p.qty * (p.feeRate ?? FEE);
  const pnl = gross - fees;
  st.balance += pnl;
  const tr = { coin, side: p.side, entry: p.entry, exit, qty: p.qty, entryT: p.entryT, exitT: t, pnl, r: pnl / p.risk, why, reason: p.reason, strat: p.strat, conf: p.conf, risk: p.risk, second: p.second, guard: p.guard, sit: p.sit, volMult: p.volMult };
  st.closed = [...st.closed, tr].slice(-300);
  return tr;
}

/** Stop / objectif touchés dans les bougies 5 min depuis le dernier contrôle (stop d'abord si les deux dans la même bougie). */
function checkStops(st, coin, c5, t, width = 300) {
  const p = st.positions[coin]; if (!p) return null;
  const todo = c5.filter((x) => x.t >= (p.checkT || p.entryT));
  for (const b of todo) {
    const hitSl = p.side === 'long' ? b.l <= p.sl : b.h >= p.sl, hitTp = p.side === 'long' ? b.h >= p.tp : b.l <= p.tp;
    if (hitSl) return closePos(st, coin, p.sl, b.t, 'stop');
    if (hitTp) return closePos(st, coin, p.tp, b.t, 'target');
  }
  if (todo.length) p.checkT = Math.max(p.checkT || 0, todo[todo.length - 1].t + width); // fin de la dernière bougie contrôlée : celle en cours au contrôle précédent est lue au suivant
  return null;
}

/**
 * Repères pour juger l'IA : (1) « garder » BTC / ETH / SOL à parts égales depuis le début du suivi, (2) un trader bête (croisement EMA20 / EMA50 en 1 h, stop 1,5 ATR, objectif 2 R)
 * qui utilise les mêmes frais, glissement et risque que l'IA. Si l'IA ne fait pas mieux, son avantage n'est pas prouvé.
 */
function benchStep(cfg, st, coin, c15, c1h, t) {
  const price = c15[c15.length - 1].c;
  const b = st.bench = st.bench || { since: t, start: {}, ema: { capital: st.capital, balance: st.capital, positions: {}, closed: [] } };
  if (!b.start[coin]) b.start[coin] = price;
  b.last = { ...(b.last || {}), [coin]: price };
  const e = b.ema; e.capital = st.capital;
  const hit = checkStops(e, coin, c15.filter((x) => x.t >= (e.positions[coin]?.checkT || 0)), t, 900);
  const closes = c1h.map((x) => x.c), e20 = emaOf(closes.slice(-60), 20), e50 = emaOf(closes.slice(-100), 50);
  const want = e20 > e50 && price > e20 ? 'long' : e20 < e50 && price < e20 ? 'short' : null, p = e.positions[coin];
  if (p && !hit && want && want !== p.side) closePos(e, coin, price, t, 'signal flip');
  if (!e.positions[coin] && want && e.balance > 0) openPos({ llmRiskPct: cfg.llmRiskPct, llmFee: cfg.llmFee, llmCosts: cfg.llmCosts }, e, coin, { action: want, sl_atr: 1.5, tp_r: 2, confidence: 1, reason: 'EMA20/50 cross (benchmark)', strat: { name: 'EMA cross benchmark', slug: 'ema_cross', family: 'trend', idea: '' } }, { price, atr15m: atrOf(c15) }, t);
}
/** Résultats comparés depuis le début du suivi, en % du capital : { llm, hold, ema, since } ; null sans repère. */
function benchSummary(st) {
  const b = st.bench; if (!b) return null;
  const coins = Object.keys(b.start).filter((c) => b.last?.[c]);
  if (!coins.length) return null;
  const hold = (coins.reduce((x, c) => x + (b.last[c] / b.start[c] - 1), 0) / coins.length) * 100;
  const unreal = Object.entries(b.ema.positions).reduce((x, [c, p]) => x + ((p.side === 'long' ? b.last[c] - p.entry : p.entry - b.last[c]) * p.qty || 0), 0);
  const ema = ((b.ema.balance + unreal - b.ema.capital) / b.ema.capital) * 100;
  const llmUnreal = Object.entries(st.positions || {}).reduce((x, [c, p]) => x + (b.last[c] ? ((p.side === 'long' ? b.last[c] - p.entry : p.entry - b.last[c]) * p.qty) : 0), 0);
  return { since: b.since, hold: +hold.toFixed(2), ema: +ema.toFixed(2), emaTrades: b.ema.closed.length, llm: +((((st.balance + llmUnreal) - st.capital) / st.capital) * 100).toFixed(2) };
}

function openPos(cfg, st, coin, d, ctx, t) {
  const atr = ctx.atr15m, entry = d.action === 'long' ? ctx.price * (1 + SLIP) : ctx.price * (1 - SLIP), fee = cfg.llmFee ?? FEE;
  if (!(d.sl_atr * atr > 0)) return null;
  // v6.111, IA bourse (llmCosts) : frais des deux côtés et glissement de sortie comptés dans le risque, et stop à 2 fois ces coûts au moins.
  // Avant, un stop à quelques centimes ouvrait une position énorme : 50 stops sur 72 perdaient plus de 1,5 fois le risque prévu.
  const cost = cfg.llmCosts ? entry * (2 * fee + SLIP) : 0, dist = Math.max(d.sl_atr * atr, 2 * cost);
  const tpR = cfg.llmTpR > 0 ? cfg.llmTpR : d.tp_r; // 06/12/2026 : objectif fixe à 1 R (LLM_TP_R, 0 = celui choisi par le modèle)
  let risk = st.balance * (cfg.llmRiskPct / 100) * (d.sizeMult ?? 1);
  // 15/12/2026 : plafond du compte (IA bourse façon Lucid) : le risque de toutes les positions ouvertes reste sous la marge
  // avant la perte max (cfg.llmRiskRoom). Trade réduit au reste de la marge, refusé si le reste est sous 25 % du risque voulu.
  if (cfg.llmRiskRoom) {
    const room = cfg.llmRiskRoom(st);
    if (room < risk) { if (!(room >= risk * 0.25)) { d.roomRefused = { want: risk, room: Math.max(0, room) }; return null; } d.roomCapped = { want: risk, room }; risk = room; }
  }
  let qty = risk / (dist + cost); if ((qty * entry) > st.balance * MAX_LEV) qty = (st.balance * MAX_LEV) / entry;
  const realRisk = qty * (dist + cost);
  const pos = { side: d.action, entry, sl: d.action === 'long' ? entry - dist : entry + dist, tp: d.action === 'long' ? entry + dist * tpR : entry - dist * tpR, qty, risk: realRisk, entryT: t, checkT: t, fees: entry * qty * fee, feeRate: fee, conf: d.confidence, reason: d.reason, strat: d.strat, second: d.second, guard: d.guard, sizeMult: d.sizeMult, sit: d.sit, volMult: d.volMult };
  st.positions[coin] = pos;
  return pos;
}

const msgOpen = (coin, p, cfg) => `${cfg?.llmTag || '🧠 <b>LLM'} ${esc(nameOf(cfg, coin))}</b> ${p.side === 'long' ? '🟢 LONG' : '🔴 SHORT'} @ ${fmtPx(p.entry)} · stop ${fmtPx(p.sl)} · target ${fmtPx(p.tp)} · risk $${Math.round(p.risk).toLocaleString('en-US')} · confidence ${Math.round(p.conf * 100)}%\n💡 <b>${esc(p.strat?.name || 'setup')}</b> (${esc((p.strat?.family || 'other').replace('_', ' '))})${p.strat?.idea ? `: ${esc(p.strat.idea)}` : ''}\n<i>${esc(p.reason)}</i>`;
/** /llmclose [BTC|ETH|SOL] : ferme à la main, au cours du marché, les positions papier de l'IA (toutes, ou une seule crypto). */
async function closeManual(cfg, store, arg = '', deps = {}) {
  const s0 = { ...settings(cfg, store), ...(cfg.llmAfter || {}) }, st = loadState(s0, store), want = String(arg || '').trim().toUpperCase();
  const open = Object.keys(st.positions || {});
  if (!open.length) return '🧠 No open AI position to close.';
  const coins = !want || want === 'ALL' ? open : open.filter((c) => c.toUpperCase() === want || String(nameOf(s0, c)).toUpperCase() === want || c.toUpperCase() === `XYZ:${want}`);
  if (!coins.length) return `🧠 No open AI position on ${esc(want)}. Open: ${open.map(esc).join(', ')}.`;
  let px;
  try { px = await (deps.mids || ((f) => hl.mids(f, s0.llmDex)))(); } catch (e) { return `❌ Could not get the market price (${esc(e.message)}). Nothing closed.`; }
  const t = deps.now ?? Math.floor(Date.now() / 1000), out = [];
  for (const c of coins) {
    if (!(px[c] > 0)) { out.push(`❌ ${esc(c)}: no price, left open.`); continue; }
    out.push(msgClose(closePos(st, c, px[c], t, 'closed by hand'), st.balance, s0));
  }
  store.saveJson(fileOf(s0), st);
  return out.join('\n');
}
const msgClose = (t, bal, cfg) => `${cfg?.llmTag || '🧠 <b>LLM'} ${esc(nameOf(cfg, t.coin))}</b> closed ${t.side}${t.strat?.name ? ` “${esc(t.strat.name)}”` : ''} (${esc(t.why)}): <b>${usd(t.pnl)}</b> (${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)} R) · balance ${usd(bal).replace('+', '')}`;

/**
 * Un passage : à appeler à chaque tick du bot ; ne fait quelque chose que toutes les LLM_EVERY_MIN minutes.
 * `deps` (tests) : { candles, ask, now }.
 */
async function runLlmTrader({ cfg: cfg0, store, channel, publish = true }, deps = {}) {
  const cfg = { ...settings(cfg0, store), ...(cfg0.llmAfter || {}) }; // llmAfter : réglages du profil (bourse) qui passent après /llmkey
  if (!cfg.llmTrader) return { skipped: 'off' };
  if (!cfg.nvidiaKey) return { skipped: 'no NVIDIA_API_KEY' };
  const now = deps.now ?? Math.floor(Date.now() / 1000);
  const st = loadState(cfg, store);
  if (!st.startedAt) st.startedAt = now;
  if (now - st.lastTick < cfg.llmEveryMin * 60 - 20) return { skipped: 'not due' };
  st.lastTick = now;
  const dayStart = now - (now % 86400); let pausedLine = false;
  if (st.pausedUntil && now >= st.pausedUntil) { st.pausedUntil = 0; st.pauseWhy = null; st.resumedMsg = true; }
  // Arrêt de sécurité : perte du jour (réalisée) au-dessus du seuil ou série de pertes d'affilée aujourd'hui → plus de nouveau trade jusqu'à 00:00 UTC (les positions ouvertes gardent leur stop)
  const safety = () => {
    if (!cfg.llmSafety || st.pausedUntil > now) return;
    const today = (st.closed || []).filter((t) => t.exitT >= Math.max(dayStart, st.safetyResetT || 0));
    const pnl = today.reduce((x, t) => x + t.pnl, 0), n = cfg.llmMaxLosses, last = today.slice(-n);
    let why = null;
    if (pnl <= -(cfg.llmDayLossPct / 100) * st.capital) why = `lost ${usd(pnl).replace('−', '')} today (${(Math.abs(pnl) / st.capital * 100).toFixed(1)}% of the capital, limit ${cfg.llmDayLossPct}%)`;
    else if (last.length >= n && last.every((t) => t.pnl < 0)) why = `${n} losing trades in a row`;
    if (!why) return;
    st.pausedUntil = dayStart + 86400; st.pauseWhy = why; st.pauses = [...(st.pauses || []), { t: now, why }].slice(-20);
    msgs.push(`⏸ <b>AI safety stop</b>: ${esc(why)}. No new trade until 00:00 UTC (open positions keep their stops). Lift it with /llmkey safety resume.`);
  };
  const candles = deps.candles || hl.candles;
  const ask = deps.ask || ((ctx, meta) => askText(cfg, ctx, cfg.llmSystem || SYSTEM, 3000, cfg.llmTimeoutSec, meta)); // strict : jamais de texte de réflexion pris pour la décision, nouvel essai plus large si la réponse est vide ou coupée
  const ended = cfg.llmUntil && now > Math.floor(Date.parse(cfg.llmUntil) / 1000);
  const msgs = [], decLines = [], cmpJobs = []; let calls = 0;
  if (st.resumedMsg) { st.resumedMsg = false; msgs.push('▶️ <b>AI trading resumed</b>: the safety pause is over.'); }
  let ctxAll = null; if (!deps.extras) { try { ctxAll = await hl.assetCtxs(undefined, cfg.llmDex); } catch { /* facultatif */ } }
  let headlines = []; if (!deps.extras || deps.news) { try { headlines = (await newsCached(deps, cfg.llmNewsFeeds)).slice(0, 8); } catch { /* facultatif */ } }
  // passage au compte du profil (IA bourse façon Lucid) avant les décisions : l'IA trade tout de suite sur le nouveau compte
  if (cfg.llmProp && !st.prop) { try { await cfg.llmProp(st, now, { closePos, msgs, msgClose: (tr) => msgClose(tr, st.balance, cfg), mids: deps.mids }); } catch (e) { console.warn(`[llm] compte : ${String(e.message).slice(0, 120)}`); } }
  const base = cfg;
  for (const coin of cfg.llmCoins) {
    const cfg = base.llmFeeOf ? { ...base, llmFee: base.llmFeeOf(coin, ctxAll) } : base; // bourse : frais différents selon le contrat
    try {
      safety();
      const done = (b, sec) => b.filter((x) => x.t + sec <= now); // bougies terminées seulement
      const c5 = st.positions[coin] ? done(await candles(coin, 300, { from: Math.min(st.positions[coin].checkT, now - 3600) - 300, to: now }), 300) : [];
      const closed = checkStops(st, coin, c5, now);
      if (closed) { msgs.push(msgClose(closed, st.balance, cfg)); if (closed.r <= -0.5) await noteMistake(cfg, st, closed, deps); }
      // profil bourse : fermeture forcée avant la clôture du vrai marché (le contrat Hyperliquid cote 24 h / 24, le marché non)
      if (st.positions[coin] && cfg.llmForceClose && cfg.llmForceClose(coin, now)) {
        const c1 = c5.length ? c5 : await candles(coin, 300, { from: now - 1800, to: now }).catch(() => []), lp = c1.length ? c1[c1.length - 1].c : null;
        if (lp > 0) { const tr = closePos(st, coin, lp, now, cfg.llmCloseWhy || 'session close'); msgs.push(msgClose(tr, st.balance, cfg)); decLines.push(`${esc(nameOf(cfg, coin))}: 🔔 closed before the market close`); }
      }
      if (cfg.llmIsOpen && !cfg.llmIsOpen(coin, now)) continue; // marché fermé : aucun appel au modèle
      const c15 = done(await candles(coin, 900, { from: now - 130 * 900, to: now }), 900), c1h = done(await candles(coin, 3600, { from: now - 110 * 3600, to: now }), 3600);
      if (c15.length < 60 || c1h.length < 55) { decLines.push(`${esc(nameOf(cfg, coin))}: ⚠️ not enough market data this time (Hyperliquid)`); continue; }
      try { benchStep(cfg, st, coin, c15, c1h, now); } catch { /* repères facultatifs */ }
      let more = {};
      try { const g = async (sec, n) => done(await candles(coin, sec, { from: now - n * sec, to: now }), sec); more = richer(coin, c15, c1h, await g(14400, 40).catch(() => []), await candles(coin, 86400, { from: now - 20 * 86400, to: now }).catch(() => []), st, ctxAll, now, cfg.llmPeers, cfg.llmName); } catch { /* facultatif */ }
      let extra = {};
      try { extra = deps.extras ? await deps.extras(coin) : { ...extrasOf(coin, ctxAll, await hl.book(coin).catch(() => null), store), ...(await positioning(coin, ctxAll, store, now)) }; } catch { /* données en plus facultatives */ }
      const pos = st.positions[coin], ctx = { ...context(coin, c15, c1h, pos, st), ...more, ...extra, ...(headlines.length ? { [cfg.llmNewsKey || 'crypto_news_headlines_unverified']: headlines } : {}), ...(cfg.llmExtraCtx ? cfg.llmExtraCtx(coin, now) : {}), ...((st.userStrats || []).length ? { strategies_from_the_boss_to_try: st.userStrats } : {}) };
      { const sim = similarTrades(st, sitOf(ctx)); if (sim) ctx.similar_past_trades_in_the_same_situation = sim; }
      if (!ended && cfg.llmCompare.length) cmpJobs.push({ coin, ctx, c15, c1h });
      if (ended && !pos) continue;
      if (cfg.llmSafety && st.pausedUntil > now && !pos) { if (!pausedLine) { pausedLine = true; decLines.push(`⏸ safety stop active until 00:00 UTC (${esc(st.pauseWhy || '')}): no new trade, open positions keep their stops`); } continue; }
      calls++;
      const t0 = Date.now(), meta = {};
      let txt; try { try { txt = await ask(ctx, meta); } catch (e) { if (/timeout|aborted/i.test(String(e.message))) txt = await ask(ctx, meta); else throw e; } } // une seule nouvelle tentative après un délai dépassé
      catch (e) { logModel(st, meta.model || cfg.llmModel, now, /no text/.test(String(e.message)) ? 'notext' : 'err', Date.now() - t0, meta.retried); throw e; }
      st.lastMs = Date.now() - t0;
      const d = parseDecision(txt, !!pos);
      logModel(st, meta.model || cfg.llmModel, now, d ? 'ok' : 'bad', st.lastMs, meta.retried);
      st.decisions = [...st.decisions, { t: now, coin, ok: !!d, action: d?.action || 'invalid', conf: d?.confidence ?? 0, reason: d?.reason || '', strat: d?.strat?.name || '', regime: d?.regime || '', ...(d ? {} : { raw: String(txt).replace(/\s+/g, ' ').slice(0, 200) }) }].slice(-90);
      if (!d) { decLines.push(`${esc(nameOf(cfg, coin))}: ⚠️ answer unusable, no decision this time`); continue; }
      const sayWhy = (r) => { const x = String(r || '').replace(/\s+/g, ' ').trim(); return x.length > 230 ? x.slice(0, 230).replace(/\s+\S*$/, '') + '…' : x; };
      // Réponse tardive (modèle lent) : la décision est exécutée quand même, au prix du moment de la réponse (dernière bougie 1 min), pas à celui de la question
      let px = ctx.price; const tNow = deps.now ?? Math.floor(Date.now() / 1000);
      if (Date.now() - t0 > 5000 || deps.now) { try { const c1 = await candles(coin, 60, { from: tNow - 600, to: tNow }); const lp = c1.length ? c1[c1.length - 1].c : null; if (lp > 0) px = lp; } catch { /* on garde le prix de la question */ } }
      ctx.price = px;
      if (pos && d.action === 'close') { decLines.push(`${esc(nameOf(cfg, coin))}: 🔚 closes its ${pos.side} — ${esc(sayWhy(d.reason))}`); const tr = closePos(st, coin, px, tNow, 'closed by the model'); msgs.push(msgClose(tr, st.balance, cfg)); if (tr.r <= -0.5) await noteMistake(cfg, st, tr, deps); }
      else if (!pos && !ended && (d.action === 'long' || d.action === 'short') && d.confidence >= cfg.llmMinConf && st.balance > 0) {
        let veto = null;
        if (cfg.llmSecond !== 'off') {
          const so = await secondOpinion(cfg, ctx, d, deps);
          if (so) { d.second = so.verdict; if (so.verdict === 'disagree' && cfg.llmSecond === 'veto') veto = so; }
        }
        d.guard = cfg.llmGuard === 'off' ? undefined : coherence(d, ctx);
        if (d.guard && d.guard.length && cfg.llmGuard === 'block') { veto = { why: `coherence guard: ${d.guard.join('; ')}` }; }
        d.volMult = volMult(cfg, ctx.volatility_ratio_vs_recent_median); d.sit = sitOf(ctx);
        d.sizeMult = +(sizeMult(cfg, st, d.confidence) * d.volMult).toFixed(2);
        if (veto) { st.vetoed = [...(st.vetoed || []), { t: tNow, coin, side: d.action, strat: d.strat?.name, why: veto.why }].slice(-50); msgs.push(`${cfg.llmTag || '🧠 <b>LLM'} ${esc(nameOf(cfg, coin))}</b> wanted a ${d.action} but it was refused: ${esc(veto.why)}`); decLines.push(`${esc(nameOf(cfg, coin))}: ⛔ wanted a ${d.action} (${Math.round(d.confidence * 100)}%) but it was refused — ${esc(veto.why)}`); }
        else { const p = openPos(cfg, st, coin, d, ctx, tNow); if (!p && d.roomRefused) decLines.push(`${esc(nameOf(cfg, coin))}: 🛑 wanted a ${d.action} but the open risk would exceed the room before the max loss (room left $${Math.round(d.roomRefused.room)})`); if (p) decLines.push(`${esc(nameOf(cfg, coin))}: ✅ takes a ${d.action} (${Math.round(d.confidence * 100)}%) — ${esc(sayWhy(d.reason))}`); if (p) msgs.push(msgOpen(coin, p, cfg) + (d.second === 'disagree' ? ' · ⚠️ 2nd opinion disagrees' : d.second === 'agree' ? ' · ✅ 2nd opinion agrees' : '') + (d.guard && d.guard.length ? `\n🚩 guard: ${esc(d.guard.join('; '))}` : '') + (d.sizeMult && d.sizeMult !== 1 ? ` · size ×${d.sizeMult}${d.volMult && d.volMult !== 1 ? ` (volatility ×${ctx.volatility_ratio_vs_recent_median})` : ''}` : '') + (d.roomCapped ? ` · 🛑 cut to $${Math.round(d.roomCapped.room)} risk (room before the max loss)` : '')); }
      }
      if (!(pos && d.action === 'close') && !(!pos && !ended && (d.action === 'long' || d.action === 'short') && d.confidence >= cfg.llmMinConf && st.balance > 0)) {
        const conf = Math.round(d.confidence * 100);
        if (pos) decLines.push(`${esc(nameOf(cfg, coin))}: ➡️ keeps its ${pos.side} open (${d.action === 'flat' || d.action === 'close' ? 'no reason to change' : `answered ${d.action}`}) — ${esc(sayWhy(d.reason))}`);
        else if (d.action === 'flat') { const rg = d.regime && !String(d.reason).toLowerCase().includes(String(d.regime).toLowerCase().slice(0, 18)) && !String(d.regime).toLowerCase().includes(String(d.reason).toLowerCase().slice(0, 18)); decLines.push(`${esc(nameOf(cfg, coin))}: ⚪ no trade — ${rg ? `<i>${esc(d.regime)}</i> · ` : ''}${esc(sayWhy(d.reason || d.regime))}`); }
        else if (ended) decLines.push(`${esc(nameOf(cfg, coin))}: ⏹ wanted a ${d.action} but the test period is over`);
        else decLines.push(`${esc(nameOf(cfg, coin))}: 🔸 wanted a ${d.action} but confidence ${conf}% is under the ${Math.round(cfg.llmMinConf * 100)}% minimum — ${esc(sayWhy(d.reason))}`);
      }
      st.lastError = null;
    } catch (err) {
      const text = String(err.message).replace(cfg.nvidiaKey, '***').slice(0, 200);
      console.warn(`[llm] ${coin} : ${text}`);
      // même panne sur la même crypto = un seul message par 3 h (les chiffres changent d'un essai à l'autre, timeouts compris)
      const transient = isTransient(err), key = `${coin}:${text.replace(/\d+/g, '#').slice(0, 80)}`;
      st.errAlerts = st.errAlerts || {};
      if (now - (st.errAlerts[key] || 0) > 3 * 3600) { msgs.push(`⚠️ <b>${cfg.llmTitle ? 'AI stocks' : 'LLM trader'}</b> ${esc(nameOf(cfg, coin))}: ${esc(text)}${transient ? ' (NVIDIA server busy or slow, it keeps trying; set a backup model with /llmkey fallback &lt;name&gt;)' : ''}`); st.errAlerts[key] = now; }
      for (const k of Object.keys(st.errAlerts)) if (now - st.errAlerts[k] > 86400) delete st.errAlerts[k];
      if (err.status !== 401 && err.status !== 403) decLines.push(`${esc(nameOf(cfg, coin))}: ⚠️ no decision this time — ${transient ? 'NVIDIA too slow or busy' : /no text/.test(text) ? 'the model gave an empty answer' : esc(text.slice(0, 90))}`);
      if (err.empty) st.lastEmpty = { t: now, coin, ...err.empty };
      st.lastError = text;
      if (err.status === 401 || err.status === 403) break; // clé refusée : inutile de réessayer les autres
    }
  }
  // Règles de prop firm du profil (IA bourse : évaluation façon LucidFlex 50K, src/llmStocks.js) : objectif, perte max suiveuse, échec / réussite
  if (cfg.llmProp) { try { await cfg.llmProp(st, now, { closePos, msgs, msgClose: (tr) => msgClose(tr, st.balance, cfg), mids: deps.mids }); } catch (e) { console.warn(`[llm] règles du compte : ${String(e.message).slice(0, 120)}`); } }
  // Revue : toutes les LLM_REVIEW_HOURS heures (3 nouveaux trades fermés au moins), le modèle analyse ses propres stratégies et écrit ses notes
  try {
    const fresh = st.closed.filter((t) => t.exitT > (st.lastReview || st.startedAt));
    if (!msgs.some((m) => /not valid key/.test(m)) && now - (st.lastReview || st.startedAt) >= cfg.llmReviewHours * 3600 && fresh.length >= 3) {
      const payload = { results_by_strategy: stratStats(st).map((x) => ({ name: x.name, family: x.family, trades: x.n, avg_R: +x.avgR.toFixed(2), pnl_usd: Math.round(x.pnl) })),
        last_trades: st.closed.slice(-15).map((t) => ({ coin: t.coin, side: t.side, strategy: t.strat?.name, family: t.strat?.family, R: +t.r.toFixed(2), exit: t.why, minutes: Math.round((t.exitT - t.entryT) / 60) })), previous_notes: (st.notes || []).slice(-1)[0]?.lessons || null, confidence_calibration: calibration(st) };
      const txt = deps.review ? await deps.review(payload) : await askModel(cfg, payload, fetch, { system: cfg.llmReviewSystem || REVIEW_SYSTEM, maxTokens: 700 });
      let j = null; try { const m = String(txt).match(/\{[\s\S]*\}/); j = m ? JSON.parse(m[0]) : null; } catch { /* JSON illisible : on n'insiste pas à chaque tick */ }
      if (j && j.lessons) {
        const note = { t: now, lessons: String(j.lessons).slice(0, 500), favor: [].concat(j.favor || []).slice(0, 4).map(String), avoid: [].concat(j.avoid || []).slice(0, 4).map(String) };
        st.notes = [...(st.notes || []), note].slice(-8); st.lastReview = now;
        msgs.push(`${cfg.llmTag || '🧠 <b>LLM'} review</b> (${fresh.length} new trades): ${esc(note.lessons)}${note.favor.length ? `\n✅ favor: ${esc(note.favor.join(', '))}` : ''}${note.avoid.length ? `\n🚫 avoid: ${esc(note.avoid.join(', '))}` : ''}`);
      } else st.lastReview = now;
    }
  } catch (err) { console.warn(`[llm] revue : ${String(err.message).slice(0, 120)}`); }
  if (cmpJobs.length) { try { await runCompare(cfg, st, cmpJobs, now, deps); } catch (e) { console.warn(`[llm] comparaison : ${String(e.message).slice(0, 120)}`); } }
  // Rapport du soir de l'IA (preuves chiffrées) : une fois par jour à LLM_DAILY_HOUR_UTC
  { const day = new Date(now * 1000).toISOString().slice(0, 10); if (cfg.llmDailyHourUtc >= 0 && new Date(now * 1000).getUTCHours() >= cfg.llmDailyHourUtc && st.lastDaily !== day && now - st.startedAt > 3 * 3600) { st.lastDaily = day; try { daySnap(st, now); msgs.push(dayReport(cfg, st, now)); } catch (e) { console.warn(`[llm] rapport du jour : ${String(e.message).slice(0, 120)}`); } } }
  { const fresh = store.loadJson(fileOf(cfg), null); if (fresh && Array.isArray(fresh.userStrats)) st.userStrats = fresh.userStrats; } // /llmstrat ajouté pendant le tick : on le garde
  store.saveJson(fileOf(cfg), st);
  const mode = cfg.llmNotify || 'all';
  const head = mode === 'all' && decLines.length ? [`${cfg.llmTitle || '🧠 <b>AI decisions'}</b> · ${new Date(now * 1000).toISOString().slice(11, 16)} UTC\n${decLines.join('\n')}`] : [];
  const out = mode === 'off' ? msgs.filter((m) => /^(⚠️|📋)/.test(m)) : [...head, ...msgs];
  if (publish && channel && out.length) { // un seul message par passage (moins de bruit dans le groupe)
    const text = out.join('\n\n'); await channel.sendText(text.length > 3800 ? text.slice(0, 3800) + '…' : text).catch(() => {});
  }
  return { calls, messages: msgs.length };
}

/** /llm : état du test. */
/** Appel « texte libre » (résumé, question, 2e avis) : une seule nouvelle tentative avec plus de place si la réponse est vide. */
async function askText(cfg, ctx, system, maxTokens, timeoutSec, meta) {
  const c = { ...cfg, llmTimeoutSec: timeoutSec };
  try { return await askWithFallback(c, ctx, { system, maxTokens, strict: true, meta }); }
  catch (e) { if (!/no text/.test(String(e.message))) throw e; if (meta) meta.retried = true; return askWithFallback(c, ctx, { system, maxTokens: maxTokens * 3, strict: true, meta, direct: true }); }
}
/** Résumé chiffré du marché crypto (BTC / ETH / SOL, Hyperliquid) pour /ask et le résumé du jour : prix, variations, plus haut récent, pire chute, funding, intérêt ouvert. */
async function cryptoDigest(cfg, deps = {}) {
  const now = deps.now ?? Math.floor(Date.now() / 1000), candles = deps.candles || hl.candles, out = {};
  let ctxAll = null; try { ctxAll = deps.assetCtxs ? await deps.assetCtxs() : await hl.assetCtxs(); } catch { /* facultatif */ }
  for (const coin of ['BTC', 'ETH', 'SOL']) {
    try {
      const d = (await candles(coin, 86400, { from: now - 16 * 86400, to: now })).slice(-15), h = (await candles(coin, 3600, { from: now - 7 * 86400, to: now })).slice(-168);
      if (d.length < 8 || !h.length) continue;
      const last = h[h.length - 1].c, pct = (a, b) => +(((a / b) - 1) * 100).toFixed(1);
      const hi14 = Math.max(...d.map((x) => x.h)), lo7 = Math.min(...d.slice(-7).map((x) => x.l)), hi7 = Math.max(...d.slice(-7).map((x) => x.h));
      let worst = { pct: 0, t: 0 }; for (let i = 4; i < h.length; i++) { const c = pct(h[i].c, h[i - 4].c); if (c < worst.pct) worst = { pct: c, t: h[i].t }; } // pire chute en 4 h
      const x = { price: +last.toPrecision(6), change_24h_pct: h.length > 24 ? pct(last, h[h.length - 25].c) : null, change_7d_pct: pct(last, d[d.length - 8].c), change_14d_pct: pct(last, d[0].o), high_7d: +hi7.toPrecision(6), low_7d: +lo7.toPrecision(6), below_14d_high_pct: pct(last, hi14),
        worst_4h_drop_last_7d: worst.t ? `${worst.pct}% around ${new Date(worst.t * 1000).toISOString().slice(0, 13).replace('T', ' ')} UTC` : null, daily_closes_last_8: d.slice(-8).map((c) => +c.c.toPrecision(6)) };
      const c = ctxAll?.[coin]; if (c) Object.assign(x, { funding_annualized_pct: +(c.funding * 24 * 365 * 100).toFixed(1), open_interest_usd_m: +((c.openInterest * c.markPx) / 1e6).toFixed(0), day_volume_usd_m: +(c.dayNtlVlm / 1e6).toFixed(0) });
      out[coin] = x;
    } catch { /* un marché indisponible ne bloque pas les autres */ }
  }
  return out;
}

const NEWS_FEEDS = [['CoinDesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/'], ['Cointelegraph', 'https://cointelegraph.com/rss']];
/** Titres récents de l'actualité crypto (flux RSS publics, sans clé) : seulement les titres, jamais vérifiés. */
async function newsDigest(deps = {}, feeds = NEWS_FEEDS) {
  const fetcher = deps.news || fetch, now = deps.nowMs ?? Date.now(), items = [];
  await Promise.all(feeds.map(async ([src, url]) => {
    try {
      const r = await fetcher(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; paper-bot)' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return;
      const xml = await r.text(), clean = (x) => String(x || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
      for (const m of xml.matchAll(/<item[\s\S]*?<\/item>/g)) {
        const t = clean((m[0].match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]), d = Date.parse(clean((m[0].match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/) || [])[1]));
        if (t && d && now - d < 7 * 86400e3) items.push({ d, line: `${new Date(d).toISOString().slice(0, 16).replace('T', ' ')} UTC · ${src} · ${t.slice(0, 140)}` });
      }
    } catch { /* un flux indisponible ne bloque pas */ }
  }));
  return items.sort((a, b) => b.d - a.d).slice(0, 16).map((x) => x.line);
}

const newsCache = new Map(); // par liste de flux (crypto, bourse)
/** Titres d'actualité pour le trader : mis en mémoire 10 minutes (une seule lecture pour les 3 cryptos et les ticks voisins). */
async function newsCached(deps = {}, feeds = NEWS_FEEDS) {
  const nowMs = deps.nowMs ?? Date.now(), key = feeds.map((f) => f[1]).join('|'), hit = newsCache.get(key);
  if (!deps.news && hit && nowMs - hit.t < 600_000) return hit.items;
  const items = await newsDigest(deps, feeds).catch(() => []);
  if (!deps.news) newsCache.set(key, { t: nowMs, items });
  return items;
}
const ASK_SYSTEM = 'You are the analyst of a PAPER-TRADING bot (fake money: simulated prop-firm accounts and an LLM crypto trader). The owner asks a question. You get a data digest of the bot (morning brief, week summary, LLM trader report) and the crypto market data (BTC, ETH, SOL: price, 24h / 7d / 14d changes, distance from the 14-day high, worst 4-hour drop, funding, open interest) and recent crypto news headlines (titles only, from public RSS feeds, not verified). Use the market data for any question about the market or a crash; use the headlines to suggest possible causes, saying clearly that they are only headlines and the cause is not proven. '
  + 'Answer in the language of the question (English or French), in 4 to 10 short lines of plain text, using ONLY the digest. If the digest does not contain the answer, say what is missing. No financial advice, no invented numbers. Name accounts and strategies.';
let lastAsk = 0;
/** /ask <question> : le modèle répond à partir des vraies données du bot. Retourne le texte HTML sûr. */
async function askAbout(cfg0, store, question, deps = {}) {
  const cfg = settings(cfg0, store), q = String(question || '').trim();
  if (!q) return 'Ask me something about the bot, for example: <code>/ask why is Bulenox losing this week?</code>';
  if (!cfg.nvidiaKey) return '🧠 No NVIDIA key yet: <code>/llmkey nvapi-…</code>';
  if (Date.now() - lastAsk < 10_000 && !deps.ask) return '⏳ One question at a time, try again in a few seconds.';
  lastAsk = Date.now();
  try {
    const W = require('./weekly'), strip = (t) => String(t).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const digest = { question: q.slice(0, 400), morning_brief: strip(W.morningBrief(cfg, store)), week: strip(W.weeklySummary(cfg, store)), llm_trader: strip(report(cfg, store)), crypto_market: await cryptoDigest(cfg, deps), crypto_news_headlines: await newsDigest(deps) };
    const ask = deps.ask || ((c) => askText(cfg, c, ASK_SYSTEM, 3000, cfg.llmTimeoutSec));
    const txt = String(await ask(digest)).replace(/[*_`#]/g, '').trim();
    return txt ? `🧠 ${esc(txt.slice(0, 1500))}\n\n<i>Answer written by the AI from the bot data. Simulation.</i>` : '🧠 The model sent an empty answer twice. Try again, or switch model: /llmkey models (list)';
  } catch (err) { return `⚠️ ${esc(String(err.message).replace(cfg.nvidiaKey, '***').slice(0, 160))}`; }
}

let volBusy = false;
const VOL_SYSTEM = 'You are a crypto market analyst for a PAPER-TRADING owner. You get the fast moves just detected on BTC, ETH, SOL (numbers) and the latest news headlines (titles only, unverified). Write 2 to 4 short plain-text lines: what moved and by how much, a possible cause only if a headline plausibly fits (say it is not proven), and what to watch next. No advice, no invented numbers.';
/** Alerte de forte volatilité : variation sur 4 h au-dessus du seuil (VOL_ALERT_PCT, 8 %) ou cassure du plus bas de 7 jours ; une fois par crypto toutes les 6 h. Retourne les textes à envoyer. */
async function volAlerts(cfg0, store, deps = {}) {
  const cfg = settings(cfg0, store);
  if (!cfg.volAlerts || volBusy) return [];
  volBusy = true;
  try {
    const now = deps.now ?? Math.floor(Date.now() / 1000), candles = deps.candles || hl.candles, hits = [];
    for (const coin of ['BTC', 'ETH', 'SOL']) {
      try {
        const h = (await candles(coin, 3600, { from: now - 8 * 3600, to: now })), d = (await candles(coin, 86400, { from: now - 9 * 86400, to: now }));
        if (h.length < 6 || d.length < 8) continue;
        const last = h[h.length - 1].c, ch4 = (last / h[h.length - 5].c - 1) * 100, low7 = Math.min(...d.slice(-8, -1).map((x) => x.l));
        const why = []; if (Math.abs(ch4) >= (cfg.volAlertPct || 8)) why.push(`${ch4 >= 0 ? '+' : ''}${ch4.toFixed(1)}% in 4 h`); if (last < low7) why.push(`below its 7-day low (${+low7.toPrecision(6)})`);
        if (!why.length) continue;
        const key = `va:${coin}`; if (now - (+store.getMeta(key) || 0) < 6 * 3600) continue;
        store.setMeta(key, now); hits.push({ coin, last: +last.toPrecision(6), ch4: +ch4.toFixed(1), why: why.join(' · ') });
      } catch { /* une crypto indisponible ne bloque pas les autres */ }
    }
    if (!hits.length) return [];
    let ai = '';
    if (cfg.nvidiaKey && cfg.llmTrader || deps.summarize) {
      try {
        const heads = (await newsCached(deps)).slice(0, 6);
        const ask = deps.summarize || ((c) => askText(cfg, c, VOL_SYSTEM, 1500, Math.min(cfg.llmTimeoutSec || 60, 60)));
        ai = String(await ask({ moves: hits, headlines: heads })).replace(/[*_`#<>]/g, '').trim().slice(0, 600);
      } catch { /* sans texte de l'IA : chiffres seuls */ }
    }
    return [`🚨 <b>Fast crypto move</b>\n${hits.map((x) => `• <b>${x.coin}</b> ${x.last}: ${esc(x.why)}`).join('\n')}${ai ? `\n\n🧠 ${esc(ai)}` : ''}`];
  } finally { volBusy = false; }
}

/**
 * Rejoue l'IA sur le passé (/llmreplay [jours]) : une décision toutes les 4 h sur les N derniers jours (1 à 5), mêmes règles de risque, frais et stops que le test réel,
 * comparée au simple fait de garder les 3 cryptos. Sans actualités ni livre d'ordres (non disponibles pour le passé). Résultat enregistré dans llm-replay.json.
 */
async function replay(cfg0, store, daysIn = 2, deps = {}) {
  const cfg = settings(cfg0, store);
  if (!cfg.nvidiaKey && !deps.ask) return '🧠 No NVIDIA key yet: <code>/llmkey nvapi-…</code>';
  const days = Math.min(5, Math.max(1, Math.round(+daysIn) || 2)), now = deps.now ?? Math.floor(Date.now() / 1000), candles = deps.candles || hl.candles, STEP = 4 * 3600;
  const ask = deps.ask || ((c) => askText(cfg, c, SYSTEM, 3000, cfg.llmTimeoutSec));
  const data = {};
  for (const coin of cfg.llmCoins) {
    const g = async (sec, back) => (await candles(coin, sec, { from: now - days * 86400 - back, to: now }));
    data[coin] = { c15: await g(900, 130 * 900), c1h: await g(3600, 110 * 3600), c4h: await g(14400, 40 * 14400), c1d: await g(86400, 20 * 86400) };
  }
  const sim = { capital: cfg.llmCapital, balance: cfg.llmCapital, positions: {}, closed: [], notes: [], mistakes: [] }, firstPx = {};
  let asked = 0, failed = 0;
  for (let T = now - days * 86400; T <= now; T += STEP) {
    const cut = (b, sec) => b.filter((x) => x.t + sec <= T);
    const jobs = [];
    for (const coin of cfg.llmCoins) {
      const D = data[coin], c15 = cut(D.c15, 900), c1h = cut(D.c1h, 3600);
      if (c15.length < 60 || c1h.length < 55) continue;
      firstPx[coin] = firstPx[coin] || c15[c15.length - 1].c;
      checkStops(sim, coin, c15, T, 900);
      const ctx = { ...context(coin, c15, c1h, sim.positions[coin], sim), ...richer(coin, c15, c1h, cut(D.c4h, 14400), cut(D.c1d, 86400), sim, null, T) };
      jobs.push({ coin, ctx, p: Promise.resolve().then(() => ask(ctx)).catch(() => null) });
    }
    const answers = await Promise.all(jobs.map((j) => j.p));
    jobs.forEach((j, i) => {
      asked++; const d = answers[i] == null ? null : parseDecision(answers[i], !!sim.positions[j.coin]);
      if (!d) { failed++; return; }
      const px = j.ctx.price;
      if (sim.positions[j.coin] && d.action === 'close') closePos(sim, j.coin, px, T, 'closed by the model');
      else if (!sim.positions[j.coin] && (d.action === 'long' || d.action === 'short') && d.confidence >= cfg.llmMinConf && sim.balance > 0) { d.guard = coherence(d, j.ctx); openPos({ llmRiskPct: cfg.llmRiskPct, llmTpR: cfg.llmTpR }, sim, j.coin, d, j.ctx, T); }
    });
  }
  for (const coin of Object.keys(sim.positions)) closePos(sim, coin, data[coin].c15[data[coin].c15.length - 1].c, now, 'end of replay');
  const coins = Object.keys(firstPx), hold = coins.length ? (coins.reduce((x, c) => x + (data[c].c15[data[c].c15.length - 1].c / firstPx[c] - 1), 0) / coins.length) * 100 : 0;
  const tr = sim.closed, wins = tr.filter((t) => t.pnl > 0).length, pct = ((sim.balance - sim.capital) / sim.capital) * 100;
  const flagged = tr.filter((t) => t.guard && t.guard.length);
  const res = { at: now, days, asked, failed, trades: tr.length, wins, pct: +pct.toFixed(2), hold: +hold.toFixed(2), flagged: flagged.length, flaggedWins: flagged.filter((t) => t.pnl > 0).length };
  try { store.saveJson('llm-replay.json', res); } catch { /* facultatif */ }
  const sg = (v) => `${v >= 0 ? '+' : ''}${v}%`;
  return `⏪ <b>Replay</b> of the last ${days} day(s), one decision every 4 h (${asked} questions, ${failed} unusable)\n${tr.length} trade(s), ${wins} winner(s) · AI <b>${sg(res.pct)}</b> vs holding BTC/ETH/SOL <b>${sg(res.hold)}</b>${res.pct > res.hold ? ' — ahead' : ' — not ahead'}\n${flagged.length ? `🚩 ${flagged.length} trade(s) had a coherence flag, ${res.flaggedWins} won.\n` : ''}<i>Replay uses the same costs and stops, but no news or order book. A few days prove little: use it as a first look, not a verdict.</i>`;
}

/** Journal par modèle (réponses utilisables, vides, illisibles, erreurs, temps) : pour savoir quel modèle répond vraiment. */
function logModel(st, model, t, o, ms, retried) {
  st.mlog = [...(st.mlog || []), { t, m: model, o, ms: Math.round(ms || 0), ...(retried ? { r: 1 } : {}) }].slice(-600);
}
/** Taux de réponses utilisables par modèle (depuis `since`), le meilleur d'abord. */
function modelStats(st, since = 0) {
  const by = new Map();
  for (const x of st.mlog || []) {
    if (x.t < since) continue;
    const y = by.get(x.m) || { model: x.m, n: 0, ok: 0, notext: 0, bad: 0, err: 0, rescued: 0, ms: 0 };
    y.n++; y[x.o] = (y[x.o] || 0) + 1; if (x.r && x.o === 'ok') y.rescued++; if (x.o === 'ok') y.ms += x.ms; by.set(x.m, y);
  }
  return [...by.values()].map((y) => ({ ...y, rate: Math.round((100 * y.ok) / y.n), avgS: y.ok ? +(y.ms / y.ok / 1000).toFixed(1) : null })).sort((a, b) => b.rate - a.rate || b.n - a.n);
}
const statLine = (y) => `<code>${esc(y.model.split('/').pop())}</code> ${y.rate}% usable (${y.ok}/${y.n}${y.notext ? `, ${y.notext} empty` : ''}${y.bad ? `, ${y.bad} unreadable` : ''}${y.err ? `, ${y.err} errors` : ''}${y.rescued ? `, ${y.rescued} saved by the 2nd try` : ''})${y.avgS != null ? ` · ${y.avgS} s` : ''}`;
/** Conseil fondé sur les chiffres : un autre modèle répond nettement mieux que le principal (20 réponses au moins chacun). Pas de changement automatique. */
function modelAdvice(cfg, st, since = 0) {
  const ms = modelStats(st, since), main = ms.find((y) => y.model === cfg.llmModel);
  if (!main || main.n < 20 || main.rate >= 90) return null;
  const best = ms.find((y) => y.model !== cfg.llmModel && y.n >= 20 && y.rate >= main.rate + 15);
  return best ? `💡 <code>${esc(best.model)}</code> answers better (${best.rate}% vs ${main.rate}%). To switch: <code>/llmkey model ${esc(best.model)}</code>` : null;
}

/** Comptes fictifs des modèles comparés : même données, mêmes règles de risque, frais et stops que l'IA principale, sans message. */
async function runCompare(cfg, st, jobs, now, deps = {}) {
  st.shadows = st.shadows || {};
  const askFor = deps.askCompare || ((model, ctx, meta) => askText({ ...cfg, llmModel: model, llmFallbackModel: '' }, ctx, SYSTEM, 3000, cfg.llmTimeoutSec, meta));
  const work = [];
  for (const model of cfg.llmCompare) {
    const sh = st.shadows[model] = st.shadows[model] || { capital: st.capital, balance: st.capital, positions: {}, closed: [], since: now, notes: [], mistakes: [], decisions: 0 };
    for (const j of jobs) {
      checkStops(sh, j.coin, j.c15, now, 900);
      const ctx = { ...j.ctx, ...context(j.coin, j.c15, j.c1h, sh.positions[j.coin], sh), your_account: { balance: Math.round(sh.balance), start: sh.capital, pnl_pct: +(((sh.balance - sh.capital) / sh.capital) * 100).toFixed(2), trades_done: sh.closed.length } };
      delete ctx.strategies_from_the_boss_to_try;
      const meta = {}, t0 = Date.now();
      work.push(Promise.resolve().then(() => askFor(model, ctx, meta)).then((txt) => {
        const d = parseDecision(txt, !!sh.positions[j.coin]);
        logModel(st, model, now, d ? 'ok' : 'bad', Date.now() - t0, meta.retried);
        if (!d) return;
        sh.decisions++;
        if (sh.positions[j.coin] && d.action === 'close') closePos(sh, j.coin, ctx.price, now, 'closed by the model');
        else if (!sh.positions[j.coin] && (d.action === 'long' || d.action === 'short') && d.confidence >= cfg.llmMinConf && sh.balance > 0) openPos({ llmRiskPct: cfg.llmRiskPct, llmTpR: cfg.llmTpR }, sh, j.coin, d, ctx, now);
      }).catch((e) => logModel(st, model, now, /no text/.test(String(e.message)) ? 'notext' : 'err', Date.now() - t0, meta.retried)));
    }
  }
  await Promise.all(work);
  for (const sh of Object.values(st.shadows)) sh.closed = sh.closed.slice(-200);
}
/** Résultat d'un compte (principal ou comparé) depuis `since`, prix latents compris. */
function acctResult(acct, last, since = 0) {
  const tr = (acct.closed || []).filter((t) => t.exitT >= since), unreal = Object.entries(acct.positions || {}).reduce((x, [c, p]) => x + (last?.[c] ? (p.side === 'long' ? last[c] - p.entry : p.entry - last[c]) * p.qty : 0), 0);
  return { trades: tr.length, wins: tr.filter((t) => t.pnl > 0).length, pnl: tr.reduce((x, t) => x + t.pnl, 0), r: tr.reduce((x, t) => x + t.r, 0), pct: +((((acct.balance + unreal) - acct.capital) / acct.capital) * 100).toFixed(2), open: Object.keys(acct.positions || {}).length };
}

/** Photo quotidienne des repères (IA, garder, croisement EMA) pour mesurer la journée et pas seulement le cumul. */
function daySnap(st, now) {
  const bm = benchSummary(st); if (!bm) return;
  st.daySnaps = [...(st.daySnaps || []), { t: now, ...bm }].slice(-60);
}

/**
 * Rapport du soir de l'IA, fondé sur les preuves : trades du jour, comparaison avec « garder » et le bot EMA sur la journée et en cumul,
 * tranches de confiance, garde-fou, taux de réponses utilisables par modèle, modèles comparés, et un verdict qui dit si on peut déjà juger.
 */
function dayReport(cfg0, st, now) {
  const cfg = cfg0.llmCompare ? cfg0 : { ...cfg0, llmCompare: [] };
  const since = now - 86400, sg = (v) => `${v >= 0 ? '+' : ''}${(+v).toFixed(2)}%`;
  const tr = (st.closed || []).filter((t) => t.exitT >= since), wins = tr.filter((t) => t.pnl > 0).length, pnl = tr.reduce((x, t) => x + t.pnl, 0), r = tr.reduce((x, t) => x + t.r, 0);
  const dec = (st.decisions || []).filter((d) => d.t >= since), cnt = (f) => dec.filter(f).length;
  const L = [`📋 <b>${cfg.llmTitle ? 'AI stocks' : 'AI'} daily report</b> · ${new Date(now * 1000).toISOString().slice(0, 10)} · ${esc(cfg.llmModel)}`,
    `Today: ${tr.length} trade(s) closed, ${wins} won · <b>${usd(pnl)}</b> (${r >= 0 ? '+' : ''}${r.toFixed(2)} R) · open now: ${Object.keys(st.positions || {}).length} · balance ${usd(st.balance).replace('+', '')}`,
    `Decisions: ${dec.length} (${cnt((d) => d.action === 'long' || d.action === 'short')} long/short, ${cnt((d) => d.action === 'flat')} no trade, ${cnt((d) => d.action === 'close')} close, ${cnt((d) => !d.ok)} unusable)`];
  for (const t of tr.slice(-6)) L.push(` ${t.pnl > 0 ? '✅' : '❌'} ${t.coin} ${t.side} “${esc(t.strat?.name || 'setup')}” ${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)} R · ${esc(t.why)}${t.conf != null ? ` · conf ${Math.round(t.conf * 100)}%` : ''}${t.guard?.length ? ' · 🚩' : ''}`);
  const bm = benchSummary(st), prev = [...(st.daySnaps || [])].reverse().find((x) => x.t <= now - 20 * 3600);
  if (bm) {
    if (prev) { const dl = bm.llm - prev.llm, dh = bm.hold - prev.hold, de = bm.ema - prev.ema; L.push(`📏 Last 24 h: AI ${sg(dl)} · holding ${sg(dh)} · EMA bot ${sg(de)}${dl > Math.max(dh, de) ? ' → AI best today' : ' → AI not best today'}`); }
    L.push(`📏 Since ${new Date(bm.since * 1000).toISOString().slice(0, 10)}: AI ${sg(bm.llm)} · holding ${sg(bm.hold)} · EMA bot ${sg(bm.ema)}`);
  }
  const conf = new Map(); for (const t of tr) { const k = confBand(t.conf); if (!k) continue; const x = conf.get(k) || { n: 0, w: 0, r: 0 }; x.n++; x.w += t.pnl > 0; x.r += t.r; conf.set(k, x); }
  if (conf.size) L.push('By confidence today: ' + [...conf].map(([k, x]) => `${esc(k)} ${x.n} tr ${x.w} won ${x.r >= 0 ? '+' : ''}${x.r.toFixed(2)} R`).join(' · '));
  const fl = tr.filter((t) => t.guard?.length); if (fl.length) L.push(`🚩 Guard flagged ${fl.length} of today's trades, ${fl.filter((t) => t.pnl > 0).length} won.`);
  const ps = (st.pauses || []).filter((x) => x.t >= since); if (ps.length) L.push(`⏸ Safety stop triggered today: ${esc(ps[ps.length - 1].why)}.`);
  const ms = modelStats(st, since);
  if (ms.length) L.push('🤖 Answers today: ' + ms.map(statLine).join(' · '));
  const adv = modelAdvice(cfg, st, now - 3 * 86400); if (adv) L.push(adv);
  const last = st.bench?.last || {};
  const sh = Object.entries(st.shadows || {}).filter(([m]) => cfg.llmCompare.includes(m) || (st.shadows[m].closed || []).length);
  if (sh.length) {
    const main = acctResult(st, last, 0);
    L.push('🏁 <b>Model race</b> (same data, own paper account): ' + [[`${cfg.llmModel.split('/').pop()} (main)`, main], ...sh.map(([m, a]) => [m.split('/').pop(), acctResult(a, last, 0)])].sort((a, b) => b[1].pct - a[1].pct).map(([m, x]) => `${esc(m)} ${sg(x.pct)} (${x.trades} tr)`).join(' · '));
  }
  // verdict : combien de preuves on a vraiment
  const all = st.closed || [], n = all.length;
  if (n < 30) L.push(`⚖️ Evidence: ${n} trade(s) in total. Under 30 trades, results are mostly luck: keep testing, do not judge yet.`);
  else if (bm && bm.llm < Math.max(bm.hold, bm.ema)) L.push(`⚖️ Evidence: ${n} trades and the AI is behind ${bm.hold >= bm.ema ? 'just holding' : 'the EMA bot'}. No edge shown so far: consider another model, or stopping it (/llmkey off).`);
  else if (bm) L.push(`⚖️ Evidence: ${n} trades and the AI is ahead of both benchmarks. Promising, keep watching the drawdown.`);
  L.push('<i>Paper test, fake money.</i>');
  return L.join('\n');
}
/** /llmday : le rapport du jour à la demande. */
function dayReportNow(cfg0, store) {
  const cfg = { ...settings(cfg0, store), ...(cfg0.llmAfter || {}) };
  if (!cfg.nvidiaKey) return '🧠 No NVIDIA key yet: <code>/llmkey nvapi-…</code>';
  return dayReport(cfg, loadState(cfg, store), Math.floor(Date.now() / 1000));
}

function report(cfg0, store) {
  const cfg = { ...settings(cfg0, store), ...(cfg0.llmAfter || {}) };
  if (!cfg.nvidiaKey) return '🧠 <b>LLM trader</b>: no NVIDIA key yet. Send <code>/llmkey nvapi-…</code> here (your message is deleted right away) or set <code>NVIDIA_API_KEY</code> in the server .env.';
  if (!cfg.llmTrader) return '🧠 <b>LLM trader</b> is off. <code>/llmkey on</code> to start it.';
  const st = loadState(cfg, store);
  const tr = st.closed, wins = tr.filter((t) => t.pnl > 0).length, tot = tr.reduce((s, t) => s + t.pnl, 0), r = tr.reduce((s, t) => s + t.r, 0);
  const lines = [`${cfg.llmTitle ? cfg.llmTag + '</b>' : '🧠 <b>LLM trader</b>'} · ${esc(cfg.llmModel)} · ${cfg.llmCoins.map((c) => nameOf(cfg, c)).join(', ')} · every ${cfg.llmEveryMin} min · risk ${cfg.llmRiskPct}% per trade${cfg.llmUntil ? ` · until ${esc(cfg.llmUntil.slice(0, 16))}` : ''}`,
    `Balance <b>${usd(st.balance).replace('+', '')}</b> (start ${usd(st.capital).replace('+', '')}) · ${usd(st.balance - st.capital)} · ${tr.length} trade(s), ${wins} winner(s) · ${usd(tot)} · ${r >= 0 ? '+' : ''}${r.toFixed(2)} R`];
  if (cfg.llmPropLine) { try { const l = cfg.llmPropLine(st); if (l) lines.push(l); } catch { /* facultatif */ } }
  let marks = {}; try { const m = store.loadJson(cfg.llmMarksFile || 'llm-marks.json', null); if (m && Date.now() - m.at < 300_000) marks = m.px; } catch { /* facultatif */ }
  for (const [coin, p] of Object.entries(st.positions)) { const px = marks[coin], pl = px ? (p.side === 'long' ? px - p.entry : p.entry - px) * p.qty : null; lines.push(`${p.side === 'long' ? '🟢' : '🔴'} ${esc(nameOf(cfg, coin))} ${p.side} @ ${fmtPx(p.entry)} · stop ${fmtPx(p.sl)} · target ${fmtPx(p.tp)}${pl != null ? ` · now ${fmtPx(px)} → <b>${usd(pl)}</b> (${(pl / p.risk >= 0 ? '+' : '')}${(pl / p.risk).toFixed(2)} R)` : ''}`); }
  const top = stratStats(st).slice(0, 4);
  if (top.length) lines.push('Its strategies: ' + top.map((x) => `${esc(x.name)} ${x.n}× ${x.avgR >= 0 ? '+' : ''}${x.avgR.toFixed(2)} R`).join(' · '));
  const bm = benchSummary(st), sg = (v) => `${v >= 0 ? '+' : ''}${v}%`;
  if (bm) lines.push(`📏 <b>Is the AI better than a dumb benchmark?</b> since ${new Date(bm.since * 1000).toISOString().slice(0, 10)}: AI ${sg(bm.llm)} · just holding ${cfg.llmCoins.map((c) => nameOf(cfg, c)).join('/')} ${sg(bm.hold)} · EMA-cross bot ${sg(bm.ema)} (${bm.emaTrades} trades)${bm.llm <= Math.max(bm.hold, bm.ema) ? ' — not ahead yet' : ' — ahead'}`);
  { const jl = judgeLessons(st), all = [...jl.mistakes, ...jl.notes], c = (k) => all.filter((x) => x.status === k).length; if (all.length) lines.push(`🧪 Lessons check: ${c('kept')} proven useful, ${c('dropped')} dropped (trades after them did worse), ${c('neutral')} no effect, ${c('waiting')} too early to tell.`); }
  if (cfg.llmSafety) lines.push(st.pausedUntil > Math.floor(Date.now() / 1000) ? `⏸ <b>Safety stop active</b> until 00:00 UTC: ${esc(st.pauseWhy || '')} (/llmkey safety resume)` : `🛡 Safety stop on (${cfg.llmDayLossPct}% daily loss or ${cfg.llmMaxLosses} losses in a row)${(st.pauses || []).length ? ` · ${st.pauses.length} pause(s) so far` : ''}`);
  const cal = calibration(st);
  if (cal.guard.length) lines.push('Coherence guard: ' + cal.guard.map((x) => `${esc(x.label)} → ${x.n} tr, ${x.win}% won, ${x.avgR >= 0 ? '+' : ''}${x.avgR} R`).join(' · '));
  if ((st.mistakes || []).length) lines.push(`<i>Last lesson from a loss: ${esc(st.mistakes[st.mistakes.length - 1].lesson)}</i>`);
  if (cal.confidence.length) lines.push('Confidence check: ' + cal.confidence.map((x) => `${esc(x.label)} → ${x.n} tr, ${x.win}% won, ${x.avgR >= 0 ? '+' : ''}${x.avgR} R`).join(' · '));
  if (cal.second.length) lines.push('Second opinion: ' + cal.second.map((x) => `${esc(x.label)} → ${x.n} tr, ${x.win}% won, ${x.avgR >= 0 ? '+' : ''}${x.avgR} R`).join(' · ') + (st.vetoed?.length ? ` · ${st.vetoed.length} vetoed` : ''));
  const note = (st.notes || []).slice(-1)[0];
  if (note) lines.push(`<i>Last review: ${esc(note.lessons.slice(0, 220))}</i>`);
  const last = st.decisions.slice(-cfg.llmCoins.length);
  if (last.length) lines.push('Last decisions: ' + last.map((d) => `${d.coin} ${d.action}${d.ok ? ` ${Math.round(d.conf * 100)}%` : ''}`).join(' · '));
  const recent = st.decisions.slice(-20), bad = recent.filter((d) => !d.ok).length;
  if (bad) lines.push(`<i>${bad} unusable answer(s) out of the last ${recent.length}.</i>`);
  const lastBad = [...st.decisions].reverse().find((d) => !d.ok && d.raw);
  if (st.lastEmpty) { const e = st.lastEmpty; lines.push(`<i>Last empty answer (${e.coin}, ${new Date(e.t * 1000).toISOString().slice(11, 16)} UTC, <code>${esc(String(e.model).split('/').pop())}</code>): finish “${esc(e.finish)}”, ${e.tokens ?? '?'} of ${e.max} tokens used, ${e.thinkChars} characters of thinking${e.finish === 'length' && e.thinkChars > 2000 ? ' → it thinks too long before answering: a non-thinking model fits better' : ''}.</i>`); }
  if (lastBad) lines.push(`<i>Last unusable answer: “${esc(lastBad.raw.slice(0, 160))}”</i>`);
  const ms = modelStats(st, Math.floor(Date.now() / 1000) - 3 * 86400);
  if (ms.length) lines.push('🤖 Usable answers (3 days): ' + ms.map(statLine).join(' · '));
  { const adv = modelAdvice(cfg, st, Math.floor(Date.now() / 1000) - 3 * 86400); if (adv) lines.push(adv); }
  if (Object.keys(st.shadows || {}).length) { const last = st.bench?.last || {}; lines.push('🏁 Model race: ' + [[`${cfg.llmModel.split('/').pop()} (main)`, acctResult(st, last)], ...Object.entries(st.shadows).map(([m, a]) => [m.split('/').pop() + (cfg.llmCompare.includes(m) ? '' : ' (stopped)'), acctResult(a, last)])].sort((a, b) => b[1].pct - a[1].pct).map(([m, x]) => `${esc(m)} ${x.pct >= 0 ? '+' : ''}${x.pct}% (${x.trades} tr, ${x.wins} won)`).join(' · ')); }
  if (st.lastMs) lines.push(`<i>Model answer time: ${(st.lastMs / 1000).toFixed(1)} s${st.lastMs > 40_000 ? ' — slow: pick a faster one with /llmkey models' : ''}</i>`);
  if (st.lastError) lines.push(`⚠️ ${esc(st.lastError)}`);
  lines.push('<i>Paper test, fake money. No real order.</i>');
  return lines.join('\n');
}

module.exports = { askWithFallback, isTransient, openPos, closePos, SYSTEM, REVIEW_SYSTEM, NEWS_FEEDS, newsDigest, closeManual, judgeLessons, similarTrades, sitOf, volRatio, volMult, oiTrack, positioning, dayReport, dayReportNow, modelStats, modelAdvice, runCompare, logModel, replay, volAlerts, coherence, sizeMult, noteMistake, benchSummary, benchStep, newsDigest, cryptoDigest, askAbout, calibration, secondOpinion, aiDaySummary, userStrat, richer, runLlmTrader, report, setKey, settings, stratStats, extrasOf, parseDecision, context, askModel, closePos, checkStops, openPos, loadState };
