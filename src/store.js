/**
 * Persistance JSON simple dans le dossier data/ (positions de l'or, date du dernier bilan…).
 */
const fs = require('fs');
const path = require('path');

class Store {
  constructor(dir) {
    fs.mkdirSync(dir, { recursive: true });
    this.dir = dir;
    this.metaFile = path.join(dir, 'meta.json');
    this.meta = load(this.metaFile);
  }

  /** Lecture / écriture d'un fichier JSON du dossier data (ex : gold.json). */
  loadJson(name, fallback) {
    const data = load(path.join(this.dir, name));
    return Object.keys(data).length ? data : fallback;
  }

  saveJson(name, data) {
    save(path.join(this.dir, name), data);
  }

  getMeta(key) {
    return this.meta[key];
  }

  setMeta(key, value) {
    this.meta[key] = value;
    save(this.metaFile, this.meta);
  }
}

function load(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return {}; } // fichier absent : état vide
  try {
    return JSON.parse(text);
  } catch (err) {
    // Fichier illisible (coupure pendant une écriture, disque plein…) : on le garde de côté au lieu de l'écraser
    // à la prochaine sauvegarde, et on le signale (le compte repart de zéro, mais la copie permet de le récupérer)
    const copy = `${file}.illisible-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    try { fs.copyFileSync(file, copy); } catch { /* rien */ }
    console.error(`[store] ${path.basename(file)} illisible (${err.message}) : copie gardée dans ${path.basename(copy)}, état remis à zéro`);
    return {};
  }
}

function save(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

module.exports = { Store };
