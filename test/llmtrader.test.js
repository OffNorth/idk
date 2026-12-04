const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store } = require('../src/store');
const L = require('../src/llmTrader');

const NOW = 1_800_000_000;
const mk = (sec, n, px = 100, step = 0.05) => Array.from({ length: n }, (_, i) => { const t = NOW - (n - i) * sec; const c = px + i * step; return { t, o: c - 0.02, h: c + 0.3, l: c - 0.3, c, v: 1 }; });
const candles = async (coin, sec) => mk(sec, sec === 300 ? 40 : sec === 900 ? 130 : 110);
const base = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-')); return { dir, store: new Store(dir), cfg: { llmTrader: true, nvidiaKey: 'nvapi-SECRET', llmModel: 'm', llmCoins: ['BTC'], llmEveryMin: 15, llmRiskPct: 1, llmCapital: 10000, llmMinConf: 0.55, llmUntil: '' } }; };
const sent = () => { const out = []; return { out, channel: { sendText: async (m) => { out.push(m); } } }; };

test('trader LLM : désactivé ou sans clé → rien', async () => {
  const { store, cfg } = base();
  assert.deepStrictEqual(await L.runLlmTrader({ cfg: { ...cfg, llmTrader: false }, store }, { now: NOW }), { skipped: 'off' });
  assert.match((await L.runLlmTrader({ cfg: { ...cfg, nvidiaKey: '' }, store }, { now: NOW })).skipped, /NVIDIA_API_KEY/);
  assert.match(L.report({ ...cfg, nvidiaKey: "" }, store), /no NVIDIA key/);
});

test('trader LLM : ouvre, ne repasse pas avant l\'échéance, clôture sur le stop', async () => {
  const { store, cfg } = base(); const { out, channel } = sent();
  let reply = '```json\n{"action":"long","confidence":0.8,"sl_atr":1.5,"tp_r":2,"reason":"trend up"}\n```';
  const deps = { now: NOW, candles, ask: async () => reply };
  const r = await L.runLlmTrader({ cfg, store, channel }, deps);
  assert.strictEqual(r.calls, 1);
  let st = L.loadState(cfg, store);
  const p = st.positions.BTC; assert.ok(p && p.side === 'long' && p.sl < p.entry && p.tp > p.entry);
  assert.ok(Math.abs(p.risk - 100) < 1, 'risque 1 % de 10 000 $');
  assert.ok(out.some((m) => /LONG/.test(m)));
  assert.strictEqual((await L.runLlmTrader({ cfg, store, channel }, { ...deps, now: NOW + 300 })).skipped, 'not due');
  // bougie 5 min qui casse le stop → fermé, perte ≈ −1 R (frais en plus)
  const crash = async (coin, sec) => (sec === 300 ? [...mk(300, 5), { t: NOW + 300, o: 100, h: 100, l: p.sl - 5, c: p.sl - 4, v: 1 }] : candles(coin, sec));
  reply = '{"action":"flat","confidence":0.9}';
  await L.runLlmTrader({ cfg, store, channel }, { now: NOW + 900 + 600, candles: crash, ask: async () => reply });
  st = L.loadState(cfg, store);
  assert.strictEqual(st.positions.BTC, undefined);
  assert.strictEqual(st.closed.length, 1); assert.strictEqual(st.closed[0].why, 'stop');
  assert.ok(st.closed[0].r < -0.9 && st.closed[0].r > -1.3);
  assert.ok(st.balance < 10000 && out.some((m) => /closed long \(stop\)/.test(m)));
  assert.match(L.report(cfg, store), /1 trade\(s\)/);
});

test('trader LLM : confiance trop basse, réponse inutilisable, flat → pas de position', async () => {
  const { store, cfg } = base();
  for (const [k, reply] of [[0, '{"action":"long","confidence":0.3}'], [1, 'je ne sais pas'], [2, '{"action":"flat","confidence":0.9}']]) {
    await L.runLlmTrader({ cfg, store }, { now: NOW + k * 3600, candles, ask: async () => reply });
  }
  const st = L.loadState(cfg, store);
  assert.deepStrictEqual(st.positions, {});
  assert.strictEqual(st.decisions.filter((d) => !d.ok).length, 1);
});

test('trader LLM : clé refusée → un seul message, la clé n\'apparaît jamais', async () => {
  const { store, cfg } = base(); const { out, channel } = sent();
  const ask = async () => { throw Object.assign(new Error('NVIDIA API 401 (invalid or unauthorized key) nvapi-SECRET'), { status: 401 }); };
  await L.runLlmTrader({ cfg, store, channel }, { now: NOW, candles, ask });
  await L.runLlmTrader({ cfg, store, channel }, { now: NOW + 1000, candles, ask });
  assert.strictEqual(out.length, 1);
  assert.ok(!out.join('').includes('nvapi-SECRET') && !L.report(cfg, store).includes('nvapi-SECRET'));
});

