/**
 * Compte « Vote 200K » (01/01/2027, demande de l'utilisateur) : défi FTMO en 2 étapes, en paper seulement.
 *
 * Signal : les 12 votes du Nasdaq de src/lucidVote.js, avec le même moteur (`run`) et les règles FTMO. 3 voix = 557 000 $ de Nasdaq pendant
 * l'évaluation (≈ 20 lots de US100.cash, 1 $ par point), 8/10 de cette taille une fois financé. Tout est fermé à −3 % sur la journée ou dès
 * l'objectif de l'étape ; plus d'ouverture dans les 2 heures avant la clôture (FTMO l'interdit) ; à plat autour des annonces et à 15 h 55.
 * Évaluation ou compte perdu : une nouvelle évaluation. Financé : tout le gain est retiré toutes les 10 séances.
 *
 * Simulation (docs/ftmo-vote-2026-12-31.txt, « risque moyen »), sur un an, test à l'aveugle : +18 800 $ en médiane, 81 % d'années dans le vert,
 * 1 sur 10 sous −2 600 $, pire −9 200 $, 2,4 évaluations. Autour de zéro en 2016, 2017, 2019 et 2023. Ce fichier donne le même résultat que la
 * simulation, séance par séance : blitz-lab/ftmo-vote/direct.js.
 */
const V = require('./lucidVote');
const { nyParts } = require('./nytime');
const { usd, px, esc, SIM, VOTERS } = V;

const FILE = 'ftmo-vote.json';
/** Règles FTMO 200K en 2 étapes (perte max fixe, perte du jour, 4 jours de trading, 80 % des gains, évaluation remboursée) et réglages du plan, en dollars. */
const R = {
  capital: 200_000, price: 1147, goal: { 1: 20_000, 2: 10_000 }, maxLoss: 20_000, dayLoss: 10_000, minDays: 4, split: 0.8,
  perVote: { eval: 557_000 / 3, funded: 445_600 / 3 }, // $ de Nasdaq par voix
  dayStop: 6000, noOpen: 120, // notre arrêt du jour ; plus d'ouverture à tant de minutes de la clôture
  wait: 2, cycle: 10, payMin: 1000, // séances d'attente après une étape ou un retrait, séances entre deux retraits, gain minimum retiré
};
/** Lots de US100.cash : 1 $ par point ; frais et glissement 0,01 % par sens (0,02 % l'aller-retour, comme Blitz). direct.js remplace ces fonctions par celles de la simulation. */
const LOT = { point: 1, pnl: (n, from, to) => n * (to - from), fee: (n, price) => Math.abs(n) * price * 0.0001, perVote: (money, price) => Math.round((money / price) * 10) / 10 };

const fresh = (t) => ({ v: 1, startedAt: t, attempt: 0, phase: 0, balance: R.capital, days: 0, wait: 0, cycle: 0, payouts: [], money: { fees: 0, paid: 0 }, pos: 0, trip: null, d: null, last: null, closed: [], history: [] });
/** phase : 0 pas commencé, 1 et 2 les étapes de l'évaluation, 3 financé. */
const phaseOf = (p) => (p === 3 ? 'funded' : p || 1);
const reached = (st) => st.phase < 3 && st.balance - R.capital >= R.goal[st.phase] - 0.01;
const floorOf = () => R.capital - R.maxLoss;
const dayPnl = (st, price) => V.dayPnl(st, price, LOT);
/** Perte du jour (négative) où tout est fermé : −3 %, ou ce qui reste avant la perte max. */
const dayFloor = (st) => Math.max(-R.dayStop, floorOf() - st.balance);
/** Gain du jour qui atteint l'objectif de l'étape. */
const dayGoal = (st) => (st.phase < 3 ? R.goal[st.phase] - (st.balance - R.capital) : null);
const note = (st, outcome, t, extra = {}) => { st.history = [...st.history, { attempt: st.attempt, phase: phaseOf(st.phase), outcome, at: t, balance: st.balance, days: st.days, ...extra }].slice(-40); };

