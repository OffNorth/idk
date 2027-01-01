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

const BARS = (() => { const sec = 60, t0 = T.entryT - 60 * sec; return Array.from({ length: 100 }, (_, i) => { const o = 99 + i * 0.03; return { t: t0 + i * sec, o, h: o + 0.3, l: o - 0.3, c: o + 0.02 }; }); })();
const reel = (o) => R.makeReel({}, { ...T, pnl: 600 }, { ffmpeg: 'x', fetcher: async () => BARS, ...o });

test('mémoire du serveur : taille de la vidéo selon la place libre, aucune vidéo s’il n’y a plus de place', async () => {
  const tried = [], encode = async (bin, r, { out }) => { tried.push(out[0]); return Buffer.from('ok'); };
  await reel({ free: () => 300, encode });
  await reel({ free: () => 120, encode });
  await reel({ free: () => 300, level: 1, encode });
  assert.deepStrictEqual(tried, [1080, 720, 720]);
  await assert.rejects(reel({ free: () => 40, encode }), /not enough memory on the server \(40 MB free, 140 needed\)/);
  await assert.rejects(reel({ free: () => 300, level: 3, encode }), /too low/);
  const cut = []; // ffmpeg arrêté par le système : taille en dessous ; autre erreur : pas de nouvel essai
  await reel({ free: () => 300, encode: async (b, r, { out }) => { cut.push(out[0]); if (cut.length < 3) throw Object.assign(new Error('ffmpeg: SIGKILL'), { killed: true }); return Buffer.from('ok'); } });
  assert.deepStrictEqual(cut, [1080, 720, 540]);
  await assert.rejects(reel({ free: () => 300, encode: async () => { throw new Error('ffmpeg: bad input'); } }), /bad input/);
});

test('bot arrêté pendant une vidéo : les suivantes plus petites, puis plus aucune ; une nouvelle version repart de la belle taille', async () => {
  const store = mkStore(), levels = [], channel = { sendVideo: async () => {} };
  let busy = null, n = 0;
  const make = async (cfg, t, { level }) => { levels.push(level); busy = store.getMeta('reelBusy'); return Buffer.from('mp4'); };
  const send = () => R.autoSend({}, store, channel, [{ trade: { ...T, pnl: 900, entryT: T.entryT + n++ }, account: 'A' }], { make });
  assert.strictEqual(R.recover(store, 'v1'), null);
  await send();
  assert.ok(busy.key.startsWith('nas100:'), 'vidéo en cours notée');
  assert.strictEqual(store.getMeta('reelBusy'), null, 'effacée à la fin');
  for (let i = 0; i < 3; i++) { store.setMeta('reelBusy', { key: 'k', at: 1 }); assert.ok(R.recover(store, 'v1')); await send(); }
  assert.deepStrictEqual(levels, [0, 1, 2], 'le 3e arrêt coupe les vidéos');
  assert.strictEqual(R.recover(store, 'v1'), null);
  await send();
  assert.strictEqual(levels.length, 3);
  R.recover(store, 'v2');
  await send();
  assert.deepStrictEqual(levels, [0, 1, 2, 0]);
});
