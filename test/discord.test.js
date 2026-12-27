const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/discord');

const mkStore = () => { const m = {}; return { getMeta: (k) => m[k], setMeta: (k, v) => { m[k] = v; } }; };
const P = { market: 'nas100', sid: 'n_orb10l_t075', name: 'Nasdaq ORB', side: 'long', entry: 21500, sl: 21450, tp: 21600, entryT: 1797518700 };

test('calls Discord : un seul message par signal copié sur plusieurs comptes, pas de doublon', async () => {
  const store = mkStore(), posted = [];
  const cfg = { discordWebhook: 'https://discord.test/hook', discordResults: true };
  const postFn = async (url, body) => { posted.push(body); };
  const items = [{ type: 'open', p: P, account: 'A' }, { type: 'open', p: P, account: 'B' }];
  await D.sendCalls(cfg, store, items, { postFn });
  assert.strictEqual(posted.length, 1);
  const e = posted[0].embeds[0];
  assert.match(e.title, /BUY/);
  assert.match(e.fields.map((f) => f.value).join(' '), /\$21500\.00[^]*\$21450\.00[^]*\$21600\.00[^]*1 : 2\.0/);
  await D.sendCalls(cfg, store, items, { postFn });
  assert.strictEqual(posted.length, 1, 'déjà posté');
  const close = [{ type: 'trade', p: { ...P, exit: 21600, exitT: 1797520100, reason: 'take profit', pnl: 900 }, account: 'A' }, { type: 'trade', p: { ...P, exit: 21600, exitT: 1797520100, reason: 'take profit', pnl: 2755 }, account: 'B' }];
  await D.sendCalls(cfg, store, close, { postFn });
  assert.strictEqual(posted.length, 2);
  assert.match(posted[1].embeds[0].title, /Take profit/);
  assert.match(posted[1].embeds[0].fields[1].value, /\+\$2,755.*best of 2/);
});

test('calls Discord : rien sans webhook', async () => {
  const posted = [];
  await D.sendCalls({}, mkStore(), [{ type: 'open', p: P, account: 'A' }], { postFn: async (u, b) => posted.push(b) });
  assert.strictEqual(posted.length, 0);
});

test('webhook Discord : attend puis réessaie après une limite de débit (429)', async () => {
  let n = 0;
  const fetchFn = async () => (++n === 1 ? { status: 429, ok: false, json: async () => ({ retry_after: 0.01 }) } : { status: 204, ok: true });
  assert.strictEqual(await D.post('https://discord.test/hook', { content: 'x' }, null, { fetchFn }), true);
  assert.strictEqual(n, 2);
});

const HOOKS = { nas100: 'https://discord.test/ndx', gold: 'https://discord.test/xau', silver: '', spx: 'https://discord.test/index', dow: 'https://discord.test/index' };
const open = (market) => ({ type: 'open', p: { ...P, market }, account: 'A' });

test('calls Discord : chaque marché dans son salon, rien pour un marché sans webhook', async () => {
  const store = mkStore(), urls = [];
  const cfg = { discordWebhook: '', discordWebhooks: HOOKS };
  const postFn = async (url, body) => { urls.push([url.split('/').pop(), body.embeds[0].title]); };
  await D.sendCalls(cfg, store, ['nas100', 'gold', 'silver', 'spx', 'dow', 'eurusd'].map(open), { postFn });
  assert.deepStrictEqual(urls.map(([u]) => u), ['ndx', 'xau', 'index', 'index']);
  assert.match(urls[1][1], /Gold/);
  assert.strictEqual(store.getMeta('discordSent').length, 4, 'un marché non envoyé ne doit pas être noté comme posté');
});

test('calls Discord : un marché sans salon à lui part dans DISCORD_WEBHOOK_URL', async () => {
  const urls = [];
  const cfg = { discordWebhook: 'https://discord.test/other', discordWebhooks: HOOKS };
  await D.sendCalls(cfg, mkStore(), ['nas100', 'silver', 'eurusd'].map(open), { postFn: async (url) => urls.push(url.split('/').pop()) });
  assert.deepStrictEqual(urls, ['ndx', 'other', 'other']);
});

test('calls Discord : un salon en panne ne bloque pas les autres', async () => {
  const urls = [];
  const cfg = { discordWebhooks: HOOKS };
  const postFn = async (url) => { if (url.endsWith('ndx')) throw new Error('Discord 404'); urls.push(url.split('/').pop()); };
  await D.sendCalls(cfg, mkStore(), ['nas100', 'gold'].map(open), { postFn });
  assert.deepStrictEqual(urls, ['xau']);
});

