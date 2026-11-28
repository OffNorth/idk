#!/usr/bin/env node
/**
 * Même stratégie en bougies JOURNALIÈRES sur Nasdaq (QQQ, NQ=F), S&P (SPY, ES=F) et or (GC=F, GLD), 1999 → 2026.
 * Pas de vrai delta sur ces marchés : on teste (a) cassure seule, (b) + volume en pic, (c) + « position de clôture dans la bougie »
 * (CLV, proxy classique du delta : clôture haute = acheteurs dominants, Chaikin / Wyckoff).
 * Règles figées : cassure des 20 jours, volume z>0,5, CLV>0,6 (ou <0,4 pour vendre), stop 1,5 ATR puis suiveur 3 ATR, 60 jours max.
 */
const fs = require('fs');
const path = require('path');
const { stats, f, T, features, run } = require('./lib.cjs');

const CACHE = path.join(__dirname, 'data'); fs.mkdirSync(CACHE, { recursive: true });
async function yahooDaily(sym) {
  const file = path.join(CACHE, `yahoo-${sym.replace(/[^A-Za-z0-9]/g, '_')}-1d.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${sym} : HTTP ${res.status}`);
  const j = (await res.json()).chart.result[0]; const q = j.indicators.quote[0];
  const bars = [];
  j.timestamp.forEach((t, i) => { if ([q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i]].every((x) => x != null && x > 0)) bars.push({ t, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i], d: 0 }); });
  fs.writeFileSync(file, JSON.stringify(bars));
  return bars;
}
const withClv = (bars) => bars.map((b) => { const r = b.h - b.l; const clv = r > 0 ? (2 * b.c - b.h - b.l) / r : 0; return { ...b, d: b.v * clv }; });

const MARKETS = [['QQQ', 0.02], ['NQ=F', 0.02], ['SPY', 0.02], ['ES=F', 0.02], ['GC=F', 0.03], ['GLD', 0.03]];
const VARS = [
  ['cassure seule (témoin)', { N: 20, a: -Infinity, b: -Infinity, exit: 'trail' }, false],
  ['+ volume z>0,5', { N: 20, a: 0.5, b: -Infinity, exit: 'trail' }, false],
  ['+ volume + CLV (z delta>0,5)', { N: 20, a: 0.5, b: 0.5, exit: 'trail' }, true],
];
(async () => {
  for (const [sym, cost] of MARKETS) {
    let raw; try { raw = await yahooDaily(sym); } catch (e) { console.log(`${sym} : ${e.message}`); continue; }
    console.log(`\n=== ${sym} · ${raw.length} jours · ${new Date(raw[0].t * 1000).toISOString().slice(0, 10)} → ${new Date(raw[raw.length - 1].t * 1000).toISOString().slice(0, 10)} · frais ${cost} % ===`);
    for (const [name, g, clv] of VARS) {
      const bars = clv ? withClv(raw) : raw;
      const tr = run(bars, features(bars), g, cost);
      const per = [['1999–2009', T(1999), T(2010)], ['2010–19', T(2010), T(2020)], ['2020–26', T(2020), T(2027)]].map(([, a, b]) => { const s = stats(tr.filter((x) => x.t >= a && x.t < b)); return s.n ? `${f(s.avg, 2).padStart(5)} R (${String(s.n).padStart(3)})` : '—'.padStart(12); });
      const s = stats(tr);
      console.log(`  ${name.padEnd(30)} ${f(s.avg, 3).padStart(6)} R  PF ${f(s.pf).padStart(4)}  gagn. ${String(Math.round(s.win * 100)).padStart(2)} %  (${String(s.n).padStart(3)})  | ${per.join(' | ')}`);
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
