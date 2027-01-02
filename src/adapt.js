/**
 * Adaptation automatique (AUTO_ADAPT=1) : une « revue » par semaine (dimanche, marchés fermés) apprend de ce que le
 * bot vit en direct, lentement et avec des garde-fous.
 *
 *   IA validatrice : chaque signal jugé (pris ou refusé) est mémorisé avec ses caractéristiques (data/ai-samples.json)
 *   puis étiqueté par le résultat de son trade paper. Le modèle est ré-ajusté prudemment (fineTune : reste près du
 *   modèle d'origine tant qu'il y a peu de données) et n'est ADOPTÉ que s'il fait mieux que le modèle actuel sur les
 *   25 % de signaux les plus récents. Seuil recalé pour refuser ≈ 20 % des signaux. Si les signaux qu'elle refuse
 *   gagnent plus que ceux qu'elle garde, elle repasse seule en observation (et revient au blocage ensuite).
 *   Seule l'ancienne IA logistique (AI_MARKET=0 et AI_GBM=0) est ré-ajustée ainsi ; les deux autres sont des modèles fixes,
 *   appris à l'avance sur l'historique : la revue vérifie seulement qu'elles trient bien en direct (aiSafety).
 *
 *   Stratégies : note = R moyen des trades paper live, lissé vers un a priori (PRIOR_N trades fictifs à PRIOR_R).
 *   Poids du risque × 0,5 / × 1 / × 1,25, suspension (× 0) si clairement perdante, réintégration quand elle redevient
 *   positive ; candidates (ADAPT_CANDIDATES) suivies en paper et promues sur le compte si elles font mieux.
 *   Au plus MAX_CHANGES changements par semaine, jamais plus d'un tiers des stratégies suspendues.
 *
 * Tout est dans data/adapt.json (+ data/aiModel.live.json) ; la configuration d'origine n'est jamais modifiée.
 */
const path = require('path');
const fs = require('fs');
const { fineTune, logLoss, predict, originModel, LIVE_FILE } = require('./aiFilter');

const FILE = 'adapt.json';
const SAMPLES = 'ai-samples.json';
const PRIOR_N = 30;
const PRIOR_R = 0.05;
const MAX_CHANGES = 3;
const MIN_SAMPLES = 150;
const REFUSE = 0.2;

const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const stopPct = (t) => (Math.abs(t.entry - (t.initSl ?? t.sl)) / t.entry) * 100;
const rOf = (t) => t.pnlPct / Math.max(1e-9, stopPct(t));
const quantile = (l, q) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : -Infinity; };

/* ------------------------------------------------------------------ */
/* Cœur (fonctions pures, utilisées aussi par la simulation adapt-sim) */
/* ------------------------------------------------------------------ */

/**
 * Revue de l'IA. samples : signaux étiquetés { x, win, r, entryT } (ordre chronologique) ; current : modèle actuel ;
 * origin : modèle d'origine. Retourne { adopt, model?, why, before, after, n }.
 */
function reviewAI(samples, current, origin, now, { minSamples = MIN_SAMPLES, refuse = REFUSE } = {}) {
  const n = samples.length;
  if (!current || !origin) return { adopt: false, why: 'no model', n };
  if (n < minSamples) return { adopt: false, why: `not enough judged and closed signals yet (${n} / ${minSamples})`, n };
  const cut = Math.floor(n * 0.75);
  const train = samples.slice(0, cut);
  const hold = samples.slice(cut);
  const cand = fineTune(current, origin.w, train);
  const thr = (m, list) => quantile(list.map((t) => predict(m, t.x)), refuse);
  const keptR = (m) => { const min = thr(m, train); return mean(hold.filter((t) => predict(m, t.x) >= min).map((t) => t.r)); };
  const before = { loss: logLoss(current, hold), keptR: keptR(current) };
  const after = { loss: logLoss(cand, hold), keptR: keptR(cand) };
  if (!(after.loss < before.loss - 1e-4 && after.keptR >= before.keptR)) {
    return { adopt: false, why: 'the retrained model does no better on recent signals', before, after, n };
  }
  // Adopté : ré-ajusté sur tous les signaux, seuil = 20 % des scores des 3 derniers mois refusés
  const model = fineTune(current, origin.w, samples);
  const recent = samples.filter((t) => t.entryT >= now - 90 * 86400);
  model.min = thr(model, recent.length >= 30 ? recent : samples);
  return { adopt: true, model, why: 'better on recent signals', before, after, n };
}

