/**
 * Cassure 4 h confirmée par le volume et le delta (proposition de l'utilisateur, 28/11/2026), sur les contrats perpétuels
 * Binance (data.binance.vision : bougies 4 h avec le VRAI volume des achats agressifs, funding toutes les 8 h).
 *   Entrée (clôture 4 h) : clôture > plus haut des N bougies précédentes (vente : < plus bas) ; filtres : volume et delta
 *   (achats agressifs − ventes agressives) au-dessus de leur moyenne de k écarts-types (delta sous la moyenne pour une
 *   vente) sur les N bougies précédentes.
 *   Sortie : stop 1,5 ATR(14), puis stop suiveur à 3 ATR du meilleur cours de clôture, au plus 10 jours (60 bougies).
 *   Coûts : 0,05 % par côté (taker) + 0,02 % de glissement par côté, funding payé / reçu toutes les 8 h.
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data', 'research', 'bnv');

/** Bougies 4 h d'un symbole : { t, o, h, l, c, v, delta } (t en secondes), triées. */
function loadKlines(sym, tf = '4h') {
  const rows = [];
  for (const f of fs.readdirSync(DIR).filter((x) => x.startsWith(`${sym}-${tf}-`)).sort()) {
    for (const line of fs.readFileSync(path.join(DIR, f), 'utf8').split('\n')) {
      const p = line.split(',');
      if (p.length < 10 || !/^\d/.test(p[0])) continue;
      const v = +p[5], buy = +p[9];
      rows.push({ t: Math.floor(+p[0] / 1000), o: +p[1], h: +p[2], l: +p[3], c: +p[4], v, delta: 2 * buy - v });
    }
  }
  const seen = new Set();
  return rows.filter((r) => (seen.has(r.t) ? false : seen.add(r.t))).sort((a, b) => a.t - b.t);
}

