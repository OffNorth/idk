const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { EventEmitter } = require('node:events');
const { supervise, FATAL } = require('../src/supervisor');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Lance la surveillance sur le faux bot ; rend le code de sortie, les lancements et les messages. */
function run(roles, { onStart = async () => {} } = {}) {
  const trace = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'surv-')), 'trace'), signals = new EventEmitter(), logs = [];
  let updates = 0;
  return new Promise((resolve) => {
    const s = supervise(path.join(__dirname, 'fixtures/enfant.js'), { env: { ...process.env, TRACE: trace, ROLES: roles }, log: (x) => logs.push(x), before: () => { updates++; }, signals,
      times: { check: 50, silence: 400, wait: 20, maxWait: 80, steady: 60_000, stop: 3000 }, exit: (code) => resolve({ code, logs, updates, lines: fs.readFileSync(trace, 'utf8').trim().split('\n') }) });
    onStart(s, signals, trace);
  });
}

test('bot tombé puis bloqué : relancé à chaque fois, avec la raison, et la dernière version prise avant chaque lancement', async () => {
  const r = await run('tombe,bloque,fini');
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.updates, 3);
  const stops = r.lines.map((l) => l.split(' ').slice(1).join(' '));
  assert.strictEqual(stops[0], '-', '1er lancement : pas d’arrêt avant');
  assert.strictEqual(JSON.parse(stops[1]).why, 'code 3');
  assert.strictEqual(JSON.parse(stops[2]).why, 'frozen');
  assert.ok(r.lines.every((l) => l.startsWith('1 ')), 'BOT_CHILD=1');
  assert.match(r.logs[1], /bot bloqué \(frozen\)/);
});

test('réglage manquant ou jeton refusé : pas de relance en boucle', async () => {
  const r = await run('reglage,fini');
  assert.deepStrictEqual([r.code, r.lines.length], [FATAL, 1]);
});

test('arrêt demandé : transmis au bot, qui finit proprement, et rien n’est relancé', async () => {
  const r = await run('tourne,tourne', { onStart: async (s, signals, trace) => { while (!fs.existsSync(trace)) await wait(20); await wait(100); signals.emit('SIGTERM'); signals.emit('SIGTERM'); } });
  assert.strictEqual(r.code, 0);
  assert.deepStrictEqual([r.lines.length, r.lines[1]], [2, 'arrêt propre']);
});