function buy(st, t, wait) {
  st.attempt++; st.money.fees += R.price;
  Object.assign(st, { phase: 1, balance: R.capital, days: 0, wait, cycle: 0, payouts: [], since: t });
}
/** Étape réussie : la suivante, ou le compte financé, après deux séances. */
function pass(st, t) {
  note(st, 'passed', t);
  const ev = { type: 'pass', step: st.phase, days: st.days, balance: st.balance };
  Object.assign(st, { phase: st.phase + 1, balance: R.capital, days: 0, wait: R.wait, cycle: 0 });
  return ev;
}
/** Début de séance. Objectif déjà atteint : il ne manque que des jours de trading, un trade minuscule suffit. */
function startDay(st, day, left, t) {
  const out = [];
  st.last = day;
  st.d = { day, off: true };
  if (!st.phase) { buy(st, t, 0); out.push({ type: 'buy' }); }
  if (st.wait > 0) { st.wait--; return out; }
  if (reached(st)) {
    st.days++;
    out.push({ type: 'tiny', days: st.days });
    if (st.days >= R.minDays) out.push(pass(st, t));
    return out;
  }
  st.d = { day, eq: 0, px: null, orders: 0, stop: null, lot: null };
  return out;
}
/** Position voulue en lots : tant de lots par voix, décidés une fois pour la journée. left : minutes avant la clôture ; dans les 2 dernières heures, réduire ou fermer seulement. */
function wanted(st, net, price, left) {
  const d = st.d;
  d.lot ||= LOT.perVote(st.phase === 3 ? R.perVote.funded : R.perVote.eval, price);
  const was = Math.round(st.pos / d.lot), side = Math.sign(net);
  const n = left > R.noOpen ? net : side === Math.sign(was) ? side * Math.min(Math.abs(net), Math.abs(was)) : 0;
  return n * d.lot;
}
/** Extrêmes du cours depuis le dernier contrôle : null, 'loss' (arrêt du jour), 'lost' (perte max) ou 'goal' (objectif). La perte est regardée d'abord. */
function watch(st, hi, lo) {
  if (!st.pos || st.d.stop) return null;
  const good = st.pos > 0 ? hi : lo, bad = st.pos > 0 ? lo : hi, goal = dayGoal(st);
  if (dayPnl(st, bad) <= dayFloor(st)) return st.balance + dayFloor(st) - 2 * LOT.fee(st.pos, bad) <= floorOf() ? 'lost' : 'loss';
  return goal !== null && dayPnl(st, good) >= goal + LOT.fee(st.pos, good) ? 'goal' : null;
}
/** Cours où la journée en est à `eq` dollars ; net : une fois les frais de sortie payés (ils dépendent du cours : quelques tours suffisent). */
function priceAt(st, eq, net = false) {
  let p = st.d.px;
  for (let k = 0; k < (net ? 4 : 1); k++) p = st.d.px + (eq + (net ? LOT.fee(st.pos, p) : 0) - st.d.eq) / LOT.pnl(st.pos, st.d.px, st.d.px + 1);
  return p;
}
/** Tout fermer au niveau atteint ; stop : un sens de frais en plus pour le glissement ; objectif : ordre limite, frais compris. */
function cutAt(st, hit, t) {
  if (hit === 'goal') return V.fill(st, 0, priceAt(st, dayGoal(st), true), t, 'target', 1, LOT);
  return V.fill(st, 0, priceAt(st, dayFloor(st)), t, hit === 'loss' ? 'day stop' : 'max loss', 2, LOT);
}
/** Compte perdu : nouvelle évaluation tout de suite, elle démarre dans deux séances. */
function lose(st, t) {
  st.balance += st.d.eq;
  note(st, st.phase === 3 ? 'lost' : 'failed', t, { why: 'max loss hit', ...(st.phase === 3 ? { payouts: st.payouts.length, traderPaid: Math.round(st.payouts.reduce((s, p) => s + p.trader, 0)) } : {}) });
  const ev = { type: 'lost', phase: st.phase, attempt: st.attempt, balance: st.balance };
  st.d.stop = 'lost';
  buy(st, t, 1);
  return ev;
}
/** Fin de séance, position fermée : solde, étape réussie, retrait. */
function endDay(st, t) {
  const d = st.d;
  st.d = null; st.pend = null;
  if (!d || d.off) return [];
  st.ended = { day: d.day, eq: d.eq };
  if (d.stop === 'lost') return [];
  st.balance += d.eq;
  if (d.orders) st.days++;
  if (st.phase < 3) return reached(st) && st.days >= R.minDays ? [pass(st, t)] : [];
  const gain = st.balance - R.capital;
  if (++st.cycle < R.cycle || gain < R.payMin) return [];
  const refund = st.payouts.length ? 0 : R.price, trader = gain * R.split + refund;
  st.money.paid += trader;
  st.payouts.push({ t, amount: gain, trader });
  Object.assign(st, { balance: R.capital, cycle: 0, wait: R.wait });
  return [{ type: 'payout', n: st.payouts.length, amount: gain, trader, refund }];
}

