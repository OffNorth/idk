#!/usr/bin/env node
/**
 * Le direct contre le backtest : rejoue chaque stratégie suivie en paper sur les mêmes jours que le direct, avec le moteur
 * du backtest (src/gold.js), sur les bougies 5 min de Yahoo (60 derniers jours, aucune clé).
 *
 *   node scripts/direct-rejoue.js                     tableau : direct, rejoué, mêmes trades, signaux manqués
 *   node scripts/direct-rejoue.js n_noise n_orb5s     + le détail trade par trade de ces stratégies
 *   DEPUIS=2027-01-04 node scripts/direct-rejoue.js   seulement les trades entrés depuis ce jour (contrôle après un correctif)
 *
 * Limites : le bot lit les indices sur le PC (MT5) depuis le 28/12/2026 et l'or et l'argent sur Binance ; Yahoo en diffère
 * un peu, surtout à l'ouverture. Un signal isolé « manqué » peut donc venir des données. Plusieurs signaux de stratégies
 * différentes manqués sur la même bougie = bot arrêté ou bloqué à ce moment-là.
 */
const { backtest } = require('../src/gold');
const { STRATEGIES } = require('../src/strategies');
const { fetchYahoo } = require('../src/yahoo');
const { nySession } = require('../src/oanda');
const { SYMBOL } = require('../src/pnlVideo');

const SITE = process.env.SITE || 'https://marches-eight.vercel.app';
const COST = { gold: 0.0001, ung: 0.001 }; // aller-retour, comme scripts/backtest-r.js ; 0,02 % ailleurs
const DEPUIS = process.env.DEPUIS ? Date.parse(`${process.env.DEPUIS}T00:00:00Z`) / 1000 : 0;
const detail = process.argv.slice(2);
const day = (t) => new Date(t * 1000).toISOString().slice(5, 10);
const hm = (t) => new Date(t * 1000).toISOString().slice(11, 16);
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const f = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(2)}` : '  — ');

(async () => {
  const live = (await (await fetch(`${SITE}/api/bot?slot=main`)).json()).data;
  const groups = {};
  for (const p of live.paper) if (p.sl) (groups[`${p.sid}|${p.market}`] ??= []).push(p);
  const cache = {}, out = [];
  for (const [key, every] of Object.entries(groups)) {
    const [sid, m] = key.split('|'), S = STRATEGIES.find((s) => s.id === sid);
    if (!S || !SYMBOL[m]) { console.log('pas comparée :', key); continue; }
    const raw = cache[m] ??= await fetchYahoo(SYMBOL[m], '5m', { range: '60d' }).then((b) => b.filter((c) => c.t % 300 === 0), () => []);
    const bars = ['gold', 'silver'].includes(m) ? raw : nySession(raw);
    if (bars.length < 500) { console.log('bougies indisponibles :', key); continue; }
    every.sort((a, b) => a.entryT - b.entryT);
    const list = every.filter((p) => p.entryT >= DEPUIS); // une stratégie suivie mais sans trade depuis DEPUIS compte aussi : tout a pu être manqué
    const from = Date.parse(`${new Date(Math.max(DEPUIS, every[0].entryT) * 1000).toISOString().slice(0, 10)}T00:00:00Z`) / 1000, cost = COST[m] ?? 0.0002;
    const sim = backtest(S, bars, { barSec: 300, feePct: (cost / 2) * 100, market: m }).list.filter((t) => t.entryT >= from && t.exitT)
      .map((t) => ({ ...t, r: ((t.side === 'long' ? t.exit - t.entry : t.entry - t.exit) - cost * t.entry) / Math.abs(t.entry - (t.initSl ?? t.sl)) }));
    const real = list.map((p) => ({ ...p, r: p.pnlPct / ((100 * Math.abs(p.entry - p.sl)) / p.entry) }));
    // paires : même jour, même sens, entrées à moins d'une heure et demie ; la plus proche d'abord
    const free = [...sim], pairs = [];
    for (const p of real) {
      const c = free.map((t, i) => [Math.abs(t.entryT + 300 - p.entryT), i]).filter(([d, i]) => d < 5400 && free[i].side === p.side && day(free[i].entryT) === day(p.entryT)).sort((a, b) => a[0] - b[0])[0];
      if (c) pairs.push([p, free.splice(c[1], 1)[0]]);
    }
    out.push({ key, sid, m, real, sim, pairs, extra: real.filter((p) => !pairs.some((x) => x[0] === p)), missed: free });
  }
  out.sort((a, b) => b.real.length - a.real.length);
  console.log(`bot ${live.version} · ${SITE}\nstratégie            marché   direct : n, R moyen | rejoué : n, R moyen | mêmes trades : n, direct / rejoué | en plus / manqués`);
  const R = (a) => avg(a.map((x) => x.r));
  for (const o of out) console.log(`${o.sid.padEnd(20)} ${o.m.padEnd(7)} ${String(o.real.length).padStart(3)} ${f(R(o.real))} | ${String(o.sim.length).padStart(3)} ${f(R(o.sim))} | ${String(o.pairs.length).padStart(3)} ${f(R(o.pairs.map((p) => p[0])))} / ${f(R(o.pairs.map((p) => p[1])))} | ${o.extra.length} / ${o.missed.length}`);
  const all = (k) => out.flatMap((o) => o[k]), pairs = all('pairs'), missed = all('missed');
  console.log(`TOTAL direct ${all('real').length} trades ${f(R(all('real')))} R · rejoué ${all('sim').length} trades ${f(R(all('sim')))} R · mêmes trades ${pairs.length} : direct ${f(R(pairs.map((p) => p[0])))}, rejoué ${f(R(pairs.map((p) => p[1])))}`);
  console.log(`manqués ${missed.length} sur ${missed.length + pairs.length} signaux (${Math.round((100 * missed.length) / Math.max(1, missed.length + pairs.length))} %), ${f(R(missed))} R en moyenne · en plus ${all('extra').length}`);
  // Bougies où au moins deux stratégies différentes (n_mom10 et n_mom10_t05 = la même) ont manqué leur signal
  const fam = (s) => s.replace(/_t\d+(be)?$/, ''), by = {};
  for (const o of out) for (const t of o.missed) (by[t.entryT + 300] ??= new Set()).add(`${o.m}:${fam(o.sid)}`);
  const holes = Object.entries(by).filter(([, s]) => s.size > 1).sort((a, b) => a[0] - b[0]);
  if (holes.length) console.log(`bougies manquées par plusieurs stratégies :\n${holes.map(([t, s]) => `  ${day(+t)} ${hm(+t)} UTC  ${[...s].join(', ')}`).join('\n')}`);
  for (const o of out.filter((x) => detail.includes(x.sid))) {
    console.log(`\n${o.key}`);
    for (const [p, t] of o.pairs) console.log(`  ${day(p.entryT)} ${p.side} direct ${hm(p.entryT)} ${f(p.r)} (${p.reason}) · rejoué ${hm(t.entryT + 300)} ${f(t.r)} (${t.reason})`);
    for (const p of o.extra) console.log(`  ${day(p.entryT)} ${p.side} direct seul ${hm(p.entryT)} ${f(p.r)} (${p.reason})`);
    for (const t of o.missed) console.log(`  ${day(t.entryT)} ${t.side} manqué ${hm(t.entryT + 300)} ${f(t.r)} (${t.reason})`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