/**
 * Sécurité de l'IA : sur les `last` derniers signaux étiquetés de chaque groupe, si ceux qu'elle refuse (ok = false)
 * gagnent en moyenne plus que ceux qu'elle garde (de plus de `margin` R) → 'observe' ; retour à 'block' dès qu'ils font moins bien.
 * mode : mode actuel. null si pas assez de recul (< `min` refusés).
 */
function aiSafety(samples, { last = 60, min = 20, margin = 0, mode = 'block' } = {}) {
  const no = samples.filter((t) => !t.ok).slice(-last);
  const ok = samples.filter((t) => t.ok).slice(-last);
  if (no.length < min || ok.length < min) return null;
  const refusedR = mean(no.map((t) => t.r)), keptR = mean(ok.map((t) => t.r)), gap = refusedR - keptR;
  return { mode: gap > margin || (gap > 0 && mode === 'observe') ? 'observe' : 'block', refusedR, keptR, n: no.length };
}
/**
 * Réglage de la sécurité pour l'IA « marché », rejoué semaine par semaine de 2015 à 2026 (blitz-lab/ia/securite2.py) : 60 signaux et aucune marge
 * mettaient une IA qui trie bien en observation 36 % du temps ; 150 signaux et 0,1 R de marge : 22 %, et une IA sans talent est mieux arrêtée.
 */
const SAFETY = { last: 150, min: 100, margin: 0.1 };
/** IA à modèle fixe en service (version), ou null si c'est l'ancienne IA logistique, ré-apprise le dimanche. */
function fixedAI(cfg) {
  const v = require('./aiMarket').versionOf(cfg), g = !v && cfg?.aiGbm ? require('./aiGbm').load() : null;
  return v || (g ? `gbm-${g.date}` : null);
}

/** Note lissée d'une stratégie à partir des R de ses trades live. */
const scoreOf = (rs) => (rs.reduce((a, b) => a + b, 0) + PRIOR_R * PRIOR_N) / (rs.length + PRIOR_N);

/** Poids visé pour une stratégie suivie, selon sa note et son nombre de trades live. */
function targetWeight(n, score, current = 1) {
  if (current === 0) return n >= 20 && score > 0 ? 1 : 0; // suspendue : réintégrée quand la note redevient positive
  if (n >= 20 && score < -0.15) return 0;
  if (n >= 10 && score < -0.05) return 0.5;
  if (n >= 20 && score > 0.15) return 1.25;
  return 1;
}

/**
 * Revue des stratégies. stats : { clé: [R des trades live] } ; followed : clés suivies par le compte ; candidates :
 * clés en observation ; state : { weights, promoted }. Retourne { weights, promoted, changes: [{ key, from, to, n, score, why }] }.
 */
function reviewStrategies(stats, followed, candidates, state = {}) {
  const weights = { ...(state.weights || {}) };
  const promoted = [...(state.promoted || [])];
  const active = [...new Set([...followed, ...promoted])];
  const note = (k) => { const rs = stats[k] || []; return { n: rs.length, score: scoreOf(rs) }; };
  const wanted = [];
  for (const k of active) {
    const { n, score } = note(k);
    const cur = weights[k] ?? 1;
    let to = targetWeight(n, score, cur);
    // Candidate promue qui déçoit : retirée du compte (reste en observation)
    if (promoted.includes(k) && n >= 25 && score < 0) to = 'out';
    if (to !== cur) wanted.push({ key: k, from: cur, to, n, score, gap: Math.abs(score) });
  }
  wanted.sort((a, b) => b.gap - a.gap);
  const changes = [];
  const maxSusp = Math.floor(active.length / 3);
  let susp = active.filter((k) => (weights[k] ?? 1) === 0).length;
  for (const c of wanted) {
    if (changes.length >= MAX_CHANGES) break;
    if (c.to === 0 && susp >= maxSusp) continue;
    if (c.to === 'out') {
      promoted.splice(promoted.indexOf(c.key), 1);
      delete weights[c.key];
      changes.push({ ...c, why: 'candidate removed from the account (negative score)' });
      continue;
    }
    if (c.to === 0) susp++;
    if (c.from === 0) susp--;
    weights[c.key] = c.to;
    changes.push({ ...c, why: c.to === 0 ? 'suspended' : c.from === 0 ? 'reinstated' : c.to > c.from ? 'increased' : 'reduced' });
  }
  // Promotion : au plus 1 candidate par semaine, si elle fait mieux que la moins bonne stratégie suivie
  if (changes.length < MAX_CHANGES) {
    const worst = Math.min(...active.filter((k) => (weights[k] ?? 1) > 0).map((k) => note(k).score), Infinity);
    const best = candidates.filter((k) => !promoted.includes(k) && !followed.includes(k)).map((k) => ({ key: k, ...note(k) }))
      .filter((c) => c.n >= 25 && c.score > Math.max(0, Number.isFinite(worst) ? worst : 0)).sort((a, b) => b.score - a.score)[0];
    if (best) {
      promoted.push(best.key);
      weights[best.key] = 0.5;
      changes.push({ key: best.key, from: null, to: 0.5, n: best.n, score: best.score, why: 'candidate promoted to the account (risk × 0.5)' });
    }
  }
  return { weights, promoted, changes };
}

