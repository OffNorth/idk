#!/usr/bin/env node
/**
 * « Flow breakout » : cassure confirmée par le flux d'ordres (volume en pic + delta agressif dans le sens de la cassure).
 * Idée issue du 1er test (of_research) : sur BTC 2020-26, brk_of (cassure + volume + delta) fait +0,22 R net en 4 h contre +0,02 R
 * pour la cassure seule (témoin), positif sur les 3 périodes. Ici on vérifie sur d'AUTRES marchés et on teste la sortie.
 *
 * Protocole (même esprit que le bot) :
 *   - réglage sur BTC + ETH 2020–2023 (« train »)
 *   - vérification sur BTC + ETH 2024–2026 (« test ») ET sur des marchés jamais vus : or (XAUUSDT), argent (XAGUSDT), QQQ (QQQUSDT)
 *   - toute la grille est affichée, pas seulement la meilleure ; témoin sans filtre pour chaque (N, sortie)
 * Entrée : clôture au-dessus du plus haut des N bougies (ou sous le plus bas) ; z volume > a ; z delta > b (sens de la cassure).
 * Sorties : 'fix' = stop 1,2 ATR / cible 2 R / 24 bougies ; 'trail' = stop 1,5 ATR puis suiveur 3 ATR depuis le meilleur plus haut clôturé.
 *
 * Usage : node flow_breakout.cjs
 */
const { load15, agg, stats, f, T } = require('./lib.cjs');

const RISK_PCT = 0.5;
const MARKETS = [
  { sym: 'BTCUSDT', from: [2020, 1], cost: 0.08, grp: 'main' },
  { sym: 'ETHUSDT', from: [2020, 1], cost: 0.08, grp: 'main' },
  { sym: 'XAUUSDT', from: [2025, 12], cost: 0.05, grp: 'other' },
  { sym: 'XAGUSDT', from: [2026, 1], cost: 0.08, grp: 'other' },
  { sym: 'QQQUSDT', from: [2026, 3], cost: 0.08, grp: 'other' },
];
const TFS = [60, 240];
const GRID = [];
for (const N of [20, 40]) for (const exit of ['fix', 'trail']) {
  GRID.push({ N, a: -Infinity, b: -Infinity, exit, name: `N${N} ${exit} TÉMOIN` });
  for (const a of [0.5, 1]) for (const b of [0.5, 1]) GRID.push({ N, a, b, exit, name: `N${N} ${exit} v>${a} d>${b}` });
}

function features(bars) {
  const n = bars.length, W = 100;
  const dn = bars.map((b) => (b.v > 0 ? b.d / b.v : 0)), vv = bars.map((b) => b.v);
  const roll = (arr) => { const m = new Float64Array(n), sd = new Float64Array(n); let s = 0, s2 = 0;
    for (let i = 0; i < n; i++) { const k = Math.min(i, W); if (k > 0) { m[i] = s / k; sd[i] = Math.sqrt(Math.max(1e-18, s2 / k - m[i] * m[i])); } s += arr[i]; s2 += arr[i] * arr[i]; if (i >= W) { s -= arr[i - W]; s2 -= arr[i - W] ** 2; } }
    return { m, sd }; };
  const D = roll(dn), V = roll(vv);
  const zD = new Float64Array(n), zV = new Float64Array(n), atr = new Float64Array(n);
  let a = 0;
  for (let i = 1; i < n; i++) {
    zD[i] = D.sd[i] > 0 ? (dn[i] - D.m[i]) / D.sd[i] : 0; zV[i] = V.sd[i] > 0 ? (vv[i] - V.m[i]) / V.sd[i] : 0;
    const tr = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c));
    a = i < 15 ? (a * (i - 1) + tr) / i : (a * 13 + tr) / 14; atr[i] = a;
  }
  const hl = {};
  for (const N of [20, 40]) { const hh = new Float64Array(n), ll = new Float64Array(n);
    for (let i = N; i < n; i++) { let h = -Infinity, l = Infinity; for (let k = i - N; k < i; k++) { if (bars[k].h > h) h = bars[k].h; if (bars[k].l < l) l = bars[k].l; } hh[i] = h; ll[i] = l; }
    hl[N] = { hh, ll }; }
  return { zD, zV, atr, hl };
}

