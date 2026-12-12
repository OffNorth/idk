#!/usr/bin/env node
/**
 * Risque en évaluation (EM) / une fois financé (FX), en plus des réglages actuels de chaque compte (12/12/2026, après v6.60) :
 * Monte Carlo 1 an (scripts/year-mc.js, ordre des trades du bot) sur toute la période et sur chaque moitié.
 * Pour chaque compte : gain net médian, 10 % pires, 1re évaluation réussie, durée médiane de la réussite.
 * Usage : PATHS=1000 node scripts/em-fx-sweep.js > docs/em-fx-sweep-2026-12-12.txt
 */
const { execFileSync } = require('child_process');
const path = require('path');
const PATHS = process.env.PATHS || '1000';
const VARIANTS = (process.env.VARIANTS || 'base,em0.75,em1.25,em1.5,em2,fx0.75,fx1.25,fx1.5,fx2,fx2.5').split(',');
const n = (s) => Number(String(s).replace(/[  ]/g, '').replace('−', '-'));
function run(v, half) {
  const env = { ...process.env, PATHS, HALF: String(half) };
  const m = /^(em|fx)([\d.]+)$/.exec(v); if (m) env[m[1].toUpperCase()] = m[2];
  const e2 = /^e([\d.]+)f([\d.]+)$/.exec(v); if (e2) { env.EM = e2[1]; env.FX = e2[2]; }
  const out = execFileSync('node', [path.join(__dirname, 'year-mc.js')], { env, encoding: 'utf8', maxBuffer: 1 << 26 });
  const res = {}; const L = out.split('\n');
  for (let i = 0; i < L.length; i++) {
    const a = /^(.+?)\s+gain net médian\s+([−\d  ]+) \$.*10 % pires\s+([−\d  ]+) \$/.exec(L[i]);
    if (!a) continue;
    const b = /réussie (\d+) %.*réussite médiane en (\d+) j/.exec(L[i + 1] || '');
    res[a[1].trim()] = { med: n(a[2]), p10: n(a[3]), pass: b ? +b[1] : NaN, days: b ? +b[2] : NaN };
  }
  return res;
}
const R = {};
for (const v of VARIANTS) { R[v] = [0, 1, 2].map((h) => run(v, h)); process.stderr.write(`${v} ✓\n`); }
console.log(`Monte Carlo 1 an, ${PATHS} trajectoires, journées déc. 2024 → nov. 2026 ; EM / FX = risque × en évaluation / financé, en plus des réglages.`);
console.log('Gain net médian (tout · 1re moitié · 2e moitié), écart à la base · [10 % pires] · 1re éval réussie · durée médiane ; ✅ = mieux sur les 2 moitiés\n');
for (const acct of Object.keys(R.base[0])) {
  const b = R.base.map((x) => x[acct]);
  console.log(`${acct}   base ${b[0].med} · ${b[1].med} · ${b[2].med} $ [${b[0].p10}] · ${b[0].pass} % · ${b[0].days} j`);
  for (const v of VARIANTS.filter((x) => x !== 'base')) {
    const r = R[v].map((x) => x[acct]); if (!r[0]) continue;
    const d = r.map((x, i) => x.med - b[i].med), ok = d[1] > 0 && d[2] > 0;
    console.log(`   ${v.padEnd(9)} ${String(r[0].med).padStart(6)} (${d[0] >= 0 ? '+' : ''}${d[0]}) · ${d[1] >= 0 ? '+' : ''}${d[1]} · ${d[2] >= 0 ? '+' : ''}${d[2]}  [${r[0].p10}] · ${r[0].pass} % · ${r[0].days} j${ok ? ' ✅' : ''}`);
  }
  console.log('');
}
