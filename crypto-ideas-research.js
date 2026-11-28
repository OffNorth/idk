#!/usr/bin/env node
/**
 * Nouvelles stratégies crypto pour les marchés baissiers (npm run crypto-ideas, 28/11/2026), BTC + ETH (réglage) et
 * 9 autres cryptos (contrôle), nos coûts (0,07 % par côté) + funding réel :
 *   A. Cassure vers le bas (règles de l'ami, ventes) seulement en tendance journalière baissière (EMA 50 < EMA 200 la veille).
 *   B. Rebond après une chute brutale : bougie 4 h rouge de plus de k ATR avec un delta / volume très négatif (z < −2),
 *      achat à l'ouverture suivante, objectif 1 R (ou 1,5 R), stop 1,5 ATR, 12 bougies au plus.
 *   C. Tendance journalière : au-dessus de la SMA 200 jours → achat, en dessous → vente ; sortie au croisement inverse,
 *      stop 3 ATR(4 h × 6 ≈ jour) ; 30 jours au plus.
 */
const { loadKlines, loadFunding, backtestFriend, simGeneric, features4h } = require('./src/crypto4h');
const Y = (y) => Date.UTC(y, 0, 1) / 1000;
const st = (l) => ({ n: l.length, r: l.length ? l.reduce((a, t) => a + t.r, 0) / l.length : NaN, w: l.length ? (l.filter((t) => t.r > 0).length / l.length) * 100 : NaN });
const f = (s) => (s.n ? `${s.r >= 0 ? '+' : ''}${s.r.toFixed(2)} R (${s.n}, ${s.w.toFixed(0)} %)` : '—');
const MAIN = ['BTCUSDT', 'ETHUSDT'], OTHER = ['SOLUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LTCUSDT', 'LINKUSDT', 'DOTUSDT', 'BCHUSDT', 'AVAXUSDT'];
const D = {}; for (const s of [...MAIN, ...OTHER]) { try { const bars = loadKlines(s); if (bars.length > 1500) D[s] = { bars, funding: loadFunding(s), ft: features4h(bars) }; } catch { /* rien */ } }
const ideas = {
  'A. ventes de cassure en tendance baissière': (s) => { const { bars, funding, ft } = D[s]; return backtestFriend(bars, { side: 'short', funding }).filter((t) => { const i = bars.findIndex((b) => b.t >= t.entryT) - 1; const d = ft.dIdx[i]; return d >= 200 && ft.e50[d] < ft.e200[d]; }); },
  ...Object.fromEntries([[2, 1], [3, 1], [3, 1.5]].map(([k, tg]) => [`B. rebond après chute > ${k} ATR, objectif ${tg} R`, (s) => { const { bars, funding, ft } = D[s];
    return simGeneric(bars, (i) => { const b = bars[i]; if (i < 120) return null; return b.c < b.o && (b.o - b.c) > k * ft.atr[i] && ft.zD[i] < -2 ? { dir: 1, risk: 1.5 * ft.atr[i], target: tg, maxBars: 12 } : null; }, { funding }); }])),
  ...Object.fromEntries([['achats + ventes', 0], ['achats', 1], ['ventes', -1]].map(([nm, only]) => [`C. tendance journalière SMA 200, ${nm}`, (s) => { const { bars, funding, ft } = D[s];
    const side = (i) => { const d = ft.dIdx[i]; if (d < 200 || !Number.isFinite(ft.sma200[d])) return 0; return ft.dCloses[d].c > ft.sma200[d] ? 1 : -1; };
    return simGeneric(bars, (i) => { const sd = side(i); if (!sd || (only && sd !== only)) return null; const isDayEnd = Math.floor(bars[i + 1].t / 86400) !== Math.floor(bars[i].t / 86400); if (!isDayEnd || side(i - 6) === sd) return null; return { dir: sd, risk: 3 * 6 * ft.atr[i] / Math.sqrt(6), maxBars: 180, exit: (j, dir) => side(j) === -dir }; }, { funding }); }])),
};
for (const [nm, fn] of Object.entries(ideas)) {
  const main = MAIN.flatMap(fn), other = OTHER.filter((s) => D[s]).flatMap(fn);
  console.log(`\n${nm}`);
  console.log(`  BTC + ETH  ${f(st(main))} · 2020–21 ${f(st(main.filter((t) => t.entryT < Y(2022))))} · 2022–23 ${f(st(main.filter((t) => t.entryT >= Y(2022) && t.entryT < Y(2024))))} · 2024–26 ${f(st(main.filter((t) => t.entryT >= Y(2024))))}`);
  console.log(`  9 autres   ${f(st(other))}`);
}
