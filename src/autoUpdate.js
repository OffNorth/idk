/**
 * Mise à jour au démarrage (22/12/2026, demande de zig) : sur Bot-Hosting, un simple Restart prend la dernière version de main.
 * Appelé tout en haut de bot.js, avant le reste du code. Seulement si le dossier est un clone git sur la branche main (jamais une
 * branche de travail), et sans AUTO_UPDATE=0 dans le .env. Un échec (réseau, fichier modifié sur le serveur) n'empêche pas le bot de
 * démarrer : il garde sa version. Seule une avance simple est acceptée (--ff-only) : rien n'est écrasé.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const URL = 'https://github.com/OffNorth/idk.git';
/** Réglage lu avant le reste du code : environnement, sinon fichier .env. */
function early(name, dir = path.join(__dirname, '..')) {
  const file = path.join(dir, '.env');
  return process.env[name] ?? (fs.existsSync(file) ? (new RegExp(`^\\s*${name}\\s*=\\s*(\\S+)`, 'm').exec(fs.readFileSync(file, 'utf8')) || [])[1] : undefined);
}
const pkg = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));

/** true si le code a changé : bot.js doit alors se recharger. */
function update({ dir = path.join(__dirname, '..'), url = URL, log = console.log, npm = true } = {}) {
  try {
    const env = early('AUTO_UPDATE', dir);
    if (env === '0' || process.env.CI || !fs.existsSync(path.join(dir, '.git'))) return false;
    // safe.directory : le dossier de Bot-Hosting n'appartient pas à l'utilisateur du bot. GIT_TERMINAL_PROMPT=0 : jamais de mot de passe demandé
    const git = (...a) => execFileSync('git', ['-c', 'safe.directory=*', ...a], { cwd: dir, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
    const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
    if (branch !== 'main') { log(`[update] skipped: branch ${branch}, not main`); return false; }
    const head = git('rev-parse', 'HEAD'), old = pkg(dir);
    git('pull', '--ff-only', '--quiet', url, 'main');
    if (git('rev-parse', 'HEAD') === head) { log(`[update] already up to date (v${old.version})`); return false; }
    const now = pkg(dir);
    log(`[update] v${old.version} -> v${now.version}`);
    if (npm && JSON.stringify(old.dependencies) !== JSON.stringify(now.dependencies)) {
      log('[update] installing the new packages');
      execFileSync('npm install --omit=dev --no-audit --no-fund', { cwd: dir, shell: true, timeout: 180_000, stdio: 'inherit' });
    }
    return true;
  } catch (err) {
    const why = String(err.stderr || err.message).trim().split('\n').filter(Boolean).pop() || 'unknown error';
    log(`[update] failed, starting with the current version: ${why.replace(/\/\/[^@/\s]+@/g, '//').slice(0, 200)}`);
    return false;
  }
}

module.exports = { update, early };
