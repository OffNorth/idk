/**
 * IA validatrice « boosting » (10/12/2026) : arbres de décision entraînés en Python (scripts/ai-gbm-export.py,
 * HistGradientBoosting de scikit-learn) sur les ≈ 31 000 trades simulés des stratégies suivies, avec les mêmes
 * caractéristiques que l'IA logistique (src/aiFilter.js) + la stratégie et le marché. Relu ici sans dépendance.
 * Test glissant 2013–2026 et Monte Carlo des comptes : docs/ai-gbm-2026-12-10.txt.
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'aiGbm.json');
let cached;
/** Modèle (src/aiGbm.json par défaut) ou null s'il manque. */
function load(file = FILE) {
  if (file !== FILE) return JSON.parse(fs.readFileSync(file, 'utf8'));
  if (cached === undefined) { try { cached = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { cached = null; } }
  return cached;
}
const inLeft = (bits, c) => c >= 0 && c < 256 && ((bits[c >>> 5] >>> (c & 31)) & 1) === 1;
/** Probabilité que le trade soit gagnant. x : caractéristiques de src/aiFilter.js (avec le contexte), sid « marché:stratégie ». */
/** Stratégie vue à l'apprentissage (sid « marché:stratégie », variante …_kK ramenée à son origine) et marché connu. */
const knows = (model, sid, market) => model.markets.includes(market) && (model.sids.includes(sid) || model.sids.includes(String(sid).replace(/_k(05|075|1|15|2)$/, '')));
function predict(model, x, sid, market) {
  // variante « objectif K R » (…_kK, ACCOUNT_TP) : même entrée que la stratégie d'origine → caractéristiques de l'origine
  const s0 = model.sids.indexOf(sid), s = s0 >= 0 ? s0 : model.sids.indexOf(String(sid).replace(/_k(05|075|1|15|2)$/, '')), m = model.markets.indexOf(market);
  // scikit-learn place les colonnes catégorielles en premier : [stratégie, marché, ...x] ; catégorie inconnue = valeur manquante
  const row = [s < 0 ? NaN : s, m < 0 ? NaN : m, ...x];
  let z = model.base;
  for (const t of model.trees) {
    let i = 0;
    while (!t.is_leaf[i]) {
      const v = row[t.feature_idx[i]];
      let left;
      if (v === null || v === undefined || Number.isNaN(v)) left = !!t.missing_go_to_left[i];
      else if (t.is_categorical[i]) left = inLeft(t.bits[t.bitset_idx[i]], v);
      else left = v <= t.num_threshold[i];
      i = left ? t.left[i] : t.right[i];
    }
    z += t.value[i];
  }
  return 1 / (1 + Math.exp(-z));
}

/**
 * Indices en plus (modèle « extra », scripts/ai-export.js EXTRA=…) : jour d'annonce Fed / inflation / emploi, signaux des stratégies
 * suivies déjà sortis ce jour-là (tous marchés, même marché, même marché et même sens), jour du mois. Jour = date UTC−5 comme à l'entraînement.
 */
function extraFeatures(cfg, store, sig) {
  const ev = require('./econEvents').eventsOn(sig.entryT, ['fomc', 'cpi', 'nfp']);
  const day = (t) => Math.floor((t - 5 * 3600) / 86400), d0 = day(sig.entryT);
  const followed = new Set(require('./ftmoAccount').ftmoAccounts(cfg).flatMap((a) => a.strategies || []));
  const markets = [...new Set([...followed].map((k) => k.split(':')[0]))];
  let n = 0, nm = 0, nms = 0;
  for (const m of markets) {
    const paper = store.loadJson(`${m}.json`, null);
    for (const [id, acc] of Object.entries(paper?.accounts || {})) {
      if (!followed.has(`${m}:${id}`)) continue;
      for (const t of [...(acc.closed || []).slice(-20), ...(acc.position ? [acc.position] : [])]) {
        if (!(t.entryT < sig.entryT) || day(t.entryT) !== d0) continue;
        n++; if (m === sig.market) { nm++; if (t.side === sig.side) nms++; }
      }
    }
  }
  return [ev.includes('fomc') ? 1 : 0, ev.includes('cpi') ? 1 : 0, ev.includes('nfp') ? 1 : 0, n, nm, nms, new Date(sig.entryT * 1000).getUTCDate()];
}
module.exports = { load, predict, knows, extraFeatures, FILE };
