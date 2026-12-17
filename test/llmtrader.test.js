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
  let reply = '```json\n{"regime":"uptrend","strategy":{"name":"EMA pullback","family":"pullback","idea":"buy the dip to the 20 EMA in an uptrend"},"action":"long","confidence":0.8,"sl_atr":1.5,"tp_r":2,"reasoning":"trend up, dip to ema20"}\n```';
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
  assert.ok(st.balance < 10000 && out.some((m) => /closed long .*\(stop\)/.test(m)));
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

test('trader LLM : le modèle conçoit et nomme ses stratégies, les résultats lui sont renvoyés, revue → notes', async () => {
  const { store, cfg } = base(); const { out, channel } = sent(); const c = { ...cfg, llmReviewHours: 1 };
  const plan = (n) => JSON.stringify({ regime: 'range', strategy: { name: n, family: 'range_fade', idea: 'fade the range edges' }, action: 'long', confidence: 0.9, sl_atr: 1, tp_r: 1, reasoning: 'edge of range' });
  let seenCtx; let t = NOW;
  const crash = (p) => async (coin, sec) => (sec === 300 ? [...mk(300, 5), { t: t - 300, o: 100, h: 100, l: p.sl - 5, c: p.sl - 4, v: 1 }] : candles(coin, sec));
  // 4 cycles : ouverture, stop, ouverture, stop... (3 trades fermés minimum pour déclencher la revue)
  for (let k = 0; k < 7; k++) {
    t = NOW + k * 1000 * 3600 / 6; const st0 = L.loadState(c, store); const p = st0.positions.BTC;
    await L.runLlmTrader({ cfg: c, store, channel }, { now: t, candles: p ? crash(p) : candles, ask: async (ctx) => { seenCtx = ctx; return p ? '{"action":"flat"}' : plan('Range fade'); },
      review: async (payload) => { assert.ok(payload.results_by_strategy[0].name === 'Range fade'); return '{"lessons":"fade only after 2 touches","favor":["range_fade"],"avoid":["breakout"]}'; } });
  }
  const st = L.loadState(c, store);
  assert.ok(st.closed.length >= 3 && st.closed.every((x) => x.strat.name === 'Range fade' && x.strat.family === 'range_fade'));
  assert.strictEqual(L.stratStats(st)[0].name, 'Range fade');
  assert.ok(st.notes.length === 1 && /fade only/.test(st.notes[0].lessons));
  assert.ok(out.some((m) => /LLM review/.test(m)) && out.some((m) => /Range fade/.test(m)));
  assert.match(L.report(c, store), /Its strategies: Range fade/);
  assert.ok(seenCtx.your_notes_from_past_reviews === null || /fade only/.test(seenCtx.your_notes_from_past_reviews));
});

test('capital du compte LLM : un changement de configuration réajuste le solde sans perdre l\'historique', () => {
  const { store, cfg } = base();
  store.saveJson('llm.json', { capital: 10000, balance: 10080, startedAt: 1, positions: {}, closed: [], decisions: [], lastTick: 0 });
  const st = L.loadState({ ...cfg, llmCapital: 50000 }, store);
  assert.deepStrictEqual([st.capital, st.balance], [50000, 50080]);
  assert.strictEqual(require('../src/config').llmCapital, 50000);
});

test('trader LLM : réponse tardive → le trade est quand même ouvert, au prix du moment de la réponse', async () => {
  const { store, cfg } = base();
  const moved = async (coin, sec) => (sec === 60 ? [{ t: NOW - 60, o: 120, h: 121, l: 119, c: 120, v: 1 }] : candles(coin, sec));
  await L.runLlmTrader({ cfg, store }, { now: NOW, candles: moved, ask: async () => '{"strategy":{"name":"Late","family":"trend"},"action":"long","confidence":0.9,"sl_atr":1.5,"tp_r":2,"reasoning":"x"}' });
  const p = L.loadState(cfg, store).positions.BTC;
  assert.ok(p, 'trade forcé');
  assert.ok(Math.abs(p.entry - 120 * 1.0002) < 0.01, `entrée au prix de la réponse (${p.entry})`);
  assert.ok(p.sl < p.entry && p.tp > p.entry);
});

test('trader LLM : financement, carnet et stratégies classiques du bot arrivent dans la question du modèle', async () => {
  const { store, cfg } = base(); let seen;
  store.saveJson('btc.json', { accounts: { x_brk4h: { position: { side: 'long', entry: 47000 }, closed: [{ pnlPct: 1.5 }, { pnlPct: -0.8 }] } } });
  const ctxAll = { BTC: { funding: 0.0000125, openInterest: 50000, premium: -0.0003, dayNtlVlm: 1.2e10, markPx: 47000, prevDayPx: 46000 } };
  const e = L.extrasOf('BTC', ctxAll, { imbalance: 0.31, spreadBps: 0.2 }, store);
  assert.deepStrictEqual([e.funding_rate_per_hour_pct, e.order_book_imbalance_top10, e.change_vs_prev_day_pct], [0.00125, 0.31, 2.17]);
  assert.deepStrictEqual(e.bot_classic_strategies_for_context_only, [{ strategy: 'x_brk4h', open_position: 'long @ 47000', last_trades_pct: [1.5, -0.8] }]);
  await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async (coin) => L.extrasOf(coin, ctxAll, { imbalance: 0.31, spreadBps: 0.2 }, store), ask: async (ctx) => { seen = ctx; return '{"action":"flat"}'; } });
  assert.ok(seen.funding_annualized_pct > 0 && seen.bot_classic_strategies_for_context_only[0].strategy === 'x_brk4h');
  // données en plus indisponibles : le modèle est quand même interrogé
  await L.runLlmTrader({ cfg, store }, { now: NOW + 5000, candles, extras: async () => { throw new Error('down'); }, ask: async (ctx) => { seen = ctx; return '{"action":"flat"}'; } });
  assert.strictEqual(seen.funding_annualized_pct, undefined);
});

test('trader LLM : le contexte riche (4 h, jour, MACD, Bollinger, niveaux, autres cryptos, compte, heure) arrive au modèle', async () => {
  const { store, cfg } = base(); let seen;
  await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async () => ({}), ask: async (ctx) => { seen = ctx; return '{"action":"flat"}'; } });
  for (const k of ['macd_15m', 'bollinger20_15m', 'atr1h', 'volume_last_candle_vs_24h_avg', 'vwap_24h', 'last_24_candles_1h_ohlc', 'last_12_candles_4h_ohlc', 'last_14_daily_candles_ohlc', 'high_7d', 'prev_day_high', 'your_account', 'time_utc']) assert.ok(seen[k] !== undefined, k);
  assert.strictEqual(seen.your_account.start, cfg.llmCapital);
  assert.ok(JSON.stringify(seen).length < 12000, 'taille raisonnable');
});

test('trader LLM : playbook dans le prompt, stratégies du patron (/llmstrat) et règles des stratégies classiques envoyées au modèle', async () => {
  const { store, cfg } = base(); let seen;
  assert.match(L.userStrat(cfg, store, ''), /none yet/);
  assert.match(L.userStrat(cfg, store, 'short'), /full sentence/);
  assert.match(L.userStrat(cfg, store, 'buy the first pullback to EMA20 after a 4h breakout'), /added \(1\/10\)/);
  await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async () => ({}), ask: async (ctx) => { seen = ctx; return '{"action":"flat"}'; } });
  assert.deepStrictEqual(seen.strategies_from_the_boss_to_try, ['buy the first pullback to EMA20 after a 4h breakout']);
  assert.match(L.userStrat(cfg, store, 'clear'), /cleared/);
  store.saveJson('btc.json', { accounts: { ema: { closed: [] } } });
  assert.ok(L.extrasOf('BTC', null, null, store).bot_classic_strategies_for_context_only[0].rule.includes('EMA 20'));
});

