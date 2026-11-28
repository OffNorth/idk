#!/usr/bin/env node
/** Objectif « 1 % par mois, zéro rupture » : grille risque × plafond × cible de verrouillage mensuel. Compte FTMO simulé, 11 cryptos × 3 variantes. */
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
  const events = buildEvents(all), prof = PROFILES.FTMO, T0 = T(2020), T1 = T(2026, 11);
  const sub = (m, a, b) => [...m.entries()].filter(([k]) => k >= a && k <= b).map(([, v]) => v);
  const sh = (a, th) => a.filter((x) => x >= th).length / a.length;
  const p = (x) => `${String(Math.round(x * 100)).padStart(3)} %`;
  const rows = [];
  for (const risk of [0.05, 0.1, 0.15, 0.2, 0.25, 0.3]) for (const capMul of [3, 5, 8]) for (const target of [1, 1.5, 2]) for (const lock of [true, false]) {
    const cfg = { risk, cap: risk * capMul, dayStop: 1.5, monthTarget: target, lock };
    const r = simulate(events, cfg, prof, T0, T1, 'continuous');
    const m = [...r.monthly.values()], s = [...m].sort((a, b) => a - b);
    const tr = sub(r.monthly, '2020-01', '2023-12'), te = sub(r.monthly, '2024-01', '2026-10');
    rows.push({ cfg, br: r.breaches, mean: m.reduce((a, b) => a + b, 0) / m.length, g1: sh(m, 1), g1tr: sh(tr, 1), g1te: sh(te, 1), g2: sh(m, 2), pos: sh(m, 0.0001), worst: s[0], wd: r.worstDay, dd: r.maxDD });
  }
  const good = rows.filter((x) => x.br === 0);
  console.log(`${good.length}/${rows.length} réglages sans rupture. Triés par part de mois ≥ +1 % (min train/test) :`);
  console.log('risque | plafond | cible mois | règle | moy./mois | ≥+1 % tout | train | test | ≥+2 % | >0 | pire mois | pire jour | creux');
  for (const r of good.sort((a, b) => Math.min(b.g1tr, b.g1te) - Math.min(a.g1tr, a.g1te)).slice(0, 25)) console.log(`${String(r.cfg.risk).padStart(5)} % | ${r.cfg.cap.toFixed(2).padStart(5)} % | +${r.cfg.monthTarget} % | ${r.cfg.lock ? 'lock' : 'stop'} | ${r.mean.toFixed(2).padStart(6)} % | ${p(r.g1)} | ${p(r.g1tr)} | ${p(r.g1te)} | ${p(r.g2)} | ${p(r.pos)} | ${r.worst.toFixed(1).padStart(6)} % | ${r.wd.toFixed(1).padStart(5)} % | ${r.dd.toFixed(1).padStart(4)} %`);
})().catch((e) => { console.error(e); process.exit(1); });
