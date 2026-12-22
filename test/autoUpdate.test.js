const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { update } = require('../src/autoUpdate');

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

test('mise à jour au démarrage : prend main, jamais une branche de travail, et n\'arrête pas le bot en cas d\'échec', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maj-')), src = path.join(root, 'src'), dir = path.join(root, 'bot');
  const ci = process.env.CI, au = process.env.AUTO_UPDATE; delete process.env.CI; delete process.env.AUTO_UPDATE;
  try {
    const write = (v, d = src) => fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ version: v }));
    fs.mkdirSync(src); git(src, 'init', '-q', '-b', 'main');
    write('1.0.0'); git(src, 'add', '.'); git(src, 'commit', '-qm', 'a');
    git(root, 'clone', '-q', src, dir);
    const logs = [], run = () => update({ dir, url: src, log: (s) => logs.push(s) });
    assert.equal(run(), false); assert.match(logs.pop(), /already up to date \(v1\.0\.0\)/);

    write('1.1.0'); git(src, 'commit', '-qam', 'b');
    fs.writeFileSync(path.join(dir, '.env'), 'X=1\nAUTO_UPDATE=0\n');
    assert.equal(run(), false); assert.equal(logs.length, 0); // coupée dans le .env
    fs.writeFileSync(path.join(dir, '.env'), 'X=1\n');
    git(dir, 'checkout', '-qb', 'travail');
    assert.equal(run(), false); assert.match(logs.pop(), /branch travail/);
    git(dir, 'checkout', '-q', 'main');
    assert.equal(run(), true); assert.equal(logs.pop(), '[update] v1.0.0 -> v1.1.0');

    write('1.2.0'); git(src, 'commit', '-qam', 'c');
    write('9.9.9', dir); // fichier modifié sur le serveur : gardé tel quel
    assert.equal(run(), false); assert.match(logs.pop(), /failed, starting with the current version/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'))).version, '9.9.9');
    assert.equal(update({ dir, url: path.join(root, 'absent'), log: (s) => logs.push(s) }), false);
  } finally {
    if (ci !== undefined) process.env.CI = ci; if (au !== undefined) process.env.AUTO_UPDATE = au;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
