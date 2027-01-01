const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const L = require('../src/life'), { memory } = require('../src/memory');

const mem = (files = {}) => { const meta = {}; return { files, loadJson: (f, d) => (f in files ? structuredClone(files[f]) : d), saveJson: (f, v) => { files[f] = structuredClone(v); }, getMeta: (k) => meta[k], setMeta: (k, v) => { meta[k] = v; } }; };
const go = (store, o = {}) => { const quits = []; return { quits, stop: L.start({ store, version: 'v1', secret: '12:AB', env: {}, beat: () => {}, quit: (c) => quits.push(c), every: () => {}, ...o }) }; };

test('arrêt imprévu reconnu au démarrage suivant ; arrêt demandé : rien', () => {
  const now = Date.UTC(2026, 11, 31, 18, 34, 15), at = Date.UTC(2026, 11, 31, 16, 11, 30), store = mem({ [L.FILE]: { at, version: 'v0', doing: 'nas100', clean: false } });
  const { stop } = go(store, { now });
  assert.deepStrictEqual([stop.min, stop.why, stop.doing, stop.version], [143, 'killed', 'nas100', 'v0']);
  assert.deepStrictEqual(store.getMeta('lastStop'), stop);
  const text = L.stopMessage(stop, { video: true });
  assert.match(text, /down for 2 h 23 min<\/b> \(17:11 to 19:34, Paris time\)/);
  assert.match(text, /making a video/);
  assert.match(L.stopMessage({ ...stop, error: 'a < b' }), /Reason: a &lt; b/);
  assert.strictEqual(L.stopMessage({ ...stop, min: 4 }), null, 'moins de 5 min : pas de message');
  L.bye();
  assert.strictEqual(go(store).stop, null, 'arrêt demandé');
  assert.strictEqual(go(mem()).stop, null, '1er démarrage');
});

test('raison donnée par la surveillance, ou erreur fatale notée sans le jeton', () => {
  const at = Date.now() - 20_000;
  assert.strictEqual(go(mem({ [L.FILE]: { at, clean: false } }), { env: { BOT_LAST_STOP: JSON.stringify({ at: at + 5000, why: 'frozen' }) } }).stop.why, 'frozen');
  const store = mem();
  go(store);
  L.error(new Error('bad token 12:AB here'), true);
  assert.strictEqual(store.files[L.FILE].error, 'bad token *** here');
  assert.strictEqual(go(store).stop.why, 'error');
  assert.ok(L.view(store).lastStop.error.includes('***'));
});

test('passage qui n’avance plus : arrêt après 10 min ; une étape ou un essai de connexion remet le compteur à zéro', () => {
  const store = mem(), { quits } = go(store);
  for (let i = 0; i < 3 * L.STUCK; i++) L.tick();
  assert.deepStrictEqual(quits, [], 'aucun passage en cours');
  L.begin(); L.step('gold');
  for (let i = 0; i < 3 * L.STUCK; i++) { if (i % 30 === 0) L.pulse(); L.tick(); }
  assert.deepStrictEqual(quits, []);
  for (let i = 0; i < L.STUCK; i++) L.tick();
  assert.deepStrictEqual(quits, [1]);
  assert.match(store.files[L.FILE].error, /pass stuck for 10 min \(gold\)/);
  L.end();
});

test('mémoire : conteneur cgroup v2, v1, et machine sans limite', () => {
  const root = (files) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-')); for (const [f, v] of Object.entries({ 'proc/meminfo': 'MemTotal: 4096000 kB\nMemFree: 100000 kB\nMemAvailable: 2048000 kB\n', ...files })) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), v); } return dir; };
  const M = 1048576, v2 = { 'memory.max': `${512 * M}\n`, 'memory.current': `${400 * M}\n`, 'memory.stat': `anon ${250 * M}\ninactive_file ${100 * M}\nactive_file ${20 * M}\n`, 'memory.events': 'low 0\noom 2\noom_kill 1\n' };
  const under = (dir, f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [`${dir}/${k}`, v]));
  assert.deepStrictEqual(memory({ root: root(under('sys/fs/cgroup', v2)) }), { limit: 512, used: 280, free: 232, killed: 1 });
  assert.deepStrictEqual(memory({ root: root({ 'proc/self/cgroup': '0::/system.slice/idk-bot.service\n', ...under('sys/fs/cgroup/system.slice/idk-bot.service', v2) }) }), { limit: 512, used: 280, free: 232, killed: 1 });
  const v1 = { 'memory.limit_in_bytes': `${512 * M}`, 'memory.usage_in_bytes': `${500 * M}`, 'memory.stat': `total_inactive_file ${30 * M}\ntotal_active_file ${10 * M}\n`, 'memory.oom_control': 'oom_kill_disable 1\nunder_oom 0\noom_kill 0\n' };
  assert.deepStrictEqual(memory({ root: root(under('sys/fs/cgroup/memory', v1)) }), { limit: 512, used: 460, free: 52, killed: 0, noKill: true });
  const none = { limit: 4000, used: 2000, free: 2000 };
  assert.deepStrictEqual(memory({ root: root({ 'sys/fs/cgroup/memory.max': 'max\n', 'sys/fs/cgroup/memory.current': `${400 * M}` }) }), none);
  assert.deepStrictEqual(memory({ root: root({}) }), none);
  assert.strictEqual(memory({ root: '/nexiste-pas' }), null);
});