/** Funding : [{ t, rate }] (taux par période de 8 h). */
function loadFunding(sym) {
  const out = [];
  for (const f of fs.readdirSync(DIR).filter((x) => x.startsWith(`${sym}-fundingRate-`)).sort()) {
    for (const line of fs.readFileSync(path.join(DIR, f), 'utf8').split('\n')) {
      const p = line.split(',');
      if (p.length < 3 || !/^\d/.test(p[0])) continue;
      out.push({ t: Math.floor(+p[0] / 1000), rate: +p[p.length - 1] });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

const zAt = (arr, i, n) => {
  let s = 0, s2 = 0;
  for (let k = i - n; k < i; k++) { s += arr[k]; s2 += arr[k] * arr[k]; }
  const m = s / n, sd = Math.sqrt(Math.max(1e-12, s2 / n - m * m));
  return (arr[i] - m) / sd;
};

/**
 * Backtest. opts : { n = 20, kVol = 0.5, kDelta = 0.5, useVol, useDelta, side = 'both', fee = 0.0007, funding, slAtr = 1.5,
 * trailAtr = 3, maxBars = 60 }. Retourne les trades { side, entry, initSl, entryT, exitT, exit, pnlPct, r, reason, worstPct }.
 */
function backtest4h(bars, opts = {}) {
  const { n = 20, kVol = 0.5, kDelta = 0.5, useVol = true, useDelta = true, side = 'both', fee = 0.0007, funding = [], slAtr = 1.5, trailAtr = 3, maxBars = 60 } = opts;
  const atr = []; let a = 0;
  bars.forEach((b, i) => { const tr = i ? Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)) : b.h - b.l; a = i < 14 ? (a * i + tr) / (i + 1) : (a * 13 + tr) / 14; atr.push(a); });
  const vol = bars.map((b) => b.v), del = bars.map((b) => b.delta);
  const trades = []; let pos = null; let fi = 0;
  for (let i = n + 1; i < bars.length; i++) {
    const b = bars[i];
    if (pos) {
      // funding échu pendant la bougie
      while (fi < funding.length && funding[fi].t <= b.t + 4 * 3600) { if (funding[fi].t > pos.t0) pos.fund += (pos.side === 'long' ? -1 : 1) * funding[fi].rate * 100; fi++; }
      const long = pos.side === 'long';
      let exit = null, reason = null;
      if (long ? b.l <= pos.sl : b.h >= pos.sl) { exit = long ? Math.min(b.o, pos.sl) : Math.max(b.o, pos.sl); reason = 'stop'; }
      else if (i - pos.i >= maxBars) { exit = b.c; reason = 'time'; }
      pos.worst = long ? Math.min(pos.worst, b.l) : Math.max(pos.worst, b.h);
      if (exit !== null) {
        const gross = (long ? exit / pos.entry - 1 : 1 - exit / pos.entry) * 100;
        const pnlPct = gross - 2 * fee * 100 + pos.fund;
        const riskPct = (Math.abs(pos.entry - pos.sl0) / pos.entry) * 100;
        trades.push({ side: pos.side, entry: pos.entry, initSl: pos.sl0, sl: pos.sl0, entryT: pos.t0, exitT: b.t + 4 * 3600 - 1, exit, pnlPct, r: pnlPct / riskPct, reason,
          worstPct: (long ? pos.worst / pos.entry - 1 : 1 - pos.worst / pos.entry) * 100 - 2 * fee * 100 });
        pos = null;
      } else {
        pos.best = long ? Math.max(pos.best, b.c) : Math.min(pos.best, b.c);
        const trail = long ? pos.best - trailAtr * atr[i] : pos.best + trailAtr * atr[i];
        pos.sl = long ? Math.max(pos.sl, trail) : Math.min(pos.sl, trail);
        continue;
      }
    }
    let hi = -Infinity, lo = Infinity;
    for (let k = i - n; k < i; k++) { hi = Math.max(hi, bars[k].h); lo = Math.min(lo, bars[k].l); }
    const zv = zAt(vol, i, n), zd = zAt(del, i, n);
    const okVol = !useVol || zv >= kVol;
    const goLong = side !== 'short' && b.c > hi && okVol && (!useDelta || zd >= kDelta);
    const goShort = side !== 'long' && b.c < lo && okVol && (!useDelta || zd <= -kDelta);
    if (goLong || goShort) {
      const s = goLong ? 'long' : 'short';
      const sl = goLong ? b.c - slAtr * atr[i] : b.c + slAtr * atr[i];
      pos = { side: s, entry: b.c, sl, sl0: sl, i, t0: b.t + 4 * 3600, best: b.c, worst: b.c, fund: 0 };
      while (fi < funding.length && funding[fi].t <= pos.t0) fi++;
    }
  }
  return trades;
}

/**
 * Règles exactes de l'ami (orderflow-lab/flow_breakout.cjs, sortie « trail ») : moyennes et écarts-types sur les 100
 * bougies précédentes, delta rapporté au volume, bougie verte (rouge pour une vente), entrée à l'OUVERTURE de la bougie
 * suivante, stop 1,5 ATR puis suiveur 3 ATR depuis le meilleur cours de clôture, 60 bougies au plus. Ici : frais
 * `fee` par côté et funding réel en plus (non comptés dans son étude).
 */
function backtestFriend(bars, { N = 20, a = 0.5, b = 0.5, side = 'both', fee = 0.0007, funding = [], W = 100, maxBars = 60 } = {}) {
  const n = bars.length;
  const dn = bars.map((x) => (x.v > 0 ? x.delta / x.v : 0)), vv = bars.map((x) => x.v);
  const roll = (arr) => { const m = new Float64Array(n), sd = new Float64Array(n); let s = 0, s2 = 0;
    for (let i = 0; i < n; i++) { const k = Math.min(i, W); if (k > 0) { m[i] = s / k; sd[i] = Math.sqrt(Math.max(1e-18, s2 / k - m[i] * m[i])); } s += arr[i]; s2 += arr[i] * arr[i]; if (i >= W) { s -= arr[i - W]; s2 -= arr[i - W] ** 2; } }
    return { m, sd }; };
  const D = roll(dn), V = roll(vv);
  const atr = new Float64Array(n); let at = 0;
  for (let i = 1; i < n; i++) { const tr = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c)); at = i < 15 ? (at * (i - 1) + tr) / i : (at * 13 + tr) / 14; atr[i] = at; }
  const fundAt = (t0, t1, dir) => { let s = 0; for (const f of funding) { if (f.t > t1) break; if (f.t > t0) s += -dir * f.rate * 100; } return s; };
  const trades = []; let busy = -1;
  for (let i = 120; i < n - 1; i++) {
    if (i <= busy || !(atr[i] > 0)) continue;
    const x = bars[i];
    let hh = -Infinity, ll = Infinity; for (let k = i - N; k < i; k++) { if (bars[k].h > hh) hh = bars[k].h; if (bars[k].l < ll) ll = bars[k].l; }
    const zV = V.sd[i] > 0 ? (vv[i] - V.m[i]) / V.sd[i] : 0, zD = D.sd[i] > 0 ? (dn[i] - D.m[i]) / D.sd[i] : 0;
    let dir = 0;
    if (side !== 'short' && x.c > hh && x.c > x.o && zV > a && zD > b) dir = 1;
    else if (side !== 'long' && x.c < ll && x.c < x.o && zV > a && zD < -b) dir = -1;
    if (!dir) continue;
    const e = bars[i + 1].o, risk = 1.5 * atr[i]; let sl = e - dir * risk, best = e, exit = null, j = i + 1, worst = e;
    for (; j < Math.min(n, i + 1 + maxBars); j++) {
      const y = bars[j];
      worst = dir > 0 ? Math.min(worst, y.l) : Math.max(worst, y.h);
      if (dir > 0 ? y.l <= sl : y.h >= sl) { exit = dir > 0 ? Math.min(sl, y.o) : Math.max(sl, y.o); break; }
      best = dir > 0 ? Math.max(best, y.c) : Math.min(best, y.c);
      const ns = best - dir * 3 * atr[j]; sl = dir > 0 ? Math.max(sl, ns) : Math.min(sl, ns);
    }
    if (exit === null) { j = Math.min(n - 1, j - 1); exit = bars[j].c; }
    const t0 = bars[i + 1].t, t1 = bars[j].t + 4 * 3600;
    const pnlPct = (dir * (exit / e - 1)) * 100 - 2 * fee * 100 + fundAt(t0, t1, dir);
    const riskPct = (risk / e) * 100;
    trades.push({ side: dir > 0 ? 'long' : 'short', entry: e, initSl: e - dir * risk, sl: e - dir * risk, entryT: t0, exitT: t1 - 1, exit, pnlPct, r: pnlPct / riskPct,
      worstPct: (dir * (worst / e - 1)) * 100 - 2 * fee * 100 });
    busy = j;
  }
  return trades;
}

