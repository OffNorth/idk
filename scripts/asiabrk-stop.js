// Test (04/12/2026) : stop plafonné de g_asiabrk (or 5 min 2009–2026), R par trade par tranche. node scripts/asiabrk-stop.js
const fs=require('fs'),path=require('path');const {backtest}=require('../src/gold');
const {compute,breakout,hm}=require('../src/sessions');
const g5=JSON.parse(fs.readFileSync(require('path').join(__dirname,'..','data/research/xauusd-5m.json'),'utf8')).map(([t,o,h,l,c,v])=>({t,o,h,l,c,v}));
const Y=(y)=>Date.UTC(y,0,1)/1000;const SL=[[Y(2009),Y(2015)],[Y(2015),Y(2021)],[Y(2021),Infinity]];
const mk=(stopAtr)=>breakout({id:'g_asiabrk',name:'',tz:'utc',start:0,len:hm(7),entryEnd:hm(11),exitAt:hm(19),stopAtr});
for (const k of [0,4,3,2,1.5,1]) {
  const s=mk(k);const tr=backtest(s,g5,{size:1000,feePct:0.005,financingPct:0,barSec:300,market:'gold',ind:s.compute?s.compute(g5,300,'gold'):undefined}).list;
  const Rs=tr.map(t=>{const risk=Math.abs(t.entry-(t.initSl??t.sl));const g=(t.side==='long'?t.exit-t.entry:t.entry-t.exit);return {t:t.entryT,r:g/risk-0.00005*2*t.entry/risk,risk:risk/t.entry*100};});
  const line=SL.map(([a,b])=>{const x=Rs.filter(q=>q.t>=a&&q.t<b);return `${x.length}tr ${(x.reduce((s2,q)=>s2+q.r,0)/x.length).toFixed(3)}R/tr ${(100*x.filter(q=>q.r>0).length/x.length|0)}%G`;}).join(' | ');
  const med=Rs.map(q=>q.risk).sort((a,b)=>a-b)[Rs.length>>1];
  console.log(`stop ${k?('≤ '+k+' ATR'):'range entier'}`.padEnd(20),line,` · stop médian ${med.toFixed(2)} % du prix`);
}
