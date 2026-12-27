const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const mt5 = require('../src/mt5');
const markets = require('../src/markets');

const KEY = 'k'.repeat(40);
const cfg = (o = {}) => ({ ...require('../src/config'), oandaToken: '', intradayFeed: 'auto', mt5Key: KEY, mt5Markets: ['nas100', 'eurusd'], ...o });
const NOW = Date.UTC(2026, 10, 25, 15, 0) / 1000; // mercredi 10 h à New York

/** Faux relais : bougies régulières jusqu'à `end`, dernier signe de vie du PC à `seen`. */
function relay(st, calls = []) {
  return async (url, opt) => {
    const body = JSON.parse(opt.body);
    calls.push({ url, headers: opt.headers, body });
    if (st.status) return { ok: false, status: st.status };
    const bars = {};
    for (const [k, since] of Object.entries(body.since || {})) {
      const tf = Number(k.split(':')[1]);
      bars[k] = [];
      for (let t = Math.ceil(Math.max(since, st.start || 0) / tf) * tf; t <= st.end; t += tf) bars[k].push([t, 100, 102, 99, 101, 5]);
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, seen_at: st.seen ? new Date(st.seen * 1000).toISOString() : null, now: st.now * 1000, bars }) };
  };
}

test('MT5 : sans MT5_KEY rien ne change ; marchés choisis seulement', async () => {
  mt5._reset();
  assert.strictEqual(mt5.useMt5(cfg({ mt5Key: '' }), 'nas100'), false);
  assert.strictEqual(mt5.useMt5(cfg(), 'gold'), false);
  assert.strictEqual(mt5.useMt5(cfg({ intradayFeed: 'yahoo' }), 'nas100'), false);
  assert.strictEqual(await mt5.mt5Intraday(cfg({ mt5Key: '' }), 'nas100', ['5m'], { fetcher: () => assert.fail('aucun appel') }), null);
});

test('MT5 : bougies en direct, séance de New York seulement pour les indices, puis relevés incrémentaux', async () => {
  mt5._reset();
  const calls = [];
  const st = { end: NOW, seen: NOW - 10, now: NOW };
  const f = relay(st, calls);
  const out = await markets.realtime(cfg(), 'nas100', ['5m', '1m'], { session: true, fetcher: f, now: NOW });
  assert.strictEqual(out.src, 'mt5');
  assert.strictEqual(out.m5[out.m5.length - 1].t, NOW, 'bougie en cours comprise');
  assert.ok(out.m5.length > 40 * 78 && out.m5.length < 45 * 79, 'séances seulement, 60 jours');
  assert.ok(out.series['1m'].length && out.series['15m'].length);
  assert.strictEqual(out.price, 101);
  assert.ok(mt5.mt5Active(cfg(), 'nas100'));
  st.end = st.now = st.seen = NOW + 60;
  await mt5.mt5Intraday(cfg(), 'nas100', ['5m'], { session: true, fetcher: f, now: NOW + 60 });
  assert.strictEqual(calls[1].body.since['nas100:300'], NOW - 3600);
  assert.deepStrictEqual(await mt5.mt5Quote(cfg(), 'nas100', { fetcher: f, now: NOW + 70 }), { price: 101, t: NOW + 60 });
});

test('MT5 : PC éteint → source habituelle, retour après 5 min de présence continue', async () => {
  mt5._reset();
  const st = { end: NOW, seen: NOW, now: NOW };
  const f = relay(st);
  const at = (dt) => { st.now = NOW + dt; return mt5.mt5Intraday(cfg(), 'eurusd', ['5m'], { fetcher: f, now: NOW + dt }); };
  assert.ok(await at(0));
  assert.ok(await at(120), 'petite coupure : on garde MT5');
  assert.strictEqual(await at(300), null, 'silence de plus de 4 min');
  assert.strictEqual(await mt5.mt5Quote(cfg(), 'eurusd', { fetcher: f, now: NOW + 300 }), null);
  st.end = st.seen = NOW + 360;
  assert.strictEqual(await at(360), null, 'tout juste revenu');
  st.end = st.seen = NOW + 720;
  assert.ok(await at(720));
});

test('MT5 : déconnecté du courtier, historique trop court ou relais en panne → source habituelle', async () => {
  const run = async (st) => { mt5._reset(); return mt5.mt5Intraday(cfg(), 'nas100', ['5m'], { session: true, fetcher: relay(st), now: NOW }); };
  assert.strictEqual(await run({ end: NOW - 1800, seen: NOW, now: NOW }), null, 'PC présent mais bougies arrêtées en séance (ou rattrapage en cours)');
  assert.strictEqual(await run({ start: NOW - 5 * 86400, end: NOW, seen: NOW, now: NOW }), null, 'historique trop court');
  assert.strictEqual(await run({ status: 500 }), null);
  assert.strictEqual(await run({ status: 403 }), null);
  assert.match(mt5.statusLine(cfg()), /403/);
});

test('MT5 : enregistrement de la clé — seule son empreinte part, avec la clé du bot', async () => {
  mt5._reset();
  const calls = [];
  const store = { loadJson: () => ({ key: 'b'.repeat(43) }), saveJson() {} };
  await mt5.register(cfg(), store, relay({}, calls));
  await mt5.register(cfg(), store, relay({}, calls));
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].body.hash, crypto.createHash('sha256').update(KEY).digest('hex'));
  assert.ok(!JSON.stringify(calls[0]).includes(KEY));
  mt5._reset();
  await mt5.register(cfg({ mt5Key: 'trop court' }), store, () => assert.fail('clé invalide : aucun envoi'));
  mt5._reset();
});
