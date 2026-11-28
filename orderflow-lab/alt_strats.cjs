#!/usr/bin/env node
/**
 * Autres familles de stratégies à fort taux de gain (cible proche, stop large), BTC + ETH, avec flux d'ordres réel quand c'est pertinent.
 * Règles fixées d'avance, aucune optimisation. Frais 0,08 % aller-retour. Train 2020–23 / test 2024–26.
 *   zfade    : prix étiré de plus de 2,5 ATR de sa moyenne (EMA 50) + bougie de retournement ; avec / sans delta qui s'essouffle ; cible = la moyenne
 *   abs      : volume en pic (z>2) + delta très vendeur (z<−1,5) mais clôture en haut de bougie (vendeurs absorbés) → achat ; petite cible 0,6 ATR, stop 1,5 ATR
 *   fund     : funding extrême (z>2 sur 90 j) + prix qui monte (positions longues surchargées) → vente ; symétrique ; cible 1 ATR, stop 2 ATR
 *   pairs    : paire ETH/BTC, écart de rapport (z>2,5 sur 100 bougies) → on parie sur le retour ; neutre au marché
 */
const https = require('https');
const { load15, agg, features, stats, f, T } = require('./lib.cjs');

const COST = 0.08;
const ema = (a, p) => { const e = new Float64Array(a.length), k = 2 / (p + 1); e[0] = a[0]; for (let i = 1; i < a.length; i++) e[i] = a[i] * k + e[i - 1] * (1 - k); return e; };

function simG(bars, ft, sigs, S, Tm, maxBars, cost) {
  const out = []; let busy = -1; const { atr } = ft;
  for (const [i, dir, tgt] of sigs) {
    if (i <= busy || i >= bars.length - 1 || !(atr[i] > 0)) continue;
    const e = bars[i + 1].o, risk = S * atr[i], sl = e - dir * risk;
    let tp = tgt != null ? tgt : e + dir * Tm * atr[i];
    if (dir * (tp - e) < 0.3 * atr[i]) continue;
    let exit = null, j = i + 1;
    for (; j < Math.min(bars.length, i + 1 + maxBars); j++) { const x = bars[j]; if (dir > 0 ? x.l <= sl : x.h >= sl) { exit = sl; break; } if (dir > 0 ? x.h >= tp : x.l <= tp) { exit = tp; break; } }
    if (exit === null) { j = Math.min(bars.length - 1, j - 1); exit = bars[j].c; }
    out.push({ t: bars[i].t, te: bars[Math.min(j, bars.length - 1)].t, r: (dir * (exit - e) - (e * cost) / 100) / risk });
    busy = j;
  }
  return out;
}

