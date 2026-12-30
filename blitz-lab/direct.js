// Trades d'un compte du bot en direct (page Bot du site) comparés aux signaux que ses stratégies intraday donnent sur les bougies Yahoo :
// node direct.js [compte, blitz par défaut] [depuis, AAAA-MM-JJ] ; « absent » = signal non pris (voir les règles du compte avant de parler de bug)
const cfg = require('../src/config'), { accountOf } = require('../src/ftmoAccount'), { selectStrategies, tfOf } = require('../src/strategies');
const { fetchYahoo } = require('../src/yahoo'), { backtest } = require('../src/gold');
const SYM = { nas100: '^NDX', spx: '^GSPC', dow: '^DJI', gold: 'GC=F', silver: 'SI=F' };
const [id = 'blitz', from = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)] = process.argv.slice(2);
const hm = (t) => new Date(t * 1e3).toISOString().slice(5, 16).replace('T', ' ');
(async () => {
  const live = (await (await fetch(`${cfg.siteUrl || 'https://marches-eight.vercel.app'}/api/bot?slot=main`)).json());
  const d = live.data || live, a = d.accounts.find((x) => x.id === id);
  if (!a) throw new Error(`compte ${id} absent du site`);
  const t0 = Date.parse(`${from}T00:00:00Z`) / 1000, mine = [...(a.closed || []), ...(a.open || []), ...(a.archive || []).flatMap((x) => x.closed || x.trades || [])].filter((t) => t.entryT >= t0);
  console.log(`${a.label}, bot ${d.version} : solde ${a.balance} $, phase ${a.phase}, évaluation n° ${a.attempt}, ${mine.length} trades depuis le ${from}`);
  const sig = [];
  for (const key of accountOf(cfg, id).strategies) {
    const [m, sid] = key.split(':'), s = selectStrategies([sid])[0];
    if (!SYM[m] || !s || tfOf(s) === '1d') { console.log('  pas comparée :', key); continue; }
    const bars = (SYM[`${m}b`] ??= await fetchYahoo(SYM[m], '5m', { range: '60d' }));
    for (const t of backtest(s, bars, { size: 1000, feePct: 0, financingPct: 0, barSec: 300, market: m }).list) if (t.entryT >= t0) sig.push({ m, sid, ...t });
  }
  const used = new Set();
  for (const t of sig.sort((x, y) => x.entryT - y.entryT)) {
    const k = mine.findIndex((x, i) => !used.has(i) && x.market === t.m && x.sid === t.sid && x.side === t.side && Math.abs(x.entryT - t.entryT) <= 900);
    if (k >= 0) used.add(k);
    const x = mine[k];
    console.log(`  ${hm(t.entryT)} ${t.m}:${t.sid} ${t.side} ${t.entry.toFixed(1)} → ${t.exitT ? `${hm(t.exitT)} ${t.exit.toFixed(1)}` : 'ouvert'} | ${x ? `pris à ${x.entry} (${hm(x.entryT)})${x.exitT ? `, sorti à ${x.exit}, ${x.pnl} $` : ''}` : 'ABSENT'}`);
  }
  mine.forEach((x, i) => { if (!used.has(i)) console.log(`  EN PLUS : ${hm(x.entryT)} ${x.market}:${x.sid} ${x.side} ${x.entry}`); });
  console.log(`signaux ${sig.length}, pris ${used.size}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
