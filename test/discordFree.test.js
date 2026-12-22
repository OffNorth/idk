const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/discord');
const F = require('../src/discordFollow');

const H = (x) => `https://discord.test/${x}`;
const CFG = { discordWebhooks: { nas100: H('ndx'), gold: H('xau'), silver: H('xag'), spx: H('idx') }, discordOneDay: true, discordMergeMin: 60, discordGuild: '1', discordPingRole: '99', discordQuietDay: true,
  discordPnlWebhook: H('pnl'), discordFreeWebhook: H('free'), discordPremiumChannel: '55', discordSecondCall: true, discordBoard: true };
const mkStore = () => { const m = {}; return { getMeta: (k) => m[k], setMeta: (k, v) => { m[k] = JSON.parse(JSON.stringify(v)); }, loadJson: (f, d) => d }; };
const mkPost = (posted) => async (url, body, file, opts) => { posted.push([url.split('/').pop(), body, opts || {}]); return { id: String(500 + posted.length), channel_id: url.endsWith('free') ? '88' : '77', mention_roles: ['99'] }; };
const T = Date.parse('2026-12-23T09:45:00-05:00') / 1000, DAY = 86400;
const S = { market: 'silver', sid: 'a', side: 'long', entry: 41.795, sl: 41.455, tp0: 41.945, entryT: T };
const N = { market: 'nas100', sid: 'b', side: 'short', entry: 27396, sl: 27548, tp0: 27325, entryT: T + 1500 };
const open = (p, account = 'A', oneDay = true) => ({ type: 'open', p, account, oneDay });
const close = (p, exit, reason, exitT, account = 'A') => ({ type: 'trade', p: { ...p, exit, reason, exitT, pnl: 1 }, account, oneDay: true });
const quiet = async (fn) => { const w = console.warn, logs = []; console.warn = (x) => logs.push(String(x)); try { await fn(); } finally { console.warn = w; } return logs; };
const to = (posted, hook) => posted.filter((x) => x[0] === hook);

test('2e call : autre compte, autre marché, après le premier call, un seul par jour', async () => {
  const s = mkStore(), posted = [], o = { postFn: mkPost(posted) }, other = (p) => open(p, 'X', false);
  await D.sendCalls(CFG, s, [other(N)], o);
  assert.strictEqual(posted.length, 0, 'jamais avant le call des comptes 1 trade/jour');
  await D.sendCalls(CFG, s, [open(S), open({ ...S, sid: 'a2', tp0: 42 }, 'B')], o);
  await D.sendCalls(CFG, s, [other({ ...S, sid: 'c', side: 'short', entryT: T + 300 })], o);
  assert.strictEqual(to(posted, 'xag').length, 1, 'même marché : non');
  await D.sendCalls(CFG, s, [other(N), open(N, 'Y', false)], o);
  assert.strictEqual(to(posted, 'ndx').length, 1);
  assert.deepStrictEqual(s.getMeta('discordCalls').at(-1).acc, ['X', 'Y']);
  await D.sendCalls(CFG, s, [other({ ...N, market: 'gold', sid: 'g', entry: 3600, sl: 3610, tp0: 3590, entryT: T + 3000 })], o);
  assert.strictEqual(to(posted, 'xau').length, 0, 'pas de 3e');
});

test('2e call : même passage que le premier (deux variantes fusionnées), indices = un seul marché, réglage à 0', async () => {
  const run = async (cfg, items) => { const posted = []; await D.sendCalls(cfg, mkStore(), items, { postFn: mkPost(posted) }); return posted.map((x) => x[0]).filter((x) => x !== 'free'); };
  assert.deepStrictEqual(await run(CFG, [open(S), open({ ...S, sid: 'a2', tp0: 42 }), open(N, 'X', false)]), ['xag', 'ndx']);
  assert.deepStrictEqual(await run(CFG, [open(N), open({ ...N, market: 'spx', sid: 's' }, 'X', false)]), ['ndx']);
  assert.deepStrictEqual(await run({ ...CFG, discordSecondCall: false }, [open(S), open(N, 'X', false)]), ['xag']);
  assert.deepStrictEqual(await run(CFG, [open(S), open({ ...N, market: 'oil' }, 'X', false)]), ['xag'], 'marché sans salon');
});

