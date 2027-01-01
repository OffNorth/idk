/**
 * Redémarrage automatique (v6.111, demande de l'utilisateur). Lancé directement, bot.js ne fait que surveiller : le vrai bot est un processus
 * enfant, relancé tout seul s'il tombe (mémoire pleine, erreur) ou s'il ne donne plus signe de vie depuis 5 min (src/life.js). Ne dépend pas de
 * l'hébergeur, qui relance ou non un programme arrêté. Un arrêt demandé (bouton Stop, Ctrl-C, systemctl) est transmis au bot et tout s'arrête.
 * SUPERVISOR=0 dans le .env : un seul processus, sans surveillance, comme avant.
 */
const { fork } = require('node:child_process');

const FATAL = 78; // réglage manquant ou refusé (jeton Telegram) : relancer ne sert à rien
const TIMES = { check: 15_000, silence: 300_000, wait: 5000, maxWait: 300_000, steady: 600_000, stop: 20_000 };

/** before : appelé avant chaque lancement (dernière version de main). Le temps sans nouvelles est compté en contrôles : une machine mise en pause ne compte pas. */
function supervise(file, { args = [], env = process.env, log = console.log, before = () => {}, exit = (code) => process.exit(code), signals = process, times = {} } = {}) {
  const T = { ...TIMES, ...times };
  let child = null, quiet = 0, tries = 0, since = 0, last = null, stopping = false, frozen = false, again = null;
  const end = (code) => { clearInterval(timer); clearTimeout(again); exit(code); };
  const down = (code, signal) => {
    if (!child) return;
    child = null;
    if (stopping || code === 0) return end(0);
    if (code === FATAL) return end(FATAL);
    const ran = Date.now() - since, why = frozen ? 'frozen' : signal || `code ${code}`;
    tries = ran > T.steady ? 0 : tries + 1;
    const wait = Math.min(T.maxWait, T.wait * 2 ** Math.max(0, tries - 1)); // arrêts à la suite : 5 s, 10 s, 20 s… puis toutes les 5 min
    last = { at: Date.now(), why };
    log(`[surveillance] bot ${frozen ? 'bloqué' : 'arrêté'} (${why}) après ${Math.round(ran / 60_000)} min, relancé dans ${Math.round(wait / 1000)} s`);
    again = setTimeout(launch, wait);
  };
  const launch = () => {
    before();
    quiet = 0; frozen = false; since = Date.now();
    const c = child = fork(file, args, { env: { ...env, BOT_CHILD: '1', ...(last && { BOT_LAST_STOP: JSON.stringify(last) }) } });
    c.on('message', () => { quiet = 0; });
    c.on('exit', (code, signal) => c === child && down(code, signal));
    c.on('error', (err) => c === child && !c.pid && down(err.code || 'error', null)); // processus jamais démarré (plus de mémoire)
  };
  const timer = setInterval(() => {
    if (!child || stopping || ++quiet * T.check < T.silence) return;
    frozen = true;
    child.kill('SIGKILL');
  }, T.check);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    signals.on(sig, () => {
      if (stopping) return;
      stopping = true;
      if (!child) return end(0);
      child.kill(sig === 'SIGHUP' ? 'SIGTERM' : sig);
      setTimeout(() => { child?.kill('SIGKILL'); end(0); }, T.stop).unref();
    });
  }
  launch();
  return { get child() { return child; } };
}

module.exports = { supervise, FATAL };
