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
function predict(model, x, sid, market) {
  const s = model.sids.indexOf(sid), m = model.markets.indexOf(market);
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
module.exports = { load, predict, FILE };
