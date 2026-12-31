const test = require('node:test');
const assert = require('node:assert');
const V = require('../src/lucidVote');
const { offsetSec } = require('../src/nytime');

const { R, FILE } = V, cfg = { lucidVote: true };
const mem = (files = {}) => ({ files, loadJson: (f, d) => (files[f] ? structuredClone(files[f]) : d), saveJson: (f, v) => { files[f] = structuredClone(v); }, getMeta: () => null, setMeta: () => {} });
/** Instant (s) d'une heure de New York. */
const ny = (day, h, m = 0, s = 0) => { const t = Date.parse(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`) / 1000; return t - offsetSec(t + 5 * 3600) + s; };
/** Séance de 78 bougies : clôture de la bougie k donnée par f(k), mèches de 4 points. */
const session = (day, f) => Array.from({ length: 78 }, (_, k) => { const o = f(Math.max(0, k - 1)), c = f(k); return { t: ny(day, 9, 30) + k * 300, o, h: Math.max(o, c) + 4, l: Math.min(o, c) - 4, c }; });
// 16 séances calmes : ± 50 points autour de 20 000, clôture au milieu ; ouverture 10 points au-dessus : score 2 à l'achat ; 100 points en dessous : 2 à la vente
const calm = ['02-01', '02-02', '02-03', '02-04', '02-05', '02-08', '02-09', '02-10', '02-11', '02-12', '02-16', '02-17', '02-18', '02-19', '02-22', '02-23'].flatMap((d) => session(`2027-${d}`, (k) => 20000 + 50 * Math.sin((k / 77) * 4 * Math.PI)));
const DAY = '2027-02-24', up = session(DAY, (k) => 20010 + 5 * k), down = session(DAY, (k) => 19900 - 5 * k);
const at = (list, h, m) => { const c = [...calm, ...list].filter((b) => b.t + 300 <= ny(DAY, h, m)); return V.votes(V.frame(c), c.length - 1); };

/** Un passage du bot. Annonces : aucune, sauf `events`. */
async function pass(store, list, now, { price, m1 = [], quote = price, events = [], ...rest } = {}) {
  store.files['news-calendar.json'] = { at: now, events: [{ t: now + 40 * 86400, title: 'loin' }, ...events] };
  const m5 = [...calm, ...list].filter((b) => b.t + 300 <= now), sent = [];
  const out = await V.run({ cfg, store, channel: { sendText: async (t) => { sent.push(t); } }, now, data: { m5, m1, price: price ?? m5.at(-1).c, asOf: now }, quote: async () => quote ?? m5.at(-1).c, ...rest });
  return { out, sent, st: store.files[FILE] };
}
/** Séance (ou un morceau) : pour chaque bougie, un passage 3 s après sa fin (votes) et un autre 63 s après (ordre). */
async function play(store, list, from, to, opt = {}) {
  const all = [];
  for (let t = from; t <= to; t += 300) for (const s of [3, 63]) all.push(...(await pass(store, list, t + s, opt)).out);
  return all;
}

test('12 votes : chaque variante vote à son heure, dans le bon sens, et tout s\'arrête à 15 h 55', () => {
  assert.strictEqual(V.VOTERS.length, 12);
  assert.strictEqual(at(up, 10, 5).net, 0);
  assert.deepStrictEqual(at(up, 10, 10).list.map((v) => v.id), ['open1', 'open2', 'open3'], '0,3 × l\'amplitude dépassé');
  assert.deepStrictEqual(at(up, 10, 30).list.map((v) => v.id), ['noise1', 'noise2', 'noise3', 'open1', 'open2', 'open3', 'push2']);
  assert.strictEqual(at(up, 10, 35).net, 10, 'première heure cassée par le haut');
  assert.deepStrictEqual([at(up, 11, 30).net, at(up, 11, 30).list.some((v) => v.id === 'push2')], [11, false], 'push2 sorti à son objectif, push1 et push3 entrés');
  assert.strictEqual(at(up, 12, 30).net, 11, 'zone de bruit : objectif touché et repris à la même bougie');
  assert.strictEqual(at(up, 13, 25).net, 10);
  assert.strictEqual(at(up, 15, 50).net, 10);
  assert.strictEqual(at(up, 15, 55).net, 0);
  const s = at(down, 12, 0);
  assert.deepStrictEqual([s.up, s.down, s.net], [0, 8, -8], 'baisse : pas de vote de la première heure (achats seuls)');
  assert.strictEqual(at(session(DAY, (k) => 19990 - 5 * k), 12, 0).net, 0, 'contexte défavorable à la vente (score 1)');
  const few = [...calm.slice(-78 * 10), ...up]; // moins de 14 séances : pas de vote
  assert.strictEqual(V.votes(V.frame(few), few.length - 20).net, 0);
  // cours déjà au-delà du stop une minute après le signal : ce vote ne compte pas
  const c = [...calm, ...up].filter((b) => b.t + 300 <= ny(DAY, 10, 10));
  assert.deepStrictEqual(V.votes(V.frame(c), c.length - 1, 20010).net, 0);
});

test('nombre de MNQ : voix × taille ÷ 3, arrondi au plus proche', () => {
  const row = (size) => Array.from({ length: 13 }, (_, n) => V.contracts(size, n));
  assert.deepStrictEqual(row(1.5), [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
  assert.deepStrictEqual(row(0.75), [0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3]);
  assert.deepStrictEqual(row(0.5), [0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2]);
  assert.deepStrictEqual(row(3), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.strictEqual(V.contracts(1.5, -4), -2);
});

test('journée complète : achat de l\'éval, signaux, ordres une minute après, fermeture à 15 h 55, solde', async () => {
  const store = mem(), up = session(DAY, (k) => 20010 + 5 * Math.min(k, 24) + 0.5 * Math.max(0, k - 24)); // hausse le matin, calme ensuite
  const a = await pass(store, up, ny(DAY, 9, 30, 3));
  assert.deepStrictEqual(a.out.map((e) => e.type), ['buy']);
  assert.match(a.sent[0], /evaluation 1 of 5 this year.*bought \(\$85, play money\)/);
  const b = await pass(store, up, ny(DAY, 10, 10, 3)); // 3 voix : 2 MNQ, annoncés tout de suite
  assert.match(b.sent[0], /BUY 2 MNQ<\/b> → long 2 MNQ\nNasdaq 20,045\.0 · votes: 3 up, 0 down \(12 strategies\)\nEvaluation 1 of 5: \$50,000, target \$53,000, max loss at \$48,000\n.*play money/);
  assert.strictEqual(b.st.pos, 0, 'rien avant une minute');
  const c = await pass(store, up, ny(DAY, 10, 11, 3), { quote: 20050 });
  assert.strictEqual(c.st.pos, 2);
  assert.ok(Math.abs(c.st.d.eq + 2 * 2 * 20050 * 0.00003) < 1e-9, 'frais d\'un sens');
  const o = V.view(store, 20060, { now: ny(DAY, 10, 12) });
  assert.deepStrictEqual([o.open[0].side, o.open[0].n, o.open[0].entry, Math.round(o.unrealized)], ['long', 2, 20050, 38]);
  assert.deepStrictEqual([o.id, o.phase, o.attempt, o.capital, o.target, o.maxFloor], ['lucidvote', 1, 1, 50000, 53000, 48000]);
  assert.strictEqual(o.plan.votes.list.length, 3);
  const rest = await play(store, up, ny(DAY, 10, 15), ny(DAY, 15, 55));
  assert.deepStrictEqual(rest.map((e) => `${e.from}>${e.to}`), ['2>4', '4>5', '5>6', '6>0'], '7, 10, 11 puis 0 voix');
  const st = store.files[FILE];
  assert.strictEqual(st.pos, 0);
  assert.strictEqual(st.closed.length, 1, 'un aller-retour');
  assert.deepStrictEqual([st.closed[0].side, st.closed[0].n], ['long', 6]);
  assert.ok(Math.abs(st.closed[0].pnl - st.d.eq) < 1e-6, 'gain du trade = gain du jour');
  const eq = st.d.eq;
  assert.ok(eq > 1500 * 0.5 && eq < R.evalDayGain, `gain du jour ${eq}`);
  await pass(store, up, ny(DAY, 16, 0, 3));
  assert.ok(Math.abs(store.files[FILE].balance - R.capital - eq) < 1e-9);
  assert.strictEqual(store.files[FILE].d, null);
  const row = V.row(store, 20395, { now: ny(DAY, 16, 30) });
  assert.deepStrictEqual([Math.round(row.total), row.trades, row.wins, row.open], [Math.round(eq), 1, 1, 0], 'résultat du jour encore là le soir');
  assert.match(V.report(cfg, store, 20395, ny(DAY, 16, 30)), /Evaluation 1 of 5 · target \d+%.*today \+\$/s);
});

test('ordres partiels : le gain du trade suit chaque MNQ, un seul aller-retour jusqu\'au retour à plat', () => {
  const st = V.fresh(0);
  V.startDay(st, DAY, 200, 0);
  assert.strictEqual(V.fill(st, 4, 20000, 1, 'x'), null);
  assert.strictEqual(V.fill(st, 1, 20010, 2, 'x'), null);
  const done = V.fill(st, 0, 19980, 3, 'fin'), fees = (4 * 20000 + 3 * 20010 + 19980) * 2 * 0.00003;
  assert.ok(Math.abs(done.pnl - (3 * 2 * 10 - 2 * 20 - fees)) < 1e-6);
  assert.deepStrictEqual([done.side, done.n, done.entry, done.exit, done.reason, st.pos, st.d.orders], ['long', 4, 20000, 20002.5, 'fin', 0, 3], 'sortie moyenne');
  V.fill(st, 2, 20000, 4, 'x');
  const flip = V.fill(st, -2, 20010, 5, 'retournement'); // achat fermé, vente ouverte
  assert.ok(flip.pnl > 35 && st.pos === -2 && st.closed.length === 2);
});

test('objectif du jour : tout fermé à +1 140 $ en évaluation, plus d\'ordre jusqu\'au lendemain', async () => {
  const store = mem(), fast = session(DAY, (k) => 20010 + 12 * k);
  const ev = await play(store, fast, ny(DAY, 9, 35), ny(DAY, 15, 55)), k = ev.findIndex((e) => e.type === 'dayGain');
  assert.ok(k > 0 && k === ev.length - 1, 'rien après');
  const st = store.files[FILE];
  assert.ok(st.d.eq > 1100 && st.d.eq < 1300 && st.pos === 0 && st.d.stop === 'gain');
  assert.match(V.message(ev[k], st), /day target reached<\/b> \(\+\$1,140\): close everything, flat until tomorrow\nPosition closed: <b>\+\$/);
});

test('pertes : limite du jour à −1 200 $, puis compte perdu à 2 000 $ sous le plus haut de clôture', async () => {
  const store = mem();
  await play(store, up, ny(DAY, 9, 35), ny(DAY, 11, 30)); // 11 voix : 6 MNQ
  const { d, pos } = store.files[FILE];
  assert.strictEqual(pos, 6);
  const low = d.px - (R.dayLoss + d.eq) / 12 - 5;
  const a = await pass(store, up, ny(DAY, 11, 33, 3), { price: 20080, m1: [{ t: ny(DAY, 11, 32), h: 20130, l: low }] }); // mèche entre deux passages
  assert.deepStrictEqual(a.out.map((e) => e.type), ['dayLoss']);
  assert.ok(Math.abs(a.st.d.eq + R.dayLoss + 2 * 6 * 2 * low * 0.00003) < 0.05, `−1 200 $ et deux fois les frais : ${a.st.d.eq}`);
  assert.match(a.sent[0], /daily loss limit \(\$1,200\) reached<\/b>: flat until tomorrow/);
  assert.strictEqual((await play(store, up, ny(DAY, 11, 35), ny(DAY, 15, 55))).length, 0, 'plus d\'ordre ce jour-là');
  // compte déjà à 48 900 $ : la même baisse le fait sauter
  const st = V.fresh(0);
  V.startDay(st, DAY, 200, 0);
  st.balance = 48_900; V.fill(st, 6, 20000, 0, 'x');
  assert.strictEqual(V.watch(st, 20000, 20000 - 900 / 12), 'lost');
  V.cutAt(st, 'lost', 1);
  const ev = V.lose(st, 1);
  assert.deepStrictEqual([ev.phase, ev.more, st.phase, st.history.at(-1).outcome], ['eval', 4, 'off', 'failed']);
  assert.ok(st.balance <= 48_000 && st.balance > 47_980);
  assert.match(V.message({ ...ev, done: st.closed.at(-1) }, { ...st, last: DAY }), /evaluation 1 of 5 lost<\/b>.*\nPosition closed: <b>−\$\d+.*\nA new evaluation starts on the next trading day \(\$85, 4 left this year\)/);
  assert.match(V.message(ev, { ...st, last: '2027-12-10' }), /No new evaluation this year/);
});

test('annonce forte : à plat de 4 min avant à 6 min après, position reprise ensuite', async () => {
  const store = mem(), events = [{ t: ny(DAY, 12, 0), title: 'FOMC <Statement>' }];
  await play(store, up, ny(DAY, 9, 35), ny(DAY, 11, 50), { events });
  assert.strictEqual(store.files[FILE].pos, 6);
  const a = await pass(store, up, ny(DAY, 11, 55, 3), { events });
  assert.match(a.sent[0], /SELL 6 MNQ<\/b> → flat\nNasdaq .* · flat for the news: FOMC &lt;Statement&gt;\nPosition closed: ≈ <b>\+\$/);
  assert.strictEqual((await pass(store, up, ny(DAY, 11, 56, 3), { events })).st.pos, 0);
  assert.strictEqual((await play(store, up, ny(DAY, 12, 0), ny(DAY, 12, 0), { events })).length, 0);
  assert.strictEqual((await pass(store, up, ny(DAY, 12, 5, 3), { events })).out[0].to, 6);
  assert.strictEqual(V.newsAt(events, ny(DAY, 11, 50)), null);
  assert.strictEqual(V.newsAt(events, ny(DAY, 12, 5)), null);
});

test('évaluation réussie : +3 000 $ et meilleur jour à 40 % au plus ; taille réduite tant que le meilleur jour est trop gros', () => {
  const st = V.fresh(0), day = (eq, left = 200) => { V.startDay(st, `2027-03-${String(day.n = (day.n || 0) + 1).padStart(2, '0')}`, left, 0); const { size } = st.d; if (!st.d.off) { st.d.eq = eq; st.d.orders = 2; } return [size, V.endDay(st, 0).map((e) => e.type)]; };
  assert.deepStrictEqual(day(1300), [1.5, []]);
  assert.deepStrictEqual(day(1000), [1.5, []]);
  assert.deepStrictEqual(day(800), [1.5, []], '3 100 $ mais meilleur jour 42 %');
  assert.deepStrictEqual(day(100), [0.75, []], '40,6 %');
  assert.deepStrictEqual(day(100), [0.75, ['pass']]);
  assert.deepStrictEqual([st.phase, st.balance, st.wait], ['funded', 50000, 2]);
  assert.deepStrictEqual([day(0)[0], day(0)[0]], [undefined, undefined], 'deux séances d\'attente');
  assert.deepStrictEqual(day(1000), [0.5, []]);
  assert.strictEqual(V.view(mem({ [FILE]: st }), 20000).phase, 'funded');
});

test('compte financé : perte max suivie en séance, retraits, taille du coussin plein, arrêt à 15 000 $ retirés', () => {
  const st = Object.assign(V.fresh(0), { year: '2027', evals: 1, attempt: 1, phase: 'funded', balance: 50_500, peak: 50_500 });
  V.startDay(st, '2027-05-03', 170, 0);
  V.fill(st, 2, 20000, 0, 'x');
  V.watch(st, 20250, 20100); // +1 000 $ en séance
  assert.ok(Math.abs(st.peak - 51_497.6) < 0.01, `plus haut de séance ${st.peak}`);
  assert.ok(Math.abs(V.floorOf(st) - 49_497.6) < 0.01);
  const day = (balance, left = 170) => { Object.assign(st, { balance, peak: Math.max(st.peak, balance), pos: 0, trip: null, d: null }); return V.startDay(st, '2027-05-04', left, 0).map((e) => Math.round(e.amount ?? 0)); };
  assert.deepStrictEqual(day(52_500), [], 'pas encore 500 $ au-dessus de 52 100 $');
  assert.deepStrictEqual([day(52_700), st.balance, st.d.size], [[500], 52_200, 0.5]);
  assert.deepStrictEqual(day(54_400), [], 'coussin de 2 000 $ gardé');
  assert.strictEqual(st.d.size, 3);
  assert.strictEqual(st.d.cap, 4500);
  assert.deepStrictEqual([day(55_000), st.balance], [[900], 54_100]);
  assert.deepStrictEqual([day(54_100, 21), st.balance], [[2000], 52_100], 'dernières séances de l\'année : tout sort');
  assert.ok(Math.abs(st.money.paid - 0.9 * 3400) < 1e-9);
  assert.strictEqual(V.floorOf(st), 50_100);
  st.withdrawn = 14_500;
  assert.deepStrictEqual(day(56_000), [500, 0]);
  assert.deepStrictEqual([st.phase, st.done, st.withdrawn], ['off', true, 15_000]);
  assert.deepStrictEqual(V.startDay(Object.assign(st, { d: null }), '2027-05-05', 169, 0), []);
  assert.strictEqual(V.view(mem({ [FILE]: st }), 20000).phase, 'funded');
  assert.deepStrictEqual(V.startDay(Object.assign(st, { d: null }), '2028-01-03', 251, 0).map((e) => e.type), ['buy'], 'nouvelle année');
});

test('5 évaluations par an au plus, aucune dans les 30 dernières séances, remise à zéro le 1er janvier', async () => {
  const st = V.fresh(0);
  for (let k = 0; k < 7; k++) { V.startDay(Object.assign(st, { d: null, phase: 'off' }), `2027-04-0${k + 1}`, 180, 0); }
  assert.deepStrictEqual([st.evals, st.money.fees, st.phase], [5, 425, 'off']);
  const v = V.view(mem({ [FILE]: st }), 20000, { now: ny('2027-04-08', 12) });
  assert.deepStrictEqual([v.plan.state, v.plan.next, v.attempt, v.equity, v.plan.net], ['off', '2028-01-03', 6, 50000, -425]);
  for (const from of [null, ny('2027-04-01', 12)]) assert.strictEqual(V.row(mem({ [FILE]: st }), 20000, { from, now: ny('2027-04-08', 12) }), null, 'compte en attente : absent des résumés');
  assert.strictEqual(V.sessionsLeft('2027-12-31'), 1);
  assert.strictEqual(V.sessionsLeft('2026-12-31'), 1);
  assert.strictEqual(V.nextSession('2026-12-31'), '2027-01-04', '1er janvier férié');
  const store = mem();
  assert.strictEqual((await pass(store, [], ny('2027-12-01', 9, 31))).out.length, 0, '22 séances restantes : pas d\'achat');
  assert.strictEqual((await pass(store, [], ny('2028-01-03', 9, 31))).out[0].type, 'buy');
  assert.strictEqual((await pass(mem(), [], ny('2027-05-31', 10, 0))).out.length, 0, 'férié américain');
});

test('bot arrêté à la clôture : position fermée au dernier cours de la séance ; coupé : rien', async () => {
  const store = mem();
  await play(store, up, ny(DAY, 9, 35), ny(DAY, 12, 0));
  const next = '2027-02-25', a = await pass(store, up, ny(next, 9, 0), { price: 20500 });
  assert.deepStrictEqual([a.out[0].type, a.out[0].done.exit, a.st.pos, a.st.d], ['late', up[76].c, 0, null]);
  assert.match(a.sent[0], /position closed at the end of the day/);
  assert.deepStrictEqual(await V.run({ cfg: { lucidVote: false }, store, now: ny(next, 10, 0) }), []);
  assert.strictEqual(V.report({ lucidVote: false }, store), 'LucidDaily 50K vote: off (LUCID_VOTE=0).');
});

test('bougies de secours trop courtes (moins de 14 séances) : position gardée, puis fermée à l\'heure', async () => {
  const store = mem(), short = (h, m, s = 3) => { const now = ny(DAY, h, m, s), m5 = [...calm.slice(-78 * 5), ...up].filter((b) => b.t + 300 <= now); return V.run({ cfg, store, now, data: { m5, m1: [], price: m5.at(-1).c, asOf: now } }); };
  await play(store, up, ny(DAY, 9, 35), ny(DAY, 11, 35));
  assert.deepStrictEqual(await short(11, 40), []);
  assert.strictEqual(store.files[FILE].pos, 6);
  assert.strictEqual((await pass(store, up, ny(DAY, 11, 41, 3))).st.votes.t, ny(DAY, 11, 40), 'historique revenu : même bougie jugée au passage suivant');
  Object.assign(store.files[FILE].d, { cap: Infinity }); // sans l'objectif du jour
  assert.deepStrictEqual((await short(15, 56)).map((e) => [e.type, e.to]), [['order', 0]]);
  await short(15, 57);
  assert.strictEqual(store.files[FILE].pos, 0);
});

test('un passage du Nasdaq donne au compte vote tout l\'historique 5 min, pas les 5 jours des stops', async () => {
  const { MarketTrader } = require('../src/gold'), long = calm.slice(-300), store = mem();
  const tr = new MarketTrader({ id: 'nas100', name: 'x', file: 'nas100.json', enabled: true, strategies: [], startCapital: 1000, fetch: async () => ({ price: 20000, stops: long.slice(-78), daily: [], series: { '5m': long }, asOf: 5 }) }, store, { ...require('../src/config'), staleFeedFallback: false });
  await tr.run();
  assert.deepStrictEqual([tr.last.m5.length, tr.last.price, tr.last.asOf], [300, 20000, 5]);
});

test('site, résumés et changement de source : le compte vote est partout avec les autres', async () => {
  const store = mem(), full = { ...require('../src/config'), lucidVote: true };
  await play(store, up, ny(DAY, 9, 35), ny(DAY, 12, 0));
  const F = require('../src/ftmoAccount'), before = structuredClone(store.files[FILE]);
  assert.ok(F.openOn(store, 'nas100') && !F.openOn(store, 'gold'));
  F.shiftOpen(store, 'nas100', 100);
  const after = store.files[FILE];
  assert.strictEqual(after.d.px, before.d.px + 100);
  assert.ok(Math.abs(V.dayPnl(after, 20500) - V.dayPnl(before, 20400)) < 1e-6, 'même gain, prix décalés');
  store.files['nas100.json'] = { lastPrice: 20260 };
  const live = require('../src/livePush').buildLive(full, store, 'x', { withArchive: true }), a = live.accounts.find((x) => x.id === 'lucidvote');
  assert.ok(a && a.open.length === 1 && a.plan.votes.net === 11);
  assert.ok(!require('../src/livePush').buildLive({ ...full, lucidVote: false }, store, 'x').accounts.some((x) => x.id === 'lucidvote'));
  assert.ok(require('../src/todayReport').todayStats(full, store).some((r) => r.a.id === 'lucidvote'));
  assert.match(require('../src/weekly').morningBrief(full, store), /active accounts/);
});
