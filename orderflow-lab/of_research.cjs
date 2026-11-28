#!/usr/bin/env node
/**
 * Order flow + volume : recherche de stratégies à timeframe plus haut (15 min / 1 h / 4 h).
 * Pourquoi : le test 1 min du bot (orderflow-research.js) perdait à cause des frais (0,4 R par aller-retour).
 * Ici le stop est plus large (1,2 ATR d'une bougie 1 h / 4 h) donc les frais pèsent 2 à 4 fois moins en R.
 *
 * Données : Binance futures USDT-M, bougies 1 min avec vrai delta (taker buy). BTC/ETH 2020→oct. 2026, XAUUSDT dec. 2025→oct. 2026.
 * Profil de volume de la veille (POC / zone de valeur 70 %) calculé sur les bougies 1 min.
 *
 * 5 familles, chacune avec son TÉMOIN « prix seul » (mêmes règles sans delta/volume) : si l'order flow n'apporte rien,
 * le témoin fait aussi bien. Aucune optimisation de paramètres (règles fixées avant le test).
 *   brk     : cassure des 20 dernières bougies          | _of : + volume z>1 et delta z>1 dans le sens
 *   sweep   : balayage du plus haut/bas de la veille puis rejet | _of : + delta agressif dans le sens du balayage (absorbé)
 *   va      : retour dans la zone de valeur de la veille (cible POC) | _of : + delta z>0,5 dans le sens du retour
 *   pb      : repli sur EMA20 dans une tendance EMA20>EMA50 | _of : + delta cumulé 12 bougies positif et delta de la bougie > 0
 *   climax  : mèche de rejet après un pic de volume (>3×) | _of : + delta z>1 dans le sens du mouvement rejeté
 *
 * Usage : node of_research.js [--gross] [BTCUSDT ETHUSDT XAUUSDT]
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = path.join(__dirname, 'data');
fs.mkdirSync(DIR, { recursive: true });
const args = process.argv.slice(2);
const GROSS = args.includes('--gross');
const SYMS = args.filter((a) => /USDT$/.test(a));
if (!SYMS.length) SYMS.push('BTCUSDT', 'ETHUSDT', 'XAUUSDT');

const RISK_PCT = 0.5; // % du capital risqué par trade (pour estimer le rendement mensuel)
const COST = { BTCUSDT: 0.08, ETHUSDT: 0.08, XAUUSDT: 0.05 }; // % aller-retour (taker 2 côtés + glissement)
const STOP_ATR = 1.2, RR = 2;
const TFS = [[15, 32], [60, 24], [240, 18]]; // [minutes, bougies max en position]

/* ---------- Données ---------- */
async function monthCsv(sym, ym) {
  const csv = path.join(DIR, `${sym}-1m-${ym}.csv`);
  if (fs.existsSync(csv)) return fs.readFileSync(csv, 'utf8');
  const url = `https://data.binance.vision/data/futures/um/monthly/klines/${sym}/1m/${sym}-1m-${ym}.zip`;
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) return null;
  const zip = path.join(DIR, `${sym}-1m-${ym}.zip`);
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  // tar de Windows (bsdtar, sait lire les zip) ; le tar de Git ne sait pas
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', path.basename(zip)], { cwd: DIR });
  fs.unlinkSync(zip);
  return fs.existsSync(csv) ? fs.readFileSync(csv, 'utf8') : null;
}

// Profil de volume d'une journée (bougies 1 min) : POC et zone de valeur 70 %
function profile(day1m) {
  const m = new Map(); let tot = 0, hi = -Infinity, lo = Infinity;
  for (const b of day1m) {
    const k = Math.round(Math.log((b.h + b.l + b.c) / 3) / 0.0004);
    m.set(k, (m.get(k) || 0) + b.v); tot += b.v; hi = Math.max(hi, b.h); lo = Math.min(lo, b.l);
  }
  if (!tot) return null;
  const keys = [...m.keys()].sort((a, b) => a - b);
  const vol = keys.map((k) => m.get(k));
  let p = 0; for (let i = 1; i < vol.length; i++) if (vol[i] > vol[p]) p = i;
  let a = p, z = p, acc = vol[p];
  while (acc < 0.7 * tot && (a > 0 || z < vol.length - 1)) {
    const up = z < vol.length - 1 ? vol[z + 1] : -1, dn = a > 0 ? vol[a - 1] : -1;
    if (up >= dn) { z++; acc += vol[z]; } else { a--; acc += vol[a]; }
  }
  const px = (i) => Math.exp(keys[i] * 0.0004);
  return { poc: px(p), vah: px(z), val: px(a), hi, lo };
}

