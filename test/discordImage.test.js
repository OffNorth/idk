const test = require('node:test');
const assert = require('node:assert');
const { callImage } = require('../src/discordImage');
const { sendCalls } = require('../src/discord');

const cfg = { ...require('../src/config'), discordWebhooks: { gold: 'https://d/xau' }, discordWebhook: '', discordOneDay: false, discordMergeMin: 0, discordImage: true, discordPingRole: '9' };
const T = 1_790_000_000;
const pos = { market: 'gold', sid: 's', side: 'long', entry: 4000, sl: 3980, tp0: 4030, entryT: T };
const bars = (last = 4000, end = T) => Array.from({ length: 80 }, (_, i) => { const c = last - (79 - i) * 0.3; return { t: end - (79 - i) * 300, o: c - 1, h: c + 2, l: c - 2, c }; });
const memStore = () => { const m = {}; return { getMeta: (k) => m[k], setMeta: (k, v) => { m[k] = v; } }; };

test('image du call : un PNG, pour un achat, une vente et sans objectif fixe', async () => {
  for (const p of [pos, { ...pos, side: 'short', sl: 4020, tp0: 3970 }, { ...pos, tp0: null }]) {
    const png = await callImage(cfg, p, { fetchFn: async () => bars() });
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
  }
});

test('image du call : aucune si les cours manquent, sont périmés, trop lents ou à une autre échelle que l\'entrée', async () => {
  const get = (f, o = {}) => callImage(cfg, pos, { fetchFn: f, ...o });
  assert.equal(await get(async () => null), null);
  assert.equal(await get(async () => bars(4000, T - 7200)), null);
  assert.equal(await get(async () => bars(4060)), null);
  assert.equal(await get(async () => { throw new Error('panne'); }), null);
  assert.equal(await get(() => new Promise(() => {}), { waitMs: 20 }), null);
});

test('call avec image : jointe au message ; refusée par Discord, le call part quand même, une seule fois', async () => {
  const run = async (postFn, imageFn) => { await sendCalls(cfg, memStore(), [{ type: 'open', p: pos, account: 'a' }], { postFn, imageFn }); };
  const png = Buffer.from('x');
  let seen = [];
  await run(async (u, b, f) => { seen.push([b.embeds[0].image?.url, f?.name, b.content]); return { id: '1', channel_id: '2' }; }, async () => png);
  assert.deepEqual(seen, [['attachment://call.png', 'call.png', '<@&9>']]);
  seen = [];
  await run(async (u, b, f) => { seen.push(!!f); if (f) throw new Error('Discord 413: too large'); return { id: '1', channel_id: '2' }; }, async () => png);
  assert.deepEqual(seen, [true, false]);
  seen = [];
  await run(async (u, b, f) => { seen.push(!!f); throw new Error('network'); }, async () => png);
  assert.deepEqual(seen, [true]); // réponse perdue : pas de second envoi
  seen = [];
  await run(async (u, b, f) => { seen.push([!!f, b.embeds[0].image]); return true; }, async () => null);
  assert.deepEqual(seen, [[false, undefined]]);
});
