/**
 * Passages du bot calés sur l'horloge : un tout de suite au démarrage, puis un par intervalle, 3 s après chaque minute
 * ronde. Avant, l'instant du passage dépendait de l'heure du démarrage (jusqu'à 59 s après la clôture d'une bougie), et
 * une minute de retard à l'entrée coûte ≈ 20 % du gain par trade des cassures (blitz-lab/retard.js, 2011–2026).
 */
const OFFSET_MS = 3000; // les sources ont besoin d'une à deux secondes pour finir la bougie

/** Attente (ms) jusqu'au prochain passage. */
function nextDelay(now, stepMs, offsetMs = OFFSET_MS) {
  const w = stepMs - ((((now - offsetMs) % stepMs) + stepMs) % stepMs);
  return w < 1000 ? w + stepMs : w; // minuterie partie un peu en avance : pas deux passages coup sur coup
}

/** Lance `fn` maintenant puis à chaque intervalle calé. Retourne une fonction d'arrêt. */
function every(stepMs, fn, { clock = Date.now, setT = setTimeout, clearT = clearTimeout } = {}) {
  let id;
  const plan = () => { id = setT(() => { plan(); fn(); }, nextDelay(clock(), stepMs)); };
  fn();
  plan();
  return () => clearT(id);
}

module.exports = { nextDelay, every, OFFSET_MS };
