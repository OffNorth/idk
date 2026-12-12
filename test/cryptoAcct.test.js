const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/cryptoAcct');
const { Store } = require('../src/store');
const os = require('os'); const fs = require('fs'); const path = require('path');

const cases = require('./fixtures/crypto-acct-cases.json');
const toBars = (rows) => rows.map(([t, o, h, l, c, v, bv]) => ({ t, o, h, l, c, v, bv }));

test('feu vert crypto : mêmes caractéristiques et même R attendu qu\'en Python', () => {
  const m = C.loadModel();
  assert.ok(m && m.trees.length === 200);
  for (const k of cases) {
    const x = C.features(m, { coin: k.sym, sid: k.sid, dir: k.dir, entry: k.entry, riskPct: k.riskPct, funding: k.funding, bars: toBars(k.bars), btc: toBars(k.btc) });
    x.forEach((v, i) => {
      if (k.x[i] === null) return assert.ok(Number.isNaN(v), `${m.names[i]}`);
      // ATR : fenêtre finie ici, historique entier en Python → écart minime
      assert.ok(Math.abs(v - k.x[i]) <= 1e-6 + Math.abs(k.x[i]) * (m.names[i] === 'atrp' ? 1e-3 : 1e-6), `${m.names[i]} ${v} ≠ ${k.x[i]}`);
    });
    assert.ok(Math.abs(C.predict(m, k.x) - k.pred) < 1e-9, 'prédiction des arbres');
    assert.ok(Math.abs(C.predict(m, x) - k.pred) < 0.02, 'prédiction depuis les bougies');
  }
});

test('compte crypto : signal, ouverture avec feu vert, stop, sauvegarde', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cx-'));
  const store = new Store(dir);
  const cfg = { cryptoAcct: true, cryptoAcctRisk: 0.25, cryptoAcctLev: 5, cryptoAcctAi: 'record', cryptoProp: true, cryptoPropRisk: 1 };
  const now = 1797120000 + 120; // 2 min après une clôture 4 h (et journalière)
  const mk = (sec, n, last) => Array.from({ length: n }, (_, k) => { const t = Math.floor(now / sec) * sec - (n - k) * sec; const c = 100 + (k === n - 1 ? last : 0); return { t, o: 100, h: c + 1, l: 99, c, v: 10, bv: 6 }; });
  const deps = {
    now,
    marks: async () => ({ BTCUSDT: { price: 110, funding: 0.0001 }, ETHUSDT: { price: 100, funding: 0 } }),
    klines: async (sym, sec, limit) => (sym === 'BTCUSDT' ? mk(sec, sec === 3600 ? 1000 : limit, 10) : mk(sec, sec === 3600 ? 1000 : limit, 0)),
    funding: async () => 0.0001,
  };
  const ev = await C.run({ cfg, store, channel: null, publish: false }, deps);
  const open = ev.filter((e) => e.type === 'open');
  assert.ok(open.some((e) => e.pos.coin === 'BTC' && e.pos.sid === 'cx_brk4h' && e.pos.dir === 1), 'cassure 4 h BTC');
  const p = open[0].pos;
  assert.ok(Math.abs(p.riskEur - 0.25) < 1e-9 && p.sl < p.entry && typeof p.pred === 'number');
  const po = ev.filter((e) => e.type === 'popen' && e.pos.coin === 'BTC' && e.pos.sid === 'cx_brk4h');
  assert.deepStrictEqual(po.map((e) => e.acct).sort(), ['cftb_eval', 'cftb_funded'], 'mêmes signaux sur les comptes CFT Break');
  assert.ok(po.every((e) => Math.abs(e.pos.riskEur - 500) < 1e-9), 'risque fixe 1 % de 50 000 $');
  // le cours passe sous le stop au passage suivant
  const ev2 = await C.run({ cfg, store, channel: null, publish: false }, { ...deps, now: now + 60, marks: async () => ({ BTCUSDT: { price: p.sl - 1, funding: 0 } }) });
  const cl = ev2.find((e) => e.type === 'close' && e.trade.coin === 'BTC' && e.trade.sid === 'cx_brk4h');
  assert.ok(cl && cl.trade.R < -1 && cl.trade.R > -1.2, 'stop à environ −1 R (frais compris)');
  const v = C.view(store);
  assert.ok(v.equity < 100 && v.closed.length >= 1);
  assert.strictEqual(v.props.length, 2);
  assert.ok(v.props.every((x) => x.balance < 50_000 && x.balance > 49_400 && x.closed.length >= 1), 'stop aussi sur les comptes CFT Break (≈ −500 $)');
  assert.ok(ev2.some((e) => e.type === 'pclose' && e.acct === 'cftb_funded'));
  assert.match(C.message({ type: 'close', trade: cl.trade }, { equity: v.equity }), /Crypto account/);
});

