/**
 * Vidéo « reel » d'un trade (format vertical 1080×1920, ≈ 11 s) : le graphique en accéléré, la caméra qui suit le prix,
 * bougies blanches sur fond noir, zone d'objectif verte, zone de stop rouge, ligne d'entrée bleue avec le gain qui
 * défile, gros titre au début et résultat à la fin. Dessiné image par image avec le moteur d'images du bot
 * (src/draw.js) sur les vraies bougies du marché (Yahoo), assemblé par ffmpeg (léger flou de mouvement).
 * Avant l'ouverture de l'indice, le graphique est complété par le contrat future (recalé sur l'indice) ou la séance précédente.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Canvas } = require('./draw');
const { SYMBOL, ensureFfmpeg } = require('./pnlVideo');
const { memory, expendable } = require('./memory');

const W = 540; // dessiné en 540×960, agrandi ×2 par ffmpeg
const H = 960;
const FPS = 30;
const PRE_S = 1.6; // avant l'entrée
const TRADE_S = 7; // de l'entrée à la sortie
const HOLD_S = 2.6; // résultat
const NAME = { gold: 'GOLD', nas100: 'NASDAQ 100', spx: 'S&P 500', eurusd: 'EUR/USD', silver: 'SILVER', dow: 'DOW JONES', russell: 'RUSSELL 2000', ...Object.fromEntries(Object.entries(require('./stocks').STOCKS).map(([k, v]) => [k, v.name.toUpperCase()])) };
const C = {
  bg: [0, 0, 0], ink: [255, 255, 255], mute: [150, 150, 150], grid: [30, 30, 30],
  tp: [22, 92, 30], sl: [118, 14, 18], blue: [36, 84, 255], blueDark: [12, 30, 110], gain: [70, 230, 120], loss: [255, 80, 80], exit: [230, 60, 230],
};
const CHART = { l: 0, r: 432, t: 92, b: 920 };

const fmtPx = (v, d) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (v, d = 2) => `${v >= 0 ? '+' : '-'}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const hm = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
const digits = (m, px) => (m === 'eurusd' ? 5 : px < 100 ? 3 : 2);

/** Intervalle des bougies : le plus fin possible (Yahoo : 1 min sur 7 jours, 2 min sur 60 jours), ≤ 160 bougies pendant le trade. */
function intervalFor(trade, now = Date.now() / 1000) {
  const span = Math.max(60, trade.exitT - trade.entryT), age = now - trade.entryT;
  for (const [iv, sec, maxAge] of [['1m', 60, 6.5 * 86400], ['2m', 120, 58 * 86400], ['5m', 300, 58 * 86400], ['15m', 900, 58 * 86400], ['1h', 3600, 700 * 86400]]) if (span / sec <= 160 && age < maxAge) return { iv, sec };
  return { iv: '1d', sec: 86400 };
}
const PRE_N = 60; // bougies voulues avant l'entrée
const FUT = { nas100: 'NQ=F', spx: 'ES=F', dow: 'YM=F', russell: 'RTY=F' };
async function candlesFor(trade, fetcher = require('./yahoo').fetchYahoo) {
  const { iv, sec } = intervalFor(trade);
  const p1 = trade.entryT - 70 * sec, p2 = trade.exitT + 12 * sec;
  const ok = (c) => Number.isFinite(c.o) && Number.isFinite(c.h) && Number.isFinite(c.l) && Number.isFinite(c.c);
  const all = await fetcher(SYMBOL[trade.market], iv, { period1: p1, period2: p2, attempts: 2, timeoutMs: 20_000 });
  let K = all.filter((c) => c.t >= p1 && c.t <= p2 && ok(c));
  const before = K.filter((c) => c.t < trade.entryT).length;
  if (K.length && before < PRE_N) {
    // marché ouvert depuis peu (indice) : bougies d'avant prises sur le contrat future, recalées sur l'indice à l'ouverture ;
    // sans future (actions) : fin de la séance précédente
    let extra = [];
    try {
      if (FUT[trade.market]) {
        const fut = (await fetcher(FUT[trade.market], iv, { period1: K[0].t - (PRE_N + 10) * sec, period2: K[0].t + 5 * sec, attempts: 2, timeoutMs: 20_000 })).filter(ok);
        const ref = fut.find((c) => c.t >= K[0].t) || fut.at(-1);
        if (ref) { const basis = K[0].o - ref.o; extra = fut.filter((c) => c.t < K[0].t).map((c) => ({ ...c, o: c.o + basis, h: c.h + basis, l: c.l + basis, c: c.c + basis })); }
      } else {
        extra = (await fetcher(SYMBOL[trade.market], iv, { period1: K[0].t - 4 * 86400, period2: K[0].t - 1, attempts: 2, timeoutMs: 20_000 })).filter((c) => c.t < K[0].t && ok(c));
      }
    } catch { /* tant pis : graphique plus court à gauche */ }
    K = [...extra.slice(-(PRE_N - before)), ...K];
  }
  return { interval: iv, sec, candles: K };
}

