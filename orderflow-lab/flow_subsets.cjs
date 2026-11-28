#!/usr/bin/env node
/** Combien de cryptos faut-il ? Même règles (verrou mensuel), 2 / 5 / 8 / 11 marchés. */
const { load15, agg, features, run, T } = require('./lib.cjs');
const { PROFILES, buildEvents, simulate } = require('./propsim.cjs');
const SYMS = [['BTCUSDT', [2020, 1]], ['ETHUSDT', [2020, 1]], ['SOLUSDT', [2020, 8]], ['XRPUSDT', [2020, 1]], ['ADAUSDT', [2020, 1]], ['DOGEUSDT', [2020, 1]], ['LTCUSDT', [2020, 1]], ['LINKUSDT', [2020, 1]], ['DOTUSDT', [2020, 8]], ['BCHUSDT', [2020, 1]], ['AVAXUSDT', [2020, 9]]];
const V = [[240, { N: 20, a: 0.5, b: 0.5, exit: 'trail' }], [240, { N: 40, a: 0.5, b: 0.5, exit: 'trail' }], [60, { N: 40, a: 1, b: 1, exit: 'trail' }]];
(async () => {
  const all = [];
  for (const [sym, from] of SYMS) {
    const b15 = await load15(sym, from, [2026, 10], { keepCsv: false });
    const bars = { 240: agg(b15, 240), 60: agg(b15, 60) }, ft = { 240: features(bars[240]), 60: features(bars[60]) };
    for (const [tf, g] of V) all.push(...run(bars[tf], ft[tf], g, 0.08).map((x) => ({ ...x, sym })));
  }
  const prof = PROFILES.FTMO, T0 = T(2020), T1 = T(2026, 11);
  const sets = { '2 (BTC, ETH)': 2, '5': 5, '8': 8, '11': 11 };
  const sub = (m, a, b) => [...m.entries()].filter(([k]) => k >= a && k <= b).map(([, v]) => v);
  const sh = (a, th) => Math.round(a.filter((x) => x >= th).length / a.length * 100);
  for (const [target, label] of [[1, 'verrou +1 %'], [2, 'verrou +2 %']]) {
    console.log(`\n=== ${label} · dayStop 1.5 % ===`);
    for (const [risk, capMul] of [[0.1, 5], [0.15, 3], [0.2, 3]]) for (const [name, k] of Object.entries(sets)) {
      const syms = new Set(SYMS.slice(0, k).map((s) => s[0]));
      const ev = buildEvents(all.filter((x) => syms.has(x.sym)));
      const r = simulate(ev, { risk, cap: risk * capMul, dayStop: 1.5, monthTarget: target, lock: true }, prof, T0, T1, 'continuous');
      const m = [...r.monthly.values()], s = [...m].sort((a, b) => a - b);
      console.log(`risque ${risk} % plafond ${(risk * capMul).toFixed(2)} % · ${name.padEnd(13)} cryptos : moy. ${(m.reduce((a, b) => a + b, 0) / m.length).toFixed(2)} %/mois · ≥+1 % ${sh(m, 1)} % (train ${sh(sub(r.monthly, '2020-01', '2023-12'), 1)} / test ${sh(sub(r.monthly, '2024-01', '2026-10'), 1)}) · ≥+2 % ${sh(m, 2)} % · pire mois ${s[0].toFixed(1)} % · creux ${r.maxDD.toFixed(1)} % · ruptures ${r.breaches}`);
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