async function load(sym, from, to) {
  const bars15 = []; const prof = new Map();
  for (let y = from[0], mo = from[1]; y < to[0] || (y === to[0] && mo <= to[1]); mo === 12 ? (y++, mo = 1) : mo++) {
    const ym = `${y}-${String(mo).padStart(2, '0')}`;
    const txt = await monthCsv(sym, ym);
    if (!txt) continue;
    let curDay = -1, dayBars = [], cur = null;
    const flushDay = () => { if (dayBars.length > 600) { const p = profile(dayBars); if (p) prof.set(curDay, p); } dayBars = []; };
    for (const line of txt.split('\n')) {
      const f = line.split(',');
      if (f.length < 11 || !/^\d/.test(f[0])) continue;
      let t = +f[0]; if (t > 1e14) t = t / 1000; t = Math.floor(t / 1000);
      const b = { t, o: +f[1], h: +f[2], l: +f[3], c: +f[4], v: +f[5], d: 2 * +f[9] - +f[5] };
      const day = Math.floor(t / 86400);
      if (day !== curDay) { flushDay(); curDay = day; }
      dayBars.push(b);
      const k = Math.floor(t / 900) * 900;
      if (!cur || cur.t !== k) { if (cur) bars15.push(cur); cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, d: b.d }; }
      else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v; cur.d += b.d; }
    }
    flushDay(); if (cur) bars15.push(cur);
    // (la bougie 15 min à cheval sur deux mois ne pose pas de problème : les fichiers mensuels sont alignés sur 15 min)
  }
  return { bars15, prof };
}

function agg(bars, min) {
  const out = []; let cur = null;
  for (const b of bars) {
    const k = Math.floor(b.t / (min * 60)) * min * 60;
    if (!cur || cur.t !== k) { if (cur) out.push(cur); cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, d: b.d }; }
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v; cur.d += b.d; }
  }
  if (cur) out.push(cur);
  return out;
}

