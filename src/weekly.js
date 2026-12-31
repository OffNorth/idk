/**
 * Bilan de la semaine (ajouté au rapport du dimanche) : chiffres de la semaine sur tous les comptes simulés actifs,
 * stratégies qui dérivent (alerte seulement : rien n'est suspendu automatiquement), comptes proches de la perte max,
 * retraits simulés. Données : trades fermés (200 derniers par compte), retraits du compte financé.
 */
const { createFtmo, ftmoAccounts } = require('./ftmoAccount');
const { allMarkets } = require('./markets');

const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const usd = (v) => `${v < -0.5 ? '−' : v > 0.5 ? '+' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
const nameOf = (a) => (a.id === 'gold' || a.id === 'nas100' ? 'FTMO main' : a.futures ? a.label.replace(/^LucidFlex 50K /, 'Lucid ') : `${a.firm || 'FTMO'} ${a.label}`);
const DRIFT_MIN_TRADES = 5, DRIFT_MAX_R = -0.3, RISKY_CUSHION = 0.35;

/** Chiffres de la semaine (7 jours avant `now`, en millisecondes). */
function weekStats(cfg, store, now = Date.now()) {
  const t1 = Math.floor(now / 1000), t0 = t1 - 7 * 86400;
  const prices = {};
  for (const m of allMarkets(cfg)) { const px = store.loadJson(m.file, {})?.lastPrice; if (px) prices[m.id] = px; }
  const accounts = [], strat = {};
  let payouts = 0, payoutN = 0;
  for (const a of ftmoAccounts(cfg)) {
    const book = createFtmo({ cfg, store, account: a.id });
    if (book.asleep()) continue;
    const st = book.status(prices), s = st.s;
    const week = (s.closed || []).filter((c) => c.exitT >= t0 && c.exitT <= t1);
    const pnl = week.reduce((x, c) => x + (c.pnl || 0), 0);
    const pay = (s.funded?.payouts || []).filter((p) => p.t >= t0 && p.t <= t1);
    const paid = pay.reduce((x, p) => x + (p.trader ?? p.amount ?? 0), 0);
    payouts += paid; payoutN += pay.length;
    const used = st.maxUsed ?? null; // part de la perte max déjà utilisée (0–1)
    accounts.push({ a, pnl, trades: week.length, wins: week.filter((c) => c.pnl > 0).length, paid, used, phase: s.phase, attempt: s.attempt });
    for (const c of week) { // R par compte : un même signal sur deux comptes compte deux fois (risque différent)
      if (!c.risk) continue;
      const key = `${c.market}:${c.sid}`; const x = strat[key] = strat[key] || { n: 0, r: 0 };
      x.n++; x.r += c.pnl / c.risk;
    }
  }
  const v = cfg.lucidVote ? require('./lucidVote').row(store, prices.nas100, { from: t0, now: t1 }) : null; // LucidDaily 50K vote : moteur à part
  if (v) { accounts.push(v); payouts += v.paid; payoutN += v.payoutN; }
  const drifting = Object.entries(strat).map(([key, x]) => ({ key, n: x.n, avgR: x.r / x.n })).filter((x) => x.n >= DRIFT_MIN_TRADES && x.avgR <= DRIFT_MAX_R).sort((p, q) => p.avgR - q.avgR);
  const atRisk = accounts.filter((x) => x.used != null && x.used > 1 - RISKY_CUSHION).sort((p, q) => q.used - p.used);
  return { accounts, drifting, atRisk, payouts, payoutN, pnl: accounts.reduce((x, r) => x + r.pnl, 0), trades: accounts.reduce((x, r) => x + r.trades, 0), wins: accounts.reduce((x, r) => x + r.wins, 0) };
}

/** Texte du bilan hebdomadaire (HTML Telegram). */
function weeklySummary(cfg, store, now = Date.now()) {
  const w = weekStats(cfg, store, now);
  if (!w.accounts.length) return '';
  const lines = ['📅 <b>The week in numbers</b>', `${w.pnl > 0.5 ? '🟢' : w.pnl < -0.5 ? '🔴' : '⚪'} <b>${usd(w.pnl)}</b> on all simulated accounts · ${w.trades} trade(s), ${w.wins} winner(s)`];
  const sorted = [...w.accounts].filter((r) => r.trades).sort((p, q) => q.pnl - p.pnl);
  if (sorted.length) {
    const b = sorted[0], z = sorted[sorted.length - 1];
    lines.push(`Best: ${esc(nameOf(b.a))} ${usd(b.pnl)}${sorted.length > 1 ? ` · worst: ${esc(nameOf(z.a))} ${usd(z.pnl)}` : ''}`);
  }
  lines.push(w.payoutN ? `💸 Simulated payouts this week: <b>${usd(w.payouts)}</b> (${w.payoutN})` : '💸 No simulated payout this week');
  if (w.drifting.length) {
    lines.push('', `⚠️ <b>Drifting strategies</b> (≥ ${DRIFT_MIN_TRADES} trades this week, average R ≤ ${DRIFT_MAX_R}; alert only, nothing is paused):`);
    for (const d of w.drifting.slice(0, 5)) lines.push(`• <code>${esc(d.key)}</code> ${d.n} trades, average ${d.avgR.toFixed(2)} R`);
  }
  if (w.atRisk.length) {
    lines.push('', '🛟 <b>Accounts close to the max loss</b> (more than 65% of the allowed loss already used):');
    for (const r of w.atRisk.slice(0, 5)) lines.push(`• ${esc(nameOf(r.a))}: ${Math.round(100 * r.used)}% of the max loss used`);
  }
  return lines.join('\n');
}


/** Bilan du matin : où en est chaque compte (objectif, marge avant la perte max), ce qui demande attention, et la nuit du trader LLM. */
function morningBrief(cfg, store, now = Date.now()) {
  const t1 = Math.floor(now / 1000), prices = {};
  for (const m of allMarkets(cfg)) { const px = store.loadJson(m.file, {})?.lastPrice; if (px) prices[m.id] = px; }
  const rows = [];
  for (const a of ftmoAccounts(cfg)) {
    const book = createFtmo({ cfg, store, account: a.id });
    if (book.asleep()) continue;
    const st = book.status(prices), s = st.s;
    rows.push({ a, phase: s.phase, attempt: s.attempt, gain: st.equity - s.capital, progress: s.phase === 'funded' ? null : st.progress, used: st.maxUsed ?? null, open: Object.keys(s.open || {}).length });
  }
  const v = cfg.lucidVote ? require('./lucidVote').row(store, prices.nas100, { now: t1 }) : null;
  if (v) rows.push(v);
  if (!rows.length) return '';
  const lines = ['☀️ <b>Morning brief</b>'];
  const close = rows.filter((r) => r.progress != null && r.progress >= 0.7).sort((p, q) => q.progress - p.progress);
  const risky = rows.filter((r) => r.used != null && r.used > 0.65).sort((p, q) => q.used - p.used);
  if (close.length) lines.push('🎯 Close to the target: ' + close.slice(0, 5).map((r) => `${esc(nameOf(r.a))} ${Math.round(r.progress * 100)}%`).join(' · '));
  if (risky.length) lines.push('🛟 Close to the max loss: ' + risky.slice(0, 5).map((r) => `${esc(nameOf(r.a))} ${Math.round(r.used * 100)}% used`).join(' · '));
  if (!close.length && !risky.length) lines.push('Nothing urgent: no account near its target or its max loss.');
  const funded = rows.filter((r) => r.phase === 'funded').length;
  lines.push(`${rows.length} active accounts (${funded} funded) · ${rows.reduce((n, r) => n + r.open, 0)} position(s) open · total ${usd(rows.reduce((x, r) => x + r.gain, 0))} since the start of their current attempt`);
  try {
    const L = store.loadJson('llm.json', null);
    if (L && L.startedAt) {
      const night = (L.closed || []).filter((c) => c.exitT >= t1 - 12 * 3600);
      const pnl = night.reduce((x, c) => x + c.pnl, 0);
      const open = Object.entries(L.positions || {}).map(([c, p]) => `${c} ${p.side}`).join(', ');
      lines.push(`🧠 LLM trader: balance ${usd(L.balance).replace('+', '')} (${usd(L.balance - L.capital)}) · last 12 h: ${night.length} trade(s) ${usd(pnl)}${open ? ` · open: ${open}` : ''}`);
    }
  } catch { /* pas de trader LLM */ }
  return lines.join('\n');
}

/** Alertes utiles seulement : compte à 80 % de l'objectif (une fois par tentative), perte max à plus de 75 % (une fois par jour et par compte), trader LLM à -5 % (une fois par jour). Retourne les messages à envoyer. */
function smartAlerts(cfg, store, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10), prices = {}, out = [];
  for (const m of allMarkets(cfg)) { const px = store.loadJson(m.file, {})?.lastPrice; if (px) prices[m.id] = px; }
  const once = (key) => { if (store.getMeta(key)) return false; store.setMeta(key, day); return true; };
  for (const a of ftmoAccounts(cfg)) {
    try {
      const book = createFtmo({ cfg, store, account: a.id });
      if (book.asleep()) continue;
      const st = book.status(prices), s = st.s;
      if (s.phase !== 'funded' && st.progress >= 0.8 && once(`sa:t80:${a.id}:${s.attempt}`)) out.push(`🎯 <b>${esc(nameOf(a))}</b> is at ${Math.round(st.progress * 100)}% of its target (attempt #${s.attempt}). Close to passing: avoid anything risky now.`);
      if (st.maxUsed != null && st.maxUsed > 0.75 && once(`sa:risk:${a.id}:${day}`)) out.push(`🛟 <b>${esc(nameOf(a))}</b> has used ${Math.round(st.maxUsed * 100)}% of its max loss. Only ${Math.round((1 - st.maxUsed) * 100)}% of the margin is left.`);
    } catch { /* un compte en échec ne bloque pas les autres */ }
  }
  try {
    const L = store.loadJson('llm.json', null);
    if (L && L.startedAt && L.capital && (L.balance - L.capital) / L.capital <= -0.05 && once(`sa:llm:${day}`)) out.push(`🧠 The LLM trader is down ${usd(L.balance - L.capital)} (${(((L.balance - L.capital) / L.capital) * 100).toFixed(1)}%) since its start. Paper money, but worth a look at /llm.`);
  } catch { /* pas de trader LLM */ }
  return out;
}

