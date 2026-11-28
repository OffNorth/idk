#!/usr/bin/env node
/**
 * Flow breakout 4 h, paramètres FIGÉS (pas d'optimisation ici) : N=20, volume z>0,5, delta z>0,5, sortie stop suiveur.
 * 1) Le delta ESTIMÉ (bulk volume, comme on pourrait le faire sur le Nasdaq CFD sans vrai delta) marche-t-il aussi bien que le vrai ?
 * 2) Volume seul (sans delta) ? 3) Rendement mensuel du portefeuille de marchés, pire creux, mois positifs.
 */
const { load15, agg, stats, f, T, features, run } = require('./lib.cjs');

const RISK = 1.0; // % du capital risqué par trade
const MARKETS = [
  { sym: 'BTCUSDT', from: [2020, 1], cost: 0.08 }, { sym: 'ETHUSDT', from: [2020, 1], cost: 0.08 },
  { sym: 'XAUUSDT', from: [2025, 12], cost: 0.05 }, { sym: 'XAGUSDT', from: [2026, 1], cost: 0.08 }, { sym: 'QQQUSDT', from: [2026, 3], cost: 0.08 },
];
const PHI = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
function bvc(bars, n = 100) { // delta estimé à partir du prix et du volume seulement
  const out = new Array(bars.length).fill(0); let s = 0, s2 = 0; const q = [];
  for (let i = 1; i < bars.length; i++) {
    const dp = bars[i].c - bars[i - 1].c; q.push(dp); s += dp; s2 += dp * dp;
    if (q.length > n) { const x = q.shift(); s -= x; s2 -= x * x; }
    const sd = Math.sqrt(Math.max(1e-18, s2 / q.length - (s / q.length) ** 2));
    out[i] = bars[i].v * (2 * PHI(dp / sd) - 1);
  }
  return out;
}
const withBvc = (bars) => { const d = bvc(bars); return bars.map((b, i) => ({ ...b, d: d[i] })); };

const VARIANTS = [
  { key: 'témoin (cassure seule)', g: { N: 20, a: -Infinity, b: -Infinity, exit: 'trail' }, delta: 'real' },
  { key: 'volume seul', g: { N: 20, a: 0.5, b: -Infinity, exit: 'trail' }, delta: 'real' },
  { key: 'volume + delta ESTIMÉ', g: { N: 20, a: 0.5, b: 0.5, exit: 'trail' }, delta: 'bvc' },
  { key: 'volume + VRAI delta', g: { N: 20, a: 0.5, b: 0.5, exit: 'trail' }, delta: 'real' },
];

(async () => {
  const res = {}; // variante -> marché -> trades
  for (const m of MARKETS) {
    process.stdout.write(`Chargement ${m.sym}…\n`);
    const bars = agg(await load15(m.sym, m.from, [2026, 10]), 240);
    const barsB = withBvc(bars);
    for (const v of VARIANTS) {
      const b = v.delta === 'bvc' ? barsB : bars;
      ((res[v.key] ??= {})[m.sym] = run(b, features(b), v.g, m.cost));
    }
  }
  const line = (tr) => { const s = stats(tr); return s.n ? `${f(s.avg, 3).padStart(6)} R  PF ${f(s.pf).padStart(4)}  gagn. ${String(Math.round(s.win * 100)).padStart(2)} %  (${String(s.n).padStart(3)} trades)` : '—'; };
  for (const v of VARIANTS) {
    console.log(`\n### ${v.key}`);
    for (const m of MARKETS) console.log(`  ${m.sym.padEnd(8)} ${line(res[v.key][m.sym])}`);
    for (const [lab, a, b] of [['2020–21', T(2020), T(2022)], ['2022–23', T(2022), T(2024)], ['2024–26', T(2024), T(2027)]]) {
      const tr = [...res[v.key].BTCUSDT, ...res[v.key].ETHUSDT].filter((x) => x.t >= a && x.t < b);
      console.log(`  BTC+ETH ${lab}  ${line(tr)}`);
    }
  }
  // Portefeuille (variante vrai delta) : tous les marchés, risque RISK % par trade, sans composition
  const key = 'volume + VRAI delta';
  const all = []; for (const m of MARKETS) for (const x of res[key][m.sym]) all.push({ ...x, sym: m.sym });
  all.sort((a, b) => a.t - b.t);
  const byMonth = new Map();
  for (const x of all) { const k = new Date(x.t * 1000).toISOString().slice(0, 7); byMonth.set(k, (byMonth.get(k) || 0) + x.r * RISK); }
  const first = new Date(all[0].t * 1000), last = new Date(Date.UTC(2026, 9, 31));
  const months = []; for (let y = first.getUTCFullYear(), mo = first.getUTCMonth() + 1; y < 2026 || (y === 2026 && mo <= 10); mo === 12 ? (y++, mo = 1) : mo++) months.push(`${y}-${String(mo).padStart(2, '0')}`);
  const rets = months.map((k) => byMonth.get(k) || 0);
  let eq = 0, peak = 0, dd = 0; for (const x of all) { eq += x.r * RISK; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); }
  const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
  console.log(`\n### PORTEFEUILLE ${key} · risque ${RISK} % par trade (sans composition)`);
  console.log(`  ${all.length} trades, ${months.length} mois · moyenne ${f(mean)} %/mois · mois positifs ${Math.round((rets.filter((x) => x > 0).length / rets.length) * 100)} % · pire mois ${f(Math.min(...rets))} % · meilleur ${f(Math.max(...rets))} % · pire creux ${f(dd)} %`);
  for (const [lab, a, b] of [['2020–21', '2020-01', '2021-12'], ['2022–23', '2022-01', '2023-12'], ['2024–26', '2024-01', '2026-10']]) {
    const r = months.map((k, i) => [k, rets[i]]).filter(([k]) => k >= a && k <= b).map(([, x]) => x);
    console.log(`  ${lab} : ${f(r.reduce((s, x) => s + x, 0) / r.length)} %/mois · mois positifs ${Math.round((r.filter((x) => x > 0).length / r.length) * 100)} %`);
  }
  const g26 = all.filter((x) => x.t >= T(2025, 12) && x.sym !== 'BTCUSDT' && x.sym !== 'ETHUSDT');
  const gm = new Map(); for (const x of g26) { const k = new Date(x.t * 1000).toISOString().slice(0, 7); gm.set(k, (gm.get(k) || 0) + x.r * RISK); }
  console.log(`  or+argent+QQQ seuls (déc. 25 → oct. 26) : ${g26.length} trades, ${f([...gm.values()].reduce((s, x) => s + x, 0) / 11)} %/mois`);
})().catch((e) => { console.error(e); process.exit(1); });
