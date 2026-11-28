// Chargement des bougies Binance futures 1 min (vrai delta = 2 × taker buy − volume), agrégation, simulation.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = path.join(__dirname, 'data');
fs.mkdirSync(DIR, { recursive: true });

async function monthCsv(sym, ym) {
  const csv = path.join(DIR, `${sym}-1m-${ym}.csv`);
  if (fs.existsSync(csv)) return fs.readFileSync(csv, 'utf8');
  const url = `https://data.binance.vision/data/futures/um/monthly/klines/${sym}/1m/${sym}-1m-${ym}.zip`;
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) return null;
  const zip = path.join(DIR, `${sym}-1m-${ym}.zip`);
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  // tar de Windows (bsdtar, sait lire les zip) ; chemin relatif : le tar de Git lit « D: » comme un hôte
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', path.basename(zip)], { cwd: DIR });
  fs.unlinkSync(zip);
  return fs.existsSync(csv) ? fs.readFileSync(csv, 'utf8') : null;
}

/** Bougies 15 min avec volume et delta réels. */
async function load15(sym, from, to, { keepCsv = true } = {}) {
  const cacheFile = path.join(DIR, `${sym}-15m-${from.join('-')}-${to.join('-')}.json`);
  if (fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  const bars = []; let cur = null;
  for (let y = from[0], mo = from[1]; y < to[0] || (y === to[0] && mo <= to[1]); mo === 12 ? (y++, mo = 1) : mo++) {
    const txt = await monthCsv(sym, `${y}-${String(mo).padStart(2, '0')}`);
    if (!txt) continue;
    if (!keepCsv) { try { fs.unlinkSync(path.join(DIR, `${sym}-1m-${y}-${String(mo).padStart(2, '0')}.csv`)); } catch {} }
    for (const line of txt.split('\n')) {
      const f = line.split(',');
      if (f.length < 11 || !/^\d/.test(f[0])) continue;
      let t = +f[0]; if (t > 1e14) t = t / 1000; t = Math.floor(t / 1000);
      const o = +f[1], h = +f[2], l = +f[3], c = +f[4], v = +f[5], d = 2 * +f[9] - v;
      const k = Math.floor(t / 900) * 900;
      if (!cur || cur.t !== k) { if (cur) bars.push(cur); cur = { t: k, o, h, l, c, v, d }; }
      else { cur.h = Math.max(cur.h, h); cur.l = Math.min(cur.l, l); cur.c = c; cur.v += v; cur.d += d; }
    }
  }
  if (cur) bars.push(cur);
  fs.writeFileSync(cacheFile, JSON.stringify(bars));
  return bars;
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

const stats = (tr) => {
  if (!tr.length) return { n: 0 };
  const w = tr.filter((x) => x.r > 0), gp = w.reduce((s, x) => s + x.r, 0), gl = -tr.filter((x) => x.r <= 0).reduce((s, x) => s + x.r, 0);
  const sum = tr.reduce((s, x) => s + x.r, 0);
  return { n: tr.length, win: w.length / tr.length, avg: sum / tr.length, pf: gl ? gp / gl : Infinity, sum };
};
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '∞');
const T = (y, m = 1) => Date.UTC(y, m - 1, 1) / 1000;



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
  const barSec = bars.length > 1 ? bars[1].t - bars[0].t : 3600;
  for (let i = 120; i < bars.length - 1; i++) {
    if (i <= busy || !(atr[i] > 0)) continue;
    const b = bars[i];
    let dir = 0;
    if (b.c > hh[i] && b.c > b.o && zV[i] > g.a && zD[i] > g.b) dir = 1;
    else if (b.c < ll[i] && b.c < b.o && zV[i] > g.a && zD[i] < -g.b) dir = -1;
    if (!dir) continue;
    const e = bars[i + 1].o, a0 = atr[i];
    let exit = null, j = i + 1, risk, sl, tp = null;
    const path = []; // [fin de bougie, R latent à la clôture, R latent au pire de la bougie]
    if (g.exit === 'fix') { risk = 1.2 * a0; sl = e - dir * risk; tp = e + dir * 2 * risk; } else { risk = 1.5 * a0; sl = e - dir * risk; }
    let best = e;
    for (; j < Math.min(bars.length, i + 1 + maxBars); j++) {
      const x = bars[j];
      if (dir > 0 ? x.l <= sl : x.h >= sl) { exit = g.exit === 'fix' ? sl : (dir > 0 ? Math.min(sl, x.o) : Math.max(sl, x.o)); break; }
      if (tp !== null && (dir > 0 ? x.h >= tp : x.l <= tp)) { exit = tp; break; }
      path.push([x.t + barSec, (dir * (x.c - e)) / risk, (dir * ((dir > 0 ? x.l : x.h) - e)) / risk]);
      if (g.exit !== 'fix') { best = dir > 0 ? Math.max(best, x.c) : Math.min(best, x.c); const ns = best - dir * 3 * atr[j]; sl = dir > 0 ? Math.max(sl, ns) : Math.min(sl, ns); }
    }
    if (exit === null) { j = Math.min(bars.length - 1, j - 1); exit = bars[j].c; path.pop(); }
    const r = (dir * (exit - e) - (e * cost) / 100) / risk;
    path.push([bars[Math.min(j, bars.length - 1)].t + barSec, r, r]);
    trades.push({ t: b.t, et: bars[i + 1].t, te: bars[Math.min(j, bars.length - 1)].t, r, path });
    busy = j;
  }
  return trades;
}

module.exports = { load15, agg, stats, f, T, features, run };