/* ---------- Signaux ---------- */
function signals(bars, prof, tfMin) {
  const n = bars.length, N = 100;
  const dn = bars.map((b) => (b.v > 0 ? b.d / b.v : 0));
  const roll = (arr) => { // moyenne / écart-type des N valeurs PRÉCÉDENTES
    const m = new Float64Array(n), sd = new Float64Array(n); let s = 0, s2 = 0;
    for (let i = 0; i < n; i++) {
      const k = Math.min(i, N);
      if (k > 0) { m[i] = s / k; sd[i] = Math.sqrt(Math.max(1e-18, s2 / k - m[i] * m[i])); }
      s += arr[i]; s2 += arr[i] * arr[i];
      if (i >= N) { s -= arr[i - N]; s2 -= arr[i - N] ** 2; }
    }
    return { m, sd };
  };
  const D = roll(dn), V = roll(bars.map((b) => b.v));
  const zd = (i) => (dn[i] - D.m[i]) / D.sd[i];
  const zv = (i) => (bars[i].v - V.m[i]) / V.sd[i];
  const atr = new Float64Array(n); let a = 0;
  for (let i = 1; i < n; i++) { const tr = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c)); a = i < 15 ? (a * (i - 1) + tr) / i : (a * 13 + tr) / 14; atr[i] = a; }
  const ema = (p) => { const e = new Float64Array(n), k = 2 / (p + 1); e[0] = bars[0].c; for (let i = 1; i < n; i++) e[i] = bars[i].c * k + e[i - 1] * (1 - k); return e; };
  const e20 = ema(20), e50 = ema(50);
  const cum12 = new Float64Array(n); { let s = 0; for (let i = 0; i < n; i++) { s += dn[i]; if (i >= 12) s -= dn[i - 12]; cum12[i] = s; } }
  const names = ['brk', 'brk_of', 'sweep', 'sweep_of', 'va', 'va_of', 'pb', 'pb_of', 'climax', 'climax_of'];
  const S = Object.fromEntries(names.map((k) => [k, []]));
  const seen = Object.fromEntries(names.map((k) => [k, new Set()])); // 1 signal par jour pour sweep / va
  const push = (k, i, dir, tgt, perDay) => {
    if (perDay) { const key = Math.floor(bars[i].t / 86400) + ':' + dir; if (seen[k].has(key)) return; seen[k].add(key); }
    S[k].push([i, dir, tgt]);
  };
  for (let i = 120; i < n - 1; i++) {
    if (!(atr[i] > 0) || !(D.sd[i] > 0) || !(V.sd[i] > 0)) continue;
    const b = bars[i], p = bars[i - 1];
    const day = Math.floor(b.t / 86400), pd = prof.get(day - 1);
    const z = zd(i), zvol = zv(i);
    // 1. Cassure des 20 dernières bougies
    let hi20 = -Infinity, lo20 = Infinity;
    for (let k = i - 20; k < i; k++) { hi20 = Math.max(hi20, bars[k].h); lo20 = Math.min(lo20, bars[k].l); }
    const bu = b.c > hi20 && b.c > b.o, bd = b.c < lo20 && b.c < b.o;
    if (bu) { push('brk', i, 1); if (zvol > 1 && z > 1) push('brk_of', i, 1); }
    if (bd) { push('brk', i, -1); if (zvol > 1 && z < -1) push('brk_of', i, -1); }
    // 2. Balayage du plus haut / bas de la veille puis rejet
    if (pd) {
      if (b.h > pd.hi && b.c < pd.hi && b.c < b.o) { push('sweep', i, -1, null, true); if (z > 0.5) push('sweep_of', i, -1, null, true); }
      if (b.l < pd.lo && b.c > pd.lo && b.c > b.o) { push('sweep', i, 1, null, true); if (z < -0.5) push('sweep_of', i, 1, null, true); }
      // 3. Retour dans la zone de valeur de la veille (cible POC)
      if (p.c > pd.vah && b.c < pd.vah && b.c < b.o && b.c > pd.poc) { push('va', i, -1, pd.poc, true); if (z < -0.5) push('va_of', i, -1, pd.poc, true); }
      if (p.c < pd.val && b.c > pd.val && b.c > b.o && b.c < pd.poc) { push('va', i, 1, pd.poc, true); if (z > 0.5) push('va_of', i, 1, pd.poc, true); }
    }
    // 4. Repli sur EMA20 dans la tendance
    if (e20[i] > e50[i] && b.c > e50[i] && b.l <= e20[i] && b.c > e20[i] && b.c > b.o) { push('pb', i, 1); if (cum12[i] > 0 && z > 0.5) push('pb_of', i, 1); }
    if (e20[i] < e50[i] && b.c < e50[i] && b.h >= e20[i] && b.c < e20[i] && b.c < b.o) { push('pb', i, -1); if (cum12[i] < 0 && z < -0.5) push('pb_of', i, -1); }
    // 5. Pic de volume avec mèche de rejet
    const rng = b.h - b.l;
    if (rng > 0 && zvol > 3) {
      let hi10 = -Infinity, lo10 = Infinity; for (let k = i - 10; k < i; k++) { hi10 = Math.max(hi10, bars[k].h); lo10 = Math.min(lo10, bars[k].l); }
      const wickUp = (b.h - Math.max(b.o, b.c)) / rng, wickDn = (Math.min(b.o, b.c) - b.l) / rng;
      if (wickUp > 0.5 && b.h > hi10) { push('climax', i, -1); if (z > 1) push('climax_of', i, -1); }
      if (wickDn > 0.5 && b.l < lo10) { push('climax', i, 1); if (z < -1) push('climax_of', i, 1); }
    }
  }
  return { S, atr };
}