test('CFT Break : perte max suiveuse, objectif de l\'évaluation, retrait hebdomadaire avec régularité 40 %', () => {
  const C = require('../src/cryptoAcct');
  const D = 86400, t0 = 20000 * D;
  const pos = (dir, entry, risk = 500, riskPct = 0.02) => ({ coin: 'BTC', sid: 'cx_brk4h', dir, entry, entryT: t0, sl: entry * (1 - dir * riskPct), riskEur: risk, notional: risk / riskPct, funding: 0 });
  // évaluation : +3 000 $ → réussie, positions fermées, nouvelle évaluation
  const E = C.PROPS.cftb_eval;
  let b = { attempt: 1, equity: 50_000, peak: 50_000, positions: { k: pos(1, 100) }, closed: [], dayKey: null, dayStart: 50_000, cycle: {}, since: t0, history: [] };
  let ev = C.propRules('cftb_eval', b, E, { BTC: 113 }, t0 + D); // +13 % × 25 000 $ = +3 250 $
  assert.strictEqual(ev[0].type, 'ppass'); assert.strictEqual(b.attempt, 2); assert.strictEqual(b.equity, 50_000); assert.strictEqual(Object.keys(b.positions).length, 0);
  // perte max : 2 000 $ sous le plus haut solde fermé (52 000 → 50 000), touchée par l'équité
  b = { attempt: 1, equity: 52_000, peak: 52_000, positions: { k: pos(1, 100) }, closed: [], dayKey: null, dayStart: 52_000, cycle: {}, since: t0, history: [] };
  ev = C.propRules('cftb_eval', b, E, { BTC: 91.9 }, t0 + D); // −8,1 % × 25 000 $ ≈ −2 025 $
  assert.strictEqual(ev[0].type, 'pfail'); assert.strictEqual(b.attempt, 2); assert.strictEqual(b.peak, 50_000);
  // financé : un seul gros jour (100 % du gain) → pas de retrait ; gain réparti sur plusieurs jours → retrait de 80 %
  const F = C.PROPS.cftb_funded;
  b = { attempt: 1, equity: 51_000, peak: 51_000, positions: {}, closed: [], dayKey: Math.floor((t0 + 8 * D) / D), dayStart: 50_000, cycle: {}, since: t0, history: [] };
  ev = C.propRules('cftb_funded', b, F, {}, t0 + 8 * D);
  assert.strictEqual(ev.length, 0, 'meilleur jour > 40 % du gain');
  b.cycle = { a: 300, b: 300, c: 400 }; b.dayStart = 51_000;
  ev = C.propRules('cftb_funded', b, F, {}, t0 + 8 * D);
  assert.strictEqual(ev[0].type, 'ppayout'); assert.ok(Math.abs(ev[0].amount - 800) < 1e-9); assert.strictEqual(b.equity, 50_000);
  assert.match(C.message(ev[0], { props: { cftb_funded: b } }), /payout \$800/);
});