test('résumé du jour écrit par l\'IA : texte sûr, repli sur le résumé classique sans clé ou en cas d\'erreur', async () => {
  const { store, cfg } = base();
  const { aiCaption } = require('../src/todayReport');
  let got;
  const t = await L.aiDaySummary(cfg, store, '📅 <b>Today</b>\n🟢 FTMO main: <b>+$120</b>', { ask: async (c) => { got = c; return '🟢 **Solid day** <script>x</script> FTMO main made +$120, nothing urgent for tomorrow.'; } });
  assert.ok(!/[<*]script/.test(t) && t.includes('&lt;script&gt;') && !t.includes('**'));
  assert.ok(got.today_numbers.includes('FTMO main: +$120') && !got.today_numbers.includes('<b>'));
  assert.strictEqual(await L.aiDaySummary(cfg, store, 'x', { ask: async () => { throw new Error('timeout'); } }), null);
  assert.strictEqual(await L.aiDaySummary(cfg, store, 'x', { ask: async () => 'ok' }), null, 'trop court');
  const r = { caption: 'CLASSIC' };
  assert.strictEqual(await aiCaption({ ...cfg, nvidiaKey: '' }, store, r), 'CLASSIC');
});

test('trader LLM : calibration de la confiance et 2e avis (record / veto)', async () => {
  const st = { closed: [{ conf: 0.9, pnl: 10, r: 1, second: 'agree' }, { conf: 0.9, pnl: -5, r: -1, second: 'disagree' }, { conf: 0.62, pnl: 4, r: 0.5 }, { conf: 0.55, pnl: -4, r: -1 }] };
  const c = L.calibration(st);
  assert.deepStrictEqual(c.confidence.map((x) => [x.label, x.n, x.win]), [['< 60%', 1, 0], ['60-69%', 1, 100], ['≥ 80%', 2, 50]]);
  assert.deepStrictEqual(c.second.map((x) => [x.label, x.n]), [['2nd opinion agreed', 1], ['2nd opinion disagreed', 1]]);
  const dec = '{"action":"long","confidence":0.9,"sl_atr":1.5,"tp_r":2,"strategy":{"name":"X","family":"trend","idea":"i"},"reasoning":"r"}';
  for (const [mode, expectOpen] of [['record', true], ['veto', false]]) {
    const { store, cfg } = base(); cfg.llmSecond = mode;
    await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async () => ({}), ask: async () => dec, second: async () => '{"verdict":"disagree","why":"4h trend against"}' });
    const s2 = store.loadJson('llm.json', {});
    assert.strictEqual(Object.keys(s2.positions).length > 0, expectOpen, mode);
    if (expectOpen) assert.strictEqual(Object.values(s2.positions)[0].second, 'disagree'); else assert.ok(s2.vetoed.length > 0);
  }
  const { store, cfg } = base(); cfg.llmSecond = 'record';
  await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async () => ({}), ask: async () => dec, second: async () => { throw new Error('down'); } });
  assert.ok(Object.keys(store.loadJson('llm.json', {}).positions).length > 0, '2e avis indisponible : le trade s ouvre quand même');
});

test('askModel strict : texte vide → erreur claire, texte de raisonnement ou parties de contenu acceptés', async () => {
  const mk = (msg, finish = 'length') => async () => ({ ok: true, json: async () => ({ choices: [{ message: msg, finish_reason: finish }] }) });
  const cfg = { nvidiaKey: 'k', llmModel: 'm' };
  await assert.rejects(L.askModel(cfg, {}, mk({ content: '' }), { strict: true }), /no text \(finish: length\)/);
  assert.strictEqual(await L.askModel(cfg, {}, mk({ content: [{ text: 'hello ' }, { text: 'world' }] }, 'stop'), { strict: true }), 'hello world');
  await assert.rejects(L.askModel(cfg, {}, mk({ content: null, reasoning_content: 'thinking answer' }), { strict: true }), /no text/, 'le texte de réflexion n est jamais pris pour la réponse');
  await assert.rejects(L.askModel(cfg, {}, mk({ content: 'Here\'s a thinking process:\n1. Analyze User Input' }, 'stop'), { strict: true }), /no text/);
  await assert.rejects(L.askModel(cfg, {}, mk({ content: 'half an answ' }, 'length'), { strict: true }), /no text/);
  assert.strictEqual(await L.askModel(cfg, {}, mk({ content: '<think>hmm</think>Real answer' }, 'stop'), { strict: true }), 'Real answer');
  assert.strictEqual(await L.askModel(cfg, {}, mk({ content: '' })), '');
});

test('/llmkey models : liste les modèles de discussion de la clé (sans embeddings ni rerank)', async () => {
  const { store, cfg } = base();
  const fetcher = async () => ({ ok: true, json: async () => ({ data: [{ id: 'moonshotai/kimi-k3.1-pro' }, { id: 'nvidia/nemotron-3.5-rerank-1b' }, { id: 'nvidia/ising-calibration-1.5-31b' }, { id: 'mistralai/mistral-large-4-1t-a52b' }, { id: 'nvidia/nv-embedqa-e5-v5' }] }) });
  const out = await L.setKey({ ...cfg, nvidiaKey: 'nvapi-' + 'x'.repeat(30) }, store, 'models', fetcher);
  assert.ok(out.includes('kimi-k3.1-pro') && out.includes('mistral-large-4') && !/rerank|embed|ising/.test(out), out);
});

test('/llmkey timeout : délai du modèle réglable (30 à 900 s) et pris en compte', async () => {
  const { store, cfg } = base();
  assert.match(await L.setKey(cfg, store, 'timeout 300'), /300 s/);
  assert.strictEqual(L.settings(cfg, store).llmTimeoutSec, 300);
  assert.match(await L.setKey(cfg, store, 'timeout 5'), /30 s/);
  assert.ok(require('../src/config').llmTimeoutSec >= 240);
});

test('trader LLM : modèle surchargé (503) → modèle de secours, et une seule alerte pour la même panne', async () => {
  const { store, cfg } = base(); cfg.llmFallbackModel = 'backup/model'; const used = [];
  const realFetch = global.fetch;
  global.fetch = async (url, o) => { const m = JSON.parse(o.body).model; used.push(m); return m === 'backup/model' ? { ok: true, json: async () => ({ choices: [{ message: { content: '{"action":"flat"}' } }] }) } : { ok: false, status: 503, text: async () => 'overloaded' }; };
  try {
    await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async () => ({}) });
    assert.ok(used.includes('backup/model') && used[0] !== 'backup/model', used.join());
    assert.strictEqual(store.loadJson('llm.json', {}).lastError, null);
    // sans secours : message d'alerte une fois, pas de répétition quand les chiffres changent
    cfg.llmFallbackModel = ''; const msgs = [];
    const channel = { sendText: async (t) => msgs.push(t) };
    global.fetch = async () => ({ ok: false, status: 503, text: async () => `queue current=${Math.random() * 1e5 | 0}` });
    for (let i = 1; i <= 3; i++) await L.runLlmTrader({ cfg, store, channel }, { now: NOW + i * 1000 });
    assert.ok(msgs.filter((m) => /LLM trader<\/b> BTC: .*503/.test(m)).length === 1, msgs.join(" ## "));
  } finally { global.fetch = realFetch; }
});