/* ---------- Simulation (une position à la fois par stratégie ; stop prioritaire si stop et cible dans la même bougie) ---------- */
function simulate(bars, sigs, atr, costPct, maxBars) {
  const trades = []; let busy = -1;
  for (const [i, dir, tgt] of sigs) {
    if (i <= busy) continue;
    const e = bars[i + 1].o, risk = STOP_ATR * atr[i];
    const sl = e - dir * risk;
    let tp = e + dir * RR * risk;
    if (tgt != null) { if (dir * (tgt - e) <= 0.3 * risk) continue; tp = tgt; } // cible = POC (au moins 0,3 R)
    let exit = null, j = i + 1;
    for (; j < Math.min(bars.length, i + 1 + maxBars); j++) {
      const b = bars[j];
      if (dir > 0 ? b.l <= sl : b.h >= sl) { exit = sl; break; }
      if (dir > 0 ? b.h >= tp : b.l <= tp) { exit = tp; break; }
    }
    if (exit === null) { j = Math.min(bars.length - 1, j - 1); exit = bars[j].c; }
    trades.push({ t: bars[i].t, r: (dir * (exit - e) - (e * costPct) / 100) / risk });
    busy = j;
  }
  return trades;
}
const stats = (tr) => {
  if (!tr.length) return { n: 0 };
  const w = tr.filter((x) => x.r > 0), gp = w.reduce((s, x) => s + x.r, 0), gl = -tr.filter((x) => x.r <= 0).reduce((s, x) => s + x.r, 0);
  return { n: tr.length, win: w.length / tr.length, avg: tr.reduce((s, x) => s + x.r, 0) / tr.length, pf: gl ? gp / gl : Infinity, sum: tr.reduce((s, x) => s + x.r, 0) };
};
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '∞');

function report(label, bars, prof, tfMin, maxBars, cost, periods) {
  const { S, atr } = signals(bars, prof, tfMin);
  const months = (bars[bars.length - 1].t - bars[0].t) / (30.44 * 86400);
  console.log(`\n=== ${label} · ${tfMin >= 60 ? tfMin / 60 + ' h' : tfMin + ' min'} · ${bars.length.toLocaleString('fr-FR')} bougies · frais ${GROSS ? 0 : cost} % ===`);
  console.log(`${'stratégie'.padEnd(10)} ${'trades'.padStart(6)} gagn.  R brut  R net   PF   %/mois* | ${periods.map((p) => p[0].padStart(15)).join(' | ')}`);
  for (const [name, sig] of Object.entries(S)) {
    const g = stats(simulate(bars, sig, atr, 0, maxBars));
    const tr = simulate(bars, sig, atr, GROSS ? 0 : cost, maxBars);
    const s = stats(tr);
    if (!s.n) { console.log(`${name.padEnd(10)} ${'0'.padStart(6)}`); continue; }
    const per = periods.map(([, a, b]) => { const q = stats(tr.filter((x) => x.t >= a && x.t < b)); return q.n ? `${f(q.avg, 3).padStart(7)} R (${String(q.n).padStart(4)})` : '—'.padStart(15); });
    console.log(`${name.padEnd(10)} ${String(s.n).padStart(6)} ${`${Math.round(s.win * 100)} %`.padStart(5)}  ${f(g.avg, 3).padStart(6)} ${f(s.avg, 3).padStart(6)} ${f(s.pf).padStart(5)} ${f((s.sum * RISK_PCT) / months, 2).padStart(7)} | ${per.join(' | ')}`);
  }
}

(async () => {
  const T = (y, m = 1) => Date.UTC(y, m - 1, 1) / 1000;
  console.log(`Risque ${RISK_PCT} % par trade · stop ${STOP_ATR} ATR · cible ${RR} R (ou POC) · *%/mois = somme des R × risque / nb de mois (sans composition)`);
  for (const sym of SYMS) {
    const xau = sym === 'XAUUSDT';
    process.stdout.write(`\nChargement ${sym}…`);
    const { bars15, prof } = await load(sym, xau ? [2025, 12] : [2020, 1], [2026, 10]);
    console.log(` ${bars15.length.toLocaleString('fr-FR')} bougies 15 min, ${prof.size} profils journaliers`);
    const periods = xau ? [['déc.25–mars 26', T(2025, 12), T(2026, 3)], ['mars–juil. 26', T(2026, 3), T(2026, 7)], ['juil.–oct. 26', T(2026, 7), T(2027)]]
      : [['2020–21', T(2020), T(2022)], ['2022–23', T(2022), T(2024)], ['2024–26', T(2024), T(2027)]];
    for (const [tf, maxBars] of TFS) report(sym, tf === 15 ? bars15 : agg(bars15, tf), prof, tf, maxBars, COST[sym] ?? 0.08, periods);
  }
})().catch((e) => { console.error(e); process.exit(1); });
