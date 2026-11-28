#!/usr/bin/env node
/**
 * Règle mensuelle : on arrête de prendre de NOUVEAUX trades dès que le mois est à +CIBLE % (gains réalisés), et/ou à −PERTE %.
 * Briques : T4 + T4b + T1 (BTC + ETH) + portage funding ; risque par trade en paramètre. Mois = mois de sortie du trade.
 */
const https = require('https');
const { load15, agg, features, run } = require('./lib.cjs');

const fetchJson = (url) => new Promise((res, rej) => https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (r) => { let s = ''; r.on('data', (d) => (s += d)); r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { rej(e); } }); }).on('error', rej));
async function funding(sym) {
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
const ym = (t) => new Date(t * 1000).toISOString().slice(0, 7);

(async () => {
  const trades = []; // { t, te, r }
  for (const sym of ['BTCUSDT', 'ETHUSDT']) {
    process.stdout.write(`Chargement ${sym}…\n`);
    const b15 = await load15(sym, [2020, 1], [2026, 10]);
    const b4 = agg(b15, 240), b1 = agg(b15, 60), f4 = features(b4), f1 = features(b1);
    for (const x of run(b4, f4, { N: 20, a: 0.5, b: 0.5, exit: 'trail' }, 0.08)) trades.push({ ...x, k: 'T4' });
    for (const x of run(b4, f4, { N: 40, a: 0.5, b: 0.5, exit: 'trail' }, 0.08)) trades.push({ ...x, k: 'T4b' });
    for (const x of run(b1, f1, { N: 40, a: 1, b: 1, exit: 'trail' }, 0.08)) trades.push({ ...x, k: 'T1' });
  }
  const fb = await funding('BTCUSDT'), fe = await funding('ETHUSDT');
  const carry = new Map(MONTHS.map((k) => [k, ((fb.get(k) || 0) + (fe.get(k) || 0)) / 2 * 0.8]));
  trades.sort((a, b) => a.t - b.t);

  const sim = (risk, target, stopLoss) => {
    const acc = []; // trades acceptés
    for (const x of trades) {
      const m = ym(x.t);
      // gains réalisés du mois de l'entrée, avant l'entrée (trades déjà sortis ce mois-là)
      let mtd = 0; for (let i = acc.length - 1; i >= 0; i--) { if (acc[i].te < x.t) { if (ym(acc[i].te) === m) mtd += acc[i].r * risk; } if (acc[i].te < x.t - 40 * 86400) break; }
      if (mtd >= target || mtd <= -stopLoss) continue;
      acc.push(x);
    }
    const by = new Map(); for (const x of acc) by.set(ym(x.te), (by.get(ym(x.te)) || 0) + x.r * risk);
    return MONTHS.map((k) => (by.get(k) || 0) + (carry.get(k) || 0));
  };
  const show = (label, r) => { const n = r.length, s = [...r].sort((a, b) => a - b);
    console.log(`${label.padEnd(44)} ${(r.reduce((a, b) => a + b, 0) / n).toFixed(2).padStart(5)} %/mois | ≥+2 % : ${String(Math.round(r.filter((x) => x >= 2).length / n * 100)).padStart(3)} % | >0 : ${String(Math.round(r.filter((x) => x > 0).length / n * 100)).padStart(3)} % | pire ${s[0].toFixed(1).padStart(6)} % | 10e pire ${s[Math.floor(n * 0.1)].toFixed(1).padStart(5)} %`); };

  console.log('Mélange T4+T4b+T1+portage, risque par trade × règle mensuelle (arrêt des nouveaux trades)');
  for (const risk of [0.25, 0.5, 1]) {
    show(`risque ${risk} %, sans règle`, sim(risk, Infinity, Infinity));
    for (const [tg, sl] of [[2, Infinity], [3, Infinity], [4, Infinity], [2, 2], [3, 3], [4, 3], [4, 5]]) show(`risque ${risk} %, stop à +${tg} % / −${sl === Infinity ? '∞' : sl} %`, sim(risk, tg, sl));
    console.log('');
  }
})().catch((e) => { console.error(e); process.exit(1); });