test('/llmkey test : mesure la vitesse des petits modèles de discussion et classe les plus rapides', async () => {
  const { store, cfg } = base();
  const fetcher = async (url, o) => {
    if (/\/models$/.test(url)) return { ok: true, json: async () => ({ data: ['meta/llama-3.1-8b-instruct', 'mistralai/mistral-small-24b-instruct', 'moonshotai/kimi-k3.1-pro', 'nvidia/nemotron-3.5-rerank-1b', 'meta/llama-3.1-405b-instruct'].map((id) => ({ id })) }) };
    const m = JSON.parse(o.body).model;
    if (/mistral-small/.test(m)) return { ok: false, status: 503, text: async () => 'busy' };
    return { ok: true, json: async () => ({ choices: [{ message: { content: '{"action":"flat","confidence":0}' } }] }) };
  };
  const out = await L.setKey({ ...cfg, nvidiaKey: 'nvapi-' + 'x'.repeat(30) }, store, 'test', fetcher);
  assert.ok(out.includes('✅ <code>meta/llama-3.1-8b-instruct') && out.includes('❌ <code>mistralai/mistral-small-24b-instruct') && !/kimi|405b|rerank/.test(out), out);
});

test('données du marché crypto pour /ask et le résumé du jour', async () => {
  const mkDay = (n, f) => Array.from({ length: n }, (_, i) => { const c = f(i); return { t: 1e9 + i * 86400, o: c, h: c * 1.02, l: c * 0.97, c, v: 1 }; });
  const candles = async (coin, sec) => (sec === 86400 ? mkDay(16, (i) => 100000 - i * 2500) : mkDay(168, (i) => 70000 - i * 100));
  const d = await L.cryptoDigest({}, { now: 1e9 + 16 * 86400, candles, assetCtxs: async () => ({ BTC: { funding: 0.00001, openInterest: 1000, markPx: 60000, dayNtlVlm: 5e9 } }) });
  assert.deepStrictEqual(Object.keys(d), ['BTC', 'ETH', 'SOL']);
  assert.ok(d.BTC.change_7d_pct < 0 && d.BTC.below_14d_high_pct < 0 && d.BTC.funding_annualized_pct > 0 && d.BTC.daily_closes_last_8.length === 8 && d.BTC.worst_4h_drop_last_7d);
  assert.strictEqual(d.ETH.funding_annualized_pct, undefined);
  const { store, cfg } = base(); let seen;
  await L.askAbout({ ...require('../src/config'), ...cfg }, store, 'what about the crypto crash?', { ask: async (x) => { seen = x; return 'ok answer text'; }, now: 1e9 + 16 * 86400, candles, assetCtxs: async () => ({}) });
  assert.ok(seen.crypto_market.BTC.price > 0);
  assert.deepStrictEqual(await L.cryptoDigest({}, { candles: async () => { throw new Error('down'); }, assetCtxs: async () => { throw new Error('down'); } }), {});
});

test('actualité crypto : titres récents des flux RSS, ancien et panne ignorés, transmis à /ask', async () => {
  const nowMs = Date.UTC(2026, 11, 5, 12);
  const rss = (items) => `<rss><channel>${items.map(([t, d]) => `<item><title><![CDATA[${t}]]></title><pubDate>${new Date(d).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
  const news = async (url) => (/coindesk/.test(url) ? { ok: true, text: async () => rss([['Bitcoin falls below $45,000 as ETF outflows grow', nowMs - 3600e3], ['Old story', nowMs - 20 * 86400e3]]) } : { ok: false });
  const n = await L.newsDigest({ news, nowMs });
  assert.strictEqual(n.length, 1); assert.match(n[0], /CoinDesk · Bitcoin falls below \$45,000 as ETF outflows grow/);
  assert.deepStrictEqual(await L.newsDigest({ news: async () => { throw new Error('down'); }, nowMs }), []);
  const { store, cfg } = base(); let seen;
  await L.askAbout({ ...require('../src/config'), ...cfg }, store, 'why the crash?', { ask: async (x) => { seen = x; return 'some answer text here'; }, news, nowMs, candles: async () => [], assetCtxs: async () => ({}) });
  assert.match(seen.crypto_news_headlines[0], /ETF outflows/);
});

test('trader LLM : les titres d\'actualité arrivent dans la question du modèle (et leur panne ne bloque rien)', async () => {
  const nowMs = Date.UTC(2026, 11, 5, 12);
  const rss = `<rss><channel><item><title>Bitcoin falls below $42,000 as margin calls spread</title><pubDate>${new Date(nowMs - 3600e3).toUTCString()}</pubDate></item></channel></rss>`;
  let seen;
  { const { store, cfg } = base();
    await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async () => ({}), news: async () => ({ ok: true, text: async () => rss }), nowMs, ask: async (c) => { seen = c; return '{"action":"flat"}'; } });
    assert.match(seen.crypto_news_headlines_unverified[0], /margin calls spread/); }
  { const { store, cfg } = base(); seen = null;
    await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async () => ({}), news: async () => { throw new Error('down'); }, nowMs, ask: async (c) => { seen = c; return '{"action":"flat"}'; } });
    assert.ok(seen && seen.crypto_news_headlines_unverified === undefined); }
});

test('correctif audit : stop touché dans la bougie 5 min en cours au contrôle précédent, alertes par crypto, stratégie ajoutée pendant un tick conservée', async () => {
  // 1) tick à 12:07:30 (bougie 12:05 non terminée), puis la bougie 12:05 casse le stop : vue au contrôle de 12:22
  const st = { balance: 50000, positions: { BTC: { side: 'long', entry: 100, sl: 95, tp: 110, qty: 10, risk: 50, fees: 0, entryT: 1000, checkT: 1000 } }, closed: [] };
  const T = (h, m, s = 0) => 1_000_000 + h * 3600 + m * 60 + s;
  st.positions.BTC.entryT = st.positions.BTC.checkT = T(12, 0);
  const bars = [{ t: T(12, 0), o: 100, h: 101, l: 99, c: 100 }, { t: T(12, 5), o: 100, h: 101, l: 94, c: 96 }, { t: T(12, 10), o: 96, h: 97, l: 95.5, c: 96 }];
  assert.strictEqual(L.checkStops(st, 'BTC', bars.slice(0, 1), T(12, 7, 30)), null); // seule 12:00 est terminée
  assert.ok(st.positions.BTC.checkT <= T(12, 5), 'la bougie 12:05 reste à contrôler');
  const closed = L.checkStops(st, 'BTC', bars, T(12, 22));
  assert.ok(closed && closed.why === 'stop', 'stop vu');
  // 2) la même panne sur la même crypto n'est signalée qu'une fois, même si une autre crypto réussit entre-temps
  const { store, cfg } = base(); cfg.llmFallbackModel = ''; const msgs = []; const channel = { sendText: async (m) => msgs.push(m) };
  const realFetch = global.fetch;
  global.fetch = async (u, o) => { const j = JSON.parse(o.body); if (/BTC/.test(j.messages[1].content)) throw new Error(`The operation was aborted due to timeout ${Math.random()}`); return { ok: true, json: async () => ({ choices: [{ message: { content: '{"action":"flat"}' }, finish_reason: 'stop' }] }) }; };
  try { for (let i = 0; i < 3; i++) await L.runLlmTrader({ cfg, store, channel }, { now: NOW + i * 1000 + 100 * 900 * i }); } finally { global.fetch = realFetch; }
  assert.ok(msgs.filter((m) => /timeout/.test(m)).length <= 1, `${msgs.length} messages`);
  // 3) /llmstrat ajouté pendant le tick n'est pas écrasé
  const t2 = base(); let injected = false;
  await L.runLlmTrader({ cfg: t2.cfg, store: t2.store }, { now: NOW, candles, extras: async () => ({}), ask: async () => { if (!injected) { injected = true; L.userStrat(t2.cfg, t2.store, 'buy the first pullback after a breakout'); } return '{"action":"flat"}'; } });
  assert.deepStrictEqual(t2.store.loadJson('llm.json', {}).userStrats, ['buy the first pullback after a breakout']);
});

