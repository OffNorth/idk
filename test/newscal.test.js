const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const NC = require('../src/newsCal');

test('annonces : calendrier approximatif (heure de New York, été / hiver) et fenêtre à plat de 5 min avant à 2 min après', () => {
  // mardi 03/02/2026 (3e jour ouvré : ISM services 10 h ; 1er mardi : JOLTS 10 h) — hiver, New York = UTC − 5
  const ev = NC.approxEvents('2026-02-04');
  assert.ok(ev.some((e) => /ISM Services/.test(e.title) && e.t === Date.UTC(2026, 1, 4, 15) / 1000), JSON.stringify(ev));
  // FOMC du 17/06/2026 (été, UTC − 4) : 14 h et 14 h 30 New York
  const f = NC.approxEvents('2026-06-17');
  assert.ok(f.some((e) => e.title === 'FOMC Statement' && e.t === Date.UTC(2026, 5, 17, 18) / 1000));
  assert.deepStrictEqual(NC.approxEvents('2026-06-20'), []); // samedi
  const T = 1_000_000;
  assert.ok(NC.flatWindow([{ t: T, title: 'x' }], T - 300));
  assert.ok(NC.flatWindow([{ t: T, title: 'x' }], T + 120));
  assert.strictEqual(NC.flatWindow([{ t: T, title: 'x' }], T - 301), null);
  assert.ok(NC.overlaps([{ t: T }], T - 3600, T - 200)); // encore ouverte 3 min 20 avant : retirée en simulation
  assert.ok(!NC.overlaps([{ t: T }], T - 3600, T - 400));
});

test('annonces : ForexFactory (USD, fort impact) gardé 6 h ; erreur → copie puis approximation', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-')), { Store } = require('../src/store'), store = new Store(dir);
  const now = Date.UTC(2026, 11, 15, 12) / 1000;
  const feed = [{ title: 'PPI m/m', country: 'USD', impact: 'High', date: '2026-12-15T08:30:00-05:00' }, { title: 'x', country: 'EUR', impact: 'High', date: '2026-12-15T05:00:00-05:00' }, { title: 'y', country: 'USD', impact: 'Medium', date: '2026-12-15T10:00:00-05:00' }];
  let calls = 0;
  const ok = async () => { calls++; return { ok: true, json: async () => feed }; };
  const c = await NC.refresh(store, { fetcher: ok, now });
  assert.deepStrictEqual(c.events, [{ t: Date.UTC(2026, 11, 15, 13, 30) / 1000, title: 'PPI m/m' }]);
  await NC.refresh(store, { fetcher: ok, now: now + 3600 });
  assert.strictEqual(calls, 1, 'pas relu avant 6 h');
  assert.strictEqual(NC.eventsNear(store, now).source, 'forexfactory');
  const bad = await NC.refresh(store, { fetcher: async () => { throw new Error('fetch failed'); }, now: now + 7 * 3600 });
  assert.strictEqual(bad.error, 'fetch failed');
  assert.strictEqual(bad.events.length, 1, 'copie gardée');
  assert.strictEqual(NC.eventsNear(store, now + 30 * 3600).source, 'approx', 'copie trop vieille : approximation');
});

test('LucidDaily financé : positions fermées et pas d\'entrée autour d\'une annonce ; évaluation et autres comptes non concernés', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'newsacct-')), { Store } = require('../src/store'), store = new Store(dir);
  const cfg = { ...require('../src/config'), dataDir: dir, ftmoEnabled: true, lucidEnabled: true, ftmoAi: 'off', lucidAi: 'off', autoAdapt: false, fillDelaySec: 0 };
  const { accountOf, createFtmo } = require('../src/ftmoAccount');
  const A = accountOf(cfg, 'luciddailyu');
  assert.deepStrictEqual(A.newsFlat, ['funded']);
  assert.ok(accountOf(cfg, 'luciddaily').newsFlat && accountOf(cfg, 'luciddaily100s').newsFlat);
  for (const id of ['lucidprou', 'lucid5', 'topstepu', 'gold']) assert.ok(!accountOf(cfg, id).newsFlat, id);
  assert.ok(!accountOf({ ...cfg, lucidNewsFlat: false }, 'luciddailyu').newsFlat);
  const [m, sid] = A.strategies.map((s) => s.split(':')).find(([mk, s]) => A.riskOf(mk, { id: s, tf: '5m' }, 'funded') > 0);
  const f = createFtmo({ cfg, store, account: 'luciddailyu' });
  const s0 = f.load(); store.saveJson(A.file, { ...s0, phase: 'funded', funded: { since: 0, payouts: [] } });
  const TE = Date.UTC(2026, 11, 16, 15) / 1000; // annonce à 10 h New York
  store.saveJson(NC.FILE, { at: TE - 3600, tried: TE - 3600, events: [{ t: TE, title: 'ISM Services PMI' }] });
  const market = { id: m }, strategy = { id: sid, name: sid, tf: '5m' };
  const open = (t) => f.onCycle([{ type: 'open', market, strategy, pos: { side: 'long', entry: 25000, sl: 24950, initSl: 24950, entryT: t } }], { [m]: 25000 }, t);
  assert.ok(!open(TE - 120).some((x) => x.type === 'open'), 'pas d\'entrée 2 min avant');
  assert.ok(open(TE - 1800).some((x) => x.type === 'open'), 'entrée 30 min avant');
  const out = f.onCycle([], { [m]: 25010 }, TE - 240);
  const tr = out.find((x) => x.type === 'trade');
  assert.ok(tr && /flat for US news: ISM Services PMI/.test(tr.p.reason), JSON.stringify(out.map((x) => x.type)));
  assert.strictEqual(Object.keys(f.load().open).length, 0);
  // évaluation : pas concernée
  store.saveJson(A.file, { ...f.load(), phase: 'eval', open: {} });
  assert.ok(open(TE - 60).some((x) => x.type === 'open'), 'évaluation : entrée permise');
});
