/**
 * Signes de vie du bot (v6.111), lus par src/supervisor.js : toutes les 10 s, le bot dit qu'il tourne. Sans nouvelles pendant 5 min, il est relancé.
 *   begin / step / end : passage en cours et son étape (pulse : ça avance, même étape). Un passage qui n'avance plus depuis 10 min (réponse jamais
 *                        arrivée) : arrêt, puis relance.
 *   data/life.json     : dernier signe de vie. Au démarrage suivant, on sait quand, pendant quoi et pourquoi le bot s'était arrêté (diagnostic du site,
 *                        message privé aux administrateurs si l'absence a duré 5 min ou plus).
 */
const { memory } = require('./memory');

const FILE = 'life.json', BEAT_MS = 10_000, STUCK = 60; // 60 signes de vie sans nouvelle étape = 10 min
const S = { store: null };

/** Démarre les signes de vie. Retourne le dernier arrêt imprévu ({ at, back, min, why, doing, error }) si le bot sort d'un arrêt imprévu, sinon null. */
function start({ store, version = '', secret = '', env = process.env, now = Date.now(), beat = process.send ? () => process.send('ok') : null, quit = (code) => process.exit(code), every = setInterval }) {
  const was = store.loadJson(FILE, null);
  let told = null;
  try { told = JSON.parse(env.BOT_LAST_STOP || 'null'); } catch { /* illisible : tant pis */ }
  Object.assign(S, { store, version, secret, beat, quit, startedAt: now, busy: false, doing: '', idle: 0, errors: [], clean: false });
  const stop = was && !was.clean ? { at: was.at, back: now, min: Math.round((now - was.at) / 60_000), why: was.error ? 'error' : told && told.at >= was.at ? told.why : 'killed', doing: was.doing || null, free: was.free ?? null, error: was.error || null, version: was.version || null } : null;
  if (stop) store.setMeta('lastStop', stop);
  save();
  every(tick, BEAT_MS);
  return stop;
}
function tick() {
  if (S.beat) { try { S.beat(); } catch { /* surveillance partie : le bot s'arrête avec elle (bot.js) */ } }
  if (!S.busy || ++S.idle < STUCK) return;
  S.idle = 0;
  const text = `pass stuck for ${Math.round((STUCK * BEAT_MS) / 60_000)} min (${S.doing || 'start'})`;
  console.error(`[bot] ${text}${S.beat ? ' : relance' : ''}`);
  if (S.beat) { save({ error: text }); S.quit(1); }
}
const save = (more = {}) => { try { S.store?.saveJson(FILE, { at: Date.now(), version: S.version, doing: S.doing, free: memory()?.free ?? null, clean: false, ...more }); } catch { /* disque plein : tant pis */ } };
const begin = () => { S.busy = true; S.doing = 'start'; S.idle = 0; };
const step = (what) => { S.doing = what; S.idle = 0; };
const pulse = () => { S.idle = 0; };
const end = () => { S.busy = false; S.doing = ''; save(); };
/** Arrêt demandé : le prochain démarrage ne parle pas de panne. */
const bye = () => { S.clean = true; save({ clean: true }); };
/** Erreur non rattrapée : gardée pour le diagnostic (sans le jeton Telegram) ; fatal : le bot s'arrête juste après. */
function error(err, fatal = false) {
  let text = String(err?.message || err).slice(0, 300);
  if (S.secret) text = text.replaceAll(S.secret, '***');
  S.errors = [...(S.errors || []), { at: Date.now(), text: text.slice(0, 160) }].slice(-5);
  if (fatal) save({ error: text.slice(0, 160) });
  return text;
}
/** Pour le diagnostic du site : mémoire, temps depuis le démarrage, dernier arrêt imprévu, dernières erreurs. null hors de bot.js. */
const view = (store) => (S.startedAt ? { upMin: Math.round((Date.now() - S.startedAt) / 60_000), supervised: !!S.beat, rss: Math.round(process.memoryUsage.rss() / 1048576), mem: memory(), lastStop: store.getMeta('lastStop') || null, errors: S.errors } : null);

const hhmm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
/** Message privé aux administrateurs après une absence imprévue de 5 min ou plus (null sinon). video : le bot préparait une vidéo. */
function stopMessage(stop, { video = false } = {}) {
  if (!stop || stop.min < 5) return null;
  const h = Math.floor(stop.min / 60), long = `${h ? `${h} h ` : ''}${stop.min % 60} min`;
  const why = stop.error ? `Reason: ${stop.error.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}` : video ? 'It was making a video: the server was probably out of memory. The next ones will be smaller, or skipped.' : stop.why === 'frozen' ? 'It was frozen and has been restarted.' : 'The server stopped it (out of memory, or a restart without warning).';
  return `⚠️ <b>The bot was down for ${long}</b> (${hhmm(stop.at)} to ${hhmm(stop.back)}, Paris time). Signals in between were missed.\n${why}\nIt is back in service.`;
}

module.exports = { FILE, STUCK, start, tick, begin, step, pulse, end, bye, error, view, stopMessage };