test('vidéo Discord : dans le salon du marché, rien sans webhook ni avec DISCORD_REELS=0', async () => {
  const urls = [];
  const postFn = async (url, body, file) => { urls.push([url.split('/').pop(), file.type]); };
  const cfg = { discordWebhooks: HOOKS, discordReels: true };
  await D.sendReel(cfg, mkStore(), Buffer.from('x'), 'win', 'gold', { postFn });
  await D.sendReel(cfg, mkStore(), Buffer.from('x'), 'win', 'eurusd', { postFn });
  await D.sendReel({ ...cfg, discordReels: false }, mkStore(), Buffer.from('x'), 'win', 'gold', { postFn });
  assert.deepStrictEqual(urls, [['xau', 'video/mp4']]);
});

test('calls Discord : un call (entrée, SL, TP), jamais de résultat par défaut', async () => {
  const store = mkStore(), posted = [], cfg = { discordWebhook: 'https://discord.test/hook' };
  const postFn = async (url, body) => { posted.push(body.embeds[0]); };
  // Forme réelle d'une position de compte : l'objectif est dans tp0
  const { tp, ...p } = P, short = { ...p, market: 'gold', side: 'short', entry: 3594.13, sl: 3611.85, tp0: 3558.69, entryT: 1 };
  await D.sendCalls(cfg, store, [{ type: 'open', p: short, account: 'A' }, { type: 'trade', p: { ...short, exit: 3611.85, pnl: -382, reason: 'stop loss' }, account: 'A' }], { postFn });
  assert.strictEqual(posted.length, 1, 'la clôture ne part pas');
  assert.match(posted[0].title, /SELL · .*Gold/);
  assert.ok(!JSON.stringify(posted[0]).includes(p.name) && !JSON.stringify(posted[0]).includes(p.sid), 'pas de nom de stratégie dans le call');
  assert.ok(!posted[0].footer && !posted[0].timestamp, 'rien en bas du call');
  assert.deepStrictEqual(posted[0].fields.map((f) => f.value), ['**$3594.13**', '**$3611.85**\n+0.49%', '**$3558.69**\n-0.99%', '1 : 2.0']);
  await D.sendCalls(cfg, store, [{ type: 'open', p: { ...p, entryT: 2 }, account: 'A' }], { postFn });
  assert.match(posted[1].fields[2].value, /No fixed target/);
  assert.strictEqual(posted[1].fields.length, 3, 'pas de ratio sans objectif');
});

test("calls Discord : le TP du signal arrive bien jusqu'au message, en passant par un vrai compte simulé", () => {
  const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'dcall-')), { Store } = require('../src/store'), store = new Store(dir);
  const cfg = { ...require('../src/config'), dataDir: dir, ftmoEnabled: true, lucidEnabled: true, ftmoAi: 'off', lucidAi: 'off', autoAdapt: false, fillDelaySec: 0, lucidNewsFlat: false };
  const { accountOf, createFtmo } = require('../src/ftmoAccount'), A = accountOf(cfg, 'luciddailyu');
  const [m, sid] = A.strategies.map((s) => s.split(':')).find(([mk, s]) => A.riskOf(mk, { id: s, tf: '5m' }, 'funded') > 0);
  const f = createFtmo({ cfg, store, account: 'luciddailyu' }), t = Date.UTC(2026, 11, 16, 15, 30) / 1000;
  store.saveJson(A.file, { ...f.load(), phase: 'funded', funded: { since: 0, payouts: [] } });
  const out = f.onCycle([{ type: 'open', market: { id: m }, strategy: { id: sid, name: sid, tf: '5m' }, pos: { side: 'long', entry: 25000, sl: 24950, initSl: 24950, tp: 25100, entryT: t } }], { [m]: 25000 }, t);
  const open = out.filter((x) => x.type === 'open').map((x) => ({ ...x, account: 'A' }));
  assert.strictEqual(open.length, 1);
  const [[, body]] = D.buildCalls(cfg, open);
  assert.match(body.embeds[0].fields[2].value, /\$25100\.00/);
});

test('calls Discord : avec DISCORD_ONE_DAY, seulement les comptes 1 trade/jour', async () => {
  assert.strictEqual(require('../src/config').discordOneDay, true, 'actif par défaut');
  const cfg = { discordWebhook: 'https://discord.test/hook', discordOneDay: true }, store = mkStore(), posted = [];
  const postFn = async (url, body) => { posted.push(body.embeds[0].title); };
  // Refusé d'abord pour un compte normal : le même signal doit encore partir quand un compte 1 trade/jour le prend
  await D.sendCalls(cfg, store, [{ type: 'open', p: P, account: 'Topstep', oneDay: false }], { postFn });
  assert.strictEqual(posted.length, 0);
  await D.sendCalls(cfg, store, [{ type: 'open', p: P, account: 'Topstep', oneDay: false }, { type: 'open', p: P, account: 'Topstep 1 trade/day', oneDay: true }], { postFn });
  assert.strictEqual(posted.length, 1);
  await D.sendCalls({ ...cfg, discordOneDay: false }, mkStore(), [{ type: 'open', p: P, account: 'Topstep', oneDay: false }], { postFn });
  assert.strictEqual(posted.length, 2, 'DISCORD_ONE_DAY=0 : tous les comptes');
  const { ftmoAccounts } = require('../src/ftmoAccount');
  const one = ftmoAccounts(require('../src/config')).filter((a) => a.oneTradeDay);
  assert.ok(one.length > 0 && one.every((a) => /1 trade\/day/.test(a.label)), 'les comptes repérés sont bien les 1 trade/jour');
});