/** Texte en grand : rendu dans la plus grande police (56 px) puis agrandi (bilinéaire) ; retourne le masque. */
function bigMask(str, scale, style = 'b', maxW = W * 0.92) {
  const probe = new Canvas(4, 4, [0, 0, 0]);
  const w0 = Math.ceil(probe.measure(str, style, 56)) + 8, h0 = 72;
  const cv = new Canvas(w0, h0, [0, 0, 0]);
  cv.text(str, 4, 4, { style, size: 56, color: [255, 255, 255] });
  scale = Math.min(scale, maxW / w0);
  const w = Math.round(w0 * scale), h = Math.round(h0 * scale), a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(w0 - 1.001, x / scale), sy = Math.min(h0 - 1.001, y / scale), x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    const v = (i, j) => cv.px[((y0 + j) * w0 + x0 + i) * 3] / 255;
    a[y * w + x] = v(0, 0) * (1 - fx) * (1 - fy) + v(1, 0) * fx * (1 - fy) + v(0, 1) * (1 - fx) * fy + v(1, 1) * fx * fy;
  }
  return { w, h, a };
}
function drawMask(cv, m, cx, cy, rgb, alpha = 1, shadow = true) {
  const x0 = Math.round(cx - m.w / 2), y0 = Math.round(cy - m.h / 2);
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const v = m.a[y * m.w + x]; if (v < 0.02) continue;
    if (shadow) cv.blend(x0 + x + 4, y0 + y + 5, [0, 0, 0], v * alpha * 0.7);
  }
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { const v = m.a[y * m.w + x]; if (v >= 0.02) cv.blend(x0 + x, y0 + y, rgb, v * alpha); }
}

/**
 * Prépare la vidéo d'un trade. trade : { market, sid, side, entry, exit, sl, tp, n, entryT, exitT, pnl, reason },
 * meta : { account, handle }. Retourne { frames, frame(f) → Buffer RGB 540×960, png(f) }.
 */
