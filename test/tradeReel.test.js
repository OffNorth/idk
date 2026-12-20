const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/tradeReel');

const mkStore = () => { const m = {}; return { getMeta: (k) => m[k], setMeta: (k, v) => { m[k] = v; } }; };
const T = { market: 'nas100', sid: 'n_orb10l_t075', side: 'long', entry: 100, exit: 102, sl: 99, tp: 102, n: 3, entryT: 1797518700, exitT: 1797520100, reason: 'take profit' };

test('vidéo automatique : une seule par trade (compte qui gagne le plus), rien pour un stop, pas de doublon', async () => {
  const store = mkStore(), sent = [], made = [];
  const channel = { sendVideo: async (mp4, cap) => { sent.push(cap); } };
  const make = async (cfg, t, { account }) => { made.push(account); return Buffer.from('mp4'); };
  const items = [{ trade: { ...T, pnl: 900 }, account: 'A' }, { trade: { ...T, pnl: 2755 }, account: 'B' }, { trade: { ...T, sid: 'x', pnl: -500, reason: 'stop loss' }, account: 'C' }];
  await R.autoSend({}, store, channel, items, { make });
  assert.deepStrictEqual(made, ['B']);
  assert.match(sent[0], /take profit <b>\+\$2,755<\/b> · B/);
  await R.autoSend({}, store, channel, items, { make });
  assert.strictEqual(sent.length, 1, 'déjà envoyée');
});

test('image de la vidéo : 540×960, rendu sans erreur au début, pendant et à la fin', () => {
  const sec = 60, t0 = T.entryT - 40 * sec;
  const candles = Array.from({ length: 80 }, (_, i) => { const o = 99 + i * 0.05; return { t: t0 + i * sec, o, h: o + 0.3, l: o - 0.3, c: o + 0.04 }; });
  const reel = R.prepareReel({ ...T, pnl: 600 }, { interval: '1m', sec, candles });
  for (const f of [0, Math.floor(reel.frames / 2), reel.frames - 1]) assert.strictEqual(reel.frame(f).length, 540 * 960 * 3);
});