test('décision d\'un modèle qui réfléchit : réponse vide ou coupée → nouvel essai plus large, réponse illisible gardée pour le diagnostic', async () => {
  const { store, cfg } = base(); const realFetch = global.fetch; let calls = 0;
  global.fetch = async (u, o) => { calls++; const j = JSON.parse(o.body); const big = j.max_tokens > 3000;
    return { ok: true, json: async () => ({ choices: [{ message: { content: big ? '{"action":"flat","confidence":0.2}' : '' }, finish_reason: big ? 'stop' : 'length' }] }) }; };
  try { await L.runLlmTrader({ cfg: { ...cfg, llmCoins: ['BTC'] }, store }, { now: NOW, candles, extras: async () => ({}) }); } finally { global.fetch = realFetch; }
  const d = store.loadJson('llm.json', {}).decisions;
  assert.ok(calls >= 2 && d.length === 1 && d[0].ok && d[0].action === 'flat', JSON.stringify(d) + calls);
  const { store: s2, cfg: c2 } = base();
  await L.runLlmTrader({ cfg: { ...c2, llmCoins: ['BTC'] }, store: s2 }, { now: NOW, candles, extras: async () => ({}), ask: async () => 'I think the market is risky, no JSON here' });
  const st2 = s2.loadJson('llm.json', {});
  assert.ok(st2.decisions[0].raw.includes('risky'));
  assert.match(L.report(c2, s2), /Last unusable answer: “I think the market is risky/);
});

test('contrôle de cohérence (record / block), taille selon la confiance mesurée, leçons après une perte', async () => {
  assert.deepStrictEqual(L.coherence({ action: 'short' }, { rsi15m: 18.7, bollinger20_15m: { position_0_to_1: 0.5 } }).length, 1);
  assert.deepStrictEqual(L.coherence({ action: 'long' }, { rsi15m: 50, bollinger20_15m: { position_0_to_1: 0.5 } }), []);
  assert.ok(L.coherence({ action: 'long' }, { rsi15m: 85 }).length === 1);
  // taille : désactivée par défaut ; ×0,5 dans une tranche qui perd (8 trades), ×1,25 dans une tranche qui gagne
  const losing = { closed: Array.from({ length: 8 }, () => ({ conf: 0.65, pnl: -1, r: -0.5 })) }, winning = { closed: Array.from({ length: 8 }, () => ({ conf: 0.85, pnl: 1, r: 1 })) };
  assert.strictEqual(L.sizeMult({ llmSizeByConf: false }, losing, 0.65), 1);
  assert.strictEqual(L.sizeMult({ llmSizeByConf: true }, losing, 0.65), 0.5);
  assert.strictEqual(L.sizeMult({ llmSizeByConf: true }, winning, 0.85), 1.25);
  assert.strictEqual(L.sizeMult({ llmSizeByConf: true }, losing, 0.85), 1, 'tranche sans historique');
  // décision incohérente : notée en record, refusée en block
  const dec = '{"action":"short","confidence":0.9,"sl_atr":1.5,"tp_r":2,"strategy":{"name":"X","family":"trend","idea":"i"},"reasoning":"r"}';
  for (const [mode, open] of [['record', true], ['block', false]]) {
    const { store, cfg } = base(); cfg.llmGuard = mode; cfg.llmSecond = 'off';
    const rsiLow = async () => ({});
    const cndl = async (coin, sec, o) => { const b = await candles(coin, sec, o); return b.map((x, i) => ({ ...x, c: 100 - i * 0.6, o: 100 - i * 0.6, h: 100 - i * 0.6 + 0.1, l: 100 - i * 0.6 - 0.1 })); };
    await L.runLlmTrader({ cfg: { ...cfg, llmCoins: ['BTC'] }, store }, { now: NOW, candles: cndl, extras: rsiLow, ask: async () => dec });
    const s2 = store.loadJson('llm.json', {});
    const flagged = Object.values(s2.positions)[0]?.guard;
    assert.strictEqual(Object.keys(s2.positions).length > 0, open, mode);
    if (open) assert.ok(flagged && flagged.length > 0, 'trade noté avec ses alertes'); else assert.ok(s2.vetoed.length > 0);
  }
  // leçon après une perte nette, renvoyée au modèle ensuite
  const { store, cfg } = base(); const stt = { mistakes: [] };
  await L.noteMistake(cfg, stt, { coin: 'ETH', side: 'short', r: -1, entry: 1, exit: 2, why: 'stop', exitT: 1, entryT: 0, strat: { name: 'Pullback' } }, { mistake: async () => '**Short** was against nothing but too early; wait for the RSI reset.' });
  assert.match(stt.mistakes[0].lesson, /wait for the RSI reset/); assert.ok(!stt.mistakes[0].lesson.includes('*'));
  assert.match(L.context('BTC', Array.from({ length: 100 }, (_, i) => ({ t: i, o: 1, h: 1, l: 1, c: 1 + i * 0.01, v: 1 })), Array.from({ length: 100 }, (_, i) => ({ t: i, o: 1, h: 1, l: 1, c: 1 + i * 0.01, v: 1 })), null, { closed: [], mistakes: stt.mistakes }).your_recent_mistakes_to_avoid[0], /Pullback ETH: /);
});

test('alerte de forte volatilité (une fois par crypto toutes les 6 h) et replay de l\'IA sur le passé', async () => {
  const { store, cfg } = base(); cfg.volAlerts = true; cfg.volAlertPct = 8;
  const hourly = (drop) => Array.from({ length: 9 }, (_, i) => ({ t: NOW - (9 - i) * 3600, o: 100, h: 100, l: 100, c: i >= 4 ? 100 * (1 - drop * (i - 3) / 5) : 100, v: 1 }));
  const daily = Array.from({ length: 10 }, (_, i) => ({ t: NOW - (10 - i) * 86400, o: 100, h: 101, l: 99, c: 100, v: 1 }));
  const cnd = async (coin, sec) => (sec === 3600 ? hourly(coin === 'BTC' ? 0.12 : 0.01) : daily);
  const out = await L.volAlerts(cfg, store, { now: NOW, candles: cnd, news: async () => ({ ok: false }), summarize: async () => 'BTC fell fast; no proven cause.' });
  assert.strictEqual(out.length, 1); assert.match(out[0], /BTC/); assert.ok(!/ETH|SOL/.test(out[0].split('\n').slice(0, 3).join('')));
  assert.match(out[0], /no proven cause/);
  assert.deepStrictEqual(await L.volAlerts(cfg, store, { now: NOW + 3600, candles: cnd, news: async () => ({ ok: false }) }), [], 'pas deux fois en 6 h');
  assert.deepStrictEqual(await L.volAlerts({ ...cfg, volAlerts: false }, store, { now: NOW + 99999, candles: cnd }), []);
  // replay : 1 jour = 7 questions par crypto ; un short à la baisse gagne, comparé à « garder »
  const down = async (coin, sec, o) => { const n = Math.max(2, Math.ceil((o.to - o.from) / sec)); return Array.from({ length: n }, (_, i) => { const t = o.from + i * sec, c = 1000 - (t - o.from) / 600; return { t, o: c, h: c + 0.2, l: c - 0.2, c, v: 1 }; }); };
  const dec = '{"action":"short","confidence":0.8,"sl_atr":2,"tp_r":1.5,"strategy":{"name":"Trend short","family":"trend","idea":"i"},"reasoning":"down"}';
  const { store: s2, cfg: c2 } = base();
  const txt = await L.replay({ ...c2, llmCoins: ['BTC'] }, s2, 1, { now: NOW, candles: down, ask: async () => dec });
  assert.match(txt, /Replay[\s\S]*1 day/);
  const r = s2.loadJson('llm-replay.json', {});
  assert.ok(r.asked >= 6 && r.trades >= 1 && r.hold < 0, JSON.stringify(r));
});