/* ------------------------------------------------------------------ */
/* En direct                                                            */
/* ------------------------------------------------------------------ */

const loadState = (store) => store.loadJson(FILE, null) || { version: 1, weights: {}, promoted: [], aiMode: null, aiVersion: 0, lastReview: 0, history: [] };

/** Mémorise un signal jugé par l'IA (compte FTMO). */
function recordSignal(store, sig) {
  const list = store.loadJson(SAMPLES, []);
  if (list.some((t) => t.market === sig.market && t.sid === sig.sid && Math.abs(t.entryT - sig.entryT) < 2)) return;
  list.push(sig);
  store.saveJson(SAMPLES, list.slice(-5000));
}

/** Étiquette les signaux par le résultat de leur trade paper ; retourne la liste (étiquetés en premier, ordre d'entrée). */
function labelSamples(store) {
  const list = store.loadJson(SAMPLES, []);
  const papers = {};
  let changed = false;
  for (const t of list) {
    if (t.win !== undefined) continue;
    papers[t.market] ??= store.loadJson(`${t.market}.json`, null);
    const tr = (papers[t.market]?.accounts?.[t.sid]?.closed || []).find((c) => Math.abs(c.entryT - t.entryT) < 2);
    if (!tr) continue;
    t.win = tr.pnlPct > 0;
    t.r = rOf(tr);
    changed = true;
  }
  if (changed) store.saveJson(SAMPLES, list);
  return list.filter((t) => t.win !== undefined).sort((a, b) => a.entryT - b.entryT);
}

/**
 * Bilan de l'IA sur les signaux en direct déjà clôturés : réussite et R moyen des signaux qu'elle accepte et de ceux
 * qu'elle aurait refusés, et par tranche de probabilité. Dit si elle trie bien (accepte mieux que ce qu'elle refuse).
 */
function aiScore(all, version = null) {
  const samples = version ? (all || []).filter((t) => t.v === version) : all; // IA « marché » : seulement les signaux qu'elle a notés elle-même
  const done = (samples || []).filter((t) => t.win !== undefined);
  const grp = (l) => ({ n: l.length, winPct: l.length ? Math.round((l.filter((t) => t.win).length / l.length) * 100) : null, avgR: l.length ? +(l.reduce((a, t) => a + (Number.isFinite(t.r) ? t.r : 0), 0) / l.length).toFixed(2) : null });
  const ok = done.filter((t) => t.ok !== false), no = done.filter((t) => t.ok === false);
  const bands = (version ? [[0, 0.3], [0.3, 0.5], [0.5, 0.7], [0.7, 1.01]] : [[0, 0.45], [0.45, 0.5], [0.5, 0.55], [0.55, 1.01]])
    .map(([a, b]) => ({ p: `${Math.round(a * 100)}–${Math.min(100, Math.round(b * 100))}${version ? '' : '%'}`, ...grp(done.filter((t) => (version ? t.rank : t.p) >= a && (version ? t.rank : t.p) < b)) }));
  return { judged: (samples || []).length, closed: done.length, accepted: grp(ok), refused: grp(no), bands };
}

/** R des trades paper live de chaque stratégie (clé « marché:id »). */
function liveStats(cfg, store, keys) {
  const out = {};
  const papers = {};
  for (const k of keys) {
    const [m, id] = k.split(':');
    papers[m] ??= store.loadJson(`${m}.json`, null);
    out[k] = (papers[m]?.accounts?.[id]?.closed || []).filter((t) => t.entry && (t.initSl ?? t.sl)).map(rOf);
  }
  return out;
}

