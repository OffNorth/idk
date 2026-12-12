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
  const cfg = { cryptoAcct: true, cryptoAcctRisk: 0.25, cryptoAcctLev: 5, cryptoAcctAi: 'record' };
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
  // le cours passe sous le stop au passage suivant
  const ev2 = await C.run({ cfg, store, channel: null, publish: false }, { ...deps, now: now + 60, marks: async () => ({ BTCUSDT: { price: p.sl - 1, funding: 0 } }) });
  const cl = ev2.find((e) => e.type === 'close' && e.trade.coin === 'BTC' && e.trade.sid === 'cx_brk4h');
  assert.ok(cl && cl.trade.R < -1 && cl.trade.R > -1.2, 'stop à environ −1 R (frais compris)');
  const v = C.view(store);
  assert.ok(v.equity < 100 && v.closed.length >= 1);
  assert.match(C.message({ type: 'close', trade: cl.trade }, { equity: v.equity }), /Crypto account/);
});
