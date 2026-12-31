// Le compte vote du bot (src/lucidVote.js) comparé à la simulation (petites.py) sur l'historique, avec le vrai code du direct.
// node direct_vote.js votes [tous]  : voix à chaque bougie contre netpos('fitavec3') ; tous = jours fériés américains comptés comme séances (comme les données du labo)
// (d'abord : python3 petites.py exporter → dossier exp/)
const fs = require('fs'), path = require('path');
const mode = process.argv[2] || 'votes', tous = process.argv.includes('tous');
if (tous) require('../../src/nas2').nyseHolidays = () => new Set(); // avant de charger src/blitz.js
const V = require('../../src/lucidVote'), { ctx, halfDay } = require('../../src/blitz');
const EXP = process.env.EXP || path.join(__dirname, 'exp');
const f64 = (p) => { const f = fs.readFileSync(p); return new Float64Array(f.buffer.slice(f.byteOffset, f.byteOffset + f.length)); };

/** Bougies 5 min de la séance de New York (9 h 30 → 16 h), avec le cours une minute après chaque clôture. */
function load() {
  const a = f64(path.join(__dirname, '../nas100.bin')), w = f64(path.join(__dirname, '../nas100_fwd.bin')), fw = new Map(), out = [];
  for (let i = 0; i < w.length; i += 5) fw.set(w[i], w[i + 1]);
  const { offsetSec } = require('../../src/nytime');
  for (let i = 0; i < a.length; i += 5) {
    const t = a[i], m = Math.floor(((t + offsetSec(t)) % 86400) / 60);
    if (m >= 570 && m < 960) out.push({ t, o: a[i + 1], h: a[i + 2], l: a[i + 3], c: a[i + 4], next: fw.get(t) });
  }
  return out;
}
module.exports = { load, EXP, f64, V };
if (require.main === module) main();
function main() {

const jours = JSON.parse(fs.readFileSync(path.join(EXP, 'jours.json'))), ix = new Map(jours.map((d, i) => [d, i]));
const net = new Int8Array(fs.readFileSync(path.join(EXP, 'net_fitavec3.bin')).buffer.slice(0));
const B = load(), x = V.frame(B), X = ctx(x);
if (mode === 'votes') {
  let n = 0, ko = 0, jr = 0, courts = 0, mauvais = 0; const ex = [], K = { jourKo: 0 };
  for (const d of X.days) {
    const iso = new Date(d.k * 864e5).toISOString().slice(0, 10), q = ix.get(iso);
    if (!d.ready || q === undefined || iso < '2011-08-15') continue;
    if (d.close < 960) { courts++; continue; }
    jr++;
    const T = V.tradesOf(x, d.idx[0]); let bad = 0;
    for (const j of d.idx) {
      const end = x.min[j] + 5, b = ((end + 360) % 1440) / 5;
      const mine = V.votes(x, j, Number.isFinite(B[j].next) ? B[j].next : null, T).net, ref = b < 276 ? net[q * 276 + b] : 0;
      n++;
      if (mine !== ref) { ko++; bad++; if (ex.length < 12) ex.push(`${iso} ${Math.floor(end / 60)}h${String(end % 60).padStart(2, '0')} direct ${mine} simulation ${ref}`); }
    }
    mauvais += bad > 0;
  }
  console.log(`${jr} séances, ${n} bougies : ${ko} écarts (${mauvais} séances) ; demi-séances non comparées : ${courts}`);
  console.log(ex.join('\n'));
}
}