/** Poids de risque appris pour une stratégie (1 si adaptation coupée). */
function weightOf(cfg, store, key) {
  const g = guardWeight(cfg, store, key);
  if (!cfg.autoAdapt || !cfg.adaptStrategies) return g;
  return Math.min(g, loadState(store).weights?.[key] ?? 1);
}
/** Frein de dérive (DRIFT_GUARD=1) : risque réduit de moitié pendant 14 jours pour une stratégie qui perd nettement ; indépendant de ADAPT_STRATEGIES, remplacé par la revue du dimanche si elle suspend. */
const GUARD_FILE = 'driftguard.json', GUARD_DAYS = 14, GUARD_W = 0.5;
function guardWeight(cfg, store, key, now = Date.now()) {
  if (!cfg.driftGuard) return 1;
  const g = store.loadJson(GUARD_FILE, {})?.[key];
  return g && g.until > now ? GUARD_W : 1;
}
function guardSet(store, key, now = Date.now()) {
  const all = store.loadJson(GUARD_FILE, {}) || {};
  for (const k of Object.keys(all)) if (all[k].until < now - 30 * 86400_000) delete all[k];
  all[key] = { since: now, until: now + GUARD_DAYS * 86400_000 };
  store.saveJson(GUARD_FILE, all);
}
/** Candidates promues sur le compte. */
const promotedOf = (cfg, store) => (cfg.autoAdapt && cfg.adaptStrategies ? loadState(store).promoted || [] : []);
/** Mode effectif de l'IA : 'observe' si la sécurité l'a décidé, sinon celui de la configuration. */
function aiModeOf(cfg, store) {
  if (!cfg.autoAdapt || cfg.ftmoAi !== 'block') return cfg.ftmoAi;
  return safetyMode(cfg, loadState(store)) === 'observe' ? 'observe' : cfg.ftmoAi;
}
/** Mode décidé par la sécurité pour l'IA en service : ce qu'elle avait décidé pour une autre version ne compte plus. */
const safetyMode = (cfg, st) => ((st.aiModeV || '') === (require('./aiMarket').versionOf(cfg) || '') ? st.aiMode : null);

/** La revue est-elle due ? (dimanche UTC, ≥ 6 jours après la précédente) */
function reviewDue(cfg, store, now = Date.now()) {
  if (!cfg.autoAdapt) return false;
  const st = loadState(store);
  return new Date(now).getUTCDay() === 0 && now - (st.lastReview || 0) > 6 * 86400_000;
}

const fmtW = (w) => (w === 0 ? 'suspended' : w === null || w === undefined ? '—' : `× ${w}`);

