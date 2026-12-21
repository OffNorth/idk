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