test('call gratuit : le premier du jour, sans mention, puis sa clôture avec le lien du salon gratuit', async () => {
  const s = mkStore(), posted = [], postFn = mkPost(posted), cfg = { ...CFG, discordBoard: false };
  await D.sendCalls(cfg, s, [open(S), open(N, 'X', false)], { postFn });
  const free = to(posted, 'free');
  assert.strictEqual(free.length, 1);
  assert.match(free[0][1].embeds[0].title, /Free call of the day · .*BUY/);
  assert.match(free[0][1].embeds[0].description, /<#55>/);
  assert.strictEqual(free[0][1].content, undefined);
  assert.strictEqual(to(posted, 'xag')[0][1].embeds[0].description, undefined, 'le call Premium ne change pas');
  F.noteCloses(s, [close(S, 41.7, 'session end', T + 600), close(N, 27548, 'stop loss', T + 1800, 'X')]);
  for (const t of [1900, 2000]) await F.tick(cfg, s, { now: T + t, postFn });
  const after = to(posted, 'free').slice(1);
  assert.strictEqual(after.length, 1);
  assert.match(after[0][1].embeds[0].description, /channels\/1\/88\//);
  assert.strictEqual(after[0][1].content, undefined, 'pas de mention dans le salon public');
  await D.sendCalls(cfg, s, [open({ ...S, entryT: T + DAY })], { postFn });
  assert.strictEqual(to(posted, 'free').length, 3, 'un nouveau le lendemain');
});

test('call gratuit : en panne, le vrai call part quand même et l\'adresse reste cachée', async () => {
  const s = mkStore(), posted = [], ok = mkPost(posted);
  const logs = await quiet(() => D.sendCalls(CFG, s, [open(S)], { postFn: async (u, ...a) => { if (u === H('free')) throw new Error(`Discord 500 ${u}`); return ok(u, ...a); } }));
  assert.strictEqual(posted.length, 1);
  assert.strictEqual(s.getMeta('discordLast').ok, true);
  assert.ok(logs.length === 1 && !logs[0].includes('discord.test'));
});

test('palmarès : un seul message, modifié seulement quand il change, pertes comprises, recréé s\'il est supprimé', async () => {
  const s = mkStore(), posted = [], postFn = mkPost(posted), tick = (t, fn = postFn) => F.tick(CFG, s, { now: T + t, postFn: fn });
  await tick(-60); await tick(-30);
  assert.strictEqual(to(posted, 'pnl').length, 1);
  assert.match(to(posted, 'pnl')[0][1].embeds[0].description, /No finished call yet/);
  await D.sendCalls(CFG, s, [open(S), open(N, 'X', false)], { postFn });
  F.noteCloses(s, [close(S, 41.945, 'take profit', T + 600), close(N, 27548, 'stop loss', T + 1800, 'X')]);
  await tick(1900); await tick(2000);
  const [, edit] = to(posted, 'pnl');
  assert.strictEqual(to(posted, 'pnl').length, 2);
  assert.strictEqual(edit[2].edit, '501');
  const f = Object.fromEntries(edit[1].embeds[0].fields.map((x) => [x.name, x.value]));
  assert.strictEqual(f['Won / lost'], '1 / 1');
  assert.strictEqual(f['Win rate'], '50%');
  assert.strictEqual(f.Total, '**-0.56R**');
  assert.match(edit[1].embeds[0].description, /🛑.*SELL/);
  s.setMeta('discordBoard', { id: '501', h: 'vieux' });
  await tick(2100, async (u, b, x, o) => { if (o?.edit) throw new Error('Discord 404: Unknown Message'); return postFn(u, b, x, o); });
  assert.strictEqual(to(posted, 'pnl').length, 3);
  assert.notStrictEqual(s.getMeta('discordBoard').id, '501');
});

test('modification d\'un message : PATCH sur ce message', async () => {
  let got; await D.post(H('pnl'), { a: 1 }, null, { edit: '42', fetchFn: async (u, i) => { got = [u, i.method]; return { ok: true, status: 200 }; } });
  assert.deepStrictEqual(got, [H('pnl') + '/messages/42', 'PATCH']);
});
