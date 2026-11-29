/**
 * Stratégies du livre « Volume Profile – The Insider's Guide to Trading » (Trader Dale), traduites en règles
 * programmables pour les tester (npm run dale, 29/11/2026). Bougies d'analyse 30 min construites à partir des 5 min ;
 * le profil de volume (prix au plus gros volume, « POC ») est calculé sur les bougies 5 min de la zone.
 * Toutes les entrées sont des ORDRES LIMITES au niveau, au premier retour du prix (le livre : « pas besoin de confirmation »).
 * Stop et objectif intraday : le livre conseille 10 à 20 % de l'ATR journalier → ici stop = SL_F × ATR journalier (14 j),
 * objectif = RR × stop.
 *   VP1 accumulation : zone de rotation (≥ 6 bougies 30 min dans un range ≤ 0,5 ATR journalier), puis sortie franche
 *       (clôture au-delà du range d'au moins sa hauteur, en ≤ 6 bougies) → achat / vente au POC de la zone, dans le sens
 *       de la sortie.
 *   VP2 tendance : mouvement d'au moins 1,5 ATR journalier en ≤ 16 bougies, nouveau plus haut / bas ensuite → POC de la
 *       jambe de tendance, entrée dans le sens de la tendance au premier retour.
 *   VP3 rejet : bougie 30 min à longue mèche (mèche ≥ 60 % de la bougie, bougie ≥ 0,35 ATR journalier) au plus bas /
 *       haut des 20 bougies → POC des 5 min de cette bougie, entrée dans le sens du rejet.
 *   PA1 support ↔ résistance : niveau touché au moins 2 fois (sommets / creux locaux à ±0,05 ATR), cassé en clôture →
 *       entrée au retour, rôle inversé.
 *   PA2 open drive : range calme (≥ 6 bougies, ≤ 0,5 ATR) puis grosse bougie (corps ≥ 0,35 ATR) qui en sort ; après
 *       2 bougies au-delà, entrée au retour à l'ouverture de la grosse bougie, dans son sens.
 *   PA6 plus haut / bas de la veille : cassé, puis 2 clôtures 30 min au-delà → entrée au retour, rôle inversé.
 * Un niveau ne sert qu'une fois et expire au bout de 5 jours ; une position à la fois par stratégie ; sortie au plus tard
 * après 1 jour (48 bougies 30 min).
 */
const DAY = 86400;

/** 5 min → 30 min (avec la liste des 5 min de chaque bougie). */
function to30(b5) {
  const out = [];
  for (const b of b5) {
    const t = Math.floor(b.t / 1800) * 1800;
    const cur = out[out.length - 1];
    if (cur && cur.t === t) { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v || 0; cur.sub.push(b); }
    else out.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0, sub: [b] });
  }
  return out;
}

/** ATR journalier (14 j) connu à chaque bougie 30 min (jours UTC, valeur de la veille). */
function dailyAtr(b30) {
  const days = [];
  for (const b of b30) { const d = Math.floor(b.t / DAY); const cur = days[days.length - 1]; if (cur && cur.d === d) { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; } else days.push({ d, o: b.o, h: b.h, l: b.l, c: b.c }); }
  const atr = new Map(); let a = 0;
  days.forEach((x, i) => { const tr = i ? Math.max(x.h - x.l, Math.abs(x.h - days[i - 1].c), Math.abs(x.l - days[i - 1].c)) : x.h - x.l; a = i < 14 ? (a * i + tr) / (i + 1) : (a * 13 + tr) / 14; atr.set(x.d + 1, i >= 13 ? a : NaN); });
  const prev = new Map(days.map((x, i) => [x.d + 1, i ? { h: x.h, l: x.l } : null]));
  return { atrOf: (t) => atr.get(Math.floor(t / DAY)) ?? NaN, prevDay: (t) => prev.get(Math.floor(t / DAY)) || null };
}

/** POC (prix au plus gros volume) d'une liste de bougies 5 min. */
function poc(sub) {
  let lo = Infinity, hi = -Infinity;
  for (const b of sub) { lo = Math.min(lo, b.l); hi = Math.max(hi, b.h); }
  if (!(hi > lo)) return sub.length ? sub[0].c : NaN;
  const N = 30, bins = new Float64Array(N), w = (hi - lo) / N;
  for (const b of sub) {
    const v = b.v || 1; const a = Math.floor((b.l - lo) / w), z = Math.min(N - 1, Math.floor((b.h - lo) / w));
    for (let k = Math.max(0, a); k <= z; k++) bins[k] += v / (z - a + 1);
  }
  let best = 0; for (let k = 1; k < N; k++) if (bins[k] > bins[best]) best = k;
  return lo + (best + 0.5) * w;
}

