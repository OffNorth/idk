/**
 * Comptes « vote » : les 12 mêmes stratégies du Nasdaq votent, chaque compte suit le total avec ses propres règles.
 * LucidDaily 50K (src/lucidVote.js, LUCID_VOTE) et FTMO 200K (src/ftmoVote.js, FTMO_VOTE). Moteur à part de src/ftmoAccount.js.
 */
const ALL = [require('./lucidVote'), require('./ftmoVote')];
const active = (cfg) => ALL.filter((v) => v.on(cfg));

/** Un passage de chaque compte, juste après les bougies du Nasdaq. L'erreur de l'un n'arrête pas l'autre. */
async function run(o) {
  for (const v of active(o.cfg)) await v.run(o).catch((err) => console.error(`[vote ${v.FILE}]`, err.message));
}
/** Lignes des résumés (/today, /accounts, /pnl, bilans). opt : { from, now }. */
const rows = (cfg, store, price, opt) => active(cfg).map((v) => v.row(store, price, opt)).filter(Boolean);
const views = (cfg, store, price, opt) => active(cfg).map((v) => v.view(store, price, opt)).filter(Boolean);
const report = (cfg, store, price) => ALL.map((v) => v.report(cfg, store, price)).join('\n\n');
/** Changement de source des bougies : position ouverte, et son décalage. */
const isOpen = (store) => ALL.some((v) => v.isOpen(store));
const shift = (store, by) => ALL.forEach((v) => v.shift(store, by));

module.exports = { ALL, active, run, rows, views, report, isOpen, shift };