function prepareReel(trade, data, { account = '', handle = '' } = {}) {
  const K = data.candles, sec = data.sec, long = trade.side === 'long', dir = long ? 1 : -1;
  const win = trade.pnl >= 0, d = digits(trade.market, trade.entry);
  const tp = trade.tp ?? (win ? trade.exit : trade.entry + dir * 2 * Math.abs(trade.entry - trade.sl));
  const k = Math.abs(trade.exit - trade.entry) > 1e-9 ? trade.pnl / ((trade.exit - trade.entry) * dir) : 0; // $ par point
  const pnlAt = (px) => (px - trade.entry) * dir * k;
  // temps du marché affiché selon l'image : avant l'entrée, puis le trade (rythme régulier), puis pause sur le résultat
  const iE0 = Math.max(0, K.findIndex((c) => c.t + sec > trade.entryT)), i0 = Math.max(0, iE0 - 30), nPre = Math.round(PRE_S * FPS), nTr = Math.round(TRADE_S * FPS), nHold = Math.round(HOLD_S * FPS);
  const frames = nPre + nTr + nHold;
  const preT = (f) => { const x = i0 + (iE0 - i0) * (f / nPre), j = Math.floor(x); return j >= iE0 ? trade.entryT : Math.min(trade.entryT, K[j].t + (x - j) * sec); };
  const tOf = (f) => (f < nPre ? preT(f) : f < nPre + nTr ? trade.entryT + (trade.exitT - trade.entryT) * Math.pow((f - nPre) / nTr, 0.92) : trade.exitT);
  // bougie en cours de formation : o → bas/haut → c selon la fraction écoulée
  const at = (t) => {
    let i = K.findIndex((c) => c.t + sec > t); if (i < 0) i = K.length - 1;
    const c = K[i], fr = Math.max(0, Math.min(1, (t - c.t) / sec));
    const pts = c.c >= c.o ? [c.o, c.l, c.h, c.c] : [c.o, c.h, c.l, c.c], seg = fr * 3, j = Math.min(2, Math.floor(seg)), u = seg - j;
    const px = pts[j] + (pts[j + 1] - pts[j]) * u;
    const seen = pts.slice(0, j + 1).concat(px);
    return { i, fr, px, cur: { t: c.t, o: c.o, h: Math.max(...seen), l: Math.min(...seen), c: px } };
  };
  const iEntry = Math.max(0, K.findIndex((c) => c.t + sec > trade.entryT));
  const SPAN = 46; // bougies visibles
  let cam = null; // caméra lissée { x: index de droite, lo, hi }
  const cams = [];
  for (let f = 0; f < frames; f++) {
    const t = tOf(f), a = at(t), exited = t >= trade.exitT;
    const px = exited ? trade.exit : a.px;
    const right = a.i + a.fr + 7, from = Math.max(0, Math.floor(right - SPAN));
    let lo = Math.min(px, trade.entry), hi = Math.max(px, trade.entry);
    for (let i = from; i < a.i; i++) { lo = Math.min(lo, K[i].l); hi = Math.max(hi, K[i].h); }
    lo = Math.min(lo, a.cur.l); hi = Math.max(hi, a.cur.h);
    const pad = (hi - lo) * 0.18 || trade.entry * 0.001;
    const target = { x: right, lo: lo - pad, hi: hi + pad };
    cam = cam ? { x: cam.x + (target.x - cam.x) * 0.25, lo: cam.lo + (target.lo - cam.lo) * 0.12, hi: cam.hi + (target.hi - cam.hi) * 0.12 } : target;
    cams.push({ ...cam, t, a, px, exited });
  }
  const title = bigMask(handle ? handle.slice(0, 14) : `#${(NAME[trade.market] || trade.market).split(' ')[0]}`, 2.1);
  const res = bigMask(usd(trade.pnl, 0), 1.75);
  const resSub = bigMask(trade.reason === 'take profit' ? 'TAKE PROFIT' : trade.reason === 'stop loss' ? 'STOP LOSS' : 'CLOSED', 0.62);

  function frame(f) {
    const cv = new Canvas(W, H, C.bg), s = cams[f];
    const X = (i) => CHART.r - (s.x - i) * ((CHART.r - CHART.l) / SPAN);
    const Y = (v) => CHART.t + ((s.hi - v) / (s.hi - s.lo)) * (CHART.b - CHART.t);
    const cw = (CHART.r - CHART.l) / SPAN, bw = Math.max(2, cw * 0.62);
    // graduations de prix
    const raw = (s.hi - s.lo) / 9, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw);
    for (let v = Math.ceil(s.lo / step) * step; v <= s.hi; v += step) {
      const y = Y(v); cv.line(CHART.l, y, CHART.r, y, C.grid, 1);
      cv.text(fmtPx(v, d), W - 8, y - 7, { size: 13, color: C.mute, align: 'right' });
    }
    // heures
    const every = Math.max(1, Math.round((15 * 60) / sec));
    for (let i = Math.max(0, Math.floor(s.x - SPAN)); i < s.x; i++) {
      if (!K[i] || Math.round(K[i].t / sec) % every) continue; // heures rondes (quarts d'heure en 1 min)
      cv.text(hm(K[i].t), X(i), CHART.b + 10, { size: 13, color: C.mute, align: 'center' });
    }
    const entered = s.t >= trade.entryT;
    // zones objectif / stop depuis l'entrée
    if (entered) {
      const xa = Math.max(CHART.l, X(iEntry) - cw / 2), xb = Math.min(CHART.r, X(s.a.i) + cw * 5);
      const yE = Y(trade.entry), yT = Y(tp), yS = Y(trade.sl);
      cv.fillRect(xa, Math.min(yE, yT), xb - xa, Math.abs(yT - yE), C.tp, 0.9);
      cv.fillRect(xa, Math.min(yE, yS), xb - xa, Math.abs(yS - yE), C.sl, 0.9);
    }
    // bougies
    for (let i = Math.max(0, Math.floor(s.x - SPAN - 1)); i <= s.a.i; i++) {
      const c = i === s.a.i && !s.exited ? s.a.cur : K[i];
      if (!c) continue;
      const x = X(i), up = c.c >= c.o;
      cv.line(x, Y(c.h), x, Y(c.l), C.ink, 1);
      const y1 = Y(Math.max(c.o, c.c)), y2 = Y(Math.min(c.o, c.c));
      if (up) cv.fillRect(x - bw / 2, y1, bw, Math.max(1.5, y2 - y1), C.ink);
      else { cv.fillRect(x - bw / 2, y1, bw, Math.max(1.5, y2 - y1), C.ink); if (bw > 4 && y2 - y1 > 3) cv.fillRect(x - bw / 2 + 1.2, y1 + 1.2, bw - 2.4, y2 - y1 - 2.4, [40, 40, 40]); }
    }
    // flèches d'entrée et de sortie
    if (entered) {
      const x = X(iEntry), y = long ? Y(K[iEntry].l) + 12 : Y(K[iEntry].h) - 12;
      for (let j = 0; j < 9; j++) cv.line(x - j * 0.8, y + (long ? j : -j), x + j * 0.8, y + (long ? j : -j), C.blue, 1.6);
      cv.line(x, y + (long ? 8 : -8), x, y + (long ? 20 : -20), C.blue, 2.4);
      cv.text(long ? 'LONG' : 'SHORT', x, y + (long ? 24 : -40), { size: 13, color: C.ink, align: 'center' });
    }
    if (s.exited) {
      const iX = Math.max(0, K.findIndex((c) => c.t + sec > trade.exitT)), x = X(iX), y = Y(trade.exit) + (long ? -16 : 16);
      for (let j = 0; j < 9; j++) cv.line(x - j * 0.8, y - (long ? j : -j), x + j * 0.8, y - (long ? j : -j), C.exit, 1.6);
    }
    // ligne d'entrée + étiquette du gain
    if (entered) {
      const yE = Y(trade.entry), pnl = s.exited ? trade.pnl : pnlAt(s.px);
      cv.line(CHART.l, yE, CHART.r, yE, C.blue, 1.6);
      const txt = `${usd(pnl)} USD`, tw = cv.measure(txt, 'b', 15), lx = 96;
      cv.fillRect(lx, yE - 12, 26, 24, C.blue);
      cv.text(String(trade.n ?? ''), lx + 13, yE - 9, { style: 'b', size: 15, color: C.ink, align: 'center' });
      cv.fillRect(lx + 26, yE - 12, tw + 16, 24, C.blueDark); cv.line(lx + 26, yE - 12, lx + 42 + tw, yE - 12, C.blue, 1); cv.line(lx + 26, yE + 12, lx + 42 + tw, yE + 12, C.blue, 1); cv.line(lx + 42 + tw, yE - 12, lx + 42 + tw, yE + 12, C.blue, 1);
      cv.text(txt, lx + 34, yE - 9, { style: 'b', size: 15, color: pnl >= 0 ? C.gain : C.loss });
      cv.fillRect(CHART.r + 2, yE - 12, W - CHART.r - 4, 24, C.blue);
      cv.text(fmtPx(trade.entry, d), W - 8, yE - 9, { style: 'b', size: 15, color: C.ink, align: 'right' });
    }
    // prix actuel
    const yP = Y(s.px);
    cv.line(CHART.l, yP, CHART.r, yP, [120, 120, 120], 1, 3);
    cv.fillRect(CHART.r + 2, yP - 12, W - CHART.r - 4, 24, C.ink);
    cv.text(fmtPx(s.px, d), W - 8, yP - 9, { style: 'b', size: 15, color: [0, 0, 0], align: 'right' });
    // bandeau du haut et du bas
    cv.fillRect(0, 0, W, 64, [10, 10, 10]); cv.line(0, 64, W, 64, [40, 40, 40], 1);
    cv.text(`${NAME[trade.market] || trade.market} · ${data.interval}`, 18, 14, { style: 'b', size: 18, color: C.ink });
    cv.text(`${long ? 'LONG' : 'SHORT'} ${trade.n ?? ''} · ${trade.sid}`, 18, 39, { size: 13, color: C.mute, maxWidth: W - 160 });
    const dt = new Date(s.t * 1000), clock = `${dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'Europe/Paris' })} ${dt.toLocaleTimeString('en-GB', { timeZone: 'Europe/Paris' })}`;
    cv.text(clock, W - 18, 16, { size: 15, color: C.ink, align: 'right' });
    cv.text('Paris', W - 18, 39, { size: 13, color: C.mute, align: 'right' });
    // gros titre au début, résultat à la fin
    if (f < nPre + 8) drawMask(cv, title, W / 2, H * 0.42, C.ink, Math.min(1, (nPre + 8 - f) / 8));
    if (f >= nPre + nTr) {
      const g = Math.min(1, (f - nPre - nTr) / 6), col = win ? C.gain : C.loss;
      drawMask(cv, res, W / 2, H * 0.40, col, g);
      drawMask(cv, resSub, W / 2, H * 0.40 + res.h / 2 + 16, C.ink, g);
    }
    return cv.px;
  }
  return { frames, frame, png: (f) => { const cv = new Canvas(W, H, C.bg); frame(f).copy(cv.px); return cv.png(); } };
}

