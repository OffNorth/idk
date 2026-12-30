// Une bougie est jugée une seule fois, à sa clôture, sur des données lues APRÈS sa fin (30/12/2026 : un achat Nasdaq est
// parti sur une bougie lue quelques secondes trop tôt)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mt5 = require('../src/mt5');
const markets = require('../src/markets');
const { Store } = require('../src/store');

const KEY = 'k'.repeat(40);
const cfg = (o = {}) => ({ ...require('../src/config'), oandaToken: '', intradayFeed: 'auto', mt5Key: KEY, mt5Markets: ['nas100', 'spx'], ...o });
const EDGE = Date.UTC(2026, 10, 25, 15, 0) / 1000; // mercredi 10 h à New York : fin de la bougie de 9 h 55

/** Faux PC : envoie toutes les 10 s (à :06, :16…) ; la bougie en cours a pour clôture le cours du moment de l'envoi. */
function pc(clock, { stop = Infinity } = {}) {
  let reads = 0;
  const f = async (url, opt) => {
    reads++;
    const push = Math.min(stop, Math.floor((clock() - 6) / 10) * 10 + 6);
    const bars = {};
    for (const [k, since] of Object.entries(JSON.parse(opt.body).since)) {
      const tf = Number(k.split(':')[1]);
      bars[k] = [];
      for (let t = Math.ceil(since / tf) * tf; t <= push; t += tf) bars[k].push([t, 100, 102, 99, t + tf <= push ? 101 : 50, 5]); // 101 : bougie finie
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, seen_at: new Date(push * 1000).toISOString(), now: clock() * 1000, bars }) };
  };
  return { f, reads: () => reads };
}

test('MT5 : la bougie qui vient de finir attend le prochain envoi du PC, puis elle est complète', async () => {
  mt5._reset();
  let t = EDGE + 3;
  const clock = () => t, slept = [], sleep = async (ms) => { slept.push(ms); t += ms / 1000; };
  const p = pc(clock);
  const out = await markets.realtime(cfg(), 'nas100', ['5m'], { session: true, fetcher: p.f, now: t, clock, sleep });
  const bar = out.m5.find((b) => b.t === EDGE - 300);
  assert.strictEqual(bar.c, 101, 'vraie clôture, pas le cours vu 7 s plus tôt');
  assert.ok(out.asOf >= EDGE);
  assert.ok(slept.length >= 1 && t <= EDGE + 9, 'attente de quelques secondes seulement');
  const n = slept.length;
  assert.ok((await markets.realtime(cfg(), 'spx', ['5m'], { session: true, fetcher: p.f, now: t, clock, sleep })).asOf >= EDGE);
  assert.strictEqual(slept.length, n, "l'autre marché n'attend plus");
  t = EDGE + 63;
  await markets.realtime(cfg(), 'nas100', ['5m'], { session: true, fetcher: p.f, now: t, clock, sleep });
  assert.strictEqual(slept.length, n, "pas d'attente aux minutes sans bougie 5 min finie");
  t = EDGE + 303;
  await markets.realtime(cfg(), 'nas100', ['1d'], { session: true, fetcher: p.f, now: t, clock, sleep });
  assert.strictEqual(slept.length, n, "stratégies journalières seules : pas d'attente");
});

test('MT5 : PC muet → 15 s d\'attente au plus pour tous les marchés, et la bougie n\'est pas donnée comme finie', async () => {
  mt5._reset();
  let t = EDGE + 3;
  const clock = () => t, sleep = async (ms) => { t += ms / 1000; };
  const p = pc(clock, { stop: EDGE - 4 });
  const out = await markets.realtime(cfg(), 'nas100', ['5m'], { session: true, fetcher: p.f, now: t, clock, sleep });
  assert.ok(out.asOf < EDGE);
  assert.ok(t - (EDGE + 3) <= 17);
  const t1 = t;
  await markets.realtime(cfg(), 'spx', ['5m'], { session: true, fetcher: p.f, now: t, clock, sleep });
  assert.strictEqual(t, t1);
});

test('MT5 : première bougie après l\'ouverture attendue, rien hors séance', async () => {
  for (const [edge, waits] of [[Date.UTC(2026, 10, 25, 14, 35) / 1000, true], [Date.UTC(2026, 10, 25, 21, 0) / 1000, true], [Date.UTC(2026, 10, 25, 21, 5) / 1000, false], [Date.UTC(2026, 10, 25, 14, 30) / 1000, false]]) {
    mt5._reset();
    let t = edge + 3, n = 0;
    const clock = () => t, sleep = async (ms) => { n++; t += ms / 1000; };
    await mt5.mt5Intraday(cfg(), 'nas100', ['5m'], { session: true, fetcher: pc(clock).f, now: t, clock, sleep });
    assert.strictEqual(n > 0, waits, new Date(edge * 1000).toISOString());
  }
});

