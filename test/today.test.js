// Ancien fonctionnement (positions de nuit permises, tous les comptes actifs) : le nouveau est testé dans test/noovernight.test.js
process.env.NO_OVERNIGHT ??= '0'; process.env.DISABLED_ACCOUNTS ??= 'none'; process.env.ACCOUNTS_100K ??= 'none';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');

test('/today : image et résumé du jour de chaque compte simulé (gain du jour, trades, gagnants)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'today-'));
  const cfg = { ...require('../src/config'), dataDir: dir, ftmoAi: 'off', lucidAi: 'off', autoAdapt: false, fillDelaySec: 0 };
  const { Store } = require('../src/store');
  const store = new Store(dir);
  const { createFtmo } = require('../src/ftmoAccount');
  const st = require('../src/strategies').selectStrategies(['n_mom10_t05'])[0];
  const T0 = Date.UTC(2026, 10, 17, 15) / 1000;
  const f = createFtmo({ cfg, store, account: 'bulenox' });
  f.onCycle([{ type: 'open', market: { id: 'nas100', name: 'Nasdaq 100' }, strategy: st, pos: { side: 'long', entry: 26000, sl: 25900, initSl: 25900, entryT: T0 } }], { nas100: 26000 }, T0);
  const { todayReport, todayStats } = require('../src/todayReport');
  const rows = todayStats(cfg, store);
  assert.ok(rows.length >= 5, 'tous les comptes actifs');
  const b = rows.find((r) => r.a.id === 'bulenox');
  assert.strictEqual(b.open, 1);
  const r = todayReport(cfg, store, new Date(T0 * 1000));
  assert.ok(Buffer.isBuffer(r.png) && r.png.length > 1000, 'image PNG');
  assert.match(r.caption, /Today/);
  assert.match(r.caption, /Bulenox 50K/);
});