test('message de décision : trade pris ou non, avec la raison (all / trades / off)', async () => {
  const flat = '{"regime":"range","action":"flat","confidence":0.3,"reasoning":"Considered trend pullback and breakout; none fits, volume is low."}';
  const low = '{"action":"long","confidence":0.4,"sl_atr":1.5,"tp_r":2,"strategy":{"name":"S","family":"trend","idea":"i"},"reasoning":"weak setup"}';
  const take = '{"action":"short","confidence":0.8,"sl_atr":1.5,"tp_r":2,"strategy":{"name":"Trend short","family":"trend","idea":"i"},"reasoning":"1h downtrend, bounce failed at EMA20"}';
  const answers = { BTC: flat, ETH: low, SOL: take };
  const run = async (llmNotify) => {
    const { store, cfg } = base(); const { out, channel } = sent();
    const cfg2 = { ...cfg, llmNotify, llmSecond: 'off', llmGuard: 'off', llmCoins: ['BTC', 'ETH', 'SOL'] };
    await L.runLlmTrader({ cfg: cfg2, store, channel }, { now: NOW, candles, extras: async () => ({}), ask: async (ctx) => answers[ctx.coin] });
    return out.join('\n---\n');
  };
  const all = await run('all');
  assert.match(all, /AI decisions/); assert.match(all, /BTC: ⚪ no trade[\s\S]*none fits, volume is low/);
  assert.match(all, /ETH: 🔸 wanted a long but confidence 40% is under the 55% minimum[\s\S]*weak setup/);
  assert.match(all, /SOL: ✅ takes a short \(80%\)[\s\S]*bounce failed at EMA20/);
  const trades = await run('trades');
  assert.ok(!/AI decisions/.test(trades) && /SHORT/.test(trades));
  assert.strictEqual(await run('off'), '');
  assert.match(await L.setKey({ llmTrader: true, nvidiaKey: 'nvapi-' + 'x'.repeat(30) }, base().store, 'notify off'), /AI messages: <b>off<\/b>/);
});

test('réponses utilisables par modèle : 2e essai « sans réflexion » après une réponse vide, compté et affiché dans /llm', async () => {
  const { store, cfg } = base(); const realFetch = global.fetch; const systems = [];
  global.fetch = async (u, o) => { const j = JSON.parse(o.body); systems.push(j.messages[0].content); const direct = /^\/no_think/.test(j.messages[0].content);
    return { ok: true, json: async () => ({ choices: [{ message: { content: direct ? '{"action":"flat","confidence":0.3}' : '' }, finish_reason: direct ? 'stop' : 'length' }] }) }; };
  try { await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async () => ({}) }); } finally { global.fetch = realFetch; }
  assert.ok(systems.length === 2 && /Answer DIRECTLY now/.test(systems[1]));
  const st = store.loadJson('llm.json', {});
  assert.deepStrictEqual(st.mlog.map((x) => [x.m, x.o, x.r]), [['m', 'ok', 1]]);
  const ms = L.modelStats(st); assert.strictEqual(ms[0].rate, 100); assert.strictEqual(ms[0].rescued, 1);
  // conseil seulement avec assez de réponses et un écart net
  const s2 = { mlog: [...Array(20)].map((_, i) => ({ t: NOW, m: 'm', o: i < 10 ? 'ok' : 'notext', ms: 1 })).concat([...Array(20)].map(() => ({ t: NOW, m: 'fast', o: 'ok', ms: 1 }))) };
  assert.match(L.modelAdvice({ llmModel: 'm' }, s2), /fast.*100% vs 50%/);
  assert.strictEqual(L.modelAdvice({ llmModel: 'm' }, { mlog: s2.mlog.slice(5) }), null, 'main model under 20 answers: no advice');
});

test('comparaison de modèles : chacun son compte fictif, mêmes données, sans message, résultats dans /llm et réglage /llmkey compare', async () => {
  const { store, cfg } = base(); const { out, channel } = sent();
  assert.match(await L.setKey(cfg, store, 'compare a/alpha, b/beta, m'), /alpha.*beta/);
  assert.deepStrictEqual(L.settings(cfg, store).llmCompare, ['a/alpha', 'b/beta'], 'main model never compared with itself');
  const seen = [];
  const askCompare = async (model, ctx) => { seen.push([model, ctx.coin, !!ctx.strategies_from_the_boss_to_try]); if (model === 'b/beta') throw new Error('the model returned no text (finish: length)'); return '{"action":"short","confidence":0.8,"sl_atr":1.5,"tp_r":2,"reasoning":"x"}'; };
  store.saveJson('llm.json', { ...L.loadState(cfg, store), userStrats: ['boss idea'] });
  await L.runLlmTrader({ cfg, store, channel }, { now: NOW, candles, extras: async () => ({}), ask: async () => '{"action":"flat","confidence":0.4}', askCompare });
  const st = store.loadJson('llm.json', {});
  assert.deepStrictEqual(seen.sort(), [['a/alpha', 'BTC', false], ['b/beta', 'BTC', false]]);
  assert.strictEqual(st.shadows['a/alpha'].positions.BTC.side, 'short');
  assert.strictEqual(Object.keys(st.positions).length, 0, 'main account untouched');
  assert.ok(!out.join('\n').includes('alpha'), 'no message for compared models');
  assert.deepStrictEqual(L.modelStats(st).map((x) => [x.model, x.rate]).sort(), [['a/alpha', 100], ['b/beta', 0], ['m', 100]]);
  const rep = L.report(cfg, store);
  assert.match(rep, /Model race: .*alpha/); assert.match(rep, /Usable answers \(3 days\)/);
  assert.match(await L.setKey(cfg, store, 'compare off'), /off/);
  assert.match(L.report(cfg, store), /alpha \(stopped\)/);
});

test('rapport du soir de l\'IA : trades du jour, repères sur 24 h, verdict selon le nombre de trades, envoyé une fois par jour', async () => {
  const { store, cfg } = base(); const { out, channel } = sent();
  const c = { ...cfg, llmDailyHourUtc: 0 };
  const st = L.loadState(c, store); st.startedAt = NOW - 86400 * 2;
  st.closed = [{ coin: 'BTC', side: 'long', pnl: 120, r: 1.2, exitT: NOW - 3600, entryT: NOW - 7200, why: 'target', conf: 0.75, strat: { name: 'Pullback' }, guard: ['x'] }, { coin: 'ETH', side: 'short', pnl: -100, r: -1, exitT: NOW - 86400 * 1.5, entryT: NOW - 86400 * 1.6, why: 'stop', conf: 0.6 }];
  st.bench = { since: NOW - 86400 * 2, start: { BTC: 100 }, last: { BTC: 101 }, ema: { capital: 10000, balance: 10050, positions: {}, closed: [] } };
  st.daySnaps = [{ t: NOW - 86400, llm: -1, hold: 0.5, ema: 0.2 }];
  store.saveJson('llm.json', st);
  await L.runLlmTrader({ cfg: c, store, channel }, { now: NOW, candles, extras: async () => ({}), ask: async () => '{"action":"flat","confidence":0.4}' });
  const msg = out.join('\n');
  assert.match(msg, /AI daily report/); assert.match(msg, /1 trade\(s\) closed, 1 won/); assert.match(msg, /Pullback/);
  assert.match(msg, /Last 24 h: AI/); assert.match(msg, /Guard flagged 1/); assert.match(msg, /do not judge yet/);
  out.length = 0;
  await L.runLlmTrader({ cfg: c, store, channel }, { now: NOW + 900, candles, extras: async () => ({}), ask: async () => '{"action":"flat","confidence":0.4}' });
  assert.ok(!out.join('\n').includes('AI daily report'), 'once per day');
  // mode off : le rapport du jour passe quand même
  const many = { ...L.loadState(c, store), closed: [...Array(35)].map((_, i) => ({ coin: 'BTC', side: 'long', pnl: -10, r: -0.1, exitT: NOW - 3600, entryT: NOW - 7200, why: 'stop' })) };
  assert.match(L.dayReport({ ...c, llmCompare: [] }, many, NOW), /No edge shown so far/);
});

