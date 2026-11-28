#!/usr/bin/env node
/**
 * Plusieurs cryptos (BTC, ETH + celles que les prop firms proposent en CFD), mêmes règles figées, sans réglage.
 * 1) Le filtre volume + delta ajoute-t-il encore quelque chose sur ces nouveaux marchés (validation hors échantillon) ?
 * 2) Compte FTMO simulé (perte jour 3 %, perte max suiveuse 10 %) : part de mois à +2 % ou plus selon le risque, le plafond et la règle mensuelle.
 *    Réglage observé sur 2020–2023, vérifié sur 2024–2026.
 */
const fs = require('fs');
const path = require('path');
const { load15, agg, features, run, stats, f, T } = require('./lib.cjs');
const { PROFILES, buildEvents, simulate } = require('./propsim.cjs');

const SYMS = [['BTCUSDT', [2020, 1]], ['ETHUSDT', [2020, 1]], ['SOLUSDT', [2020, 8]], ['XRPUSDT', [2020, 1]], ['ADAUSDT', [2020, 1]], ['DOGEUSDT', [2020, 1]], ['LTCUSDT', [2020, 1]], ['LINKUSDT', [2020, 1]], ['DOTUSDT', [2020, 8]], ['BCHUSDT', [2020, 1]], ['AVAXUSDT', [2020, 9]]];
const V = {
  T4: { tf: 240, g: { N: 20, a: 0.5, b: 0.5, exit: 'trail' } },
  T4b: { tf: 240, g: { N: 40, a: 0.5, b: 0.5, exit: 'trail' } },
  T1: { tf: 60, g: { N: 40, a: 1, b: 1, exit: 'trail' } },
};
const CTRL = { T4: { N: 20, a: -Infinity, b: -Infinity, exit: 'trail' }, T4b: { N: 40, a: -Infinity, b: -Infinity, exit: 'trail' }, T1: { N: 40, a: -Infinity, b: -Infinity, exit: 'trail' } };
const COST = 0.08;

