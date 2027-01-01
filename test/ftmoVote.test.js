const test = require('node:test');
const assert = require('node:assert');
const F = require('../src/ftmoVote'), L = require('../src/lucidVote'), votes = require('../src/votes');
const { offsetSec } = require('../src/nytime');

const { R, FILE } = F, cfg = { ftmoVote: true };
const mem = (files = {}) => ({ files, loadJson: (f, d) => (files[f] ? structuredClone(files[f]) : d), saveJson: (f, v) => { files[f] = structuredClone(v); }, getMeta: () => null, setMeta: () => {} });
/** Instant (s) d'une heure de New York. */
const ny = (day, h, m = 0, s = 0) => { const t = Date.parse(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`) / 1000; return t - offsetSec(t + 5 * 3600) + s; };
/** Séance de 78 bougies : clôture de la bougie k donnée par f(k), mèches de 4 points. */
const session = (day, f) => Array.from({ length: 78 }, (_, k) => { const o = f(Math.max(0, k - 1)), c = f(k); return { t: ny(day, 9, 30) + k * 300, o, h: Math.max(o, c) + 4, l: Math.min(o, c) - 4, c }; });
const calm = ['02-01', '02-02', '02-03', '02-04', '02-05', '02-08', '02-09', '02-10', '02-11', '02-12', '02-16', '02-17', '02-18', '02-19', '02-22', '02-23'].flatMap((d) => session(`2027-${d}`, (k) => 20000 + 50 * Math.sin((k / 77) * 4 * Math.PI)));
const DAY = '2027-02-24', up = session(DAY, (k) => 20010 + 5 * Math.min(k, 24) + 0.5 * Math.max(0, k - 24)); // hausse le matin, calme ensuite

/** Un passage du bot, sans annonce. */
async function pass(store, list, now, { price, m1 = [], quote = price, conf = cfg } = {}) {
  store.files['news-calendar.json'] = { at: now, events: [{ t: now + 40 * 86400, title: 'loin' }] };
  const m5 = [...calm, ...list].filter((b) => b.t + 300 <= now), sent = [];
  const o = { cfg: conf, store, channel: { sendText: async (t) => { sent.push(t); } }, now, data: { m5, m1, price: price ?? m5.at(-1).c, asOf: now }, quote: async () => quote ?? m5.at(-1).c };
  const out = conf === cfg ? await F.run(o) : await votes.run(o);
  return { out, sent, st: store.files[FILE] };
}
/** Pour chaque bougie, un passage 3 s après sa fin (votes) et un autre 63 s après (ordre). */
async function play(store, list, from, to, opt = {}) {
  const all = [];
  for (let t = from; t <= to; t += 300) for (const s of [3, 63]) all.push(...((await pass(store, list, t + s, opt)).out || []));
  return all;
}
/** Une séance sans marché : gain `eq`, avec ou sans ordre. */
function day(st, eq, orders = 1) {
  const a = F.startDay(st, `j${(st.k = (st.k || 0) + 1)}`, 200, st.k), off = st.d.off;
  if (!off) Object.assign(st.d, { eq, orders });
  return [...a, ...F.endDay(st, st.k)].map((e) => e.type).join(' ') || (off ? 'attente' : 'joué');
}

test('taille : 557 000 $ pour 3 voix en évaluation, 8/10 une fois financé, lots au dixième ; rien de plus à partir de 14 h', () => {
  const st = F.fresh(0);
  F.startDay(st, DAY, 200, 0);
  const lots = (net, left = 300) => Math.round(F.wanted(st, net, 27850, left) * 10) / 10;
  assert.deepStrictEqual([lots(3), lots(-12), lots(0), st.d.lot], [20.1, -80.4, 0, 6.7]);
  st.pos = 5 * 6.7; // 5 voix à l'achat
  assert.deepStrictEqual([lots(9, 125), lots(9, 120), lots(5, 60), lots(2, 60), lots(-3, 60), lots(0, 60)], [60.3, 33.5, 33.5, 13.4, 0, 0], '13 h 55, puis 14 h : même position, réduite ou fermée, jamais retournée');
  st.pos = 0;
  assert.strictEqual(lots(4, 120), 0, 'aucune ouverture dans les 2 heures avant la clôture');
  Object.assign(st, { phase: 3 });
  F.startDay(st, DAY, 200, 0);
  assert.strictEqual(lots(3), 15.9);
});

test('journée complète : achat de l\'évaluation, lots, stop et objectif annoncés tout de suite, ordre une minute après, tout fermé à 15 h 55', async () => {
  const store = mem();
  assert.match((await pass(store, up, ny(DAY, 9, 30, 3))).sent[0], /2-step evaluation bought<\/b> \(\$1,147, play money\)\nStep 1: \+\$20,000, step 2: \+\$10,000, max loss \$20,000/);
  const b = await pass(store, up, ny(DAY, 10, 10, 3));
  assert.match(b.sent[0], /BUY 27\.9 lots US100<\/b> → long 27\.9 lots\nNasdaq 20,045\.0 · votes: 3 up, 0 down \(12 strategies\)\nStop for all lots: 19,832\.0 \(day at −\$6,000\) · target: 20,765\.\d \(step passed\)\nStep 1: \$200,000, target \$220,000, max loss at \$180,000\n.*play money/);
  assert.strictEqual(b.st.pos, 0, 'rien avant une minute');
  const c = await pass(store, up, ny(DAY, 10, 11, 3), { quote: 20050 });
  assert.ok(Math.abs(c.st.pos - 27.9) < 1e-9 && Math.abs(c.st.d.eq + 27.9 * 20050 * 0.0001) < 1e-9, 'frais d\'un sens');
  const v = F.view(store, 20060, { now: ny(DAY, 10, 12) });
  assert.deepStrictEqual([v.open[0].side, v.open[0].n, v.open[0].contract, v.open[0].entry, Math.round(v.unrealized)], ['long', 27.9, 'lots', 20050, 223]);
  assert.deepStrictEqual([v.id, v.firm, v.phase, v.attempt, v.capital, v.target, v.maxFloor, v.dailyFloor, v.trailing, v.plan.maxEvals, v.plan.votes.net], ['ftmovote', 'FTMO', 1, 1, 200000, 220000, 180000, 190000, false, null, 3]);
  const rest = await play(store, up, ny(DAY, 10, 15), ny(DAY, 15, 55)), st = store.files[FILE];
  assert.deepStrictEqual(rest.map((e) => [e.type, Math.round(e.from / 9.3), Math.round(e.to / 9.3)]), [['order', 3, 7], ['order', 7, 10], ['order', 10, 11], ['order', 11, 0]]);
  assert.deepStrictEqual([st.pos, st.closed.length, st.closed[0].attempt, st.closed[0].phase], [0, 1, 1, 1]);
  assert.ok(Math.abs(st.closed[0].pnl - st.d.eq) < 1e-6 && st.d.eq > 1000, 'gain du trade = gain du jour');
  const { eq } = st.d;
  await pass(store, up, ny(DAY, 16, 0, 3));
  assert.ok(Math.abs(store.files[FILE].balance - R.capital - eq) < 1e-9 && store.files[FILE].days === 1 && store.files[FILE].d === null);
  const r = F.row(store, 20100, { now: ny(DAY, 16, 30) });
  assert.deepStrictEqual([Math.round(r.total), r.trades, r.wins, r.open, r.a.firm, r.a.futures], [Math.round(eq), 1, 1, 0, 'FTMO', false]);
});

test('arrêt du jour à −3 % : fermé au niveau, deux fois les frais, rien jusqu\'au lendemain', async () => {
  const store = mem();
  await play(store, up, ny(DAY, 9, 35), ny(DAY, 11, 30)); // 11 voix : 102,3 lots
  const { d, pos } = store.files[FILE], low = d.px - (R.dayStop + d.eq) / pos - 5;
  const a = await pass(store, up, ny(DAY, 11, 33, 3), { price: 20080, m1: [{ t: ny(DAY, 11, 32), h: 20130, l: low }] }); // mèche entre deux passages
  assert.deepStrictEqual(a.out.map((e) => e.type), ['dayLoss']);
  assert.ok(Math.abs(a.st.d.eq + R.dayStop + 2 * pos * low * 0.0001) < 1, `−6 000 $ et deux fois les frais : ${a.st.d.eq}`);
  assert.match(a.sent[0], /day stop reached \(−\$6,000\)<\/b>: close everything, flat until tomorrow\nPosition closed: <b>−\$/);
  assert.strictEqual((await play(store, up, ny(DAY, 11, 35), ny(DAY, 15, 55))).length, 0);
});

test('objectif atteint en séance : fermé pile à l\'objectif, 4 jours de trading au moins, puis l\'étape 2 deux séances après', async () => {
  const store = mem();
  await play(store, up, ny(DAY, 9, 35), ny(DAY, 11, 30));
  store.files[FILE].balance = 218_000; // étape 1 presque réussie
  const a = await pass(store, up, ny(DAY, 11, 33, 3), { price: 20140, m1: [{ t: ny(DAY, 11, 32), h: 20200, l: 20120 }] }), { st } = a;
  assert.deepStrictEqual(a.out.map((e) => e.type), ['goal']);
  assert.ok(Math.abs(st.balance + st.d.eq - 220_000) < 1e-6);
  assert.match(a.sent[0], /target of step 1 reached<\/b>: close everything, flat until tomorrow\n.*\nStep 1: \$220,000, target \$220,000/);
  F.endDay(st, 1);
  assert.deepStrictEqual([st.days, st.phase], [1, 1]);
  assert.deepStrictEqual([day(st), day(st), day(st)], ['tiny', 'tiny', 'tiny pass'], 'un petit trade par jour suffit');
  assert.deepStrictEqual([st.phase, st.balance, st.days, st.wait], [2, 200_000, 0, 2]);
  assert.deepStrictEqual([day(st), day(st), day(st, 4000), day(st, 3000), day(st, 0, 0), day(st, 2000), day(st, 1500)], ['attente', 'attente', 'joué', 'joué', 'joué', 'joué', 'pass'], 'jour sans trade non compté');
  assert.deepStrictEqual([st.phase, F.view(mem({ [FILE]: st }), 20000).phase, F.view(mem({ [FILE]: st }), 20000).plan.passed], [3, 'funded', 1]);
});

test('perte : stop ramené à la perte max, compte perdu, nouvelle évaluation tout de suite, elle démarre deux séances après', () => {
  const st = F.fresh(0);
  F.startDay(st, DAY, 200, 0);
  st.balance = 183_500; st.pos = 0;
  L.fill(st, 60, 20000, 0, 'x', 1, F.LOT);
  assert.strictEqual(F.dayFloor(st), -3500);
  assert.strictEqual(F.watch(st, 20000, 19945), null);
  assert.strictEqual(F.watch(st, 20000, 19935), 'lost');
  const done = F.cutAt(st, 'lost', 1), ev = F.lose(st, 1);
  assert.match(F.message({ ...ev, done }, st), /evaluation #1, step 1, lost<\/b> \(max loss reached, balance \$179,7\d\d\)\nPosition closed: <b>−\$3,\d+<\/b>.*\nA new evaluation is bought \(\$1,147\), it starts after 1 trading day\./);
  assert.deepStrictEqual([st.attempt, st.phase, st.balance, st.money.fees, st.history.at(-1).outcome, st.closed.at(-1).attempt], [2, 1, 200_000, 2294, 'failed', 1]);
  const v = F.view(mem({ [FILE]: st }), 20000, { now: 2 });
  assert.deepStrictEqual([v.equity, v.attempt, v.closed.length, v.archive.length, v.plan.state, v.plan.lost], [200000, 2, 0, 1, 'wait', 1]);
  assert.deepStrictEqual(F.endDay(st, 2), []);
  assert.deepStrictEqual([day(st), day(st, 100), st.balance], ['attente', 'joué', 200_100]);
});

test('financé : tout le gain retiré toutes les 10 séances (80 % + évaluation remboursée la 1re fois), 1 000 $ au moins', () => {
  const st = Object.assign(F.fresh(0), { phase: 3, attempt: 1, money: { fees: 1147, paid: 0 } });
  for (let k = 0; k < 9; k++) assert.strictEqual(day(st, 500), 'joué');
  assert.strictEqual(day(st, 500), 'payout');
  assert.deepStrictEqual([st.balance, st.money.paid, st.wait], [200_000, 5147, 2]);
  assert.match(F.message({ type: 'payout', n: 1, ...st.payouts[0], refund: 1147 }, st), /simulated payout #1: \$5,000<\/b> → \$5,147 for you \(80% \+ \$1,147 of evaluation refunded\)/);
  assert.deepStrictEqual([day(st), day(st)], ['attente', 'attente']);
  for (let k = 0; k < 10; k++) assert.strictEqual(day(st, k ? 0 : 900), 'joué', 'pas assez de gain');
  assert.strictEqual(day(st, 100), 'payout');
  assert.strictEqual(st.money.paid, 5147 + 800, 'pas de second remboursement');
});

test('les deux comptes vote ensemble : mêmes votes, chacun son message ; site, résumés, /vote, /pnl, menu et export', async () => {
  const store = mem(), full = { ...require('../src/config'), lucidVote: true, ftmoVote: true };
  const sent = (await pass(store, up, ny(DAY, 9, 30, 3), { conf: full })).sent;
  assert.deepStrictEqual(sent.map((t) => /LucidDaily|FTMO/.exec(t)[0]), ['LucidDaily', 'FTMO']);
  await play(store, up, ny(DAY, 9, 35), ny(DAY, 12, 0), { conf: full });
  assert.deepStrictEqual([store.files[L.FILE].votes, Math.round(store.files[FILE].pos / 9.3)], [store.files[FILE].votes, 11]);
  const acc = require('../src/ftmoAccount'), before = structuredClone(store.files[FILE]);
  assert.ok(acc.openOn(store, 'nas100') && !acc.openOn(store, 'gold'));
  acc.shiftOpen(store, 'nas100', 100);
  assert.ok(Math.abs(F.dayPnl(store.files[FILE], 20500) - F.dayPnl(before, 20400)) < 1e-6, 'même gain, prix décalés');
  store.files['nas100.json'] = { lastPrice: 20260 };
  const { buildLive } = require('../src/livePush'), ids = (c) => buildLive(c, store, 'x').accounts.map((x) => x.id).filter((x) => x.endsWith('vote'));
  assert.deepStrictEqual([ids(full), ids({ ...full, ftmoVote: false }), ids({ ...full, lucidVote: false })], [['lucidvote', 'ftmovote'], ['lucidvote'], ['ftmovote']]);
  assert.deepStrictEqual(require('../src/todayReport').todayStats(full, store).filter((r) => r.a.id.endsWith('vote')).length, 2);
  assert.match(votes.report(full, store, 20260), /LucidDaily 50K vote[^]*FTMO Vote 200K<\/b>\nStep 1 · target \d+%[^]*Stop for all lots: [^]*Money of the plan: \$0 paid out − \$1,147 for 1 evaluation/);
  assert.match(votes.report({ ...full, ftmoVote: false }, store), /FTMO Vote 200K: off \(FTMO_VOTE=0\)\.$/);
  const pnl = (arg) => acc.dailyReport(full, store, arg);
  assert.ok(/Lucid 🗳/.test(pnl('')) && /FTMO 🗳 <b>Vote 200K<\/b>/.test(pnl('')));
  assert.ok(!/FTMO 🗳/.test(pnl('lucid')) && /Lucid 🗳/.test(pnl('lucid')) && /FTMO 🗳/.test(pnl('ftmo')) && !/Lucid 🗳/.test(pnl('ftmo')));
});
