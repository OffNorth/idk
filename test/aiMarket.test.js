const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const A = require('../src/aiMarket');
const { judge } = require('../src/aiFilter');
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);

// 14 séances du Nasdaq (9 h 30 → 16 h à New York, décembre) : chaque journée ouvre et ferme à 100, entre 99 et 101 ; la dernière ouvre à 101
const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
const open = (d) => Date.parse(`${d}T14:30:00Z`) / 1000;
function bars(last = [[101, 102, 101, 102]]) {
  const out = [];
  for (const d of DAYS.slice(0, -1)) for (let i = 0; i < 78; i++) out.push({ t: open(d) + i * 300, o: 100, h: 101, l: 99, c: 100 });
  last.forEach(([o, h, l, c], i) => out.push({ t: open(DAYS.at(-1)) + i * 300, o, h, l, c }));
  return out;
}
const feat = (v, sig) => Object.fromEntries(A.features(v, sig).map((x, i) => [A.NAMES[i], x]));

test('IA marché : les 19 mesures, calculées à la main sur des journées simples', () => {
  const v = A.viewOf(bars(), [], 'nas100');
  near(v.atr, 2); // amplitude moyenne d'une journée : 99 → 101
  const up = feat(v, { entry: 102, sl: 101, side: 'long' });
  for (const [k, x] of Object.entries({ gap: 0.5, posPrev: 1.5, retPrev: 0, ibsPrev: 0.5, bodyPrev: 0, narrow: 1, mom5: 0, stop: 0.5, minute: 5, fromOpen: 0.5, range: 0.5, fromMean: 0, bar: 0.5, side: 1 })) near(up[k], x);
  near(up.rangeRel, 1 / 102 / 0.02); // amplitude du jour contre celle des autres jours à la même heure
  for (const k of ['mom20', 'mom60', 'mom200', 'first30']) assert.strictEqual(up[k], null, `${k} : pas assez de recul`);
  const down = feat(v, { entry: 102, sl: 103, side: 'short' });
  for (const [k, x] of Object.entries({ gap: -0.5, posPrev: -0.5, ibsPrev: 0.5, fromOpen: -0.5, bar: -0.5, range: 0.5, stop: 0.5, side: -1 })) near(down[k], x);
  // 30 premières minutes connues à partir de la 6e bougie, et tendance sur 60 jours avec les clôtures journalières finies seulement
  const w = A.viewOf(bars([[101, 102, 101, 102], ...Array(5).fill([102, 102, 102, 102])]), Array.from({ length: 62 }, (_, i) => ({ t: open(DAYS.at(-1)) - (61 - i) * 86400, c: i === 61 ? 500 : 100 + i })), 'nas100');
  near(feat(w, { entry: 102, sl: 101, side: 'long' }).first30, 0.5);
  near(feat(w, { entry: 102, sl: 101, side: 'long' }).mom60, (1 - 100 / 160) / (0.02 * Math.sqrt(60))); // la journée en cours (500) n'est pas finie : ignorée
});

test('IA marché : séance de l\'or (18 h la veille → 17 h), week-end et nuit des indices écartés', () => {
  const t = (s) => Date.parse(s) / 1000, b = (s) => ({ t: t(s), o: 1, h: 1, l: 1, c: 1 });
  const g = A.sessionsOf([b('2026-12-13T22:55:00Z'), b('2026-12-13T23:00:00Z'), b('2026-12-14T21:55:00Z'), b('2026-12-14T22:30:00Z'), b('2026-12-14T23:00:00Z'), b('2026-12-19T15:00:00Z')], 'gold');
  assert.deepStrictEqual(g.map((s) => [new Date(s.d * 864e5).toISOString().slice(0, 10), s.bars.length]), [['2026-12-14', 2], ['2026-12-15', 1]]); // pause de 17 h à 18 h et samedi écartés
  assert.strictEqual(A.sessionsOf([b('2026-12-14T14:25:00Z'), b('2026-12-14T14:30:00Z'), b('2026-12-14T21:00:00Z')], 'nas100')[0].bars.length, 1);
  assert.strictEqual(A.viewOf(bars(), [], 'eurusd'), null); // marché hors apprentissage
  assert.strictEqual(A.viewOf(bars().slice(78 * 5), [], 'nas100'), null); // moins de 10 séances d'amplitude
});

test('IA marché : même prévision que le laboratoire Python (80 signaux réels)', () => {
  const M = A.load(), cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/ai-market-cases.json'), 'utf8'));
  assert.ok(cases.length >= 80);
  for (const [g, , sid, x, p] of cases) near(A.predict(M.groups[g], x, sid), p, 1e-4);
});