test('calls Discord : deux trades similaires = un seul call, avec le TP le plus proche', async () => {
  assert.strictEqual(require('../src/config').discordMergeMin, 60, 'actif par défaut');
  const cfg = { discordWebhook: 'https://discord.test/hook', discordMergeMin: 60 }, store = mkStore(), posted = [];
  const postFn = async (url, body) => { posted.push(body.embeds[0]); };
  const { tp, ...base } = P, T = P.entryT, open = (o) => ({ type: 'open', p: { ...base, ...o }, account: 'A' });
  // Cas réel du 17/12/2026 : même entrée, deux objectifs ; le plus proche gagne même s'il arrive en second
  await D.sendCalls(cfg, store, [open({ sid: 'n_orb10l_t075_k1', entry: 26919.05, sl: 26764.76, tp0: 27073.33 }), open({ entry: 26919.05, sl: 26764.76, tp0: 27028.62 })], { postFn });
  assert.strictEqual(posted.length, 1);
  assert.match(posted[0].fields[2].value, /27028\.62/);
  await D.sendCalls(cfg, store, [open({ sid: 'autre', entryT: T + 1800, tp0: 27000 })], { postFn });
  assert.strictEqual(posted.length, 1, 'même sens 30 min après, au passage suivant : pas renvoyé');
  await D.sendCalls(cfg, store, [open({ side: 'short', sl: 21550, entryT: T + 1800, tp0: 21400 }), open({ market: 'gold', entryT: T + 1800, tp0: 21600 })], { postFn });
  assert.strictEqual(posted.length, 3, 'sens inverse ou autre marché : envoyés');
  await D.sendCalls(cfg, store, [open({ sid: 'autre', entryT: T + 3700, tp0: 21600 })], { postFn });
  assert.strictEqual(posted.length, 4, "plus d'une heure après : envoyé");
});

test('site : journal des calls Discord publié sans numéro de message ni de salon, seulement les calls acceptés', () => {
  const { callsView } = require('../src/livePush');
  const meta = { discordCalls: [
    { k: 'nas100:a:1', market: 'nas100', side: 'long', entry: 100, sl: 99, tp: 102, t: 1, acc: ['A'], ok: true, id: '123', ch: '456', exit: 102, r: 2, why: 'tp', end: 2 },
    { k: 'gold:b:3', market: 'gold', side: 'short', entry: 50, sl: 51, tp: 48, t: 3, acc: ['B'], ok: false },
    { k: 'spx:c:5', market: 'spx', side: 'short', entry: 7000, sl: 7010, tp: 6980, t: 5, acc: ['C'], ok: true },
  ] };
  const calls = callsView({ getMeta: (k) => meta[k] });
  assert.deepStrictEqual(calls, [
    { market: 'nas100', side: 'long', entry: 100, sl: 99, tp: 102, t: 1, exit: 102, r: 2, why: 'tp', end: 2 },
    { market: 'spx', side: 'short', entry: 7000, sl: 7010, tp: 6980, t: 5 },
  ]);
  assert.deepStrictEqual(callsView({ getMeta: () => undefined }), []);
});

test('Apex et Alpha marqués « bots interdits » ; les autres firmes non', () => {
  const { botsOf } = require('../src/ftmoAccount');
  assert.strictEqual(botsOf('Apex'), 'banned');
  assert.strictEqual(botsOf('Alpha Futures'), 'banned');
  assert.strictEqual(botsOf('Bulenox'), null);
  assert.strictEqual(botsOf('FTMO'), null);
  assert.strictEqual(botsOf(undefined), null);
});

test('compte FTMO 100K « 1 trade par jour » : stratégies intraday du LucidDaily 1 trade/jour à 1,5 %, règles FTMO', () => {
  const cfg = require('../src/config');
  const F = require('../src/ftmoAccount');
  const A = F.accountOf(cfg, 'ftmo1');
  assert.strictEqual(A.firm, 'FTMO');
  assert.ok(!A.futures && A.oneTradeDay);
  assert.ok(A.strategies.includes('nas100:n_orb15_t05') && A.strategies.includes('silver:n_wvb05_t075'));
  for (const ph of ['eval', 'funded']) assert.strictEqual(A.riskOf('nas100', { id: 'n_orb15_t05', tf: '5m' }, ph), 1.5);
  assert.strictEqual(A.riskOf('gold', { id: 'season', tf: '1d' }, 'eval'), 0);
  assert.ok(F.ftmoAccounts(cfg).some((a) => a.id === 'ftmo1'));
  assert.ok(!F.ftmoAccounts({ ...cfg, ftmoOneDay: false }).some((a) => a.id === 'ftmo1'));
});
