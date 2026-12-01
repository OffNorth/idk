#!/usr/bin/env node
/**
 * Stop serré, objectif lointain (idée de l'utilisateur, 30/11/2026 : « 1 000 € × 10, stop 0,1 %, objectif 1 % ») : test propre.
 *   Marchés : or XAU/USD 5 min 2009–2026 (HistData), QQQ et SPY 1 min séance de New York 2024–2026 (Polygon),
 *             EUR/USD 5 min 2024–2026 (Polygon), BTC et ETH 5 min 2020–2026, SOL 5 min sept. 2020–2026 (Binance).
 *   ONLY=SOL npm run rr : un seul marché. TRAIL=1 : stop suiveur (TSL) au lieu de l'objectif fixe.
 *   Entrées : A. au hasard (référence), B. au hasard dans le sens de la tendance journalière (clôture > EMA 50 > EMA 200),
 *             C. cassure du range des 30 premières minutes de New York (or, QQQ, SPY, crypto) / de Londres (EUR/USD),
 *             D. 1re cassure du plus haut / bas de la veille, dans le sens de la tendance.
 *   Sorties : stop S %, objectif T % (du prix), fin au plus tard en fin de journée (séance pour QQQ / SPY) ;
 *             stop prioritaire si la même bougie touche les deux.
 *   Coûts aller-retour + glissement sur les stops (en % du prix) : or 0,01 + 0,01, QQQ / SPY 0,02 + 0,01, EUR/USD 0,005 + 0,005,
 *             crypto 0,10 + 0,02 (frais « taker » Binance futures).
 *   npm run rr
 */
const fs = require('fs');
const path = require('path');
const { aggregate } = require('./src/history');
const { polygonBars } = require('./src/polygon');
const { nySession } = require('./src/oanda');
const { loadKlines } = require('./src/crypto4h');

const CACHE = path.join(__dirname, 'data', 'research');
const DAY = 86400;
const Y = (y) => Date.UTC(y, 0, 1) / 1000;
const offC = new Map();
const nyOff = (t) => { const d = Math.floor(t / DAY); if (!offC.has(d)) { const s = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(new Date((d * DAY + 61200) * 1000)).find((p) => p.type === 'timeZoneName').value; offC.set(d, (Number((s.match(/GMT([+-]\d+)/) || [])[1]) || -5) * 3600); } return offC.get(d); };
const nyMin = (t) => Math.floor(((t + nyOff(t)) % DAY + DAY) % DAY / 60); // minute de la journée, heure de New York
const nyDay = (t) => Math.floor((t + nyOff(t)) / DAY);
const utcMin = (t) => Math.floor((t % DAY) / 60);

const COMBOS = [[0.2, 1], [0.2, 2], [0.3, 1], [0.3, 2], [0.3, 3], [0.5, 1]];

/** Tendance journalière de la veille par jour (clé = jour), +1 / −1 / 0. */
function trendByDay(bars, dayOf) {
  const days = [];
  for (const b of bars) { const d = dayOf(b.t); const cur = days[days.length - 1]; if (cur && cur.d === d) { cur.c = b.c; cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); } else days.push({ d, c: b.c, h: b.h, l: b.l }); }
  const k50 = 2 / 51, k200 = 2 / 201; let e50 = days[0]?.c, e200 = days[0]?.c;
  const tr = new Map(), prev = new Map();
  days.forEach((x, i) => {
    if (i) { const p = days[i - 1]; prev.set(x.d, { h: p.h, l: p.l }); }
    tr.set(x.d + 0, i >= 200 ? (days[i - 1].c > e50 && e50 > e200 ? 1 : days[i - 1].c < e50 && e50 < e200 ? -1 : 0) : 0);
    e50 = x.c * k50 + e50 * (1 - k50); e200 = x.c * k200 + e200 * (1 - k200);
  });
  return { tr, prev };
}

/** Résultat d'une entrée au prix e à l'indice i (sens dir) : % du prix, avant coûts. */
function exitOf(b, i, dir, e, sl, tp, dayOf) {
  const S = e * (1 - (dir * sl) / 100), T = e * (1 + (dir * tp) / 100), d0 = dayOf(b[i].t);
  for (let j = i + 1; j < b.length; j++) {
    if (dayOf(b[j].t) !== d0) return { pct: dir * (b[j - 1].c / e - 1) * 100, kind: 'time' };
    if (dir > 0 ? b[j].l <= S : b[j].h >= S) return { pct: -sl, kind: 'stop' };
    if (dir > 0 ? b[j].h >= T : b[j].l <= T) return { pct: tp, kind: 'target' };
  }
  return { pct: dir * (b[b.length - 1].c / e - 1) * 100, kind: 'time' };
}

