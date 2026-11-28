#!/usr/bin/env node
/** Simulation par prop firm avec les règles lues sur les sites officiels (28/11/2026), stratégie à verrou mensuel +1 %. */
const { load15, agg, features, run, T } = require('./lib.cjs');
const { buildEvents, simulate } = require('./propsim.cjs');
const SYMS = [['BTCUSDT', [2020, 1]], ['ETHUSDT', [2020, 1]], ['XRPUSDT', [2020, 1]], ['ADAUSDT', [2020, 1]], ['DOGEUSDT', [2020, 1]], ['LTCUSDT', [2020, 1]], ['LINKUSDT', [2020, 1]], ['SOLUSDT', [2020, 8]], ['DOTUSDT', [2020, 8]], ['BCHUSDT', [2020, 1]], ['AVAXUSDT', [2020, 9]]];
const FN7 = new Set(['BTCUSDT', 'ETHUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LTCUSDT', 'LINKUSDT']); // cryptos FundedNext que j'ai en données
const V = [[240, { N: 20, a: 0.5, b: 0.5, exit: 'trail' }], [240, { N: 40, a: 0.5, b: 0.5, exit: 'trail' }], [60, { N: 40, a: 1, b: 1, exit: 'trail' }]];
const COSTS = [0.08, 0.15, 0.25];
const inWeekend = (t) => { const d = new Date(t * 1000), w = d.getUTCDay(), h = d.getUTCHours(); return (w === 5 && h >= 21) || w === 6 || w === 0; };
const noWeekend = (trades) => { const out = []; for (const x of trades) { if (inWeekend(x.et)) continue; const k = x.path.findIndex(([t]) => inWeekend(t)); if (k === -1) out.push(x); else if (k > 0) out.push({ ...x, path: x.path.slice(0, k) }); } return out; };

const RULES = [
  { name: 'FTMO 1-Step (3 % jour / 10 % max suiveuse) ', daily: 3, maxDD: 10, lock: Infinity, targets: [10], syms: null },
  { name: 'FTMO 1-Step financé SANS week-end            ', daily: 3, maxDD: 10, lock: Infinity, targets: [10], syms: null, wk: true },
  { name: 'FTMO 2-Step (5 % / 10 % statique)            ', daily: 5, maxDD: 10, lock: -10, targets: [10, 5], syms: null },
  { name: 'FundedNext 1-Step (3 % / 6 % statique), 7 cryptos', daily: 3, maxDD: 6, lock: -6, targets: [10], syms: FN7 },
  { name: 'FundedNext 2-Step (5 % / 10 % statique), 7 cryptos', daily: 5, maxDD: 10, lock: -10, targets: [8, 5], syms: FN7 },
  { name: 'BrightFunded 1-Step (3 % / 6 % suiveuse)     ', daily: 3, maxDD: 6, lock: 0, targets: [10], syms: null },
  { name: 'BrightFunded 2-Step (4 % / 8 % statique)     ', daily: 4, maxDD: 8, lock: -8, targets: [8, 5], syms: null },
];
(async () => {
  const byCost = {}; for (const c of COSTS) byCost[c] = [];
  for (const [sym, from] of SYMS) {
    const b15 = await load15(sym, from, [2026, 10], { keepCsv: false });
    const bars = { 240: agg(b15, 240), 60: agg(b15, 60) }, ft = { 240: features(bars[240]), 60: features(bars[60]) };
    for (const c of COSTS) for (const [tf, g] of V) byCost[c].push(...run(bars[tf], ft[tf], g, c).map((x) => ({ ...x, sym })));
  }
  const T0 = T(2020), T1 = T(2026, 11);
  const sub = (m, a, b) => [...m.entries()].filter(([k]) => k >= a && k <= b).map(([, v]) => v);
  const sh = (a, th) => Math.round(a.filter((x) => x >= th).length / a.length * 100);
  const starts = []; for (let y = 2020, m = 0; y < 2023 || m <= 9; m === 11 ? (y++, m = 0) : m++) starts.push(Date.UTC(y, m, 1) / 1000);
  const addM = (t, n) => { const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) / 1000; };
  const evFor = (rule, c) => { let tr = byCost[c].filter((x) => !rule.syms || rule.syms.has(x.sym)); if (rule.wk) tr = noWeekend(tr); return buildEvents(tr); };

  for (const rule of RULES) {
    const prof = { daily: rule.daily, maxDD: rule.maxDD, target: rule.targets[0], lock: rule.lock };
    const ev = evFor(rule, 0.08);
    console.log(`\n##### ${rule.name.trim()} #####`);
    let best = null;
    for (const risk of [0.05, 0.075, 0.1, 0.125, 0.15]) {
      const cfg = { risk, cap: risk * 4, dayStop: rule.daily * 0.5, monthTarget: 1, lock: true };
      const r = simulate(ev, cfg, prof, T0, T1, 'continuous');
      const m = [...r.monthly.values()], s = [...m].sort((a, b) => a - b);
      const row = { cfg, mean: m.reduce((a, b) => a + b, 0) / m.length, g: sh(m, 1), tr: sh(sub(r.monthly, '2020-01', '2023-12'), 1), te: sh(sub(r.monthly, '2024-01', '2026-10'), 1), worst: s[0], dd: r.maxDD, br: r.breaches };
      console.log(`  risque ${String(risk).padEnd(5)} % : moy. ${row.mean.toFixed(2).padStart(5)} %/mois · ≥+1 % ${String(row.g).padStart(2)} % (train ${row.tr} / test ${row.te}) · pire mois ${row.worst.toFixed(1).padStart(5)} % · creux ${row.dd.toFixed(1)} % (limite ${rule.maxDD} %) · ruptures ${row.br}`);
      if (row.br === 0 && row.dd <= 0.85 * rule.maxDD && (!best || row.g > best.g)) best = row;
    }
    if (!best) { console.log('  → aucun réglage sans rupture avec une marge de sécurité de 15 % sur la perte max'); continue; }
    // coûts plus élevés, même réglage
    const cs = COSTS.map((c) => { const r = simulate(evFor(rule, c), best.cfg, prof, T0, T1, 'continuous'); const m = [...r.monthly.values()]; return `${c} % → ${sh(m, 1)} % des mois ≥+1 %, moy. ${(m.reduce((a, b) => a + b, 0) / m.length).toFixed(2)} %, ruptures ${r.breaches}`; });
    console.log(`  réglage retenu : risque ${best.cfg.risk} %, plafond ${best.cfg.cap.toFixed(2)} % · sensibilité aux frais aller-retour : ${cs.join(' | ')}`);
    // challenge : combien de temps pour passer ?
    let pass = 0, fail = 0; const days = [];
    for (const s0 of starts) {
      let t = s0, ok = true, tot = 0;
      for (const tg of rule.targets) { const o = simulate(ev, best.cfg, { ...prof, target: tg }, t, addM(s0, 36), 'challenge'); if (o.pass) { tot = o.t - s0; t = o.t; } else { ok = false; if (o.fail) fail++; break; } }
      if (ok) { pass++; days.push(tot / 86400); }
    }
    days.sort((a, b) => a - b);
    console.log(`  challenge (${rule.targets.map((x) => '+' + x + ' %').join(' puis ')}), 36 mois max, ${starts.length} départs : réussis ${Math.round(pass / starts.length * 100)} % · cassés ${Math.round(fail / starts.length * 100)} % · médiane ${days.length ? Math.round(days[Math.floor(days.length / 2)] / 30) + ' mois' : '—'}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