test('cache : relu dès qu\'une bougie vient de finir ; heure des données = heure du relevé', async (ctx) => {
  markets._memo.clear();
  ctx.mock.timers.enable({ apis: ['Date'], now: (EDGE - 20) * 1000 });
  let n = 0;
  const load = async () => { n++; return [{ t: 1 }]; };
  await markets.cached('k5', 120, load, 300);
  assert.strictEqual(markets.asOf('k5'), EDGE - 22);
  ctx.mock.timers.setTime((EDGE - 5) * 1000);
  await markets.cached('k5', 120, load, 300);
  assert.strictEqual(n, 1, 'même bougie en cours : cache');
  ctx.mock.timers.setTime((EDGE + 3) * 1000);
  await markets.cached('k5', 120, async () => { throw new Error('panne'); }, 300);
  assert.ok(markets.asOf('k5') < EDGE, 'panne : anciennes bougies gardées, pas données comme finies');
  await markets.cached('k5', 120, load, 300);
  assert.strictEqual(n, 2, 'bougie finie depuis le relevé : relu');
  assert.ok(markets.asOf('k5') >= EDGE);
  assert.strictEqual(markets.asOf('jamais lu'), undefined);
  // Yahoo en retard (futures, ^RUT) : jusqu'au dernier cours reçu
  const late = Object.defineProperty([{ t: 1 }], 'tickT', { value: EDGE - 900 });
  await markets.cached('late', 120, async () => late, 300);
  assert.strictEqual(markets.asOf('late'), EDGE - 895);
  markets._memo.clear();
});

test('Yahoo : le dernier cours en direct va dans sa bougie', async (ctx) => {
  const t0 = EDGE - 600;
  const body = { chart: { result: [{ timestamp: [t0, t0 + 300, t0 + 457], indicators: { quote: [{ open: [10, 11, 13], high: [11, 12, 13], low: [9, 10.5, 13], close: [11, 12, 13], volume: [5, 6, 0] }] } }] } };
  ctx.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, json: async () => body }));
  const { fetchYahoo } = require('../src/yahoo');
  const b = await fetchYahoo('X', '5m', { range: '1d' });
  assert.deepStrictEqual(b.map((x) => ({ ...x })), [{ t: t0, o: 10, h: 11, l: 9, c: 11, v: 5 }, { t: t0 + 300, o: 11, h: 13, l: 10.5, c: 13, v: 6 }]);
  assert.strictEqual(b.tickT, t0 + 457);
  body.chart.result[0].timestamp[2] = t0 + 612; // premier cours de la bougie suivante
  assert.strictEqual((await fetchYahoo('X', '5m', { range: '1d' }))[2].t, t0 + 600);
});

test('passage : une bougie pas encore finie dans les données attend ; jugée ensuite sur sa vraie clôture, une seule fois', async (ctx) => {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'asof-')));
  ctx.mock.timers.enable({ apis: ['Date'], now: (EDGE + 5) * 1000 });
  const bars = (last) => { const l = []; for (let k = 400; k >= 1; k--) l.push({ t: EDGE - k * 300, o: 100, h: 101, l: 99, c: 100, v: 1 }); l[l.length - 1].c = last; return l; };
  let data = { c: 105, asOf: EDGE - 4 };
  const seen = [];
  const market = { id: 'nas100', name: 'x', file: 'x.json', enabled: true, strategies: ['hold'], startCapital: 1000, positionPct: 100, feePct: 0, financingPct: 0,
    async fetch() { const s = bars(data.c); return { price: data.c, stops: s, daily: null, fx: null, vix: null, aux: {}, series: { '5m': s }, feed: 'yahoo', asOf: data.asOf }; } };
  const c = { ...require('../src/config'), staleFeedFallback: false, ftmoEnabled: false };
  const pass = async () => {
    const tr = new markets.MarketTrader(market, store, c);
    tr.strategies = [{ id: 'cassure', name: 'cassure', tf: '5m', warmup: 5, compute: (b) => ({ c: b.map((x) => x.c), t: b.map((x) => x.t) }), evaluate: (ind, i) => { seen.push([ind.t[i], ind.c[i]]); return ind.c[i] > 104 ? { entry: 'long', sl: 95 } : {}; } }];
    return tr.run();
  };
  assert.deepStrictEqual((await pass()).filter((e) => e.type === 'open'), [], 'cassure vue 4 s avant la clôture : rien');
  assert.deepStrictEqual(seen, [[EDGE - 600, 100]], 'dernière bougie finie seulement');
  data = { c: 102, asOf: EDGE + 6 }; // la bougie finie est repassée sous le niveau
  ctx.mock.timers.setTime((EDGE + 65) * 1000);
  assert.deepStrictEqual(await pass(), []);
  assert.deepStrictEqual(seen[1], [EDGE - 300, 102]);
  ctx.mock.timers.setTime((EDGE + 125) * 1000);
  await pass();
  assert.strictEqual(seen.length, 2, 'jugée une seule fois');
});