/**
 * Sortie avec stop suiveur (TSL) : stop initial sl %, puis, dès que le gain atteint act × le risque, stop à trail % sous
 * le meilleur cours (au-dessus pour une vente) ; le stop ne recule jamais. Sortie au stop ou après maxDays jour(s)
 * (fin de journée du dernier jour). Bougie qui touche le stop : sortie au stop (prudent : le meilleur cours de la
 * bougie compte seulement pour les bougies suivantes).
 */
function exitTrail(b, i, dir, e, sl, trail, act, maxDays, dayOf) {
  let stop = e * (1 - (dir * sl) / 100), best = e; const d0 = dayOf(b[i].t);
  for (let j = i + 1; j < b.length; j++) {
    if (dayOf(b[j].t) - d0 >= maxDays) return { pct: dir * (b[j - 1].c / e - 1) * 100, kind: 'time' };
    if (dir > 0 ? b[j].l <= stop : b[j].h >= stop) return { pct: dir * (stop / e - 1) * 100, kind: dir * (stop / e - 1) * 100 > 0 ? 'trail' : 'stop' };
    best = dir > 0 ? Math.max(best, b[j].h) : Math.min(best, b[j].l);
    if (dir * (best / e - 1) * 100 >= act * sl) { const ts = best * (1 - (dir * trail) / 100); stop = dir > 0 ? Math.max(stop, ts) : Math.min(stop, ts); }
  }
  return { pct: dir * (b[b.length - 1].c / e - 1) * 100, kind: 'time' };
}

/** Signaux d'entrée : [{ i, dir, e }] (entrée à la clôture de la bougie i, ou au niveau cassé). */
function signals(name, b, M) {
  const { tr, prev } = trendByDay(b, M.dayOf);
  let seed = 12345; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = [];
  if (name === 'A' || name === 'B') {
    let lastH = -1;
    for (let i = 0; i < b.length; i++) {
      const h = Math.floor(b[i].t / 3600);
      if (h === lastH || !M.active(b[i].t)) continue; lastH = h;
      let dir = rnd() < 0.5 ? 1 : -1;
      if (name === 'B') { dir = tr.get(M.dayOf(b[i].t)) || 0; if (!dir) continue; }
      out.push({ i, dir, e: b[i].c });
    }
  } else if (name === 'C') {
    // range des 30 premières minutes de la séance (M.open = minute d'ouverture, M.minOf = horloge), 1re cassure ensuite
    let day = null, hi = -Infinity, lo = Infinity, done = false;
    for (let i = 0; i < b.length; i++) {
      const d = M.dayOf(b[i].t), m = M.minOf(b[i].t);
      if (d !== day) { day = d; hi = -Infinity; lo = Infinity; done = false; }
      if (m >= M.open && m < M.open + 30) { hi = Math.max(hi, b[i].h); lo = Math.min(lo, b[i].l); continue; }
      if (done || m < M.open + 30 || m > M.open + 240 || !(hi > lo)) continue;
      if (b[i].h > hi) { out.push({ i, dir: 1, e: Math.max(hi, b[i].o) }); done = true; } else if (b[i].l < lo) { out.push({ i, dir: -1, e: Math.min(lo, b[i].o) }); done = true; }
    }
  } else if (name === 'D') {
    let day = null, done = false;
    for (let i = 0; i < b.length; i++) {
      const d = M.dayOf(b[i].t); if (d !== day) { day = d; done = false; }
      const p = prev.get(d), t0 = tr.get(d) || 0; if (done || !p || !t0 || !M.active(b[i].t)) continue;
      if (t0 > 0 && b[i].h > p.h && b[i].o <= p.h) { out.push({ i, dir: 1, e: p.h }); done = true; }
      if (t0 < 0 && b[i].l < p.l && b[i].o >= p.l) { out.push({ i, dir: -1, e: p.l }); done = true; }
    }
  }
  return out;
}

