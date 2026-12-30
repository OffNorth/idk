const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/discord');
const F = require('../src/discordFollow');

const HOOKS = { nas100: 'https://discord.test/ndx', gold: 'https://discord.test/xau', spx: 'https://discord.test/idx', dow: 'https://discord.test/idx' };
const CFG = { discordWebhooks: HOOKS, discordOneDay: true, discordMergeMin: 60, discordGuild: '1', discordPingRole: '99', discordQuietDay: true, discordPnlWebhook: 'https://discord.test/pnl' };
const mkStore = (cal = {}) => { const m = {}; return { getMeta: (k) => m[k], setMeta: (k, v) => { m[k] = JSON.parse(JSON.stringify(v)); }, loadJson: (f, d) => (f === 'news-calendar.json' ? cal : d) }; };
const mkPost = (posted) => async (url, body) => { posted.push([url.split('/').pop(), body]); return { id: String(500 + posted.length), channel_id: '77', mention_roles: ['99'] }; };
const ny = (iso) => Date.parse(iso + '-05:00') / 1000; // décembre et janvier : UTC-5
const T = ny('2026-12-23T09:45:00');
const P = { market: 'nas100', sid: 'a', side: 'long', entry: 27000, sl: 26900, tp0: 27075, entryT: T };
const open = (p, account = 'A') => ({ type: 'open', p, account, oneDay: true });
const close = (p, exit, reason, exitT, account = 'A') => ({ type: 'trade', p: { ...p, exit, reason, exitT, pnl: 1 }, account, oneDay: true });

test('call : le rôle est mentionné, et lui seul peut sonner', async () => {
  const s = mkStore(), posted = [];
  await D.sendCalls(CFG, s, [open(P)], { postFn: mkPost(posted) });
  assert.strictEqual(posted[0][1].content, '<@&99>');
  assert.deepStrictEqual(posted[0][1].allowed_mentions, { roles: ['99'] });
  await D.sendCalls({ ...CFG, discordPingRole: '' }, mkStore(), [open(P)], { postFn: mkPost(posted) });
  assert.strictEqual(posted[1][1].content, undefined);
});

test('clôture : TP annoncé une fois, dans le salon du call, avec le lien, sans dollars gagnés ni mention', async () => {
  const s = mkStore(), posted = [], postFn = mkPost(posted);
  await D.sendCalls(CFG, s, [open(P)], { postFn });
  F.noteCloses(s, [close(P, 27075, 'take profit', T + 600)]);
  await F.tick(CFG, s, { now: T + 660, postFn });
  await F.tick(CFG, s, { now: T + 720, postFn });
  assert.strictEqual(posted.length, 2);
  const [hook, body] = posted[1];
  assert.strictEqual(hook, 'ndx');
  assert.match(body.embeds[0].title, /TP hit · BUY · .*Nasdaq 100/);
  assert.match(body.embeds[0].description, /\$27075\.00[^]*channels\/1\/77\/501/);
  assert.strictEqual(body.content, undefined);
});

test('clôture : SL, sortie avant TP / SL (avec mention), prix ramené à celui du call', async () => {
  const s = mkStore(), posted = [], postFn = mkPost(posted), G = { ...P, market: 'gold', sid: 'b', side: 'short', entry: 3600, sl: 3610, tp0: 3590 };
  await D.sendCalls(CFG, s, [open(P), open(G)], { postFn });
  // Or recalé de +5 $ (changement de source des cours) : sortie 3 $ plus haut que l'entrée, donc 3603 pour les membres
  F.noteCloses(s, [close(P, 26900, 'stop loss', T + 60), close({ ...G, entry: 3605 }, 3608, 'session end', T + 60)]);
  await F.tick(CFG, s, { now: T + 120, postFn });
  const [ndx] = posted.slice(2).filter((x) => x[0] === 'ndx'), [xau] = posted.slice(2).filter((x) => x[0] === 'xau');
  assert.match(ndx[1].embeds[0].title, /SL hit/);
  assert.match(xau[1].embeds[0].title, /Closed · SELL/);
  assert.match(xau[1].embeds[0].description, /out of this trade at \*\*\$3603\.00/);
  assert.strictEqual(xau[1].content, '<@&99>');
});

