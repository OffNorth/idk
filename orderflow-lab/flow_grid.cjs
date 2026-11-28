#!/usr/bin/env node
/** Grille fine (mode « lock » : on clôture tout dès que le mois est à +2 %). On ne garde que les réglages SANS rupture de compte. */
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
  const sh = (a) => a.filter((x) => x >= 2).length / a.length;
  const rows = [];
  for (const risk of [0.1, 0.15, 0.2, 0.25, 0.3]) for (const capMul of [3, 5, 8]) for (const dayStop of [1, 1.5, 2]) {
    const cfg = { risk, cap: risk * capMul, dayStop, monthTarget: 2, lock: true };
    const r = simulate(events, cfg, prof, T0, T1, 'continuous');
    const m = [...r.monthly.values()], s = [...m].sort((a, b) => a - b);
    rows.push({ cfg, mean: m.reduce((a, b) => a + b, 0) / m.length, all: sh(m), trn: sh(sub(r.monthly, '2020-01', '2023-12')), tst: sh(sub(r.monthly, '2024-01', '2026-10')), pos: m.filter((x) => x > 0).length / m.length, worst: s[0], wd: r.worstDay, br: r.breaches });
  }
  const p = (x) => `${String(Math.round(x * 100)).padStart(3)} %`;
  console.log('Réglages à 0 rupture (mode lock +2 %), triés par part de mois ≥ +2 % :');
  console.log('risque | plafond | stop jour | moy./mois | ≥+2 % tout | train | test | >0 | pire mois | pire jour');
  for (const r of rows.filter((x) => x.br === 0).sort((a, b) => b.all - a.all)) console.log(`${String(r.cfg.risk).padStart(5)} % | ${r.cfg.cap.toFixed(2).padStart(5)} % | ${String(r.cfg.dayStop).padStart(6)} % | ${r.mean.toFixed(2).padStart(6)} % | ${p(r.all)} | ${p(r.trn)} | ${p(r.tst)} | ${p(r.pos)} | ${r.worst.toFixed(1).padStart(6)} % | ${r.wd.toFixed(1).padStart(5)} %`);
  console.log(`\n${rows.filter((x) => x.br === 0).length} réglages sur ${rows.length} sans rupture. Avec ruptures (pour comparaison), les 5 meilleurs :`);
  for (const r of rows.filter((x) => x.br > 0).sort((a, b) => b.all - a.all).slice(0, 5)) console.log(`${String(r.cfg.risk).padStart(5)} % | ${r.cfg.cap.toFixed(2).padStart(5)} % | ${String(r.cfg.dayStop).padStart(6)} % | ${r.mean.toFixed(2).padStart(6)} % | ${p(r.all)} | ruptures ${r.br} | pire mois ${r.worst.toFixed(1)} %`);
})().catch((e) => { console.error(e); process.exit(1); });