(async () => {
  const nyActive = (t) => { const m = nyMin(t); return m >= 570 && m < 960; };
  const MK = [];
  const gold = JSON.parse(fs.readFileSync(path.join(CACHE, 'xauusd-5m.json'), 'utf8')).map(([t, o, h, l, c]) => ({ t, o, h, l, c }));
  MK.push({ id: 'Or XAU/USD 5 min', b: gold, cost: 0.01, slip: 0.01, dayOf: (t) => Math.floor(t / DAY), active: nyActive, minOf: nyMin, open: 570,
    per: [['2009–12', Y(2009), Y(2013)], ['2013–16', Y(2013), Y(2017)], ['2017–19', Y(2017), Y(2020)], ['2020–23', Y(2020), Y(2024)], ['2024–26', Y(2024), Infinity]] });
  for (const tk of ['QQQ', 'SPY']) {
    const b = nySession(await polygonBars(CACHE, tk, 1, '2024-11-18', { maxAgeH: Infinity })).filter((x) => x.c > 0);
    MK.push({ id: `${tk} 1 min (séance NY)`, b, cost: 0.02, slip: 0.01, dayOf: nyDay, active: nyActive, minOf: nyMin, open: 570, per: [['nov. 24–nov. 25', 0, Y(2025) + 320 * DAY], ['nov. 25–nov. 26', Y(2025) + 320 * DAY, Infinity]] });
  }
  const eu = (await polygonBars(CACHE, 'C:EURUSD', 5, '2024-11-18', { maxAgeH: Infinity })).filter((x) => x.c > 0);
  MK.push({ id: 'EUR/USD 5 min', b: eu, cost: 0.005, slip: 0.005, dayOf: (t) => Math.floor(t / DAY), active: (t) => { const m = utcMin(t); return m >= 420 && m < 1020; }, minOf: utcMin, open: 420,
    per: [['nov. 24–nov. 25', 0, Y(2025) + 320 * DAY], ['nov. 25–nov. 26', Y(2025) + 320 * DAY, Infinity]] });
  // Solana (30/11/2026) : frais « taker » (0,05 % par côté) ou entrée en ordre limite « maker » (0,02 %) + sortie taker ;
  // plus volatil que le BTC → aussi des stops plus larges
  const sol = loadKlines('SOLUSDT', '5m');
  const SOLC = [[0.2, 1], [0.2, 2], [0.3, 2], [0.3, 3], [0.5, 2], [0.5, 3], [1, 3], [1, 5]];
  const solPer = [['sept. 20–21', Y(2020), Y(2022)], ['2022–23', Y(2022), Y(2024)], ['2024–26', Y(2024), Infinity]];
  MK.push({ id: 'SOL 5 min (taker)', b: sol, cost: 0.1, slip: 0.02, combos: SOLC, dayOf: (t) => Math.floor(t / DAY), active: nyActive, minOf: nyMin, open: 570, per: solPer });
  MK.push({ id: 'SOL 5 min (maker)', b: sol, cost: 0.07, slip: 0.02, combos: SOLC, dayOf: (t) => Math.floor(t / DAY), active: nyActive, minOf: nyMin, open: 570, per: solPer });
  for (const s of ['BTCUSDT', 'ETHUSDT']) {
    const b = loadKlines(s, '5m');
    MK.push({ id: `${s.slice(0, 3)} 5 min`, b, cost: 0.1, slip: 0.02, dayOf: (t) => Math.floor(t / DAY), active: nyActive, minOf: nyMin, open: 570,
      per: [['2020–21', Y(2020), Y(2022)], ['2022–23', Y(2022), Y(2024)], ['2024–26', Y(2024), Infinity]] });
  }
  const NAMES = { A: 'A. hasard', B: 'B. hasard dans la tendance', C: 'C. cassure du range d’ouverture', D: 'D. cassure de la veille (tendance)' };
  const best = [];
  for (const M of MK.filter((x) => !process.env.ONLY || x.id.includes(process.env.ONLY))) {
    console.log(`\n=== ${M.id} : ${M.b.length} bougies, ${new Date(M.b[0].t * 1000).toISOString().slice(0, 10)} → ${new Date(M.b[M.b.length - 1].t * 1000).toISOString().slice(0, 10)} · coûts ${M.cost} % + glissement ${M.slip} % sur les stops ===`);
    for (const sn of process.env.TRAIL ? ['A', 'C', 'D'] : ['A', 'B', 'C', 'D']) {
      const sig = signals(sn, M.b, M);
      console.log(`-- ${NAMES[sn]} (${sig.length} entrées)`);
      if (process.env.TRAIL) {
        const SL = M.trailSl || [0.3, 0.5, 1];
        for (const sl of SL) for (const trail of [0.5, 1, 2]) for (const act of [0, 1]) for (const maxDays of [1, 3]) {
          const rs = sig.map((x) => { const r = exitTrail(M.b, x.i, x.dir, x.e, sl, trail, act, maxDays, M.dayOf); const net = r.pct - M.cost - (r.kind === 'stop' || r.kind === 'trail' ? M.slip : 0); return { t: M.b[x.i].t, R: net / sl, kind: r.kind }; });
          const parts = M.per.map(([, a, b]) => { const l = rs.filter((r) => r.t >= a && r.t < b); return l.length ? l.reduce((q, r) => q + r.R, 0) / l.length : NaN; });
          const all = rs.reduce((q, r) => q + r.R, 0) / Math.max(1, rs.length);
          const wins = rs.filter((r) => r.R > 0).length / Math.max(1, rs.length);
          let streak = 0, worst = 0; for (const r of rs) { streak = r.R < 0 ? streak + 1 : 0; worst = Math.max(worst, streak); }
          const big = rs.length ? Math.max(...rs.map((r) => r.R)) : 0;
          const allPos = parts.every((p) => !(p <= 0));
          const name = `stop ${sl} %, suiveur ${trail} %${act ? ' après +1 R' : ' tout de suite'}, ${maxDays} j max`;
          if (allPos && rs.length >= 100) best.push({ m: M.id, s: NAMES[sn], name, all, parts, n: rs.length, wins, worst });
          console.log(`   ${allPos ? '✅' : '  '} ${name.padEnd(46)} ${(all >= 0 ? '+' : '') + all.toFixed(2)} R · gagnants ${(wins * 100).toFixed(0).padStart(2)} % · plus gros gain ${big.toFixed(1)} R · pire série ${String(worst).padStart(3)} · ${parts.map((p) => (Number.isFinite(p) ? (p >= 0 ? '+' : '') + p.toFixed(2) : '—')).join(' / ')}`);
        }
        continue;
      }
      for (const [sl, tp] of M.combos || COMBOS) {
        const rs = sig.map((x) => { const r = exitOf(M.b, x.i, x.dir, x.e, sl, tp, M.dayOf); const net = r.pct - M.cost - (r.kind === 'stop' ? M.slip : 0); return { t: M.b[x.i].t, R: net / sl, kind: r.kind }; });
        const parts = M.per.map(([, a, b]) => { const l = rs.filter((r) => r.t >= a && r.t < b); return l.length ? l.reduce((s, r) => s + r.R, 0) / l.length : NaN; });
        const all = rs.reduce((s, r) => s + r.R, 0) / Math.max(1, rs.length);
        const wins = rs.filter((r) => r.kind === 'target').length / Math.max(1, rs.length);
        let streak = 0, worst = 0; for (const r of rs) { streak = r.R < 0 ? streak + 1 : 0; worst = Math.max(worst, streak); }
        const allPos = parts.every((p) => !(p <= 0));
        if (allPos && rs.length >= 100) best.push({ m: M.id, s: NAMES[sn], sl, tp, all, parts, n: rs.length, wins, worst });
        console.log(`   ${allPos ? '✅' : '  '} stop ${sl} % / objectif ${tp} % : ${(all >= 0 ? '+' : '') + all.toFixed(2)} R par trade · objectif touché ${(wins * 100).toFixed(0).padStart(2)} % · pire série de pertes ${String(worst).padStart(3)} · par période ${parts.map((p) => (Number.isFinite(p) ? (p >= 0 ? '+' : '') + p.toFixed(2) : '—')).join(' / ')}`);
      }
    }
  }
  console.log('\n=== Positif sur CHAQUE période, après coûts (≥ 100 trades) ===');
  for (const x of best.sort((a, b) => b.all - a.all)) console.log(`   ${x.m.padEnd(22)} ${x.s.padEnd(36)} ${x.name || `stop ${x.sl} % / objectif ${x.tp} %`} : ${x.all >= 0 ? '+' : ''}${x.all.toFixed(2)} R (${x.n} trades, ${(x.wins * 100).toFixed(0)} % gagnants, pire série ${x.worst}) · ${x.parts.map((p) => (Number.isFinite(p) ? p.toFixed(2) : '—')).join(' / ')}`);
  if (!best.length) console.log('   aucun');
  console.log('\n✅ = positif sur chaque période après coûts');
})();