/** Frein de dérive : une fois par jour, réduit de moitié (14 jours) le risque des stratégies qui perdent nettement. Retourne les messages. */
function driftGuard(cfg, store, now = Date.now()) {
  if (!cfg.driftGuard) return [];
  const day = new Date(now).toISOString().slice(0, 10);
  if (store.getMeta('lastDriftGuard') === day) return [];
  store.setMeta('lastDriftGuard', day);
  const adapt = require('./adapt'), out = [];
  for (const d of weekStats(cfg, store, now).drifting.filter((x) => x.n >= 12 && x.avgR <= -0.5)) {
    if (adapt.guardWeight(cfg, store, d.key, now) < 1) continue; // déjà freinée
    adapt.guardSet(store, d.key, now);
    out.push(`🛑 <b>Drift guard</b>: <code>${esc(d.key)}</code> lost ${d.avgR.toFixed(2)} R on average over ${d.n} trades this week. Its risk is <b>halved for 14 days</b> (paper trades keep being tracked). Turn off with DRIFT_GUARD=0.`);
  }
  return out;
}

/** /plan : où en est chaque compte et quoi faire (garder, attendre, prudence), plus les stratégies à surveiller et le repère de l'IA. */
function planText(cfg, store, now = Date.now()) {
  const w = weekStats(cfg, store, now), prices = {};
  const lines = ['🧭 <b>Plan</b> (simulation, not advice)'];
  const act = [];
  for (const r of w.accounts) {
    const n = nameOf(r.a), used = r.used ?? 0;
    let todo, icon = '🟢';
    if (r.phase === 'funded') { if (used > 0.65) { icon = '🔴'; todo = 'funded and the margin is thin: stay small, protect the account'; } else if (used > 0.35) { icon = '🟡'; todo = 'funded, margin getting used: no extra risk'; } else todo = 'funded and healthy: keep the normal routine and withdraw when allowed'; }
    else if (used > 0.75) { icon = '🔴'; todo = 'close to the max loss: do not add risk, accept a restart if it breaks'; }
    else if (r.progress != null && r.progress >= 0.8) { icon = '🟡'; todo = 'close to the target: keep the same size, no heroics'; }
    else todo = used > 0.4 ? 'in drawdown: keep going without increasing size' : 'on track: keep going';
    act.push({ icon, line: `${icon} ${esc(n)}: ${todo}${r.phase === 'funded' ? '' : ` (target ${Math.round(100 * (r.progress || 0))}%, max loss used ${Math.round(100 * used)}%)`}`, bad: icon === '🔴' ? 0 : icon === '🟡' ? 1 : 2 });
  }
  act.sort((p, q) => p.bad - q.bad);
  lines.push(...act.slice(0, 12).map((x) => x.line));
  if (w.drifting.length) lines.push('', '⚠️ Strategies to watch (week): ' + w.drifting.slice(0, 4).map((d) => `${esc(d.key)} ${d.avgR.toFixed(2)} R/${d.n}`).join(' · ') + (cfg.driftGuard ? ' — the drift guard halves the risk of the clearly losing ones.' : ' — DRIFT_GUARD=1 would halve the risk of the clearly losing ones.'));
  try { const L = store.loadJson('llm.json', null), b = L && require('./llmTrader').benchSummary(L); if (b) lines.push(`📏 AI trader ${b.llm >= 0 ? '+' : ''}${b.llm}% vs holding ${b.hold >= 0 ? '+' : ''}${b.hold}% vs EMA-cross ${b.ema >= 0 ? '+' : ''}${b.ema}%`); } catch { /* pas de repère */ }
  lines.push('', `<i>Week: ${usd(w.pnl)} on all accounts, ${w.trades} trades. /brief for today, /ask to ask anything.</i>`);
  return lines.join('\n');
}

module.exports = { planText, driftGuard, smartAlerts, weekStats, weeklySummary, morningBrief };