test('trader LLM : LLM_UNTIL → plus de nouvelle position', async () => {
  const { store, cfg } = base();
  await L.runLlmTrader({ cfg: { ...cfg, llmUntil: '2000-01-01T00:00:00Z' }, store }, { now: NOW, candles, ask: async () => '{"action":"long","confidence":0.9}' });
  assert.deepStrictEqual(L.loadState(cfg, store).positions, {});
});

test('/llmkey : modèle retiré (410) → clé gardée, trader coupé, /llmkey model puis on', async () => {
  const { store, cfg } = base(); const c0 = { ...cfg, llmTrader: false, nvidiaKey: '' };
  const gone = async () => ({ ok: false, status: 410, text: async () => 'Gone' });
  const KEY = 'nvapi-' + 'b'.repeat(30);
  assert.match(await L.setKey(c0, store, KEY, gone), /no longer available/);
  assert.deepStrictEqual([L.settings(c0, store).nvidiaKey, L.settings(c0, store).llmTrader], [KEY, false]);
  assert.match(await L.setKey(c0, store, 'model nvidia/x-y', gone), /nvidia\/x-y/);
  assert.strictEqual(L.settings(c0, store).llmModel, 'nvidia/x-y');
  await L.setKey(c0, store, 'on', gone); assert.strictEqual(L.settings(c0, store).llmTrader, true);
});

test('trader LLM : décision et appel NVIDIA (corps, clé en en-tête)', async () => {
  const { cfg } = base(); let seen;
  const fetcher = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ choices: [{ message: { content: '{"action":"short","confidence":0.7,"sl_atr":9,"tp_r":0}' } }] }) }; };
  const txt = await L.askModel(cfg, { coin: 'BTC' }, fetcher);
  assert.match(seen.url, /integrate\.api\.nvidia\.com/); assert.strictEqual(seen.init.headers.authorization, 'Bearer nvapi-SECRET');
  const d = L.parseDecision(txt, false); assert.deepStrictEqual([d.action, d.sl_atr, d.tp_r], ['short', 3, 1]);
  assert.strictEqual(L.parseDecision('{"action":"close"}', false).action, 'flat');
});

test('/llmkey : essai réel avant d\'enregistrer, format refusé, off/on/delete, hors sauvegarde', async () => {
  const { store, cfg } = base(); const c0 = { ...cfg, llmTrader: false, nvidiaKey: '' };
  const ok = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"action":"flat"}' } }] }) });
  const refuse = async () => ({ ok: false, status: 401, text: async () => 'no' });
  assert.match(await L.setKey(c0, store, 'pas-une-cle', ok), /does not look/);
  const KEY = 'nvapi-' + 'a'.repeat(30);
  assert.match(await L.setKey(c0, store, KEY, refuse), /refused/);
  assert.strictEqual(L.settings(c0, store).nvidiaKey, '');
  assert.match(await L.setKey(c0, store, KEY, ok), /saved and tested/);
  assert.deepStrictEqual([L.settings(c0, store).nvidiaKey, L.settings(c0, store).llmTrader], [KEY, true]);
  assert.ok(!(await L.setKey(c0, store, '', ok)).includes(KEY) && !L.report(c0, store).includes(KEY));
  await L.setKey(c0, store, 'off', ok); assert.strictEqual(L.settings(c0, store).llmTrader, false);
  assert.match(L.report(c0, store), /is off/);
  await L.setKey(c0, store, 'on', ok); assert.strictEqual(L.settings(c0, store).llmTrader, true);
  await L.setKey(c0, store, 'delete', ok); assert.strictEqual(L.settings(c0, store).nvidiaKey, '');
  assert.match(fs.readFileSync(require('path').join(__dirname, '../src/backup.js'), 'utf8'), /'llm-key.json'/);
});

test('site : le compte LLM est publié comme un compte simulé (positions, trades, solde)', () => {
  const { store, cfg } = base();
  const { buildLive } = require('../src/livePush');
  assert.ok(!buildLive({ ...require('../src/config'), dataDir: cfg.dataDir }, store).accounts.some((a) => a.id === 'llm'), 'rien tant que le test n\'a pas tourné');
  store.saveJson('llm.json', { capital: 10000, balance: 10080, startedAt: 1, positions: { BTC: { side: 'long', entry: 48000, sl: 47500, tp: 49000, qty: 0.2, risk: 100, entryT: NOW, conf: 0.7 } },
    closed: [{ coin: 'SOL', side: 'short', entry: 60, exit: 59, qty: 10, entryT: NOW - 9000, exitT: NOW - 5000, pnl: 80, r: 0.8, why: 'target' }], decisions: [], lastTick: 0 });
  const a = buildLive({ ...require('../src/config'), dataDir: cfg.dataDir }, store).accounts.find((x) => x.id === 'llm');
  assert.deepStrictEqual([a.firm, a.capital, a.balance, a.open.length, a.closed.length, a.open[0].market, a.closed[0].market, a.closed[0].reason], ['LLM', 10000, 10080, 1, 1, 'btc', 'sol', 'target']);
  assert.ok(Number.isFinite(a.equity) && a.maxFloor === 0 && a.refused === null && Array.isArray(a.archive));
});