(async () => {
  const all = []; const perSym = {};
  for (const [sym, from] of SYMS) {
    const b15 = await load15(sym, from, [2026, 10], { keepCsv: false });
    const bars = { 240: agg(b15, 240), 60: agg(b15, 60) }, ft = { 240: features(bars[240]), 60: features(bars[60]) };
    perSym[sym] = {};
    for (const [name, v] of Object.entries(V)) {
      const tr = run(bars[v.tf], ft[v.tf], v.g, COST), ct = run(bars[v.tf], ft[v.tf], CTRL[name], COST);
      all.push(...tr.map((x) => ({ ...x, sym })));
      perSym[sym][name] = { tr, ct };
    }
  }
  const line = (tr) => { const s = stats(tr); return s.n ? `${f(s.avg, 2).padStart(5)} R PF ${f(s.pf).padStart(4)} (${String(s.n).padStart(3)})` : '—'.padStart(18); };
  console.log('R net par trade après frais 0,08 % — avec filtre volume+delta | témoin cassure seule  (train 2020–23 / test 2024–26)');
  for (const [sym] of SYMS) {
    const parts = Object.keys(V).map((n) => {
      const { tr, ct } = perSym[sym][n];
      const sp = (a) => [a.filter((x) => x.t < T(2024)), a.filter((x) => x.t >= T(2024))];
      const [t1, t2] = sp(tr), [c1, c2] = sp(ct);
      return `${n}: ${line(t1)} / ${line(t2)} | ${line(c1)} / ${line(c2)}`;
    });
    console.log(sym.padEnd(9), parts.join('   '));
  }
  const tot = (sel) => { const a = [], c = []; for (const [sym] of SYMS) if (sel(sym)) for (const n of Object.keys(V)) { a.push(...perSym[sym][n].tr); c.push(...perSym[sym][n].ct); } return [a, c]; };
  for (const [lab, sel] of [['TOUTES hors BTC/ETH (marchés jamais utilisés pour régler)', (s) => s !== 'BTCUSDT' && s !== 'ETHUSDT']]) {
    const [a, c] = tot(sel);
    console.log(`\n${lab}\n  avec filtre : ${line(a)}   | témoin : ${line(c)}`);
    console.log(`  2020–23 filtre ${line(a.filter((x) => x.t < T(2024)))} témoin ${line(c.filter((x) => x.t < T(2024)))}   2024–26 filtre ${line(a.filter((x) => x.t >= T(2024)))} témoin ${line(c.filter((x) => x.t >= T(2024)))}`);
  }

  // ---- Compte FTMO simulé ----
  const events = buildEvents(all);
  const T0 = T(2020), T1 = T(2026, 11);
  const prof = PROFILES.FTMO;
  const sub = (m, a, b) => [...m.entries()].filter(([k]) => k >= a && k <= b).map(([, v]) => v);
  const sh = (arr) => `${String(Math.round(arr.filter((x) => x >= 2).length / arr.length * 100)).padStart(3)} %`;
  console.log(`\n===== FTMO simulé · ${SYMS.length} cryptos × 3 variantes · perte jour 3 %, perte max suiveuse 10 % · arrêt du jour −2 % =====`);
  console.log('config'.padEnd(58) + ' | moy./mois | ≥+2 % tout | train 20–23 | test 24–26 | >0 | pire mois | pire jour | creux | ruptures');
  const starts = []; for (let y = 2020, m = 0; y < 2025 || m <= 9; m === 11 ? (y++, m = 0) : m++) starts.push(Date.UTC(y, m, 1) / 1000);
  const results = [];
  for (const risk of [0.15, 0.25, 0.4]) for (const capMul of [3, 5, 8]) for (const mode of ['—', 'stop', 'lock']) {
    const cfg = { risk, cap: risk * capMul, dayStop: 2, monthTarget: mode === '—' ? Infinity : 2, lock: mode === 'lock' };
    const r = simulate(events, cfg, prof, T0, T1, 'continuous');
    const m = [...r.monthly.values()], s = [...m].sort((a, b) => a - b);
    const tr = sub(r.monthly, '2020-01', '2023-12'), te = sub(r.monthly, '2024-01', '2026-10');
    const row = { cfg, mean: m.reduce((a, b) => a + b, 0) / m.length, all: m.filter((x) => x >= 2).length / m.length, trn: tr.filter((x) => x >= 2).length / tr.length, tst: te.filter((x) => x >= 2).length / te.length, pos: m.filter((x) => x > 0).length / m.length, worst: s[0], wd: r.worstDay, dd: r.maxDD, br: r.breaches };
    results.push(row);
    console.log(`${`risque ${risk} %, plafond ${cfg.cap.toFixed(2)} %, règle mois ${mode}`.padEnd(58)} | ${row.mean.toFixed(2).padStart(6)} % | ${sh(m).padStart(8)}  | ${sh(tr).padStart(8)}  | ${sh(te).padStart(8)}  | ${String(Math.round(row.pos * 100)).padStart(2)} | ${row.worst.toFixed(1).padStart(6)} % | ${row.wd.toFixed(1).padStart(6)} % | ${row.dd.toFixed(1).padStart(4)} | ${row.br}`);
  }
  // challenge sur les 3 meilleures configs (part de mois ≥ +2 % en test, sans rupture)
  const ok = results.filter((r) => r.br === 0).sort((a, b) => Math.min(b.trn, b.tst) - Math.min(a.trn, a.tst)).slice(0, 3);
  console.log('\nChallenge FTMO (+10 %) démarré chaque mois, 12 mois, pour les 3 meilleures configs sans rupture :');
  for (const r of ok) {
    let pass = 0, fail = 0; const days = [];
    for (const s0 of starts) { const d = new Date(s0 * 1000); const t1 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 12, 1) / 1000; const o = simulate(events, r.cfg, prof, s0, t1, 'challenge'); if (o.pass) { pass++; days.push((o.t - s0) / 86400); } else if (o.fail) fail++; }
    days.sort((a, b) => a - b);
    console.log(`  risque ${r.cfg.risk} %, plafond ${r.cfg.cap.toFixed(2)} %, règle ${r.cfg.lock ? 'lock' : r.cfg.monthTarget === Infinity ? '—' : 'stop'} : réussis ${Math.round(pass / starts.length * 100)} % · cassés ${Math.round(fail / starts.length * 100)} % · médiane ${days.length ? Math.round(days[Math.floor(days.length / 2)]) : '—'} j`);
  }
  fs.writeFileSync(path.join(__dirname, 'multi_trades.json'), JSON.stringify(all.map((x) => ({ sym: x.sym, t: x.t, te: x.te, r: x.r }))));
})().catch((e) => { console.error(e); process.exit(1); });