function run(bars, ft, g, cost) {
  const { zD, zV, atr, hl } = ft; const { hh, ll } = hl[g.N];
  const trades = []; let busy = -1;
  const maxBars = g.exit === 'fix' ? 24 : 60;
  for (let i = 120; i < bars.length - 1; i++) {
    if (i <= busy || !(atr[i] > 0)) continue;
    const b = bars[i];
    let dir = 0;
    if (b.c > hh[i] && b.c > b.o && zV[i] > g.a && zD[i] > g.b) dir = 1;
    else if (b.c < ll[i] && b.c < b.o && zV[i] > g.a && zD[i] < -g.b) dir = -1;
    if (!dir) continue;
    const e = bars[i + 1].o, a0 = atr[i];
    let exit = null, j = i + 1;
    if (g.exit === 'fix') {
      const risk = 1.2 * a0, sl = e - dir * risk, tp = e + dir * 2 * risk;
      for (; j < Math.min(bars.length, i + 1 + maxBars); j++) { const x = bars[j]; if (dir > 0 ? x.l <= sl : x.h >= sl) { exit = sl; break; } if (dir > 0 ? x.h >= tp : x.l <= tp) { exit = tp; break; } }
      if (exit === null) { j = Math.min(bars.length - 1, j - 1); exit = bars[j].c; }
      trades.push({ t: b.t, r: (dir * (exit - e) - (e * cost) / 100) / risk });
    } else {
      const risk = 1.5 * a0; let sl = e - dir * risk, best = e;
      for (; j < Math.min(bars.length, i + 1 + maxBars); j++) {
        const x = bars[j];
        if (dir > 0 ? x.l <= sl : x.h >= sl) { exit = dir > 0 ? Math.min(sl, x.o) : Math.max(sl, x.o); break; }
        best = dir > 0 ? Math.max(best, x.c) : Math.min(best, x.c);
        const ns = best - dir * 3 * atr[j]; sl = dir > 0 ? Math.max(sl, ns) : Math.min(sl, ns);
      }
      if (exit === null) { j = Math.min(bars.length - 1, j - 1); exit = bars[j].c; }
      trades.push({ t: b.t, r: (dir * (exit - e) - (e * cost) / 100) / risk });
    }
    busy = j;
  }
  return trades;
}

(async () => {
  const pooled = {}; // [tf][grid name] -> trades des marchés « other » (jamais vus)
  const trainTest = {}; // [tf][grid name] -> { train: [], test: [] } BTC+ETH
  for (const m of MARKETS) {
    process.stdout.write(`Chargement ${m.sym}…`);
    const b15 = await load15(m.sym, m.from, [2026, 10]);
    console.log(` ${b15.length} bougies 15 min`);
    for (const tf of TFS) {
      const bars = agg(b15, tf); const ft = features(bars);
      const months = (bars[bars.length - 1].t - bars[0].t) / (30.44 * 86400);
      for (const g of GRID) {
        const tr = run(bars, ft, g, m.cost);
        const key = `${tf}|${g.name}`;
        if (m.grp === 'main') {
          (trainTest[key] ??= { train: [], test: [], months: 0 });
          trainTest[key].train.push(...tr.filter((x) => x.t < T(2024)));
          trainTest[key].test.push(...tr.filter((x) => x.t >= T(2024)));
        } else {
          (pooled[key] ??= { all: [], by: {}, months: 0 }); pooled[key].all.push(...tr); (pooled[key].by[m.sym] ??= []).push(...tr);
        }
      }
    }
  }
  const line = (label, tr) => { const s = stats(tr); return s.n ? `${f(s.avg, 3).padStart(7)} R PF ${f(s.pf).padStart(4)} (${String(s.n).padStart(4)})` : '—'.padStart(22); };
  for (const tf of TFS) {
    console.log(`\n=== Timeframe ${tf / 60} h · R net après frais ===`);
    console.log(`${'règle'.padEnd(26)} | ${'TRAIN BTC+ETH 2020–23'.padEnd(26)} | ${'TEST BTC+ETH 2024–26'.padEnd(26)} | ${'AUTRES (or+argent+QQQ)'.padEnd(26)} | or / argent / QQQ`);
    for (const g of GRID) {
      const key = `${tf}|${g.name}`, a = trainTest[key], p = pooled[key];
      const by = ['XAUUSDT', 'XAGUSDT', 'QQQUSDT'].map((s) => { const q = stats(p.by[s] || []); return q.n ? `${f(q.avg, 2)}(${q.n})` : '—'; }).join(' / ');
      console.log(`${g.name.padEnd(26)} | ${line('', a.train).padEnd(26)} | ${line('', a.test).padEnd(26)} | ${line('', p.all).padEnd(26)} | ${by}`);
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