/** Tailles de sortie, de la plus belle à la plus légère. need : mémoire libre demandée avant de commencer, en Mo (ffmpeg en prend 90, 60 et 50). */
const SIZES = [{ out: [1080, 1920], need: 140 }, { out: [720, 1280], need: 100 }, { out: [540, 960], need: 80 }];

/**
 * Vidéo MP4 (Buffer) : images envoyées à ffmpeg, léger flou de mouvement, agrandies. Réglages d'x264 choisis pour la mémoire (v6.111) :
 * 90 Mo au lieu de 190 en 1080×1920, même image à l'œil, fichier de 5 Mo au lieu de 3.
 */
async function encodeReel(bin, reel, { blur = true, out: [ow, oh] = SIZES[0].out } = {}) {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'reel-'));
  const out = path.join(dir, 'reel.mp4');
  try {
    await new Promise((resolve, reject) => {
      const vf = `${blur ? "tmix=frames=3:weights='1 2 1'," : ''}scale=${ow}:${oh}:flags=lanczos,setsar=1,setdar=9/16,format=yuv420p`;
      const ff = spawn(bin, ['-hide_banner', '-loglevel', 'error', '-y', '-filter_threads', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
        '-vf', vf, '-c:v', 'libx264', '-preset', 'superfast', '-crf', '22', '-threads', '1', '-x264-params', 'rc-lookahead=0:sync-lookahead=0:bframes=0:ref=1',
        '-aspect', '9:16', '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'pipe'] });
      if (ff.pid) expendable(ff.pid);
      let err = '';
      ff.stderr.on('data', (x) => { err = (err + x).slice(-3000); });
      const timer = setTimeout(() => ff.kill('SIGKILL'), 240_000);
      ff.on('error', reject);
      ff.on('close', (code, signal) => { clearTimeout(timer); code === 0 ? resolve() : reject(Object.assign(new Error(`ffmpeg: ${signal || err.trim().split('\n').pop() || code}`), { killed: !!signal || code === null })); });
      ff.stdin.on('error', () => {});
      const room = () => new Promise((r) => { const go = () => { ff.stdin.off('drain', go).off('close', go); r(); }; ff.stdin.on('drain', go).on('close', go); });
      (async () => { for (let f = 0; f < reel.frames && !ff.stdin.destroyed; f++) if (!ff.stdin.write(Buffer.from(reel.frame(f)))) await room(); ff.stdin.end(); })().catch(reject);
    });
    return fs.readFileSync(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Vidéo d'un trade (Buffer MP4). level : 1re taille essayée (SIZES) ; une taille qui demande plus que la mémoire libre, ou que le système coupe, laisse la place à la suivante. */
async function makeReel(cfg, trade, { fetcher, account = '', handle = '', ffmpeg, level = 0, free = () => memory()?.free ?? Infinity, encode = encodeReel } = {}) {
  const bin = ffmpeg || await ensureFfmpeg(cfg);
  const data = await candlesFor(trade, fetcher);
  if (data.candles.length < 20) throw new Error('candles unavailable for this trade');
  const reel = prepareReel(trade, data, { account, handle });
  let why = null;
  for (const { out, need } of SIZES.slice(level)) {
    const left = free();
    if (left < need) { why ||= `not enough memory on the server (${left} MB free, ${need} needed)`; continue; }
    try { return await encode(bin, reel, { out }); } catch (err) {
      if (!err.killed) throw err;
      why = `${err.message}, server memory probably too low`;
    }
  }
  throw new Error(why || 'server memory too low for a video');
}

const NAME_CAP = (m) => (NAME[m] || m).replace(/\w\S*/g, (w) => w[0] + w.slice(1).toLowerCase());
const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let chain = Promise.resolve();
/**
 * Bot arrêté pendant qu'il préparait une vidéo (meta reelBusy encore là au démarrage) : mémoire probablement pleine, les suivantes partent d'une
 * taille plus petite, puis plus de vidéo du tout après trois arrêts. Une nouvelle version du bot repart de la belle taille.
 */
function recover(store, version) {
  const busy = store.getMeta('reelBusy'), was = store.getMeta('reelLevel');
  const level = (was?.version === version ? was.n : 0) + (busy ? 1 : 0);
  if (busy || (was && was.version !== version)) store.setMeta('reelLevel', { n: level, version });
  if (busy) {
    store.setMeta('reelBusy', null);
    console.warn(`[vidéo] bot arrêté pendant la vidéo ${busy.key} : ${SIZES[level] ? `les suivantes seront en ${SIZES[level].out.join('×')}` : 'plus de vidéo automatique avec cette version'}`);
  }
  return busy || null;
}
/**
 * Envoi automatique (REEL_AUTO=1) : une vidéo par trade gagnant fermé à l'objectif, une seule même si le trade est copié
 * sur plusieurs comptes (celui qui gagne le plus). items : [{ trade, account }]. Vidéos préparées une par une, en
 * arrière-plan (le passage du bot n'attend pas). Clés déjà envoyées gardées (meta reelSent) : pas de doublon.
 */
function autoSend(cfg, store, channel, items, { make = makeReel } = {}) {
  const best = new Map(), level = store.getMeta('reelLevel')?.n || 0;
  for (const it of items) {
    const t = it.trade;
    if (!(t && t.reason === 'take profit' && t.pnl > 0 && t.exitT && SYMBOL[t.market])) continue;
    const k = `${t.market}:${t.sid}:${t.entryT}`;
    if (!best.has(k) || best.get(k).trade.pnl < t.pnl) best.set(k, it);
  }
  const sent = store.getMeta('reelSent') || [];
  const todo = [...best].filter(([k]) => !sent.includes(k));
  if (!todo.length || !SIZES[level]) return chain;
  store.setMeta('reelSent', [...sent, ...todo.map(([k]) => k)].slice(-300));
  for (const [k, { trade: t, account }] of todo) {
    chain = chain.then(async () => {
      store.setMeta('reelBusy', { key: k, at: Date.now() });
      const mp4 = await make(cfg, t, { account, level }).finally(() => store.setMeta('reelBusy', null));
      const cap = `🎬 <b>${esc(NAME_CAP(t.market))}</b> · ${t.side} · take profit <b>${usd(t.pnl, 0)}</b>${account ? ` · ${esc(account)}` : ''}\n<i>Simulated account: no real money.</i>`;
      await channel.sendVideo(mp4, cap);
      require('./discord').sendReel(cfg, store, mp4, `🎬 **${NAME_CAP(t.market)}** · ${t.side} · take profit **${usd(t.pnl, 0)}**\n*Simulated account: no real money.*`, t.market);
      store.setMeta('reelLast', { at: Date.now(), key: k, ok: true });
      console.log(`[vidéo] trade ${k} envoyé (${Math.round(mp4.length / 1024)} Ko)`);
    }).catch((err) => { store.setMeta('reelLast', { at: Date.now(), key: k, ok: false, error: String(err.message).slice(0, 200) }); console.warn(`[vidéo] trade ${k} : ${err.message}`); });
  }
  return chain;
}

module.exports = { SIZES, makeReel, prepareReel, encodeReel, candlesFor, intervalFor, autoSend, recover };
