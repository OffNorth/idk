const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/discord');

const mkStore = () => { const m = {}; return { getMeta: (k) => m[k], setMeta: (k, v) => { m[k] = v; } }; };
const P = { market: 'nas100', sid: 'n_orb10l_t075', name: 'Nasdaq ORB', side: 'long', entry: 21500, sl: 21450, tp: 21600, entryT: 1797518700 };

test('calls Discord : un seul message par signal copié sur plusieurs comptes, pas de doublon', async () => {
  const store = mkStore(), posted = [];
  const cfg = { discordWebhook: 'https://discord.test/hook' };
  const postFn = async (url, body) => { posted.push(body); };
  const items = [{ type: 'open', p: P, account: 'A' }, { type: 'open', p: P, account: 'B' }];
  await D.sendCalls(cfg, store, items, { postFn });
  assert.strictEqual(posted.length, 1);
  const e = posted[0].embeds[0];
  assert.match(e.title, /BUY/);
  assert.match(e.fields.map((f) => f.value).join(' '), /\$21500\.00.*\$21450\.00.*\$21600\.00.*2 simulated accounts/);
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
