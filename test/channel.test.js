const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('groupe : supergroupe (nouvel ID) → nouvel essai et ID mémorisé ; erreur gardée et signalée', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chan-'));
  const { Store } = require('../src/store');
  const store = new Store(dir);
  const { createChannel } = require('../src/channel');
  const cfg = { channelId: '-111' };
  const sent = [];
  const api = {
    sendMessage: async (id, text) => {
      if (id === '-111') throw Object.assign(new Error('Bad Request: group chat was upgraded to a supergroup chat'), { description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -100222 } });
      if (text === 'boom') throw Object.assign(new Error('Forbidden: bot was kicked'), { description: 'Forbidden: bot was kicked from the supergroup chat' });
      sent.push([id, text]);
      return { ok: true };
    },
  };
  const alerts = [];
  const ch = createChannel(api, cfg, store, { onError: (e) => alerts.push(e.description) });
  await ch.sendText('achat');
  assert.deepStrictEqual(sent, [['-100222', 'achat']]);
  assert.strictEqual(cfg.channelId, '-100222');
  assert.match(ch.status(), /last successful post 0 min ago/);
  // Au redémarrage avec l'ancien ID du .env : le nouvel ID est repris
  const cfg2 = { channelId: '-111' };
  createChannel(api, cfg2, store);
  assert.strictEqual(cfg2.channelId, '-100222');
  await assert.rejects(ch.sendText('boom'));
  assert.strictEqual(alerts.length, 1);
  const { setTimeout: wait } = require('timers/promises');
  await wait(5);
  store.setMeta('channelLastOk', Date.now() - 3_600_000);
  assert.match(ch.status(), /last error 0 min ago: .*kicked.*ADMIN/);
});

test('groupe : HTML refusé par Telegram → renvoi en texte simple, passage fautif gardé', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chan-'));
  const { Store } = require('../src/store');
  const store = new Store(dir);
  const { createChannel, plainText } = require('../src/channel');
  const sent = [], photos = [];
  const bad = (text) => { const at = Buffer.from(text).indexOf('< 60'); return Object.assign(new Error('parse'), { description: `Bad Request: can't parse entities: Unsupported start tag "" at byte offset ${at}` }); };
  const api = {
    sendMessage: async (id, text, o) => { if (o.parse_mode === 'HTML' && text.includes('< 60')) throw bad(text); sent.push([text, o.parse_mode]); return { ok: true }; },
    sendPhoto: async (id, f, o) => { if (o.parse_mode === 'HTML' && o.caption.includes('< 60')) throw bad(o.caption); photos.push([o.caption, o.parse_mode]); return { ok: true }; },
  };
  const alerts = [];
  const ch = createChannel(api, { channelId: '-1' }, store, { onError: (e) => alerts.push(e) });
  await ch.sendText('<b>IA</b> confiance < 60% &amp; R &gt; 1');
  assert.deepStrictEqual(sent, [['IA confiance < 60% & R > 1', undefined]]);
  await ch.sendText('<b>ok</b>');
  assert.deepStrictEqual(sent[1], ['<b>ok</b>', 'HTML']);
  await ch.sendPhoto(Buffer.from('x'), '<i>photo</i> < 60');
  assert.deepStrictEqual(photos, [['photo < 60', undefined]]);
  assert.strictEqual(alerts.length, 0);
  assert.strictEqual(store.getMeta('channelLastError'), null);
  const fb = ch.diag().htmlFallback;
  assert.strictEqual(fb.count, 2);
  assert.match(fb.snippet, /< 60/);
  assert.strictEqual(plainText('<a href="x">lien</a> &lt;b&gt;'), 'lien <b>');
  // autre erreur : toujours remontée
  api.sendMessage = async () => { throw Object.assign(new Error('x'), { description: 'Forbidden: bot was kicked' }); };
  await assert.rejects(ch.sendText('salut'));
  assert.strictEqual(alerts.length, 1);
});
