// Exporte les stratégies de chaque compte (configuration en cours) pour scripts/accounts-pdf.py.
// Usage : STRATEGY_LANG=fr node scripts/accounts-export.js /tmp/strat-acct.json
const cfg = require('../src/config');
const { ftmoAccounts } = require('../src/ftmoAccount');
const { STRATEGIES, tfOf } = require('../src/strategies');
const { VERDICT } = require('../src/catalog');

const g = new Map();
for (const a of ftmoAccounts(cfg)) {
  const k = [...a.strategies].sort().join(',');
  if (!g.has(k)) g.set(k, { accts: [], ids: a.strategies });
  g.get(k).accts.push({ id: a.id, label: a.label, firm: a.firm });
}
const groups = [...g.values()], rows = new Map();
groups.forEach((G, gi) => {
  for (const k of G.ids) {
    const [m, sid] = k.split(':');
    // variante « objectif K R » (ACCOUNT_TP) : même stratégie, gain pris à K × le risque
    const mm = sid.match(/^(.*)_k(\d+)$/), isVar = mm && !STRATEGIES.find((s) => s.id === sid);
    const base = isVar ? mm[1] : sid, tp = isVar ? Number(mm[2].length > 1 ? `${mm[2][0]}.${mm[2].slice(1)}` : mm[2]) : null;
    const key = `${m}:${base}`;
    if (!rows.has(key)) {
      const s = STRATEGIES.find((x) => x.id === base) || {};
      rows.set(key, { m, id: base, name: s.name || base, desc: s.desc || '', tf: s.id ? tfOf(s) : '?', verdict: (VERDICT[base] || [])[0] || '', cells: {} });
    }
    rows.get(key).cells[gi] = tp ? `${String(tp).replace('.', ',')} R` : '✓';
  }
});
require('fs').writeFileSync(process.argv[2], JSON.stringify({ groups: groups.map((G) => ({ accts: G.accts, n: G.ids.length })), rows: [...rows.values()] }));
