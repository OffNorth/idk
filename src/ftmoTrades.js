/**
 * Trades simulés des stratégies du compte FTMO (FTMO_STRATEGIES + Nasdaq, compte combiné) pour les bancs d'essai
 * du challenge (lucid-compare.js, ftmo-protect.js) : or réel HistData intraday + journalières Yahoo (or GC=F, Nasdaq,
 * S&P 500, EUR/USD) + Nasdaq intraday (QQQ Polygon, en cache, depuis nov. 2024).
 * Chaque trade porte : sid, market, intraday, riskPct (risque du compte FTMO), contractUsd / contractFee (micro-futures).
 */
const fs = require('fs');
const path = require('path');
const { cachedYahoo } = require('./yahoo');
const { aggregate } = require('./history');
const { backtest } = require('./gold');
const { selectStrategies, tfOf, TF_SEC } = require('./strategies');
const { computeAll } = require('./indicators');
const { accountOf } = require('./ftmoAccount');
const { annotate } = require('./sizing');

// Micro-futures CME : valeur d'un contrat (× prix) et frais aller-retour (commission ≈ 1,5 $ + 1 tick de glissement par côté)
// Nasdaq intraday : prix du QQQ (≈ Nasdaq 100 ÷ 41) → MNQ = 2 $ × indice ≈ 82 × QQQ
const MICRO = {
  gold: { mult: 10, fee: 3.5 }, // MGC : 10 onces, tick 0,10 $ = 1 $
  nas100: { mult: 2, fee: 2.5 }, // MNQ : 2 $ par point, tick 0,25 pt = 0,50 $
  nas100q: { mult: 82, fee: 2.5 },
  spx: { mult: 5, fee: 4 }, // MES : 5 $ par point, tick 0,25 pt = 1,25 $
  // Lucid n'a pas les micro-devises (liste officielle des produits, nov. 2026) : euro en contrat standard 6E (125 000 €,
  // tick 0,00005 = 6,25 $ ; commission 2 × 2,40 $ + 1 tick de glissement par côté ≈ 17 $ aller-retour)
  eurusd: { mult: 125_000, fee: 17 },
  silver: { mult: 1000, fee: 3.5 }, // SIL : 1 000 onces
  dow: { mult: 0.5, fee: 2.5 }, // MYM : 0,5 $ par point
  russell: { mult: 5, fee: 2.5 }, // M2K : 5 $ par point
};

/** Retourne { all (trades annotés), q5 (bougies Nasdaq 5 min ou null), A (compte FTMO) }. */
async function buildTrades(cfg, CACHE, { withLucid = false, wrap = null } = {}) {
  const y = (s) => cachedYahoo(CACHE, s, '1d').catch(() => null);
  const vix = await y('^VIX');
  const gc = (await y('GC=F')).filter((k) => k.c > 0);
  const nd = await y('^NDX');
  const aux = { tnx: await y('^TNX'), dxy: await y('DX-Y.NYB'), sox: await y('^SOX'), oil: await y('CL=F'), spx: await y('^GSPC'), peer: gc };
  const goldAux = { tnx: aux.tnx, dxy: aux.dxy, silver: await y('SI=F'), oil: aux.oil, peer: nd };
  const daily = {
    nas100: { c: nd, aux }, gold: { c: gc, aux: goldAux },
    eurusd: { c: (await y('EURUSD=X')).filter((k) => k.c > 0), aux }, spx: { c: (await y('^GSPC')).filter((k) => k.c > 0), aux },
    // Journalières du compte Lucid sur l'argent, le Dow et le Russell (micros SIL, MYM, M2K)
    silver: { c: (await y('SI=F')).filter((k) => k.c > 0), aux }, dow: { c: (await y('^DJI')).filter((k) => k.c > 0), aux },
    russell: { c: (await y('^RUT')).filter((k) => k.c > 0), aux },
  };
  for (const d of Object.values(daily)) d.ind = computeAll(d.c, d.c, 86400, null, vix, d.aux);
  const g5 = JSON.parse(fs.readFileSync(path.join(CACHE, 'xauusd-5m.json'), 'utf8')).map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
  let q5 = null;
  try { q5 = aggregate(await require('./polygon').polygonBars(CACHE, 'QQQ', 1, '2024-11-18', { maxAgeH: Infinity }), 300, 60); } catch { /* sans clé Polygon */ }
  const intra = { gold: { '5m': g5, '15m': aggregate(g5, 900, 300) }, nas100: q5 ? { '5m': q5, '15m': aggregate(q5, 900, 300) } : null };
  const FEE = { gold: [0.005, 4], nas100: [0.003, 6], eurusd: [0.002, 3], spx: [0.003, 6], silver: [0.005, 4], dow: [0.003, 6], russell: [0.003, 6] };
  const A = accountOf(cfg, 'gold');

  const all = [];
  // withLucid (Time Machine) : + stratégies propres au compte Lucid (variantes « objectif 0,5 R »)
  const ids = withLucid ? [...new Set([...A.strategies, ...accountOf({ ...cfg, ftmoEnabled: true, lucidEnabled: true }, 'lucid').strategies, ...(cfg.lucidFundedStrategies || []), ...(cfg.top6LucidStrategies || []), ...(cfg.accountTpSids || []),
    // + toutes les stratégies des comptes du Monte Carlo (variantes « objectif K R » et originales encore tradées ailleurs)
    ...['lucid6', 'lucid1', 'bulenox6', 'lucid10', 'bulenox10', 'lucidc', ...require('./ftmoAccount').PROP_IDS].flatMap((id) => accountOf({ ...cfg, ftmoEnabled: true, lucidEnabled: true }, id)?.strategies || [])])] : A.strategies;
  for (const k of ids) {
    const [m, id] = k.split(':');
    const s0 = selectStrategies([id])[0];
    const s = s0 && wrap ? wrap(s0, k) : s0; // recherches : variante de la stratégie (ex. stop suiveur)
    if (!s) continue;
    if (!FEE[m]) continue; // marché sans historique ici
    const tf = tfOf(s);
    const [fee, fin] = FEE[m];
    let r = null;
    if (tf === '1d') {
      const d = daily[m];
      r = backtest(s, d.c, { size: 1000, feePct: fee, financingPct: fin, barSec: 86400, ind: d.ind, daily: d.c, vix, aux: d.aux, market: m === 'gold' ? 'gold' : 'nas100' });
    } else if (intra[m]?.[tf]) {
      const c = intra[m][tf];
      r = backtest(s, c, { size: 1000, feePct: fee, financingPct: fin, barSec: TF_SEC[tf], ind: s.compute(c, TF_SEC[tf], m), market: m });
    }
    if (!r) { console.log(`  (pas de données pour ${k})`); continue; }
    const mc = MICRO[m === 'nas100' && tf !== '1d' ? 'nas100q' : m];
    all.push(...r.list.map((t) => ({ ...t, sid: k, market: m, intraday: tf !== '1d', riskPct: A.riskOf(m, s), contractUsd: t.entry * mc.mult, contractFee: mc.fee })));
  }
  annotate(all);
  return { all, q5, A, daily, vix };
}

module.exports = { buildTrades, MICRO };