test('stop touché dans les dernières secondes de la bougie : vu au passage suivant', async (ctx) => {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'asof-')));
  ctx.mock.timers.enable({ apis: ['Date'], now: (EDGE + 5) * 1000 });
  let low = 99, asOfT = EDGE - 4;
  const market = { id: 'nas100', name: 'x', file: 'y.json', enabled: true, strategies: ['hold'], startCapital: 1000, positionPct: 100, feePct: 0, financingPct: 0,
    async fetch() { const s = []; for (let k = 50; k >= 1; k--) s.push({ t: EDGE - k * 300, o: 100, h: 101, l: k === 1 ? low : 99, c: 100, v: 1 }); return { price: 100, stops: s, daily: null, fx: null, vix: null, aux: {}, series: { '5m': s }, feed: 'yahoo', asOf: asOfT }; } };
  const c = { ...require('../src/config'), staleFeedFallback: false, ftmoEnabled: false };
  const strat = { id: 'z', name: 'z', tf: '5m', warmup: 5, compute: (b) => b, evaluate: () => ({}) };
  const mk = () => { const tr = new markets.MarketTrader(market, store, c); tr.strategies = [strat]; return tr; };
  const tr = mk();
  tr.account('z').position = { side: 'long', entry: 100, sl: 97, initSl: 97, size: 1000, entryT: EDGE - 3600, checkedFrom: EDGE - 600 };
  tr.save();
  assert.deepStrictEqual(await mk().run(), []);
  low = 96; asOfT = EDGE + 60; // mèche des 4 dernières secondes, le cours est déjà revenu
  ctx.mock.timers.setTime((EDGE + 65) * 1000);
  const ev = await mk().run();
  assert.strictEqual(ev[0]?.type, 'close');
  assert.strictEqual(ev[0].trade.exit, 97);
});

test('passages calés 3 s après la minute ronde', () => {
  const { nextDelay, every } = require('../src/ticker');
  assert.strictEqual(nextDelay(60_000 * 100 + 3000, 60_000), 60_000);
  assert.strictEqual(nextDelay(60_000 * 100, 60_000), 3000);
  assert.strictEqual(nextDelay(60_000 * 100 + 40_000, 60_000), 23_000);
  assert.strictEqual(nextDelay(60_000 * 100 + 2_990, 60_000), 60_010, 'minuterie en avance : pas deux passages de suite');
  assert.strictEqual(nextDelay(300_000 * 100 + 63_000, 300_000), 240_000);
  let now = 60_000 * 100 + 40_000, n = 0; const plans = [];
  const stop = every(60_000, () => n++, { clock: () => now, setT: (fn, ms) => { plans.push([fn, ms]); return plans.length; }, clearT: () => {} });
  assert.deepStrictEqual([n, plans[0][1]], [1, 23_000]);
  now += 23_000; plans[0][0]();
  assert.deepStrictEqual([n, plans[1][1]], [2, 60_000]);
  stop();
});

test('exécution : les 30 s comptent depuis le signal', async () => {
  const { delayedFills } = require('../src/fill');
  const now = Math.floor(Date.now() / 1000);
  let slept = null;
  const ev = { type: 'open', market: { id: 'nas100' }, strategy: { id: 's' }, pos: { entryT: now - 12 } };
  await delayedFills({ fillDelaySec: 30 }, [ev], [{ follows: () => true }], { sleep: async (ms) => { slept = ms; }, fetcher: async () => [{ t: now, c: 1 }] });
  assert.ok(slept > 16_000 && slept <= 18_000, String(slept));
});
