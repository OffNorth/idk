// Compte Vote 200K : le vrai src/ftmoVote.js, passage par passage, rejoué sur l'historique contre la simulation (fv.py), séance par séance.
// python3 exporter.py, puis : node direct.js exact [années]  : mêmes conventions que la simulation, résultat attendu identique après chaque séance
//                             node direct.js reel [années]   : comme en direct (fériés sautés, jours courts, lots arrondis au dixième, frais au cours du moment)
//                             node direct.js jour AAAA-MM-JJ N : N séances avec les messages Telegram
const fs = require('fs'), path = require('path'), [, , mode = 'exact', ...args] = process.argv;
if (mode === 'exact') require('../../src/nas2').nyseHolidays = () => new Set(); // le labo compte les fériés américains comme des séances
const { load, EXP, f64 } = require('../lucid/direct_vote'), F = require('../../src/ftmoVote'), { holiday, halfDay } = require('../../src/blitz');
const news = require('../../src/newsCal'), { nyParts } = require('../../src/nytime');
// La simulation compte en MNQ à 55 700 $ sur toute la période. Ici un « lot » vaut un de ces MNQ (exact) ou un dixième (reel : arrondi comparable à celui d'aujourd'hui, 27 850 $ le lot)
const U = mode === 'exact' ? 55700 : 27850;
F.LOT.pnl = (n, a, b) => n * (b / a - 1) * U; F.LOT.fee = (n) => Math.abs(n) * 0.0001 * U;
F.LOT.perVote = (money) => (mode === 'exact' ? money / U : Math.round((money / U) * 10) / 10);
const REF = JSON.parse(fs.readFileSync(path.join(EXP, 'ftmo.json'))), jours = JSON.parse(fs.readFileSync(path.join(EXP, 'jours.json')));
const PX = f64(path.join(EXP, 'ftmo_px.bin')); // exact : cours de chaque ordre de la simulation (quelques minutes manquent dans l'un des deux fichiers de bougies)
const mask = fs.readFileSync(path.join(EXP, 'masque.bin')), ixJ = new Map(jours.map((d, i) => [d, i])), by = new Map();
for (const c of load()) { const d = nyParts(c.t).day; if (by.has(d)) by.get(d).push(c); else by.set(d, [c]); }
const DAYS = [...by.keys()], num = (d) => Date.parse(`${d}T00:00:00Z`) / 864e5;

/** Annonces du jour d'après le masque de la simulation (deux bougies à plat : E − 5 min et E). */
function eventsOf(day) {
  const q = ixJ.get(day), c = by.get(day)[0], open = c.t - (nyParts(c.t).min - 570) * 60, out = [];
  for (let b = 1; q !== undefined && b < 276; b++) if (mask[q * 276 + b] && mask[q * 276 + b - 1]) { out.push({ t: open + (b * 5 - 360 - 570) * 60, title: 'News' }); b++; }
  return out;
}
/** Bougies des 22 séances complètes d'avant (en direct : 60 jours). */
function before(day) {
  let i = DAYS.indexOf(day), k = 0; const out = [];
  while (--i >= 0 && k < 22) { const l = by.get(DAYS[i]); out.unshift(l); k += l.length >= 78 && !holiday(num(DAYS[i])); }
  return out.flat();
}
/** Chiffres de la simulation si l'année s'arrêtait là : financé, le gain du dernier jour joué est retiré. */
function figures(st, played) {
  const gain = st.balance - F.R.capital, last = played && st.phase === 3 && st.cycle > 0 && gain >= F.R.payMin, h = (o, p) => st.history.filter((x) => x.outcome === o && (!p || x.phase === p)).length;
  return [st.money.paid - st.money.fees + (last ? gain * F.R.split + (st.payouts.length ? 0 : F.R.price) : 0), st.attempt, h('passed', 2), h('lost'), (st.n || 0) + last];
}
async function replay(list, { onEvent = () => {}, onDay = () => {}, k0 = null } = {}) {
  let mem = null, n = 0;
  const store = { loadJson: (f, d) => (f === F.FILE && mem ? structuredClone(mem) : d), saveJson: (f, v) => { mem = v; }, getMeta: () => null, setMeta: () => {} }, cfg = { ftmoVote: true };
  for (const [k, day] of list.entries()) {
    const today = by.get(day), past = before(day), events = eventsOf(day);
    news.eventsNear = () => ({ source: 'labo', events });
    const step = async (o) => { for (const e of await F.run({ cfg, store, publish: false, ...o })) { n += e.type === 'payout'; onEvent(day, o.now, e, mem); } };
    let played = false;
    for (let j = 0; j < today.length; j++) {
      const c = today[j], T = c.t + 300, next = k0 === null ? c.next ?? c.c : PX[(k0 + k) * 79 + j + 1], passes = [[T - 1, c.c, 0], [T + 3, c.c, 1], [T + 63, next, 1]]; // 1er passage : extrêmes de la bougie en cours
      for (const [now, price, m] of passes) {
        const m1 = [m ? { t: c.t + 240, h: price, l: price } : { t: c.t + 60, h: c.h, l: c.l }];
        await step({ now, data: { m5: [...past, ...today.slice(0, j + m)], m1, price, asOf: now }, quote: async () => price });
        played ||= !!mem?.d && !mem.d.off;
      }
    }
    await step({ now: today[0].t + 8 * 3600, data: null });
    if (mem) onDay(k, day, { ...mem, n }, played);
  }
  return { ...mem, n };
}
console.log = ((log) => (...a) => { if (!String(a[0]).startsWith('[ftmo vote]')) log(...a); })(console.log);
const r2 = (l) => l.map((v) => Math.round(v * 100) / 100).join(' ');
(async () => {
  if (mode === 'jour') {
    const k = DAYS.indexOf(DAYS.find((d) => d >= args[0])), at = (t) => `${Math.floor(nyParts(t).min / 60)}h${String(nyParts(t).min % 60).padStart(2, '0')}`;
    const st = await replay(DAYS.slice(k, k + +args[1]).filter((d) => !holiday(num(d))), { onEvent: (d, t, e) => console.log(`${d} ${at(t)}  ${e.text.replace(/<[^>]+>/g, '').split('\n').slice(0, -1).join(' | ')}`) });
    return console.log(r2(figures(st, false)));
  }
  for (const y of args.length ? args : Object.keys(REF)) {
    const exact = mode === 'exact', { res } = REF[y], list = exact ? REF[y].jours : DAYS.filter((d) => d.startsWith(y) && !holiday(num(d)) && by.get(d).length >= (halfDay(num(d)) ? 40 : 70));
    let ko = 0, first = null;
    const st = await replay(list, { k0: exact ? REF[y].k : null, onDay: (k, day, s, played) => {
      if (!exact) return;
      const a = figures(s, played), gap = Math.max(...a.map((v, i) => Math.abs(v - res[k][i])));
      if (gap > 0.01) { ko++; first ||= `${day} : direct ${r2(a)} | simulation ${r2(res[k].slice(0, 5))}`; }
    } });
    console.log(y, r2(figures(st, false)), '|', list.length, 'séances', exact ? (ko ? `${ko} écarts, le premier le ${first}` : 'identiques une par une') : `| simulation ${r2(res.at(-1).slice(0, 5))}`);
  }
})();