test('message de décision : une crypto en erreur a quand même sa ligne (plus de silence sur ETH / SOL)', async () => {
  const { store, cfg } = base(); const { out, channel } = sent();
  const ask = async (ctx) => { if (ctx.coin === 'ETH') throw new Error('the model returned no text (finish: length)'); if (ctx.coin === 'SOL') throw Object.assign(new Error('NVIDIA API 503 queue'), { status: 503 }); return `{"action":"flat","confidence":0.3,"reasoning":"${'word '.repeat(80)}"}`; };
  await L.runLlmTrader({ cfg: { ...cfg, llmCoins: ['BTC', 'ETH', 'SOL'] }, store, channel }, { now: NOW, candles, extras: async () => ({}), ask });
  const m = out.join('\n');
  assert.match(m, /BTC: ⚪ no trade/); assert.match(m, /word…/);
  assert.match(m, /ETH: ⚠️ no decision this time — the model gave an empty answer/);
  assert.match(m, /SOL: ⚠️ no decision this time — NVIDIA too slow or busy/);
});

test('réponse vide : 2e essai qui coupe la réflexion côté serveur (option refusée → sans), diagnostic dans /llm', async () => {
  const { store, cfg } = base(); const realFetch = global.fetch; const bodies = [];
  global.fetch = async (u, o) => { const j = JSON.parse(o.body); bodies.push(j);
    if (j.chat_template_kwargs) return { ok: false, status: 400, text: async () => 'unknown field' };
    const direct = /^\/no_think/.test(j.messages[0].content);
    return { ok: true, json: async () => ({ usage: { completion_tokens: 3000 }, choices: [{ message: { content: '', reasoning_content: 'x'.repeat(5000) }, finish_reason: direct ? 'stop' : 'length' }] }) }; };
  try { await L.runLlmTrader({ cfg, store }, { now: NOW, candles, extras: async () => ({}) }); } finally { global.fetch = realFetch; }
  assert.deepStrictEqual(bodies.map((b) => !!b.chat_template_kwargs), [false, true, false]);
  assert.match(L.report(cfg, store), /Last empty answer \(BTC.*3000 of 9000 tokens used, 5000 characters of thinking/);
  const { store: s2, cfg: c2 } = base();
  global.fetch = async (u, o) => { const j = JSON.parse(o.body); return { ok: true, json: async () => ({ choices: [{ message: { content: j.chat_template_kwargs ? '{"action":"flat","confidence":0.2}' : '' }, finish_reason: j.chat_template_kwargs ? 'stop' : 'length' }] }) }; };
  try { await L.runLlmTrader({ cfg: c2, store: s2 }, { now: NOW, candles, extras: async () => ({}) }); } finally { global.fetch = realFetch; }
  assert.ok(s2.loadJson('llm.json', {}).decisions[0].ok, 'thinking off on the 2nd try gives the answer');
});

test('données du modèle : la journée en cours entre dans les plus bas 7 j, variations en nombres, funding neutre signalé, régime et raison sans doublon', async () => {
  const day = 86400, T = 1_800_000_000 - (1_800_000_000 % day) + 3600 * 10; // 10 h UTC
  const d = Array.from({ length: 12 }, (_, i) => ({ t: T - (12 - i) * day + (T % day === 0 ? 0 : 0) - (T % day), o: 100, h: 110, l: 90, c: 100, v: 1 }));
  d.push({ t: T - (T % day), o: 100, h: 101, l: 70, c: 75, v: 1 }); // aujourd'hui, incomplète, plus bas à 70
  const c15 = mk(900, 130), c1h = mk(3600, 110);
  const o = L.richer('BTC', c15, c1h, [], d, { positions: {}, closed: [], balance: 1, capital: 1 }, null, T);
  assert.strictEqual(o.low_7d, 70); assert.strictEqual(o.low_14d, 70); assert.match(o.today_so_far_ohlc, /^100\/101\/70\/75$/); assert.strictEqual(o.last_14_daily_candles_ohlc.length, 12);
  assert.strictEqual(typeof L.context('BTC', c15, c1h, null, { closed: [] }).change_1h_pct, 'number');
  const ex = L.extrasOf('BTC', { BTC: { funding: 0.0000125, openInterest: 1, markPx: 1, premium: 0, dayNtlVlm: 1, prevDayPx: 1 } }, null, { loadJson: () => ({}) });
  assert.match(ex.funding_note, /NEUTRAL default/);
  const { store, cfg } = base(); const { out, channel } = sent();
  await L.runLlmTrader({ cfg, store, channel }, { now: NOW, candles, extras: async () => ({}), ask: async () => '{"action":"flat","confidence":0.3,"regime":"Bearish trend all TF, price at 7d low","reasoning":"Bearish trend all TF, price at 7d low, RSI oversold"}' });
  assert.ok(!/<i>Bearish/.test(out.join('')), 'regime not repeated when the reason already says it');
});

test('P&L en cours du compte IA : valorisé au prix Hyperliquid (pas au spot Binance du site), visible dans /llm', async () => {
  const { store, cfg } = base();
  const st = L.loadState(cfg, store); st.startedAt = NOW;
  st.positions.BTC = { side: 'short', entry: 100, sl: 105, tp: 90, qty: 10, risk: 50, entryT: NOW, strat: { name: 'x', slug: 'x' }, conf: 0.7, reason: 'r' };
  store.saveJson('llm.json', st); store.saveJson('llm-marks.json', { at: Date.now(), px: { BTC: 98 } });
  const { buildLive } = require('../src/livePush');
  const live = buildLive({ ...require('../src/config'), ...cfg, llmTrader: true }, store, 'v', { marks: { BTC: 98 } });
  const acc = (live.accounts || []).find((a) => a.id === 'llm');
  assert.ok(acc, 'compte IA présent');
  assert.strictEqual(acc.open[0].pnl, 20, 'short de 10 unités de 100 à 98 = +20 $ (prix HL), et non le prix spot du site');
  assert.match(L.report(cfg, store), /BTC short @ 100.*now 98\.00 → <b>\+\$20<\/b> \(\+0\.40 R\)/);
});

const tradeOf = (o) => ({ coin: 'BTC', side: 'long', pnl: o.r * 100, r: o.r, entryT: o.e, exitT: o.e + 600, why: 'stop', strat: { name: 'x', slug: 'x' }, conf: 0.7, ...o });

test('contrôle des leçons : gardée si les trades d\'après sont meilleurs, retirée si pires, en attente sinon', () => {
  const closed = [-1, -1, 0.5, -1, 0.5, ...[1, 1, 1, 1, 1]].map((r, i) => tradeOf({ r, e: 1000 + i * 1000 }));
  const st = { closed, mistakes: [{ t: 5500, coin: 'BTC', strat: 's', lesson: 'good one' }, { t: 99999, coin: 'BTC', strat: 's', lesson: 'too early' }], notes: [] };
  let j = L.judgeLessons(st); assert.strictEqual(j.mistakes[0].status, 'kept'); assert.strictEqual(j.mistakes[1].status, 'waiting');
  const bad = { closed: [1, 1, 1, 1, 1, -1, -1, -1, -1, -1].map((r, i) => tradeOf({ r, e: 1000 + i * 1000 })), mistakes: [{ t: 5500, coin: 'ETH', strat: 's', lesson: 'harmful' }] };
  assert.strictEqual(L.judgeLessons(bad).mistakes[0].status, 'dropped');
  const c15 = mk(900, 130), c1h = mk(3600, 110);
  const ctx = L.context('BTC', c15, c1h, null, bad);
  assert.deepStrictEqual(ctx.your_recent_mistakes_to_avoid, [], 'dropped lesson is no longer sent');
  assert.match(L.context('BTC', c15, c1h, null, st).your_recent_mistakes_to_avoid.join(), /good one.*it works/);
  assert.match(L.report({ ...base().cfg }, (() => { const b = base(); const s2 = L.loadState(b.cfg, b.store); b.store.saveJson('llm.json', { ...s2, ...bad, startedAt: 1 }); return b.store; })()), /Lessons check: 0 proven useful, 1 dropped/);
});

test('arrêt de sécurité : perte du jour ou série de pertes → plus de nouveau trade jusqu\'à minuit UTC, reprise le lendemain, /llmkey safety', async () => {
  const { store, cfg } = base(); const { out, channel } = sent();
  const c = { ...cfg, llmSafety: true, llmDayLossPct: 3, llmMaxLosses: 4 };
  const day = NOW - (NOW % 86400);
  const st = L.loadState(c, store); st.startedAt = day - 86400;
  st.closed = [-0.4, -0.4, -0.4, -0.4].map((r, i) => tradeOf({ r, pnl: -40, e: day + 100 + i * 100, exitT: day + 200 + i * 100 })); // 4 pertes aujourd'hui, −160 $ = 1,6 %
  store.saveJson('llm.json', st);
  let asked = 0; const ask = async () => { asked++; return '{"action":"long","confidence":0.9,"sl_atr":1.5,"tp_r":2,"reasoning":"x"}'; };
  await L.runLlmTrader({ cfg: c, store, channel }, { now: NOW, candles, extras: async () => ({}), ask });
  assert.strictEqual(asked, 0, 'no question while paused and no position'); assert.deepStrictEqual(L.loadState(c, store).positions, {});
  assert.match(out.join('\n'), /AI safety stop.*4 losing trades in a row/); assert.match(out.join('\n'), /safety stop active/);
  assert.match(L.report(c, store), /Safety stop active/); assert.match(await L.setKey(c, store, 'safety'), /PAUSED/);
  // même jour, encore un passage : un seul message d'arrêt
  out.length = 0; await L.runLlmTrader({ cfg: c, store, channel }, { now: NOW + 1000, candles, extras: async () => ({}), ask });
  assert.ok(!/AI safety stop/.test(out.join('')), 'announced once');
  // le lendemain : reprise et nouveau trade possible
  out.length = 0; await L.runLlmTrader({ cfg: c, store, channel }, { now: day + 86400 + 4000, candles, extras: async () => ({}), ask });
  assert.ok(asked > 0 && /resumed/.test(out.join('')) && L.loadState(c, store).positions.BTC, out.join());
  // seuil de perte du jour (3 %)
  const b = base(), c2 = { ...b.cfg, llmSafety: true, llmDayLossPct: 3, llmMaxLosses: 9 }, s2 = L.loadState(c2, b.store); s2.startedAt = day - 1;
  s2.closed = [tradeOf({ r: -1, pnl: -200, e: day + 10, exitT: day + 20 }), tradeOf({ r: -1, pnl: -150, e: day + 30, exitT: day + 40 })]; b.store.saveJson('llm.json', s2); // −350 $ de 10 000 = 3,5 %
  await L.runLlmTrader({ cfg: c2, store: b.store, channel: sent().channel }, { now: NOW, candles, extras: async () => ({}), ask });
  assert.match(L.loadState(c2, b.store).pauseWhy, /lost .*3\.5% of the capital/);
  // coupé : plus de pause
  assert.match(await L.setKey(c2, b.store, 'safety off'), /off/); assert.strictEqual(L.settings(c2, b.store).llmSafety, false);
  assert.match(await L.setKey(c2, b.store, 'safety resume'), /lifted/);
  // 09/12/2026 : la pause de l'IA bourse se voit et se lève avec la même commande
  b.store.saveJson('llm-stocks.json', { capital: 50000, balance: 50000, positions: {}, closed: [], pausedUntil: 4e9, pauseWhy: '4 losing trades in a row' });
  assert.match(await L.setKey(c2, b.store, 'safety'), /AI stocks PAUSED/);
  assert.match(await L.setKey(c2, b.store, 'safety resume'), /AI crypto and AI stocks/);
  assert.strictEqual(b.store.loadJson('llm-stocks.json').pausedUntil, 0);
  assert.match(await L.setKey(c2, b.store, 'safety'), /AI stocks: not paused/);
});

test('volatilité : risque réduit quand les mouvements s\'élargissent (jamais augmenté), affiché sur le trade ouvert', async () => {
  assert.strictEqual(L.volMult({ llmVolSizing: true }, 1.2), 1); assert.strictEqual(L.volMult({ llmVolSizing: true }, 1.6), 0.7); assert.strictEqual(L.volMult({ llmVolSizing: true }, 2.2), 0.5); assert.strictEqual(L.volMult({ llmVolSizing: true }, 3), 0.4); assert.strictEqual(L.volMult({ llmVolSizing: false }, 3), 1);
  const calm = mk(3600, 110, 100, 0.05); const wild = calm.map((x, i) => (i >= 100 ? { ...x, h: x.c + 6, l: x.c - 6 } : x));
  assert.ok(L.volRatio(calm) < 1.3 && L.volRatio(wild) > 2, `${L.volRatio(calm)} ${L.volRatio(wild)}`);
  const { store, cfg } = base(); const { out, channel } = sent();
  const wildCandles = async (coin, sec) => (sec === 3600 ? wild : candles(coin, sec));
  await L.runLlmTrader({ cfg: { ...cfg, llmVolSizing: true, llmSafety: false }, store, channel }, { now: NOW, candles: wildCandles, extras: async () => ({}), ask: async () => '{"action":"long","confidence":0.8,"sl_atr":1.5,"tp_r":2,"reasoning":"x"}' });
  const p = L.loadState(cfg, store).positions.BTC; assert.ok(p && p.volMult < 1, JSON.stringify(p));
  assert.ok(p.risk < 60, `risk ${p.risk} cut`); assert.match(out.join(''), /size ×.*volatility/);
});

test('mémoire par situation : les trades passés proches sont renvoyés à l\'IA, avec leur résultat', async () => {
  const sit = { trend: 'down', rsi: 'oversold', vol: 'high', session: 'us' };
  assert.deepStrictEqual(L.sitOf({ ema20_1h: 90, ema50_1h: 100, price: 80, ema20_4h: 95, rsi1h: 25, volatility_ratio_vs_recent_median: 2, time_utc: '2026-12-05 15:00 (Sat)' }), sit);
  const st = { closed: [tradeOf({ r: -1, e: 1000, sit }), tradeOf({ r: -0.5, e: 2000, sit: { ...sit, vol: 'normal' } }), tradeOf({ r: 2, e: 3000, sit: { trend: 'up', rsi: 'strong', vol: 'low', session: 'asia' } }), tradeOf({ r: 1, e: 4000 })] };
  const s = L.similarTrades(st, sit);
  assert.strictEqual(s.n_similar, 2); assert.strictEqual(s.avg_R, -0.75); assert.strictEqual(s.won_pct, 0); assert.strictEqual(s.closest[0].R, -1);
  assert.strictEqual(L.similarTrades(st, { trend: 'up', rsi: 'overbought', vol: 'high', session: 'late' }), null);
  // arrive dans la question du modèle et le trade ouvert garde son empreinte
  const { store, cfg } = base(); const seen = [];
  store.saveJson('llm.json', { ...L.loadState(cfg, store), startedAt: 1, closed: [tradeOf({ r: -1, e: 1000, sit: L.sitOf({ ema20_1h: 1, ema50_1h: 2, price: 1, rsi1h: 25 }) })] });
  await L.runLlmTrader({ cfg: { ...cfg, llmSafety: false }, store }, { now: NOW, candles, extras: async () => ({}), ask: async (c) => { seen.push(c); return '{"action":"long","confidence":0.8,"reasoning":"x"}'; } });
  assert.ok(seen[0].volatility_ratio_vs_recent_median !== undefined);
  assert.ok(L.loadState(cfg, store).positions.BTC.sit.trend, 'situation stored with the position');
});

test('positionnement : variation de l\'intérêt ouvert sur 1 h et 4 h, financement des autres plateformes', async () => {
  const mem = {}; const store = { loadJson: (f, d) => mem[f] || d, saveJson: (f, v) => { mem[f] = v; } };
  const all = (oi) => ({ BTC: { openInterest: oi, markPx: 100, funding: 0.0000125, premium: 0, dayNtlVlm: 1, prevDayPx: 100 } });
  assert.deepStrictEqual(L.oiTrack(store, 'BTC', all(1000), NOW - 4 * 3600), {});
  L.oiTrack(store, 'BTC', all(1100), NOW - 3600);
  const o = L.oiTrack(store, 'BTC', all(1210), NOW);
  assert.strictEqual(o.open_interest_change_1h_pct, 10); assert.strictEqual(o.open_interest_change_4h_pct, 21);
  const hl = require('../src/hyperliquid'); const realFetch = global.fetch; hl.resetCache();
  global.fetch = async (u, op) => { const j = JSON.parse(op.body); return { ok: true, json: async () => (j.type === 'predictedFundings' ? [['BTC', [['HlPerp', { fundingRate: '0.0000125', fundingIntervalHours: 1 }], ['BinPerp', { fundingRate: '0.00003', fundingIntervalHours: 4 }]]]] : [{ fundingRate: '0.0000125' }, { fundingRate: '0.0000125' }, { fundingRate: '0.00005' }, { fundingRate: '0.00005' }]) }; };
  try { const p = await L.positioning('BTC', all(1210), store, NOW + 10); assert.strictEqual(p.funding_other_venues_annualized_pct.binance, 6.6); assert.strictEqual(p.funding_last_24h.trend, 'rising'); } finally { global.fetch = realFetch; hl.resetCache(); }
});

test("06/12/2026 : l'objectif des trades de l'IA est fixé à 1 R (LLM_TP_R), 0 = celui du modèle", () => {
  const ctx = { atr15m: 2, price: 100 };
  const d = { action: 'long', sl_atr: 1.5, tp_r: 3, confidence: 0.8 };
  const run = (llmTpR) => L.openPos({ llmRiskPct: 0.4, llmTpR }, { balance: 50000, positions: {} }, 'BTC', d, ctx, NOW);
  const a = run(1), b = run(0), c = run(undefined);
  assert.ok(Math.abs((a.tp - a.entry) - (a.entry - a.sl)) < 1e-9, 'objectif à 1 R : même distance que le stop');
  assert.ok(Math.abs((b.tp - b.entry) - 3 * (b.entry - b.sl)) < 1e-9, 'LLM_TP_R=0 : objectif du modèle (3 R)');
  assert.ok(Math.abs((c.tp - c.entry) - 3 * (c.entry - c.sl)) < 1e-9, 'sans réglage : objectif du modèle');
  const cfg = require('../src/config'); assert.strictEqual(cfg.llmTpR, 1, 'par défaut 1 R');
});

test('/llmclose : ferme à la main les positions de l\'IA au cours du marché (toutes, ou une crypto)', async () => {
  const { dir, store, cfg } = base();
  const pos = (side, entry) => ({ side, entry, sl: side === 'long' ? entry * 0.99 : entry * 1.01, tp: side === 'long' ? entry * 1.01 : entry * 0.99, qty: 10, risk: 100, entryT: NOW - 600, checkT: NOW - 600, fees: 1 });
  store.saveJson('llm.json', { capital: 10000, balance: 10000, startedAt: 0, positions: { ETH: pos('long', 1000), SOL: pos('short', 60) }, closed: [], decisions: [], lastTick: 0, lastError: null });
  const deps = { mids: async () => ({ ETH: 1010, SOL: 59 }), now: NOW };
  assert.match(await L.closeManual(cfg, store, 'DOGE', deps), /No open AI position on DOGE/);
  const one = await L.closeManual(cfg, store, 'eth', deps);
  assert.match(one, /closed long/); assert.match(one, /closed by hand/);
  let st = store.loadJson('llm.json', null);
  assert.deepStrictEqual(Object.keys(st.positions), ['SOL']); assert.strictEqual(st.closed.length, 1);
  assert.ok(st.closed[0].pnl > 90 && st.closed[0].pnl < 100, 'gain 10 x 10 moins les frais'); assert.ok(st.balance > 10090);
  await L.closeManual(cfg, store, '', deps);
  st = store.loadJson('llm.json', null);
  assert.deepStrictEqual(Object.keys(st.positions), []); assert.strictEqual(st.closed.length, 2);
  assert.match(await L.closeManual(cfg, store, '', deps), /No open AI position to close/);
  assert.match(await L.closeManual(cfg, store, '', { mids: async () => { throw new Error('boom'); }, now: NOW }), /No open AI position/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('rapport : « Confidence check » avec la tranche « < 60% » ne casse pas le HTML de Telegram', () => {
  const { store, cfg } = base();
  const st = L.loadState(cfg, store);
  st.closed.push({ coin: 'BTC', side: 'long', pnl: -10, r: -1, conf: 0.5, t: NOW, strat: { name: 'x', family: 'range_fade' }, second: 'disagree', guard: ['x'] });
  store.saveJson('llm.json', st);
  const rep = L.report(cfg, store);
  assert.match(rep, /Confidence check: &lt; 60%/);
  assert.ok(!/<(?!\/?(b|i|code)>)/.test(rep), 'aucun « < » brut en dehors des balises autorisées');
});

test('IA : bascule sur le modèle de secours si le principal est « DEGRADED » (400) ou si le réseau coupe (15/12/2026)', async () => {
  const L = require('../src/llmTrader');
  assert.ok(L.isTransient({ status: 400, message: 'NVIDIA API 400 {"title":"Bad Request","detail":"Function id x: DEGRADED function cannot be invoked"}' }));
  assert.ok(L.isTransient(new Error('fetch failed')));
  assert.ok(L.isTransient({ status: 503, message: '' }));
  assert.ok(!L.isTransient({ status: 400, message: 'NVIDIA API 400 bad json' }));
  assert.ok(!L.isTransient({ status: 401, message: 'NVIDIA API 401 (invalid or unauthorized key)' }));
  const real = global.fetch, seen = [];
  global.fetch = async (url, o) => {
    const m = JSON.parse(o.body).model; seen.push(m);
    if (m === 'main/model') return { ok: false, status: 400, text: async () => '{"detail":"Function id abc: DEGRADED function cannot be invoked"}' };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"action":"wait"}' } }] }), text: async () => '' };
  };
  try {
    const meta = {};
    await L.askWithFallback({ nvidiaKey: 'k', llmModel: 'main/model', llmFallbackModel: 'backup/model', llmTimeoutSec: 5 }, {}, { meta });
    assert.deepStrictEqual([seen[0], seen[seen.length - 1]], ['main/model', 'backup/model']);
    assert.strictEqual(meta.model, 'backup/model');
  } finally { global.fetch = real; }
});

test('rapport du soir : la tranche « < 60% » est échappée pour le HTML de Telegram', () => {
  const st = { closed: [{ coin: 'BTC', side: 'long', pnl: -10, r: -0.1, exitT: NOW - 3600, entryT: NOW - 7200, why: 'stop', conf: 0.5 }], decisions: [], positions: {}, balance: 10000 };
  const msg = L.dayReport({ llmModel: 'm', llmCoins: ['BTC'], llmCompare: [] }, st, NOW);
  assert.match(msg, /By confidence today: &lt; 60% 1 tr/);
  assert.ok(!/[^&]< 60%/.test(msg), 'pas de « < » brut');
});
