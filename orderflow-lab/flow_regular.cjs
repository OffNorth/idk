#!/usr/bin/env node
/**
 * Rendre le rendement plus RÉGULIER (objectif : le plus de mois possible à +2 % ou plus, pire mois limité).
 * Briques (BTC + ETH, janv. 2020 → oct. 2026, 82 mois) :
 *   T4  : flow breakout 4 h (N20, volume z>0,5, delta z>0,5, stop suiveur)
 *   T4b : même chose, cassure de 40 bougies (autre rythme)
 *   T1  : flow breakout 1 h (N40, volume z>1, delta z>1, stop suiveur) — plus de trades
 *   C   : portage « cash-and-carry » : achat spot + vente du perpétuel, encaisse le funding (taux de financement Binance réel)
 * Rendement mensuel attribué au mois de SORTIE du trade (R × risque), sans composition.
 */
const https = require('https');
const { load15, agg, features, run, T } = require('./lib.cjs');

const fetchJson = (url) => new Promise((res, rej) => https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (r) => { let s = ''; r.on('data', (d) => (s += d)); r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { rej(e); } }); }).on('error', rej));
async function funding(sym) { // somme mensuelle des taux de financement (la jambe courte du perpétuel les encaisse quand ils sont positifs)
  const byM = new Map(); let start = Date.UTC(2020, 0, 1);
  for (;;) {
    const rows = await fetchJson(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${sym}&startTime=${start}&limit=1000`);
    if (!Array.isArray(rows) || !rows.length) break;
    for (const r of rows) { const k = new Date(r.fundingTime).toISOString().slice(0, 7); byM.set(k, (byM.get(k) || 0) + Number(r.fundingRate) * 100); }
    start = rows[rows.length - 1].fundingTime + 1; if (rows.length < 1000) break;
  }
  return byM;
}

const mk = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const MONTHS = []; for (let y = 2020, m = 1; y < 2026 || m <= 10; m === 12 ? (y++, m = 1) : m++) MONTHS.push(mk(y, m));

(async () => {
  const comp = { T4: new Map(), T4b: new Map(), T1: new Map() }; // mois -> somme de R (par unité de risque)
  const add = (map, trades) => { for (const x of trades) { const k = new Date(x.te * 1000).toISOString().slice(0, 7); map.set(k, (map.get(k) || 0) + x.r); } };
  for (const sym of ['BTCUSDT', 'ETHUSDT']) {
    process.stdout.write(`Chargement ${sym}…\n`);
    const b15 = await load15(sym, [2020, 1], [2026, 10]);
    const b4 = agg(b15, 240), b1 = agg(b15, 60);
    const f4 = features(b4), f1 = features(b1);
    add(comp.T4, run(b4, f4, { N: 20, a: 0.5, b: 0.5, exit: 'trail' }, 0.08));
    add(comp.T4b, run(b4, f4, { N: 40, a: 0.5, b: 0.5, exit: 'trail' }, 0.08));
    add(comp.T1, run(b1, f1, { N: 40, a: 1, b: 1, exit: 'trail' }, 0.08));
  }
  const fb = await funding('BTCUSDT'), fe = await funding('ETHUSDT');
  const carry = new Map(MONTHS.map((k) => [k, ((fb.get(k) || 0) + (fe.get(k) || 0)) / 2 * 0.8])); // moyenne BTC/ETH, rendement sur capital ≈ 80 % du notionnel (marge)

  const series = (parts) => MONTHS.map((k) => parts.reduce((s, [map, w]) => s + w * (map.get(k) || 0), 0));
  const metrics = (r) => { let eq = 0, pk = 0, dd = 0; for (const x of r) { eq += x; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
    const n = r.length, sorted = [...r].sort((a, b) => a - b);
    return { mean: r.reduce((s, x) => s + x, 0) / n, ge2: r.filter((x) => x >= 2).length / n, pos: r.filter((x) => x > 0).length / n, worst: sorted[0], p10: sorted[Math.floor(n * 0.1)], dd }; };
  const row = (label, r) => { const m = metrics(r); console.log(`${label.padEnd(46)} ${m.mean.toFixed(2).padStart(5)} %/mois | ≥+2 % : ${String(Math.round(m.ge2 * 100)).padStart(3)} % | >0 : ${String(Math.round(m.pos * 100)).padStart(3)} % | pire mois ${m.worst.toFixed(1).padStart(6)} % | 10e pire ${m.p10.toFixed(1).padStart(5)} % | creux max ${m.dd.toFixed(1).padStart(5)} %`); };

  console.log('\nBriques seules (risque 0,5 % par trade ; portage = rendement sur capital)');
  row('T4  flow breakout 4 h N20', series([[comp.T4, 0.5]]));
  row('T4b flow breakout 4 h N40', series([[comp.T4b, 0.5]]));
  row('T1  flow breakout 1 h N40 strict', series([[comp.T1, 0.5]]));
  row('C   portage funding BTC/ETH (spot + perp short)', series([[carry, 1]]));
  console.log('\nMélanges');
  for (const rk of [0.25, 0.5, 1]) {
    row(`T4+T4b+T1, risque ${rk} % par brique`, series([[comp.T4, rk], [comp.T4b, rk], [comp.T1, rk]]));
    row(`T4+T4b+T1 (risque ${rk} %) + portage`, series([[comp.T4, rk], [comp.T4b, rk], [comp.T1, rk], [carry, 1]]));
  }
  console.log('\nPortage par année (rendement sur capital, %/mois) :');
  for (const y of [2020, 2021, 2022, 2023, 2024, 2025, 2026]) { const v = MONTHS.filter((k) => k.startsWith(String(y))).map((k) => carry.get(k)); console.log(`  ${y} : ${(v.reduce((s, x) => s + x, 0) / v.length).toFixed(2)} %/mois · pire mois ${Math.min(...v).toFixed(2)} %`); }
  const best = series([[comp.T4, 0.5], [comp.T4b, 0.5], [comp.T1, 0.5], [carry, 1]]);
  console.log('\nMois par mois (mélange 0,5 % + portage) :'); console.log(MONTHS.map((k, i) => `${k}:${best[i].toFixed(1)}`).join('  '));
})().catch((e) => { console.error(e); process.exit(1); });
