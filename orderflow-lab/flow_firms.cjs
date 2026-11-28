#!/usr/bin/env node
/** Même stratégie (verrou mensuel +1 %), sous les règles que les sites rapportent pour d'autres prop firms (non vérifiées auprès des firmes) :
 *  A 3 % jour / 10 % max suiveuse (type FTMO) · B 3 % jour / 6 % max suiveuse (1-step strict) · C 5 % jour / 10 % max (2-step).
 *  Variante « sans week-end » : tout est clôturé le vendredi 21 h UTC, aucune entrée du vendredi 21 h au dimanche (certaines firmes interdisent de garder le week-end). */
const fs = require('fs');
const path = require('path');
const { load15, agg, features, run, T } = require('./lib.cjs');
const { buildEvents, simulate } = require('./propsim.cjs');
const SYMS = [['BTCUSDT', [2020, 1]], ['ETHUSDT', [2020, 1]], ['SOLUSDT', [2020, 8]], ['XRPUSDT', [2020, 1]], ['ADAUSDT', [2020, 1]], ['DOGEUSDT', [2020, 1]], ['LTCUSDT', [2020, 1]], ['LINKUSDT', [2020, 1]], ['DOTUSDT', [2020, 8]], ['BCHUSDT', [2020, 1]], ['AVAXUSDT', [2020, 9]]];
const V = [[240, { N: 20, a: 0.5, b: 0.5, exit: 'trail' }], [240, { N: 40, a: 0.5, b: 0.5, exit: 'trail' }], [60, { N: 40, a: 1, b: 1, exit: 'trail' }]];
const inWeekend = (t) => { const d = new Date(t * 1000), w = d.getUTCDay(), h = d.getUTCHours(); return (w === 5 && h >= 21) || w === 6 || w === 0; };
function noWeekend(trades) {
  const out = [];
  for (const x of trades) {
    if (inWeekend(x.et)) continue;
    const k = x.path.findIndex(([t]) => inWeekend(t));
    if (k === -1) { out.push(x); continue; }
    if (k === 0) continue;
    out.push({ ...x, path: x.path.slice(0, k) }); // clôturé à la dernière bougie avant le week-end (dernier point = sortie)
  }
  return out;
}
(async () => {
  const all = [];
  for (const [sym, from] of SYMS) {
    const b15 = await load15(sym, from, [2026, 10], { keepCsv: false });
    const bars = { 240: agg(b15, 240), 60: agg(b15, 60) }, ft = { 240: features(bars[240]), 60: features(bars[60]) };
    for (const [tf, g] of V) all.push(...run(bars[tf], ft[tf], g, 0.08).map((x) => ({ ...x, sym })));
  }
  const PROF = { 'A 3 % / 10 %': { daily: 3, maxDD: 10, target: 10, lock: Infinity }, 'B 3 % / 6 %': { daily: 3, maxDD: 6, target: 10, lock: Infinity }, 'C 5 % / 10 %': { daily: 5, maxDD: 10, target: 8, lock: Infinity } };
  const T0 = T(2020), T1 = T(2026, 11);
  const sub = (m, a, b) => [...m.entries()].filter(([k]) => k >= a && k <= b).map(([, v]) => v);
  const sh = (a, th) => Math.round(a.filter((x) => x >= th).length / a.length * 100);
  for (const wk of [false, true]) {
    const tr = wk ? noWeekend(all) : all;
    for (const [nS, label] of [[11, '11 cryptos'], [2, 'BTC+ETH']]) {
      const syms = new Set(SYMS.slice(0, nS).map((s) => s[0]));
      const ev = buildEvents(tr.filter((x) => syms.has(x.sym)));
      console.log(`\n=== ${label} · ${wk ? 'SANS week-end' : 'week-end gardé'} · verrou mensuel +1 % ===`);
      for (const [pn, prof] of Object.entries(PROF)) for (const risk of [0.05, 0.075, 0.1, 0.15]) {
        const cfg = { risk, cap: risk * 4, dayStop: prof.daily * 0.5, monthTarget: 1, lock: true };
        const r = simulate(ev, cfg, prof, T0, T1, 'continuous');
        const m = [...r.monthly.values()], s = [...m].sort((a, b) => a - b);
        console.log(`${pn.padEnd(13)} risque ${String(risk).padEnd(5)} % plafond ${(risk * 4).toFixed(2)} % : moy. ${(m.reduce((a, b) => a + b, 0) / m.length).toFixed(2).padStart(5)} %/mois · ≥+1 % ${String(sh(m, 1)).padStart(2)} % (train ${sh(sub(r.monthly, '2020-01', '2023-12'), 1)} / test ${sh(sub(r.monthly, '2024-01', '2026-10'), 1)}) · pire mois ${s[0].toFixed(1).padStart(5)} % · pire jour ${r.worstDay.toFixed(1)} % · creux ${r.maxDD.toFixed(1)} % · ruptures ${r.breaches}`);
      }
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