test('clôture : la règle d\'un seul compte ne ferme pas le call tant qu\'un autre compte le garde', async () => {
  const s = mkStore(), posted = [], postFn = mkPost(posted);
  await D.sendCalls(CFG, s, [open(P, 'A'), open(P, 'B')], { postFn });
  F.noteCloses(s, [close(P, 26950, 'Topstep rule', T + 60, 'A'), close(P, 26950, 'take profit', T + 60, 'compte sans ce call')]);
  await F.tick(CFG, s, { now: T + 90, postFn });
  assert.strictEqual(posted.length, 1);
  F.noteCloses(s, [close(P, 27075, 'take profit', T + 600, 'B')]);
  await F.tick(CFG, s, { now: T + 660, postFn });
  assert.match(posted[1][1].embeds[0].title, /TP hit/);
});

test('clôture : un envoi raté est refait au passage suivant ; un call jamais parti n\'a pas de clôture', async () => {
  const s = mkStore(), posted = [], ok = mkPost(posted), ko = async () => { throw new Error('Discord 500 https://discord.test/ndx'); };
  await D.sendCalls(CFG, s, [open(P)], { postFn: ok });
  F.noteCloses(s, [close(P, 27075, 'take profit', T + 600)]);
  const warn = console.warn, logs = []; console.warn = (x) => logs.push(x);
  try { await F.tick(CFG, s, { now: T + 660, postFn: ko }); } finally { console.warn = warn; }
  assert.ok(logs.length === 1 && !logs[0].includes('discord.test'), 'adresse masquée');
  await F.tick(CFG, s, { now: T + 720, postFn: ok });
  assert.strictEqual(posted.length, 2);
  const s2 = mkStore();
  console.warn = () => {};
  try { await D.sendCalls(CFG, s2, [open(P)], { postFn: ko }); } finally { console.warn = warn; }
  F.noteCloses(s2, [close(P, 27075, 'take profit', T + 600)]);
  assert.strictEqual(await F.tick(CFG, s2, { now: T + 660, postFn: ok }), 0);
});

test('jour sans call : une fois, dans chaque salon de signaux, jamais après un call, un jour férié ou un démarrage tardif', async () => {
  const run = async (s, times) => { const posted = []; for (const t of times) await F.tick(CFG, s, { now: ny(t), postFn: mkPost(posted) }); return posted.map((x) => x[0]); };
  const day = ['2026-12-23T09:00:00', '2026-12-23T16:10:00', '2026-12-23T16:20:00', '2026-12-23T16:40:00'];
  assert.deepStrictEqual((await run(mkStore(), day)).sort(), ['idx', 'ndx', 'xau']);
  const called = mkStore(); called.setMeta('discordSent', ['o:gold:x:' + T]);
  assert.deepStrictEqual(await run(called, day), []);
  assert.deepStrictEqual(await run(mkStore({ week: [{ t: ny('2026-12-23T00:00:00'), impact: 'Holiday', title: 'Bank Holiday' }] }), day), []);
  assert.deepStrictEqual(await run(mkStore(), day.slice(1)), [], 'bot démarré en cours de séance : on ne sait pas');
  assert.deepStrictEqual(await run(mkStore(), ['2026-12-26T09:00:00', '2026-12-26T16:20:00']), [], 'samedi');
});

test('bilan : vendredi après la clôture, pertes comprises, chaque call compté une seule fois', async () => {
  const s = mkStore(), posted = [], postFn = mkPost(posted), at = (x) => ny(x);
  const c = (sid, t, side = 'long') => ({ ...P, sid, entryT: at(t), side });
  const w = [c('w', '2027-01-04T10:00:00'), c('l', '2027-01-05T10:00:00'), c('late', '2027-01-08T15:00:00')];
  for (const p of w) await D.sendCalls(CFG, s, [open(p)], { postFn });
  F.noteCloses(s, [close(w[0], 27075, 'take profit', at('2027-01-04T11:00:00')), close(w[1], 26900, 'stop loss', at('2027-01-05T11:00:00'))]);
  posted.length = 0;
  await F.tick(CFG, s, { now: at('2027-01-08T16:00:00'), postFn });
  assert.ok(!posted.some((x) => x[0] === 'pnl'), 'pas avant 16 h 30');
  for (const t of ['2027-01-08T16:35:00', '2027-01-08T17:00:00', '2027-01-09T12:00:00']) await F.tick(CFG, s, { now: at(t), postFn });
  const recaps = posted.filter((x) => x[0] === 'pnl').map((x) => x[1].embeds[0]);
  assert.strictEqual(recaps.length, 1);
  const f = Object.fromEntries(recaps[0].fields.map((x) => [x.name, x.value]));
  assert.strictEqual(f['Finished calls'], '2');
  assert.strictEqual(f['TP / SL / closed early'], '1 / 1 / 0');
  assert.strictEqual(f.Total, '**-0.25R**');
  assert.match(f['Still open'], /^1 /);
  assert.match(recaps[0].footer.text, /Simulated accounts/);
  // Terminé vendredi à 16 h 50, après le bilan : compté la semaine suivante
  F.noteCloses(s, [close(w[2], 26900, 'stop loss', at('2027-01-08T16:50:00'))]);
  await F.tick(CFG, s, { now: at('2027-01-15T16:35:00'), postFn });
  const last = posted.filter((x) => x[0] === 'pnl').pop()[1].embeds[0];
  assert.strictEqual(last.fields[0].value, '1');
  assert.strictEqual(last.fields[2].value, '**-1.00R**');
});