/**
 * Simulateur générique (bougies 4 h) : signal(i) → { dir, risk (prix), target (R, facultatif), maxBars } ; entrée à
 * l'ouverture suivante ; stop au prix entrée ∓ risk, objectif facultatif, stop suiveur facultatif (trailAtr), funding et frais.
 */
function simGeneric(bars, signal, { fee = 0.0007, funding = [], trailAtr = 0, atr = null } = {}) {
  const n = bars.length; const trades = []; let busy = -1;
  const fundAt = (t0, t1, dir) => { let s = 0; for (const f of funding) { if (f.t > t1) break; if (f.t > t0) s += -dir * f.rate * 100; } return s; };
  for (let i = 1; i < n - 1; i++) {
    if (i <= busy) continue;
    const sg = signal(i); if (!sg || !sg.dir) continue;
    const dir = sg.dir, e = bars[i + 1].o, risk = sg.risk; if (!(risk > 0)) continue;
    let sl = e - dir * risk, best = e, exit = null, j = i + 1;
    const tp = sg.target ? e + dir * sg.target * risk : null;
    for (; j < Math.min(n, i + 1 + (sg.maxBars || 60)); j++) {
      const y = bars[j];
      if (dir > 0 ? y.l <= sl : y.h >= sl) { exit = dir > 0 ? Math.min(sl, y.o) : Math.max(sl, y.o); break; }
      if (tp !== null && (dir > 0 ? y.h >= tp : y.l <= tp)) { exit = tp; break; }
      if (sg.exit && sg.exit(j, dir)) { exit = y.c; break; }
      if (trailAtr && atr) { best = dir > 0 ? Math.max(best, y.c) : Math.min(best, y.c); const ns = best - dir * trailAtr * atr[j]; sl = dir > 0 ? Math.max(sl, ns) : Math.min(sl, ns); }
    }
    if (exit === null) { j = Math.min(n - 1, j - 1); exit = bars[j].c; }
    const t0 = bars[i + 1].t, t1 = bars[j].t + 4 * 3600;
    const pnlPct = dir * (exit / e - 1) * 100 - 2 * fee * 100 + fundAt(t0, t1, dir);
    trades.push({ side: dir > 0 ? 'long' : 'short', entry: e, initSl: e - dir * risk, sl: e - dir * risk, entryT: t0, exitT: t1 - 1, exit, pnlPct, r: pnlPct / ((risk / e) * 100) });
    busy = j;
  }
  return trades;
}

/** Indicateurs utiles : ATR(14), moyennes journalières (EMA 50 / 200, SMA 200 sur clôtures de 4 h × 6), z du delta / volume. */
function features4h(bars) {
  const n = bars.length; const atr = new Float64Array(n); let a = 0;
  for (let i = 1; i < n; i++) { const tr = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c)); a = i < 15 ? (a * (i - 1) + tr) / i : (a * 13 + tr) / 14; atr[i] = a; }
  // clôtures journalières (dernière bougie 4 h de chaque jour UTC), puis valeur de la VEILLE à chaque bougie
  const dayOf = (t) => Math.floor(t / 86400);
  const dCloses = []; const dIdx = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) { const d = dayOf(bars[i].t); if (!dCloses.length || dCloses[dCloses.length - 1].d !== d) dCloses.push({ d, c: bars[i].c }); else dCloses[dCloses.length - 1].c = bars[i].c; dIdx[i] = dCloses.length - 2; }
  const ema = (k) => { const al = 2 / (k + 1); let e = dCloses[0]?.c; return dCloses.map((x) => (e = x.c * al + e * (1 - al))); };
  const e50 = ema(50), e200 = ema(200);
  const sma200 = dCloses.map((_, j) => (j >= 199 ? dCloses.slice(j - 199, j + 1).reduce((s, x) => s + x.c, 0) / 200 : NaN));
  const dr = bars.map((b) => (b.v > 0 ? b.delta / b.v : 0)); const W = 100;
  const zD = new Float64Array(n);
  for (let i = W; i < n; i++) { let s1 = 0, s2 = 0; for (let k = i - W; k < i; k++) { s1 += dr[k]; s2 += dr[k] * dr[k]; } const m = s1 / W, sd = Math.sqrt(Math.max(1e-18, s2 / W - m * m)); zD[i] = (dr[i] - m) / sd; }
  return { atr, dIdx, dCloses, e50, e200, sma200, zD };
}

module.exports = { loadKlines, loadFunding, backtest4h, backtestFriend, simGeneric, features4h, DIR };