const fetchJson = (url) => new Promise((res, rej) => https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (r) => { let s = ''; r.on('data', (d) => (s += d)); r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { rej(e); } }); }).on('error', rej));
async function fundingSeries(sym) {
  const out = []; let start = Date.UTC(2019, 9, 1);
  for (;;) { const rows = await fetchJson(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${sym}&startTime=${start}&limit=1000`); if (!Array.isArray(rows) || !rows.length) break; for (const r of rows) out.push([Math.floor(r.fundingTime / 1000), Number(r.fundingRate)]); start = rows[rows.length - 1].fundingTime + 1; if (rows.length < 1000) break; }
  return out;
}

function report(label, tr, months) {
  const s = stats(tr); if (!s.n) { console.log(`${label.padEnd(30)} aucun trade`); return; }
  const a = stats(tr.filter((x) => x.t < T(2024))), b = stats(tr.filter((x) => x.t >= T(2024)));
  const by = new Map(); for (const x of tr) { const k = new Date(x.te * 1000).toISOString().slice(0, 7); by.set(k, (by.get(k) || 0) + x.r * 0.5); }
  const m = months.map((k) => by.get(k) || 0), srt = [...m].sort((p, q) => p - q);
  const sh = (th) => Math.round(m.filter((x) => x >= th).length / m.length * 100);
  console.log(`${label.padEnd(30)} n ${String(s.n).padStart(4)} gagn. ${String(Math.round(s.win * 100)).padStart(2)} % R ${f(s.avg, 3).padStart(6)} PF ${f(s.pf).padStart(4)} | train ${f(a.avg, 2).padStart(5)} (${String(a.n).padStart(3)}) test ${f(b.avg, 2).padStart(5)} (${String(b.n).padStart(3)}) | à 0,5 %/trade : moy. ${f(m.reduce((p, q) => p + q, 0) / m.length).padStart(5)} %/mois, mois ≥1 % ${String(sh(1)).padStart(2)} %, ≥2 % ${String(sh(2)).padStart(2)} %, pire ${f(srt[0], 1)} %`);
}

(async () => {
  const months = []; for (let y = 2020, m = 1; y < 2026 || m <= 10; m === 12 ? (y++, m = 1) : m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
  const data = {};
  for (const sym of ['BTCUSDT', 'ETHUSDT']) { const b15 = await load15(sym, [2020, 1], [2026, 10], { keepCsv: false }); data[sym] = { 60: agg(b15, 60), 240: agg(b15, 240) }; }
  const fund = { BTCUSDT: await fundingSeries('BTCUSDT'), ETHUSDT: await fundingSeries('ETHUSDT') };

  for (const sym of ['BTCUSDT', 'ETHUSDT']) for (const tf of [60, 240]) {
    const bars = data[sym][tf], ft = features(bars), n = bars.length, e50 = ema(bars.map((b) => b.c), 50);
    const { atr, zD, zV } = ft;
    console.log(`\n=== ${sym} · ${tf / 60} h ===`);
    // zfade
    const zf = [], zfc = [], ab = [], abc = [];
    for (let i = 120; i < n - 1; i++) {
      const b = bars[i], dev = (b.c - e50[i]) / atr[i];
      if (dev > 2.5 && b.c < b.o) { zfc.push([i, -1, e50[i]]); if (zD[i] < 0) zf.push([i, -1, e50[i]]); }
      if (dev < -2.5 && b.c > b.o) { zfc.push([i, 1, e50[i]]); if (zD[i] > 0) zf.push([i, 1, e50[i]]); }
      const up = b.c >= (b.h + b.l) / 2;
      if (zV[i] > 2 && b.c < bars[i - 1].c && up) { abc.push([i, 1]); if (zD[i] < -1.5) ab.push([i, 1]); }
      if (zV[i] > 2 && b.c > bars[i - 1].c && !up) { abc.push([i, -1]); if (zD[i] > 1.5) ab.push([i, -1]); }
    }
    report('zfade + delta', simG(bars, ft, zf, 2, 0, 24, COST), months);
    report('zfade témoin (prix seul)', simG(bars, ft, zfc, 2, 0, 24, COST), months);
    report('abs + delta', simG(bars, ft, ab, 1.5, 0.6, 12, COST), months);
    report('abs témoin (volume seul)', simG(bars, ft, abc, 1.5, 0.6, 12, COST), months);
    if (tf === 240) { // funding
      const fs = fund[sym]; let p = 0; const fz = new Float64Array(n);
      for (let i = 0; i < n; i++) { while (p + 1 < fs.length && fs[p + 1][0] <= bars[i].t) p++; const w = fs.slice(Math.max(0, p - 270), p); if (w.length < 90) { fz[i] = 0; continue; } const m = w.reduce((s, x) => s + x[1], 0) / w.length, sd = Math.sqrt(w.reduce((s, x) => s + (x[1] - m) ** 2, 0) / w.length) || 1e-9; fz[i] = (fs[p][1] - m) / sd; }
      const fsg = [], fsgc = [];
      for (let i = 120; i < n - 1; i++) { const up6 = bars[i].c > bars[i - 6].c; if (fz[i] > 2 && up6) fsg.push([i, -1]); if (fz[i] < -2 && !up6) fsg.push([i, 1]); if (up6 && i % 6 === 0) fsgc.push([i, -1]); }
      report('funding extrême (contrarien)', simG(bars, ft, fsg, 2, 1, 12, COST), months);
    }
  }
  // paires ETH / BTC (1 h)
  {
    const B = data.BTCUSDT[60], E = data.ETHUSDT[60], n = Math.min(B.length, E.length);
    const ratio = []; for (let i = 0; i < n; i++) ratio.push(Math.log(E[i].c / B[i].c));
    const W = 100; const trades = []; let busy = -1;
    for (let i = W; i < n - 1; i++) {
      if (i <= busy) continue;
      let m = 0, s2 = 0; for (let k = i - W; k < i; k++) m += ratio[k]; m /= W; for (let k = i - W; k < i; k++) s2 += (ratio[k] - m) ** 2; const sd = Math.sqrt(s2 / W) || 1e-9;
      const z = (ratio[i] - m) / sd; if (Math.abs(z) < 2.5) continue;
      const dir = z > 0 ? -1 : 1; // z>0 : ETH cher vs BTC → on vend le rapport
      const e = ratio[i + 1 < n ? i : i], riskPct = (4 - 2.5) * sd * 100; let exit = null, j = i + 1;
      for (; j < Math.min(n, i + 1 + 72); j++) { const zz = (ratio[j] - m) / sd; if (Math.abs(zz) >= 4) { exit = ratio[j]; break; } if (dir > 0 ? zz >= 0.5 : zz <= -0.5) { exit = ratio[j]; break; } }
      if (exit === null) { j = Math.min(n - 1, j - 1); exit = ratio[j]; }
      trades.push({ t: B[i].t, te: B[Math.min(j, n - 1)].t, r: ((dir * (exit - e)) * 100 - 2 * COST) / riskPct });
      busy = j;
    }
    console.log('\n=== Paire ETH/BTC (1 h, neutre au marché) ===');
    report('pairs z>2,5', trades, months);
  }
})().catch((e) => { console.error(e); process.exit(1); });