const on = (cfg) => !!cfg.ftmoVote;
const RULES = { file: FILE, log: 'ftmo vote', on, unit: LOT, fresh, startDay, endDay, watch, cutAt, lose, floorOf, message, wanted };
/** Un passage du compte : voir `run` dans src/lucidVote.js. */
const run = (o) => V.run(o, RULES);

/* ------------------------------------------------------------------ */
/* Messages, site, résumés                                             */
/* ------------------------------------------------------------------ */

const LABEL = 'Vote 200K';
const HEAD = `🗳 <b>FTMO ${LABEL}</b>`;
const lots = (n) => `${Math.abs(Math.round(n * 100) / 100)} lots`;
const held = (n) => (n ? `${n > 0 ? 'long' : 'short'} ${lots(n)}` : 'flat');
const stepName = (p) => (p === 3 ? 'Funded account' : `Step ${p || 1}`);
const days = (n) => `${n} trading day${n > 1 ? 's' : ''}`;
const where = (st, equity) => `${stepName(st.phase)}: ${usd(equity)}, ${st.phase === 3 ? `payout after ${days(Math.max(1, R.cycle - st.cycle))}` : `target ${usd(R.capital + R.goal[st.phase || 1])}`}, max loss at ${usd(floorOf())}`;
/** Niveaux à poser sur la plateforme pour la position `to` prise au cours `price` : arrêt du jour, et objectif pendant l'évaluation. */
function levels(st, to, price, est) {
  const d = { ...st.d, eq: est - LOT.fee(to - st.pos, price), px: price }, s = { ...st, pos: to, d }, goal = dayGoal(st), fl = dayFloor(st);
  const far = goal !== null && priceAt(s, goal, true);
  return `Stop for all lots: ${px(priceAt(s, fl))} (day at ${usd(fl)})${far && Math.abs(far / price - 1) < 0.1 ? ` · target: ${px(far)} (step passed)` : ''}`;
}

