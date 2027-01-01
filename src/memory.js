/**
 * Mémoire du serveur (v6.111). Le bot tourne sur un petit serveur : le 31/12/2026, la vidéo d'un trade gagnant l'a très probablement fait tomber 3 fois.
 *   memory()        : limite, utilisée, libre, en Mo. Le cache de fichiers compte comme libre (le système le reprend tout seul). Conteneur ou service
 *                     s'il a une limite (cgroup v2 ou v1), sinon la machine entière. killed : processus déjà arrêtés par le système faute de mémoire.
 *                     noKill : le système fige au lieu d'arrêter (réglage de certains hébergeurs). null : inconnue (pas sous Linux).
 *   expendable(pid) : si la mémoire manque, le système arrête ce processus (ffmpeg) et pas le bot ; il passe aussi après le bot sur le processeur.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const MB = 1048576, NO_LIMIT = 2 ** 50;

function memory({ root = '/' } = {}) {
  const read = (...p) => { try { return fs.readFileSync(path.join(root, ...p), 'utf8').trim(); } catch { return null; } };
  const field = (text, name) => { const m = new RegExp(`^${name}:?\\s+(\\d+)`, 'm').exec(text || ''); return m ? +m[1] : null; };
  const info = read('proc/meminfo');
  if (!info) return null;
  const total = field(info, 'MemTotal') * 1024, left = (field(info, 'MemAvailable') ?? field(info, 'MemFree')) * 1024;
  const out = (limit, used, free, more = {}) => ({ limit: Math.round(limit / MB), used: Math.round(used / MB), free: Math.max(0, Math.round(free / MB)), ...more });
  const own = /^0::(.*)$/m.exec(read('proc/self/cgroup') || '')?.[1] || '/';
  for (const dir of new Set([`sys/fs/cgroup${own}`, 'sys/fs/cgroup'])) {
    const max = +read(dir, 'memory.max'), used = +read(dir, 'memory.current'); // « max » (pas de limite) → NaN
    if (!(max > 0) || !(used > 0)) continue;
    const stat = read(dir, 'memory.stat'), cache = (field(stat, 'inactive_file') || 0) + (field(stat, 'active_file') || 0), killed = field(read(dir, 'memory.events'), 'oom_kill');
    return out(max, used - cache, Math.min(max - used + cache, left), { ...(killed !== null && { killed }) });
  }
  const v1 = 'sys/fs/cgroup/memory', max = +read(v1, 'memory.limit_in_bytes'), used = +read(v1, 'memory.usage_in_bytes');
  if (max > 0 && max < NO_LIMIT && used > 0) {
    const stat = read(v1, 'memory.stat'), cache = (field(stat, 'total_inactive_file') || 0) + (field(stat, 'total_active_file') || 0), oom = read(v1, 'memory.oom_control'), killed = field(oom, 'oom_kill');
    return out(max, used - cache, Math.min(max - used + cache, left), { ...(killed !== null && { killed }), ...(field(oom, 'oom_kill_disable') === 1 && { noKill: true }) });
  }
  return out(total, total - left, left);
}

function expendable(pid) {
  try { fs.writeFileSync(`/proc/${pid}/oom_score_adj`, '1000'); } catch { /* pas sous Linux, ou processus déjà fini */ }
  try { os.setPriority(pid, 10); } catch { /* idem */ }
}

module.exports = { memory, expendable };
