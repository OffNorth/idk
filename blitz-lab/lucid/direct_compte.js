// Compte vote : le vrai src/lucidVote.js (run), passage par passage, rejoué sur l'historique contre le moteur de petites.py.
// python3 petites.py exporter, puis : node direct_compte.js exact [années]  : mêmes conventions que la simulation, résultat attendu identique
//                                     node direct_compte.js reel [années]   : comme en direct (fériés sautés, jours courts, plus haut du jour connu au fil de la séance)
//                                     node direct_compte.js jour AAAA-MM-JJ N : N séances avec les messages Telegram
const fs = require('fs'), path = require('path'), [, , mode = 'exact', ...args] = process.argv;
if (mode === 'exact') require('../../src/nas2').nyseHolidays = () => new Set(); // le labo compte les fériés américains comme des séances
const { load, V, EXP } = require('./direct_vote'), { holiday, halfDay } = require('../../src/blitz');
const news = require('../../src/newsCal'), { nyParts } = require('../../src/nytime');
// 1 MNQ = 557 $ par 1 % (Nasdaq à 27 850) sur toute la période, comme la simulation
V.UNIT.pnl = (n, a, b) => n * (b / a - 1) * 100 * 557; V.UNIT.fee = (n) => Math.abs(n) * 0.003 * 557;
const REF = JSON.parse(fs.readFileSync(path.join(EXP, 'annees.json'))), jours = JSON.parse(fs.readFileSync(path.join(EXP, 'jours.json')));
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
  while (--i >= 0 && k < 22) { const l = by.get(DAYS[i]); out.unshift(l); k += l.length >= 40 && !holiday(num(DAYS[i])); }
  return out.flat();
}
async function replay(list, { left, onEvent = () => {} } = {}) {
  let mem = null;
  const store = { loadJson: (f, d) => (f === V.FILE && mem ? structuredClone(mem) : d), saveJson: (f, v) => { mem = v; }, getMeta: () => null, setMeta: () => {} };
  for (const [k, day] of list.entries()) {
    const today = by.get(day), past = before(day), events = eventsOf(day);
    news.eventsNear = () => ({ source: 'labo', events });
    for (let j = 0; j < today.length; j++) {
      const c = today[j], T = c.t + 300, passes = [[T - 1, c.c, 0], [T + 3, c.c, 1], [T + 63, c.next ?? c.c, 1]]; // 1er passage : extrêmes de la bougie en cours
      for (const [now, price, n] of passes) {
        const m1 = [n ? { t: c.t + 240, h: price, l: price } : { t: c.t + 60, h: c.h, l: c.l }];
        const out = await V.run({ cfg: { lucidVote: true }, store, publish: false, now, data: { m5: [...past, ...today.slice(0, j + n)], m1, price, asOf: now }, quote: async () => price, ...(left && { left: () => list.length - k }) });
        if (mode === 'exact' && j === 0 && n === 0 && mem.phase === 'funded' && !mem.d.off) mem.peak = Math.max(mem.peak, mem.balance + REF.haut[mem.d.size.toFixed(1)][day]); // la simulation connaît le plus haut du jour dès l'ouverture
        for (const e of out) onEvent(day, now, e, mem);
      }
    }
    await V.run({ cfg: { lucidVote: true }, store, publish: false, now: today[0].t + 8 * 3600, data: null, ...(left && { left: () => list.length - k }) });
  }
  return mem;
}
const res = (st) => [st.money.paid - st.money.fees, st.money.fees / V.R.price, st.history.filter((h) => h.outcome === 'passed').length, st.history.filter((h) => h.outcome === 'lost').length];
console.log = ((log) => (...a) => { if (!String(a[0]).startsWith('[lucid vote]')) log(...a); })(console.log);
(async () => {
  if (mode === 'jour') {
    const k = DAYS.indexOf(DAYS.find((d) => d >= args[0]));
    const st = await replay(DAYS.slice(k, k + +args[1]).filter((d) => !holiday(num(d))), { onEvent: (d, t, e, s) => console.log(`${d} ${Math.floor(nyParts(t).min / 60)}h${String(nyParts(t).min % 60).padStart(2, '0')}  ${V.message(e, s).replace(/<[^>]+>/g, '').split('\n').slice(0, -1).join(' | ')}`) });
    console.log(res(st).map(Math.round));
    return;
  }
  for (const y of args.length ? args : Object.keys(REF.annees)) {
    let pays = 0;
    const list = mode === 'exact' ? REF.annees[y].jours : DAYS.filter((d) => d.startsWith(y) && !holiday(num(d)) && by.get(d).length >= (halfDay(num(d)) ? 40 : 70));
    const st = await replay(list, { left: mode === 'exact', onEvent: (d, t, e) => { pays += e.type === 'payout'; } }), a = [...res(st), pays], b = REF.annees[y].res;
    const gap = Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    console.log(y, 'direct', a.map((v) => Math.round(v * 100) / 100).join(' '), '| simulation', b.slice(0, 5).map((v) => Math.round(v * 100) / 100).join(' '), '|', list.length, 'séances', mode === 'exact' ? (gap < 0.01 ? 'identique' : `ÉCART ${gap.toFixed(2)}`) : '');
  }
})();
