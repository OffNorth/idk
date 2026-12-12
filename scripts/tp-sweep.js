#!/usr/bin/env node
/**
 * Balayage « objectif de gain par stratégie » (12/12/2026) : pour chaque compte du Monte Carlo et chaque stratégie qu'il trade,
 * gain pris à K × le risque (K = 0,5 / 0,75 / 1 / 1,5 / 2), une stratégie à la fois. Étape 1 : toute la période (PATHS=400) ;
 * étape 2 : les meilleures pistes vérifiées sur chaque moitié (PATHS=1000). Sortie : docs/tp-sweep-2026-12-12.txt.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const cfg = require('../src/config');
const { accountOf } = require('../src/ftmoAccount');
const MC = require('../src/mcDays.json');
const ACCTS = (process.env.ACCTS || 'lucidc,lucid6,lucid1,bulenox6,lucid10,bulenox10,lucid,bulenox,topstep,apex,tradeify,mffu').split(',');
const KS = (process.env.KS || '0.5,0.75,1,1.5,2').split(',');
const P = Number(process.env.P || 4);
const run = (env) => new Promise((ok) => execFile('node', [path.join(__dirname, 'year-mc.js')], { env: { ...process.env, SORTO: '1', ...env }, maxBuffer: 1e7 }, (e, out) => {
  const m = /gain net médian\s+(\S+) \$ · moyen\s+(\S+) \$ · 10 % pires\s+(\S+) \$/.exec((out || '').replace(/ | /g, ''));
  const n = (s) => Number(s.replace('−', '-').replace(/\s/g, ''));
  ok(m ? { med: n(m[1]), mean: n(m[2]), p10: n(m[3]) } : null);
}));
async function pool(jobs) { const res = []; let i = 0; await Promise.all(Array.from({ length: P }, async () => { while (i < jobs.length) { const k = i++; res[k] = await jobs[k](); } })); return res; }
const sidsOf = (id) => { const A = accountOf(cfg, id); return MC.strategies.filter((k) => { const [m, sid] = k.split(':'); const intra = MC.days.some((d) => d.some((x) => x.s === k && x.i));
  return A.riskOf(m, { id: sid, tf: intra ? '5m' : '1d' }, 'eval') > 0 || A.riskOf(m, { id: sid, tf: intra ? '5m' : '1d' }, 'funded') > 0; }); };
const lines = [];
const log = (s) => { console.log(s); lines.push(s); };
(async () => {
  log(`Balayage objectif de gain · ${MC.from} → ${MC.to} · K = ${KS.join(' / ')} · étape 1 PATHS=400 toute la période`);
  const cand = [];
  for (const id of ACCTS) {
    const sids = sidsOf(id);
    const [base] = await pool([() => run({ ACCTS: id, PATHS: '400' })]);
    if (!base) { log(`${id} : pas de résultat`); continue; }
    const jobs = [], keys = [];
    for (const s of sids) for (const K of KS) { keys.push([s, K]); jobs.push(() => run({ ACCTS: id, PATHS: '400', TPV: `${s}=${K}` })); }
    const res = await pool(jobs);
    log(`\n${id} : base médiane ${base.med} $ · moyenne ${base.mean} $ · 10 % pires ${base.p10} $ (${sids.length} stratégies)`);
    const best = new Map();
    res.forEach((r, j) => { if (!r) return; const [s, K] = keys[j]; const d = r.med - base.med; if (!best.has(s) || d > best.get(s).d) best.set(s, { K, d, r }); });
    for (const [s, b] of [...best].sort((a, c) => c[1].d - a[1].d)) {
      log(`  ${s.padEnd(28)} meilleur K ${b.K.padEnd(4)} médiane ${b.d >= 0 ? '+' : ''}${b.d} $ · moyenne ${b.r.mean - base.mean >= 0 ? '+' : ''}${b.r.mean - base.mean} $ · 10 % pires ${b.r.p10 - base.p10 >= 0 ? '+' : ''}${b.r.p10 - base.p10} $`);
      if (b.d > Math.max(150, 0.05 * Math.abs(base.med)) && b.r.mean >= base.mean) cand.push({ id, s, K: b.K });
    }
  }
  log(`\nÉtape 2 : ${cand.length} pistes vérifiées sur chaque moitié (PATHS=1000)`);
  for (const c of cand) {
    const [b1, b2, v1, v2] = await pool([1, 2].flatMap((h) => [() => run({ ACCTS: c.id, PATHS: '1000', HALF: String(h) })]).concat([1, 2].map((h) => () => run({ ACCTS: c.id, PATHS: '1000', HALF: String(h), TPV: `${c.s}=${c.K}` }))));
    const ok = v1 && v2 && v1.med > b1.med && v2.med > b2.med && v1.mean >= b1.mean && v2.mean >= b2.mean;
    log(`  ${ok ? '✅' : '❌'} ${c.id.padEnd(10)} ${c.s.padEnd(28)} K ${c.K} : moitié 1 ${b1.med} → ${v1.med} $ (moy. ${b1.mean} → ${v1.mean}) · moitié 2 ${b2.med} → ${v2.med} $ (moy. ${b2.mean} → ${v2.mean})`);
  }
  fs.writeFileSync(path.join(__dirname, '..', 'docs', 'tp-sweep-2026-12-12.txt'), lines.join('\n') + '\n');
})();