/** Niveaux armés par chaque stratégie : [{ t (à partir de), level, dir, sid }]. */
function findLevels(b30, D, which) {
  const L = [];
  const n = b30.length;
  const range = (i, k) => { let h = -Infinity, l = Infinity; for (let j = i - k + 1; j <= i; j++) { h = Math.max(h, b30[j].h); l = Math.min(l, b30[j].l); } return { h, l }; };
  for (let i = 30; i < n - 1; i++) {
    const A = D.atrOf(b30[i].t); if (!(A > 0)) continue;
    const b = b30[i];
    // VP1 accumulation + PA2 open drive : range calme sur les 6 bougies avant i, puis sortie à i
    if (which.has('VP1') || which.has('PA2')) {
      const z = range(i - 1, 6);
      if (z.h - z.l <= 0.5 * A) {
        const up = b.c > z.h + (z.h - z.l) * (which.has('VP1') ? 1 : 0) ? 1 : b.c < z.l - (z.h - z.l) ? -1 : 0;
        if (which.has('VP1') && up) L.push({ t: b.t + 1800, level: poc(b30.slice(i - 6, i).flatMap((x) => x.sub)), dir: up, sid: 'VP1', exp: b.t + 5 * DAY });
        const body = b.c - b.o;
        if (which.has('PA2') && Math.abs(body) >= 0.35 * A && ((body > 0 && b.c > z.h) || (body < 0 && b.c < z.l))) {
          const dir = body > 0 ? 1 : -1;
          if (i + 2 < n && (dir > 0 ? Math.min(b30[i + 1].c, b30[i + 2].c) > b.o : Math.max(b30[i + 1].c, b30[i + 2].c) < b.o)) L.push({ t: b30[i + 2].t + 1800, level: b.o, dir, sid: 'PA2', exp: b.t + 5 * DAY });
        }
      }
    }
    // VP2 tendance : jambe ≥ 1,5 ATR en ≤ 16 bougies finissant à i, nouveau plus haut / bas à i
    if (which.has('VP2') && i >= 16) {
      const leg = range(i, 16); const s = b30[i - 15].o;
      const up = b.c - s >= 1.5 * A && b.h >= leg.h ? 1 : s - b.c >= 1.5 * A && b.l <= leg.l ? -1 : 0;
      if (up && !(L.length && L[L.length - 1].sid === 'VP2' && b.t - L[L.length - 1].t < 8 * 1800)) L.push({ t: b.t + 1800, level: poc(b30.slice(i - 15, i + 1).flatMap((x) => x.sub)), dir: up, sid: 'VP2', exp: b.t + 5 * DAY });
    }
    // VP3 rejet : longue mèche au plus bas / haut des 20 bougies
    if (which.has('VP3')) {
      const r = b.h - b.l; const z = range(i - 1, 20);
      if (r >= 0.35 * A) {
        const lowW = Math.min(b.o, b.c) - b.l, highW = b.h - Math.max(b.o, b.c);
        if (lowW >= 0.6 * r && b.l <= z.l) L.push({ t: b.t + 1800, level: poc(b.sub), dir: 1, sid: 'VP3', exp: b.t + 5 * DAY });
        if (highW >= 0.6 * r && b.h >= z.h) L.push({ t: b.t + 1800, level: poc(b.sub), dir: -1, sid: 'VP3', exp: b.t + 5 * DAY });
      }
    }
    // PA6 plus haut / bas de la veille cassé, 2 clôtures au-delà
    if (which.has('PA6') && i >= 2) {
      const p = D.prevDay(b.t);
      if (p && Math.floor(b30[i - 2].t / DAY) === Math.floor(b.t / DAY)) {
        const okUp = b30[i - 1].c > p.h && b.c > p.h && b30[i - 2].c <= p.h;
        const okDn = b30[i - 1].c < p.l && b.c < p.l && b30[i - 2].c >= p.l;
        if (okUp) L.push({ t: b.t + 1800, level: p.h, dir: 1, sid: 'PA6', exp: (Math.floor(b.t / DAY) + 1) * DAY });
        if (okDn) L.push({ t: b.t + 1800, level: p.l, dir: -1, sid: 'PA6', exp: (Math.floor(b.t / DAY) + 1) * DAY });
      }
    }
    // PA1 support ↔ résistance : sommets / creux locaux (2 bougies de chaque côté) des 5 derniers jours touchés ≥ 2 fois
    if (which.has('PA1') && i >= 250 && i % 2 === 0) {
      const piv = [];
      for (let j = i - 240; j < i - 3; j++) {
        const x = b30[j];
        if (x.h >= b30[j - 1].h && x.h >= b30[j - 2].h && x.h >= b30[j + 1].h && x.h >= b30[j + 2].h) piv.push({ p: x.h, j });
        if (x.l <= b30[j - 1].l && x.l <= b30[j - 2].l && x.l <= b30[j + 1].l && x.l <= b30[j + 2].l) piv.push({ p: x.l, j });
      }
      const tol = 0.05 * A;
      for (const a of piv) {
        const touches = piv.filter((q) => Math.abs(q.p - a.p) <= tol && Math.abs(q.j - a.j) > 3).length + 1;
        if (touches < 2) continue;
        // cassé en clôture à i (et pas avant depuis la dernière touche)
        const last = Math.max(...piv.filter((q) => Math.abs(q.p - a.p) <= tol).map((q) => q.j));
        let before = false; for (let j = last + 1; j < i; j++) if ((b30[j].c - a.p) * (b30[j - 1].c - a.p) < 0) { before = true; break; }
        if (before) continue;
        const dir = b.c > a.p + tol && b30[i - 1].c <= a.p + tol ? 1 : b.c < a.p - tol && b30[i - 1].c >= a.p - tol ? -1 : 0;
        if (dir && !L.some((x) => x.sid === 'PA1' && Math.abs(x.level - a.p) <= tol && b.t - x.t < 5 * DAY)) L.push({ t: b.t + 1800, level: a.p, dir, sid: 'PA1', exp: b.t + 5 * DAY });
      }
    }
  }
  return L.sort((x, y) => x.t - y.t);
}