test('mondayOf : lundi minuit à New York', () => {
  for (const d of ['2027-01-04T00:00:00', '2027-01-06T13:00:00', '2027-01-10T23:59:00']) assert.strictEqual(F.mondayOf(ny(d)), ny('2027-01-04T00:00:00'));
});

test('clôture : la limite de perte du jour d\'un compte ne ferme pas le call (Silver du 29/12/2026)', async () => {
  const s = mkStore(), posted = [], postFn = mkPost(posted);
  await D.sendCalls(CFG, s, [open(P, 'Apex'), open(P, 'The5ers')], { postFn });
  F.noteCloses(s, [close(P, 26970, 'Apex daily loss limit ($1,000): day over', T + 300, 'Apex')]);
  await F.tick(CFG, s, { now: T + 330, postFn });
  assert.strictEqual(posted.length, 1, 'rien d\'annoncé');
  F.noteCloses(s, [close(P, 27075, 'take profit', T + 4800, 'The5ers')]);
  await F.tick(CFG, s, { now: T + 4830, postFn });
  assert.match(posted[1][1].embeds[0].title, /TP hit/);
});

test('clôture : un compte hors « 1 trade/jour » qui garde le même trade en donne la vraie fin', async () => {
  const s = mkStore(), postFn = mkPost([]);
  await D.sendCalls(CFG, s, [open(P, 'A'), { ...open(P, 'Ultra'), oneDay: false }], { postFn });
  F.noteCloses(s, [close(P, 26910, 'Lucid Trading rule', T + 300, 'A')]);
  assert.strictEqual(s.getMeta('discordCalls')[0].end, undefined);
  F.noteCloses(s, [close(P, 26900, 'stop loss', T + 360, 'Ultra')]);
  assert.strictEqual(s.getMeta('discordCalls')[0].why, 'sl');
});

test('clôture : chaque motif de closeAll est reconnu comme propre à un compte', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/ftmoAccount.js'), 'utf8');
  const reasons = [...src.matchAll(/closeAll\(s, prices, t, (?:`([^`]*)`|'([^']*)')/g)].map((m) => (m[1] || m[2]).replace(/\$\{/g, ''));
  assert.ok(reasons.length >= 7, `motifs trouvés : ${reasons.length}`);
  for (const r of reasons) assert.match(r, F.OWN_RULE);
  for (const r of ['take profit', 'stop loss', 'exit signal', 'trailing stop (FTMO account)', 'session end']) assert.doesNotMatch(r, F.OWN_RULE);
});

test('correction : un call fermé à tort reprend la vraie fin, une seule fois', () => {
  const s = mkStore(), k = `silver:w:${T}`, solo = `silver:z:${T}`;
  const c = { market: 'silver', side: 'short', entry: 41.96, sl: 42.27, tp: 41.7275, t: T, ok: true, end: T + 300, why: 'closed', exit: 42.05, r: -0.29, told: 1 };
  s.setMeta('discordCalls', [{ ...c, k }, { ...c, k: solo }]);
  const t = { market: 'silver', sid: 'w', entryT: T, entry: 42.115, side: 'short' }; // échelle du site : +0,155
  const trades = [{ acct: 'a', t: { ...t, exit: 42.205, reason: 'Apex daily loss limit ($1,000): day over', exitT: T + 300 } }, { acct: 'b', t: { ...t, exit: 41.8825, reason: 'take profit', exitT: T + 4845 } }];
  assert.strictEqual(F.repairCloses(s, trades), 1);
  const [a, b] = s.getMeta('discordCalls');
  assert.deepStrictEqual([a.why, a.r, a.end, a.told, Math.round(a.exit * 1e4) / 1e4], ['tp', 0.75, T + 4845, 1, 41.7275]);
  assert.strictEqual(b.why, 'closed', 'sans preuve, rien n\'est changé');
  assert.strictEqual(F.repairCloses(s, trades), 0);
});