test('IA marché : refuse les notes les plus basses, sans avis sur ce qu\'elle ne connaît pas', () => {
  const M = A.load(), v = A.viewOf(bars(), [], 'nas100'), sig = { market: 'nas100', sid: 'nas100:n_orb15', entry: 102, sl: 101, side: 'long', entryT: v.t + 300, intraday: true };
  const a = A.judge(M, sig, v);
  assert.ok(a.rank >= 0 && a.rank <= 1 && a.min === M.min && a.ok === a.rank >= M.min && a.x.length === 19);
  assert.strictEqual(A.judge(M, sig, v, 1.01).ok, false);
  assert.strictEqual(A.judge(M, { ...sig, sid: 'nas100:n_orb15_k2' }, v).p, a.p); // variante « objectif 2 R » : même entrée
  for (const [why, s, w] of [['journalier', { ...sig, intraday: false }, v], ['marché inconnu', { ...sig, market: 'eurusd', sid: 'eurusd:x' }, v], ['stratégie inconnue', { ...sig, sid: 'nas100:z_jamais_vue' }, v],
    ['état trop vieux', { ...sig, entryT: v.t + 3 * 3600 }, v], ['pas d\'état', sig, null], ['stop au prix d\'entrée', { ...sig, sl: 102 }, v]]) assert.strictEqual(A.judge(M, s, w, 1.01), null, why);
  // Branchée dans l'avis commun du bot ; AI_MARKET=0 : IA précédente
  const cfg = { aiMarket: true, aiGbm: true };
  assert.strictEqual(judge(cfg, sig, null, null, null, v).version, `market-${M.date}`);
  assert.strictEqual(judge({ ...cfg, aiMarketMin: 1.01 }, sig, null, null, null, v).ok, false);
  assert.strictEqual(judge(cfg, sig, null, null, null, null), null);
  assert.strictEqual(judge({ ...cfg, aiMarket: false }, sig, null, null, null, v).kind, 'gbm');
});

test('IA marché : état gardé d\'un passage à l\'autre, recalculé à chaque bougie finie', () => {
  const b = bars([[101, 102, 101, 102], [102, 103, 102, 103]]), end = b.at(-1).t;
  const v1 = A.refreshView(null, b, [], 'nas100', end + 10); // la 2e bougie du jour n'est pas finie
  assert.strictEqual(v1.t, end - 300);
  assert.strictEqual(A.refreshView(v1, b, [], 'nas100', end + 200), v1);
  assert.strictEqual(A.refreshView(v1, b, [], 'nas100', end + 300).price, 103);
  assert.strictEqual(A.refreshView(v1, null, [], 'nas100', end), null);
});

test('IA marché : messages (note sur 100) et revue du dimanche sans ré-apprentissage, sécurité propre à sa version', () => {
  assert.strictEqual(A.noteOf({ p: 0.05, rank: 0.724, min: 0.3 }), 'score 72/100');
  assert.strictEqual(A.noteOf({ p: 0.55, min: 0.42 }), 'estimated odds 55%');
  assert.strictEqual(A.pctOf({ p: 0.55 }), 55);
  const ad = require('../src/adapt'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aim-'));
  const files = {}, store = { loadJson: (f, d = {}) => (f in files ? files[f] : d), saveJson: (f, v) => { files[f] = v; } };
  const cfg = { ...require('../src/config'), dataDir: dir, autoAdapt: true, adaptStrategies: false, ftmoAi: 'block', aiMarket: true }, V = A.versionOf(cfg), sunday = Date.UTC(2027, 0, 10, 12);
  files['adapt.json'] = { version: 1, weights: {}, promoted: [], aiMode: 'observe', aiVersion: 1, lastReview: 0, history: [] };
  assert.strictEqual(ad.aiModeOf(cfg, store), 'block'); // l'observation décidée pour l'ancienne IA ne compte plus
  assert.strictEqual(ad.aiModeOf({ ...cfg, aiMarket: false }, store), 'observe');
  const sig = (i, ok, r, v = V) => ({ market: 'nas100', sid: 'x', entryT: i, p: 0, rank: ok ? 0.6 : 0.1, ok, win: r > 0, r, v, x: [] });
  const fill = (bad, good) => { files['ai-samples.json'] = [...Array.from({ length: 200 }, (_, i) => sig(i, false, -1, 'gbm-vieux')), ...Array.from({ length: 300 }, (_, i) => sig(1000 + i, i % 2 > 0, i % 2 ? good : bad))]; };
  fill(0.3, -0.1);
  const { text } = ad.weeklyReview(cfg, store, sunday);
  assert.match(text, new RegExp(`fixed model <b>${V}</b>.*kept 150 .*refused 150 `));
  assert.match(text, /switched back to <b>observe/);
  assert.strictEqual(ad.aiModeOf(cfg, store), 'observe');
  assert.match(ad.summary(cfg, store), /fixed model, checked every Sunday\), switched back to observe/);
  assert.ok(!fs.existsSync(path.join(dir, 'aiModel.live.json')));
  fill(0.05, 0); // écart plus petit que la marge : reste en observation, puis bloque à nouveau dès que les refus font moins bien
  ad.weeklyReview(cfg, store, sunday + 7 * 864e5);
  assert.strictEqual(ad.aiModeOf(cfg, store), 'observe');
  fill(-0.2, 0.1);
  assert.match(ad.weeklyReview(cfg, store, sunday + 14 * 864e5).text, /back to <b>blocking/);
  assert.strictEqual(ad.aiModeOf(cfg, store), 'block');
  const sc = ad.aiScore(files['ai-samples.json'], V);
  assert.deepStrictEqual([sc.judged, sc.accepted.n, sc.refused.n, sc.bands[0].n], [300, 150, 150, 150]);
});