/**
 * Exécution sur les bougies 5 min : ordre limite au niveau, au premier contact (dans le délai) ; stop / objectif ;
 * sortie au bout de maxSec. Une position à la fois par stratégie. cost : frais aller-retour en % du prix.
 */
function execute(b5, levels, D, { slF = 0.15, rr = 1, cost = 0.02, maxSec = DAY } = {}) {
  const trades = []; const busyUntil = {};
  let k0 = 0;
  for (const L of levels) {
    if ((busyUntil[L.sid] || 0) > L.t) continue;
    const A = D.atrOf(L.t); if (!(A > 0)) continue;
    const risk = slF * A;
    while (k0 < b5.length && b5[k0].t < L.t) k0++;
    // le niveau ne doit pas être déjà « derrière » : on attend un retour (achat : prix au-dessus du niveau au départ)
    let k = k0; if (k >= b5.length) break;
    if (L.dir > 0 ? b5[k].o <= L.level : b5[k].o >= L.level) continue;
    let entryK = -1;
    for (; k < b5.length && b5[k].t < L.exp; k++) if (L.dir > 0 ? b5[k].l <= L.level : b5[k].h >= L.level) { entryK = k; break; }
    if (entryK < 0) continue;
    const e = L.level, sl = e - L.dir * risk, tp = e + L.dir * rr * risk; let exit = null, j = entryK;
    // même bougie : stop prioritaire si la bougie dépasse aussi le stop
    for (; j < b5.length && b5[j].t < b5[entryK].t + maxSec; j++) {
      const x = b5[j];
      if (L.dir > 0 ? x.l <= sl : x.h >= sl) { exit = sl; break; }
      if (j > entryK && (L.dir > 0 ? x.h >= tp : x.l <= tp)) { exit = tp; break; }
    }
    if (exit === null) { j = Math.min(b5.length - 1, j - 1); exit = b5[j].c; }
    const pnlPct = L.dir * (exit / e - 1) * 100 - cost;
    trades.push({ sid: L.sid, side: L.dir > 0 ? 'long' : 'short', entry: e, initSl: sl, sl, entryT: b5[entryK].t, exitT: b5[j].t + 300, exit, pnlPct, r: pnlPct / ((risk / e) * 100) });
    busyUntil[L.sid] = b5[j].t + 300;
  }
  return trades;
}

module.exports = { to30, dailyAtr, poc, findLevels, execute };