function message(ev, st) {
  const result = ev.done ? `Position closed: <b>${usd(ev.done.pnl, true)}</b> · today ${usd(st.d?.eq ?? ev.done.pnl, true)}` : null, now = where(st, st.balance + (st.d?.eq || 0));
  switch (ev.type) {
    case 'order': {
      const k = ev.to - ev.from, v = ev.votes;
      return [`${HEAD} · ${ev.to ? (k > 0 ? '🟢' : '🔴') : '⚪'} <b>${k > 0 ? 'BUY' : 'SELL'} ${lots(k)} US100</b> → ${held(ev.to)}`,
        `Nasdaq ${px(ev.price)} · ${ev.news ? `flat for the news: ${esc(ev.news)}` : `votes: ${v.up} up, ${v.down} down (12 strategies)`}`,
        ev.to ? levels(st, ev.to, ev.price, ev.est) : `Position closed: ≈ <b>${usd(ev.trip, true)}</b> · today ≈ ${usd(ev.est, true)}`, where(st, st.balance + ev.est), SIM].join('\n');
    }
    case 'buy': return [`${HEAD} · 🎟 <b>2-step evaluation bought</b> (${usd(R.price)}, play money)`, `Step 1: +${usd(R.goal[1])}, step 2: +${usd(R.goal[2])}, max loss ${usd(R.maxLoss)}. Everything is closed at −${usd(R.dayStop)} on a day.`, SIM].join('\n');
    case 'tiny': return [`${HEAD} · ✋ <b>target already reached: trading day ${ev.days} of ${R.minDays}</b>`, 'FTMO counts a day as soon as one position is opened: 0.01 lot, closed right away, is enough today.', SIM].join('\n');
    case 'pass': return [`${HEAD} · 🏆 <b>step ${ev.step} passed</b> in ${days(ev.days)} (${usd(ev.balance)})`, `${ev.step === 1 ? `Step 2 (+${usd(R.goal[2])})` : 'The funded account'} starts after ${days(R.wait)}.`, SIM].join('\n');
    case 'payout': return [`${HEAD} · 💸 <b>simulated payout #${ev.n}: ${usd(ev.amount)}</b> → ${usd(ev.trader)} for you (${R.split * 100}%${ev.refund ? ` + ${usd(ev.refund)} of evaluation refunded` : ''})`, `Since the start: ${usd(st.money.paid)} paid out, ${usd(st.money.fees)} of evaluations.`, SIM].join('\n');
    case 'lost': return [`${HEAD} · ❌ <b>${ev.phase === 3 ? 'funded account' : `evaluation #${ev.attempt}, step ${ev.phase},`} lost</b> (max loss reached, balance ${usd(ev.balance)})`, ...(result ? [result] : []), `A new evaluation is bought (${usd(R.price)}), it starts after ${days(1)}.`, SIM].join('\n');
    case 'dayLoss': return [`${HEAD} · 🛑 <b>day stop reached (−${usd(R.dayStop)})</b>: close everything, flat until tomorrow`, result, now, SIM].join('\n');
    case 'goal': return [`${HEAD} · 🎯 <b>target of step ${st.phase} reached</b>: close everything, flat until tomorrow`, result, now, SIM].join('\n');
    default: return [`${HEAD} · ⚪ <b>position closed at the end of the day</b>`, result, now, SIM].join('\n'); // 'late'
  }
}

/** Chiffres du moment, au cours `price` (null : dernier cours vu) ; null si le compte n'a jamais tourné. */
function status(store, price = null, now = Math.floor(Date.now() / 1000)) {
  const st = store.loadJson(FILE, null);
  if (!st) return null;
  const p = price || st.d?.now || st.d?.px, lost = st.d?.stop === 'lost', unrealized = st.pos ? V.tripPnl(st, p, LOT) : 0;
  const live = st.d && !st.d.off ? (st.pos ? dayPnl(st, p) : st.d.eq) : null; // compte perdu dans la journée : sa perte, le nouveau repart de zéro
  const today = live ?? (st.ended?.day === nyParts(now).day ? st.ended.eq : 0), equity = st.balance + (lost ? 0 : live || 0);
  return { st, price: p, live: lost ? 0 : live || 0, today, equity, unrealized, progress: st.phase === 3 ? null : (equity - R.capital) / R.goal[st.phase || 1],
    used: Math.min(1, Math.max(0, (R.capital - equity) / R.maxLoss)), net: st.money.paid - st.money.fees };
}

/** Compte au format de la page « Bot » du site (mêmes champs que accountView, src/livePush.js), plus les votes et l'argent du plan. */
function view(store, price = null, { full = false, now = Math.floor(Date.now() / 1000) } = {}) {
  const z = status(store, price, now);
  if (!z) return null;
  const { st } = z, phase = phaseOf(st.phase), funded = phase === 'funded', attempt = st.attempt || 1, q = st.trip, r2 = (v) => Math.round(v * 100) / 100, floor = st.balance - R.dayLoss;
  const row = (t) => ({ market: 'nas100', sid: 'vote', name: 'Vote of 12 strategies', side: t.side, entry: r2(t.entry), exit: r2(t.exit), sl: null, sl0: null, tp: null, entryT: t.entryT, exitT: t.exitT, pnl: Math.round(t.pnl), risk: null, reason: t.reason, n: r2(t.n) });
  const mine = (t) => t.attempt === attempt && phaseOf(t.phase) === phase, last = (l, n) => (full ? l : l.slice(-n));
  return {
    id: 'ftmovote', firm: 'FTMO', tag: 'vote', label: LABEL, program: '2-step challenge 200K', attempt, phase, capital: R.capital,
    balance: r2(z.equity - z.unrealized), equity: r2(z.equity), realized: r2(z.equity - z.unrealized - R.capital), unrealized: r2(z.unrealized),
    target: funded ? null : R.capital + R.goal[phase], targetPct: funded ? null : (R.goal[phase] / R.capital) * 100, progress: z.progress, dailyLimitPct: (R.dayLoss / R.capital) * 100, dailyFloor: r2(floor), dailyUsed: Math.min(1, Math.max(0, -z.live / R.dayLoss)),
    dayStopUsd: R.dayStop, dayStopFloor: r2(st.balance - R.dayStop), dayStopUsed: Math.min(1, Math.max(0, -z.live / R.dayStop)), dayStopped: !!st.d?.stop, windowDays: null, daysLeft: null,
    maxLoss: R.maxLoss, maxFloor: floorOf(), maxUsed: z.used, trailing: false, days: st.days, minDays: R.minDays, bestDayPct: 0, payoutsMax: null, maxContracts: null, split: R.split * 100,
    payouts: funded ? { n: st.payouts.length, paid: Math.round(st.payouts.reduce((s, p) => s + p.amount, 0)), trader: Math.round(st.payouts.reduce((s, p) => s + p.trader, 0)), list: st.payouts.slice(-20) } : null, fillDelaySec: V.FILL_AFTER,
    open: st.pos ? [{ market: 'nas100', sid: 'vote', name: 'Vote of 12 strategies', side: st.pos > 0 ? 'long' : 'short', entry: r2(q.inVal / q.in), sl: null, sl0: null, tp: null, entryT: q.entryT, signal: null, notional: Math.round(Math.abs(st.pos) * z.price), n: r2(Math.abs(st.pos)), contract: 'lots', risk: null, pnl: r2(z.unrealized), ai: null }] : [],
    closed: last(st.closed.filter(mine), 150).map(row), history: st.history.slice(-5), archive: last(st.closed.filter((t) => !mine(t)), 300).map((t) => ({ ...row(t), attempt: t.attempt })), refused: null,
    plan: {
      state: !st.phase ? 'off' : st.wait > 0 ? 'wait' : 'on', next: null, evals: st.attempt, maxEvals: null, price: R.price, fees: st.money.fees, paid: Math.round(st.money.paid), net: Math.round(z.net),
      passed: st.history.filter((h) => h.outcome === 'passed' && h.phase === 2).length, lost: st.history.filter((h) => ['failed', 'lost'].includes(h.outcome)).length,
      size: st.d?.lot ?? null, stop: st.d?.stop || null, votes: st.d && !st.d.off && st.votes && nyParts(st.votes.t - 1).day === st.d.day ? st.votes : null, names: VOTERS.map(({ id, name }) => ({ id, name })),
    },
  };
}

/** Ligne pour les résumés, au format de todayStats : journée en cours, ou trades et retraits de `from` à `now`. null : compte pas commencé. */
function row(store, price = null, { from = null, now = Math.floor(Date.now() / 1000) } = {}) {
  const z = status(store, price, now);
  if (!z?.st.phase) return null;
  const { st } = z, day = nyParts(now).day, inside = (t) => (from ? t >= from && t <= now : nyParts(t).day === day);
  const t = st.closed.filter((x) => inside(x.exitT)), pay = st.payouts.filter((x) => inside(x.t)), sum = (l, f) => l.reduce((s, x) => s + f(x), 0), total = !st.d || st.d.day === day ? z.today : 0;
  return { a: { id: 'ftmovote', label: LABEL, firm: 'FTMO', futures: false }, total, realized: total - z.unrealized, unrealized: z.unrealized, pnl: sum(t, (x) => x.pnl), trades: t.length, wins: t.filter((x) => x.pnl > 0).length,
    open: st.pos ? 1 : 0, capital: R.capital, equity: z.equity, gain: z.equity - R.capital, progress: z.progress, phase: phaseOf(st.phase), attempt: st.attempt, used: z.used, paid: sum(pay, (x) => x.trader), payoutN: pay.length };
}

/** /vote : position, compte et argent du plan (les noms des stratégies sont dans la partie du compte Lucid, juste au-dessus). */
function report(cfg, store, price = null, now = Math.floor(Date.now() / 1000)) {
  if (!on(cfg)) return `FTMO ${LABEL}: off (FTMO_VOTE=0).`;
  const z = status(store, price, now);
  if (!z?.st.phase) return `${HEAD}\nStarts on the next trading day.`;
  const { st } = z, v = st.d && !st.d.off && st.votes && nyParts(st.votes.t - 1).day === nyParts(now).day ? st.votes : null;
  const lines = [HEAD, `${stepName(st.phase)}${st.phase === 3 ? ` · ${st.payouts.length} payout(s)` : ` · target ${Math.round(Math.max(0, z.progress) * 100)}%`}: <b>${usd(z.equity)}</b> (today ${usd(z.today, true)}) · max loss at ${usd(floorOf())}`];
  if (st.wait > 0 || st.d?.stop === 'lost') lines.push(`Starts trading after ${days(Math.max(1, st.wait))}.`);
  else {
    lines.push(`Position: <b>${held(st.pos)}</b>${st.pos ? ` (${usd(z.unrealized, true)})` : ''}${st.d?.stop ? ` · stopped for today (${{ loss: 'day stop', goal: 'target reached' }[st.d.stop]})` : ''}`);
    if (st.pos) lines.push(levels(st, st.pos, z.price, dayPnl(st, z.price)));
    if (v) lines.push(`Votes: ${v.up} up, ${v.down} down of ${VOTERS.length}${v.news ? ` · flat for the news: ${esc(v.news)}` : ''}`);
  }
  lines.push(`Money of the plan: ${usd(st.money.paid)} paid out − ${usd(st.money.fees)} for ${st.attempt} evaluation(s) = <b>${usd(z.net, true)}</b>`, SIM);
  return lines.join('\n');
}

module.exports = { FILE, R, LOT, RULES, on, run, fresh, startDay, endDay, wanted, watch, cutAt, lose, pass, dayPnl, dayFloor, dayGoal, message, status, view, row, report, isOpen: (store) => V.isOpen(store, FILE), shift: (store, by) => V.shift(store, by, FILE) };