test('IA marché : compte du bot, refus annoncé avec la note, avis seulement sur un compte en observation', () => {
  const { Store } = require('../src/store'), { createFtmo } = require('../src/ftmoAccount'), { ftmoTradeMessage } = require('../src/cycle');
  const v = A.viewOf(bars(), [], 'nas100'), t = v.t + 300, pos = { side: 'long', entry: 102, sl: 101, initSl: 101, entryT: t }, mk = { id: 'nas100', name: 'Nasdaq', emoji: '📊' };
  const go = (extra, id = 'gold', sid = 'n_orb15') => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aim-')), store = new Store(dir);
    const cfg = { ...require('../src/config'), dataDir: dir, ftmoEnabled: true, ftmoCombined: true, ftmoStrategies: ['nas100:n_orb15'], ftmoNasStrategies: [], ftmoAi: 'block', aiMarketAccounts: ['gold'], ftmoTrendFilter: false, ftmoIntradayRisk: 0, autoAdapt: true, livePush: false, ...extra };
    store.saveJson('nas100.json', { accounts: { [sid]: { closed: [], position: pos } }, view: v });
    const f = createFtmo({ cfg, store, account: id });
    return { f, store, out: f.onCycle([{ type: 'open', market: mk, strategy: require('../src/strategies').selectStrategies([sid])[0], pos }], { nas100: 102 }, t) };
  };
  const no = go({ aiMarketMin: 1.01 }), ref = no.out.find((o) => o.type === 'refused');
  assert.ok(ref && !no.out.some((o) => o.type === 'open'));
  assert.match(ftmoTradeMessage(ref, no.f.status({ nas100: 102 }), mk), /AI score \d+\/100 \(minimum 101\) → no trade/);
  const kept = no.store.loadJson('ai-samples.json', [])[0];
  assert.deepStrictEqual([kept.v, kept.ok, kept.x.length, Number.isFinite(kept.rank)], [A.versionOf({ aiMarket: true }), false, 19, true]);
  const yes = go({ aiMarketMin: 0 }).out.find((o) => o.type === 'open');
  assert.match(ftmoTradeMessage(yes, no.f.status({ nas100: 102 }), mk), /🤖 AI: ✅ approved · score \d+\/100/);
  const obs = go({ aiMarketMin: 1.01, aiObserveAccounts: ['gold'] }).out.find((o) => o.type === 'open');
  assert.match(ftmoTradeMessage(obs, no.f.status({ nas100: 102 }), mk), /AI \(observe\): ⚠️ would have refused · score \d+\/100 \(minimum 101\)/);
  // Par défaut, elle ne refuse que sur les 8 comptes futures à 1 trade par jour (AI_MARKET_ACCOUNTS) ; ailleurs, avis seulement
  const real = require('../src/config'), def = { aiMarketMin: 1.01, aiMarketAccounts: real.aiMarketAccounts }, types = (r) => r.out.map((o) => o.type).filter((x) => x === 'open' || x === 'refused');
  assert.deepStrictEqual(types(go(def)), ['open']);
  for (const id of real.aiMarketAccounts) {
    const A1 = require('../src/ftmoAccount').accountOf(real, id);
    assert.ok(A1.oneTradeDay && A1.futures, id);
    assert.ok(!A1.strategies.includes('gold:g_nypdl'), `${id} : g_nypdl prendrait le seul trade du jour`);
    // une stratégie Nasdaq du compte, avec un risque en évaluation et connue de l'IA
    const sid = A1.strategies.filter((k) => k.startsWith('nas100:') && A.load().groups.us.sids.includes(A.origin(k))).map((k) => k.slice(7)).find((s) => A1.riskOf('nas100', require('../src/strategies').selectStrategies([s])[0], 'eval') > 0);
    assert.ok(sid, id);
    assert.deepStrictEqual(types(go(def, id, sid)), ['refused'], `${id} ${sid}`);
    assert.deepStrictEqual(types(go({ ...def, aiMarketMin: 0 }, id, sid)), ['open'], `${id} ${sid}`);
  }
});