/** Revue hebdomadaire : met à jour l'IA et les poids des stratégies. Retourne { text, state }. */
function weeklyReview(cfg, store, now = Date.now()) {
  const st = loadState(store);
  const t = Math.floor(now / 1000);
  const lines = ['🧠 <b>Automatic weekly review</b>'];
  try { const wk = require('./weekly').weeklySummary(cfg, store, now); if (wk) lines.push(wk, ''); } catch (err) { console.error('[weekly] bilan impossible :', err.message); }
  // IA
  const market = require('./aiMarket').versionOf(cfg), fixed = fixedAI(cfg);
  const samples = labelSamples(store).filter((s) => !market || s.v === market);
  const ai = fixed ? { adopt: false } : reviewAI(samples, require('./aiFilter').loadModel(cfg), originModel(), t);
  if (fixed) {
    const no = samples.filter((s) => !s.ok), ok = samples.filter((s) => s.ok), r = (l) => (l.length ? `${mean(l.map((s) => s.r)) >= 0 ? '+' : ''}${mean(l.map((s) => s.r)).toFixed(2)} R on average` : 'none yet');
    lines.push(`🤖 AI: fixed model <b>${fixed}</b>, checked on live signals · kept ${ok.length} (${r(ok)}) · refused ${no.length} (${r(no)})`);
  } else if (ai.adopt) {
    const version = (st.aiVersion || 0) + 1;
    const model = { ...ai.model, version, date: new Date(now).toISOString().slice(0, 10), liveSamples: ai.n };
    const file = path.join(cfg.dataDir, LIVE_FILE);
    try { if (fs.existsSync(file)) st.aiPrevious = [fs.readFileSync(file, 'utf8'), ...(st.aiPrevious || [])].slice(0, 3); } catch { /* rien */ }
    fs.writeFileSync(file, JSON.stringify(model));
    st.aiVersion = version;
    lines.push(`🤖 AI: <b>new version v${version} adopted</b> (${ai.n} live signals) · loss ${ai.before.loss.toFixed(3)} → ${ai.after.loss.toFixed(3)} · average R of kept signals ${ai.before.keptR.toFixed(2)} → ${ai.after.keptR.toFixed(2)} · threshold ${Math.round(model.min * 100)}%`);
  } else {
    lines.push(`🤖 AI: version v${st.aiVersion || 0} kept — ${ai.why}`);
  }
  const prev = safetyMode(cfg, st) || 'block';
  const safe = aiSafety(samples, market ? { ...SAFETY, mode: prev } : {});
  if (safe && cfg.ftmoAi === 'block') {
    st.aiMode = safe.mode;
    st.aiModeV = market || undefined;
    if (safe.mode !== prev) lines.push(safe.mode === 'observe'
      ? `⚠️ AI switched back to <b>observe</b>: its recent refusals would have earned more (R ${safe.refusedR.toFixed(2)}) than the kept trades (R ${safe.keptR.toFixed(2)})`
      : `✅ AI back to <b>blocking</b>: its recent refusals do worse (R ${safe.refusedR.toFixed(2)}) than the kept trades (R ${safe.keptR.toFixed(2)})`);
  }
  // Stratégies (ADAPT_STRATEGIES=1 seulement : sur l'historique, adapter les poids n'a pas aidé)
  if (!cfg.adaptStrategies) {
    lines.push('📊 Strategies: fixed settings (weight adaptation did not improve the pass rate on 2015–2026 history; ADAPT_STRATEGIES=1 to turn it on)');
    st.lastReview = now;
    st.history = [...(st.history || []), { at: now, ai: ai.adopt ? st.aiVersion : null, changes: [] }].slice(-30);
    store.saveJson(FILE, st);
    return { text: lines.join('\n'), state: st };
  }
  const { accountOf } = require('./ftmoAccount');
  const followed = accountOf(cfg, 'gold').strategies;
  const candidates = cfg.adaptCandidates || [];
  const stats = liveStats(cfg, store, [...new Set([...followed, ...candidates, ...(st.promoted || [])])]);
  const rv = reviewStrategies(stats, followed, candidates, st);
  st.weights = rv.weights;
  st.promoted = rv.promoted;
  if (rv.changes.length) {
    lines.push('📊 Strategies:');
    for (const c of rv.changes) lines.push(`• <code>${c.key}</code> ${c.why} (${fmtW(c.from)} → ${c.to === 'out' ? 'removed' : fmtW(c.to)}) · ${c.n} live trades, score ${c.score >= 0 ? '+' : ''}${c.score.toFixed(2)} R`);
  } else {
    lines.push('📊 Strategies: no change (not enough live trades to conclude, or nothing to fix)');
  }
  const red = Object.entries(st.weights).filter(([, w]) => w > 0 && w < 1).length;
  const sus = Object.entries(st.weights).filter(([, w]) => w === 0).length;
  lines.push(`<i>Current: ${red} reduced, ${sus} suspended, ${(st.promoted || []).length} candidate(s) promoted · paper trades of all strategies kept.</i>`);
  st.lastReview = now;
  st.history = [...(st.history || []), { at: now, ai: ai.adopt ? st.aiVersion : null, changes: rv.changes.map((c) => ({ key: c.key, to: c.to, why: c.why })) }].slice(-30);
  store.saveJson(FILE, st);
  return { text: lines.join('\n'), state: st };
}

/** Résumé court (légende /ftmo). */
function summary(cfg, store) {
  if (!cfg.autoAdapt) return '';
  const st = loadState(store);
  const red = Object.values(st.weights || {}).filter((w) => w > 0 && w < 1).length;
  const up = Object.values(st.weights || {}).filter((w) => w > 1).length;
  const sus = Object.values(st.weights || {}).filter((w) => w === 0).length;
  const when = st.lastReview ? new Date(st.lastReview).toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'next Sunday';
  const strat = cfg.adaptStrategies ? ` · ${up} increased, ${red} reduced, ${sus} suspended, ${(st.promoted || []).length} promoted` : '';
  const fixed = fixedAI(cfg);
  return `🧠 Adaptation: AI ${fixed ? `${fixed} (fixed model, checked every Sunday)` : `v${st.aiVersion || 0} (learns every Sunday)`}${safetyMode(cfg, st) === 'observe' ? ', switched back to observe' : ''}${strat} · ${st.lastReview ? `last review on ${when}` : `1st review ${when}`}`;
}

/** Remise à zéro : poids, promotions et modèle live supprimés. */
function reset(cfg, store) {
  store.saveJson(FILE, { version: 1, weights: {}, promoted: [], aiMode: null, aiVersion: 0, lastReview: 0, history: [] });
  try { fs.unlinkSync(path.join(cfg.dataDir, LIVE_FILE)); } catch { /* rien */ }
}

module.exports = {
  reviewAI, aiSafety, SAFETY, fixedAI, reviewStrategies, targetWeight, scoreOf, recordSignal, labelSamples, aiScore, liveStats, weightOf, guardWeight, guardSet, promotedOf, aiModeOf,
  reviewDue, weeklyReview, summary, reset, loadState, PRIOR_N, PRIOR_R,
};
