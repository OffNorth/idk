/**
 * Annonces américaines à fort impact (« red folder ») pour la règle LucidDaily financé (15/12/2026) : il faut être à plat
 * d'1 minute avant à 1 minute après chaque annonce USD à fort impact, sinon le compte est perdu
 * (support.lucidtrading.com, « LucidDaily Funded Account »).
 *
 * En direct : calendrier de la semaine de ForexFactory (JSON public, sans clé), relu toutes les 6 h et gardé dans
 * news-calendar.json. S'il est indisponible depuis plus de 24 h : calendrier approximatif ci-dessous.
 * Simulation (scripts/year-mc.js) : calendrier approximatif seulement (pas d'historique gratuit à la minute) :
 *   8 h 30  CPI, NFP (dates officielles, src/econEvents.js), inscriptions au chômage (chaque jeudi) ;
 *   10 h    ISM industrie (1er jour ouvré), ISM services (3e jour ouvré), JOLTS (≈ 1er mardi), Conference Board (dernier mardi) ;
 *   14 h    FOMC (décision, et conférence à 14 h 30), compte rendu du FOMC (3 semaines après).
 * Fenêtre à plat : de 5 min avant (le bot passe toutes les 3 min : il est à plat avant T − 1 min) à 2 min après.
 */
const { offsetSec, nyParts } = require('./nytime');
const { FOMC, CPI, NFP } = require('./econEvents');

const FILE = 'news-calendar.json';
const URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const BEFORE = 300, AFTER = 120, REFRESH = 6 * 3600, STALE = 24 * 3600;
const FOMC_SET = new Set(FOMC), CPI_SET = new Set(CPI), NFP_SET = new Set(NFP);
const MINUTES = new Set(FOMC.map((d) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 21); return x.toISOString().slice(0, 10); }));

/** Instant (s) d'une heure de New York 'HH:MM' le jour 'AAAA-MM-JJ'. */
function nyTime(day, hm) {
  const base = Date.parse(`${day}T${hm}:00Z`) / 1000;
  return base - offsetSec(base + 5 * 3600);
}
const wd = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();
const busy = (day) => ![0, 6].includes(wd(day));
/** Rang du jour ouvré dans le mois (1 = 1er jour ouvré), sans les fériés. */
function bizRank(day) {
  let n = 0;
  for (let i = 1; i <= Number(day.slice(8)); i++) { const d = `${day.slice(0, 8)}${String(i).padStart(2, '0')}`; if (busy(d)) n++; }
  return n;
}
const lastTuesday = (day) => { const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)); const end = new Date(Date.UTC(y, m, 0)); while (end.getUTCDay() !== 2) end.setUTCDate(end.getUTCDate() - 1); return end.toISOString().slice(0, 10); };

/** Calendrier approximatif d'un jour (date de New York) : [{ t, title }]. */
function approxEvents(day) {
  if (!busy(day)) return [];
  const out = [], add = (hm, title) => out.push({ t: nyTime(day, hm), title });
  if (CPI_SET.has(day)) add('08:30', 'CPI');
  if (NFP_SET.has(day)) add('08:30', 'Non-Farm Payrolls');
  if (wd(day) === 4) add('08:30', 'Unemployment Claims');
  const r = bizRank(day), dom = Number(day.slice(8));
  if (r === 1) add('10:00', 'ISM Manufacturing PMI');
  if (r === 3) add('10:00', 'ISM Services PMI');
  if (wd(day) === 2 && dom >= 2 && dom <= 8) add('10:00', 'JOLTS Job Openings (approx.)');
  if (day === lastTuesday(day)) add('10:00', 'CB Consumer Confidence');
  if (FOMC_SET.has(day)) { add('14:00', 'FOMC Statement'); add('14:30', 'FOMC Press Conference'); }
  if (MINUTES.has(day)) add('14:00', 'FOMC Meeting Minutes');
  return out;
}

/** Relit le calendrier ForexFactory si la copie a plus de 6 h (une erreur n'arrête rien : copie ou approximation). */
async function refresh(store, { fetcher = fetch, now = Math.floor(Date.now() / 1000) } = {}) {
  const c = store.loadJson(FILE, null);
  if (c && c.week && now - (c.tried || c.at || 0) < REFRESH) return c; // sans « week » : copie d'avant le 22/12/2026, relue
  try {
    const res = await fetcher(URL, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = await res.json();
    const events = (Array.isArray(list) ? list : [])
      .filter((x) => x && x.country === 'USD' && x.impact === 'High' && x.date)
      .map((x) => ({ t: Math.floor(Date.parse(x.date) / 1000), title: String(x.title || '').slice(0, 80) }))
      .filter((x) => Number.isFinite(x.t));
    // Semaine US pour les news Discord (src/discordNews.js) : impact moyen et fort, jours fériés, attendu et précédent
    const week = (Array.isArray(list) ? list : [])
      .filter((x) => x && x.country === 'USD' && ['High', 'Medium', 'Holiday'].includes(x.impact) && x.date)
      .map((x) => ({ t: Math.floor(Date.parse(x.date) / 1000), title: String(x.title || '').slice(0, 80), impact: x.impact, forecast: String(x.forecast || '').slice(0, 20), previous: String(x.previous || '').slice(0, 20) }))
      .filter((x) => Number.isFinite(x.t));
    const out = { at: now, tried: now, events, week, error: null };
    store.saveJson(FILE, out);
    return out;
  } catch (e) {
    const out = { week: [], ...(c || { at: 0, events: [] }), tried: now, error: String(e.message).slice(0, 120) };
    store.saveJson(FILE, out);
    return out;
  }
}

/** Annonces connues autour de t : ForexFactory si la copie a moins de 24 h, sinon le calendrier approximatif. */
function eventsNear(store, t) {
  const c = store?.loadJson(FILE, null);
  if (c && c.at && t - c.at < STALE && (c.events || []).length) return { source: 'forexfactory', events: c.events };
  const d = nyParts(t).day;
  return { source: 'approx', events: approxEvents(d) };
}

/** Annonce dont la fenêtre à plat contient t (de 5 min avant à 2 min après), ou null. */
function flatWindow(events, t, before = BEFORE, after = AFTER) {
  return (events || []).find((e) => t >= e.t - before && t <= e.t + after) || null;
}
/** Une position ouverte de a à b est-elle encore ouverte dans une fenêtre à plat ? (simulation) */
function overlaps(events, a, b, before = BEFORE, after = AFTER) {
  return (events || []).some((e) => a <= e.t + after && b >= e.t - before);
}

module.exports = { FILE, URL, BEFORE, AFTER, approxEvents, refresh, eventsNear, flatWindow, overlaps, nyTime };
