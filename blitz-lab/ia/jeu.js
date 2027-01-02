// Jeu d'apprentissage de l'IA validatrice sur 16 ans : toutes les stratégies suivies par un compte que l'IA peut bloquer (+ celles que le modèle actuel connaît),
// rejouées par le moteur du bot. Nasdaq, S&P et argent : bougies 5 min HistData 2010 → 2026 (../nas100.bin…) ; or : xauusd-5m.json ; Dow : DIA (2 ans) ; journalières : Yahoo.
// Caractéristiques : exactement celles du bot (src/aiFilter.js). → out/jeu.json  Usage : node --max-old-space-size=9000 jeu.js
const fs=require('fs'),path=require('path'),L=require('../lib');const DIR=__dirname,LAB=path.join(DIR,'..'),ROOT=path.join(DIR,'../..');process.chdir(ROOT);
const cfg=require('../../src/config'),{selectStrategies,tfOf,TF_SEC}=require('../../src/strategies'),{backtest}=require('../../src/gold'),{aggregate}=require('../../src/history'),{cachedYahoo}=require('../../src/yahoo'),{computeAll}=require('../../src/indicators');
const {featurize,contextOf,NAMES,CTX_NAMES,rOf}=require('../../src/aiFilter'),{accountOf,PROP_IDS}=require('../../src/ftmoAccount');
const CACHE=path.join(ROOT,'data','research');
const PX=process.env.JEU==='jeu_px'; // JEU=jeu_px : prix prolongés jusqu'au 31/12/2026 (direct_prix.py)
const bin=(m,rth)=>{const f=fs.readFileSync(PX?path.join(DIR,`out/px_${m}.bin`):path.join(LAB,`${m}.bin`)),a=new Float64Array(f.buffer,f.byteOffset,f.length/8),B=[];for(let i=0;i<a.length;i+=5){if(rth){const loc=a[i]-L.nyOff(a[i])*60,min=Math.floor((loc%86400)/60),wd=new Date(loc*1e3).getUTCDay();if(min<570||min>=960||wd<1||wd>5)continue}B.push({t:a[i],o:a[i+1],h:a[i+2],l:a[i+3],c:a[i+4],v:1})}return B};
(async()=>{
 const y=s=>cachedYahoo(CACHE,s,'1d',{},24*30).catch(e=>{console.log('Yahoo',s,e.message);return null});
 const [vix,gc0,nd,tnx,dxy,sox,oil,spx0,si,eur,dji,rut]=[await y('^VIX'),await y('GC=F'),await y('^NDX'),await y('^TNX'),await y('DX-Y.NYB'),await y('^SOX'),await y('CL=F'),await y('^GSPC'),await y('SI=F'),await y('EURUSD=X'),await y('^DJI'),await y('^RUT')];
 const pos=l=>l.filter(k=>k.c>0),gc=pos(gc0),aux={tnx,dxy,sox,oil,spx:spx0,peer:gc},goldAux={tnx,dxy,silver:si,oil,peer:nd};
 const daily={nas100:{c:nd,aux},gold:{c:gc,aux:goldAux},eurusd:{c:pos(eur),aux},spx:{c:pos(spx0),aux},silver:{c:pos(si),aux},dow:{c:pos(dji),aux},russell:{c:pos(rut),aux}};
 for(const d of Object.values(daily))d.ind=computeAll(d.c,d.c,86400,null,vix,d.aux);
 const g5=PX?bin('gold',0):JSON.parse(fs.readFileSync(path.join(CACHE,'xauusd-5m.json'),'utf8')).map(([t,o,h,l,c,v])=>({t,o,h,l,c,v}));
 const dia=JSON.parse(fs.readFileSync(path.join(CACHE,'polygon-DIA-5m-2024-12-28.json'),'utf8')).filter(b=>{const loc=b.t-L.nyOff(b.t)*60,m=Math.floor((loc%86400)/60);return m>=570&&m<960});
 const I={gold:g5,nas100:bin('nas100',1),spx:bin('spx',1),silver:bin('silver',1),dow:dia};const intra={};for(const [m,c] of Object.entries(I))intra[m]={'5m':c,'15m':aggregate(c,900,300)};
 const FEE={gold:[.005,4],nas100:[.003,6],eurusd:[.002,3],spx:[.003,6],silver:[.005,4],dow:[.003,6],russell:[.003,6]};
 const c2={...cfg,ftmoEnabled:true,lucidEnabled:true};const obs=new Set(['lucid6','bulenox6','lucid1','prime26','prime27','blitz','lucidvote','ftmovote']);
 const by={};for(const id of ['gold','ftmo1','ftmo6','the5ers1',...PROP_IDS]){if(obs.has(id))continue;const A=accountOf(c2,id);for(const k of A?.strategies||[])(by[k]||=[]).push(id)}
 const model=require('../../src/aiGbm.json');const ids=[...new Set([...Object.keys(by),...model.sids,...(process.env.EXTRA||'').split(',').filter(Boolean)])];const all=[],miss=[];
 for(const k of ids){const [m,id]=k.split(':'),s=selectStrategies([id])[0];if(!s||!FEE[m]){miss.push(k);continue}const tf=tfOf(s),[fee,fin]=FEE[m];let r=null;
  if(tf==='1d'){const d=daily[m];r=backtest(s,d.c,{size:1000,feePct:fee,financingPct:fin,barSec:86400,ind:d.ind,daily:d.c,vix,aux:d.aux,market:m==='gold'?'gold':'nas100'})}
  else if(intra[m]?.[tf])r=backtest(s,intra[m][tf],{size:1000,feePct:fee,financingPct:fin,barSec:TF_SEC[tf],ind:s.compute(intra[m][tf],TF_SEC[tf],m),market:m});
  if(!r){miss.push(k);continue}
  for(const t of r.list)all.push({...t,sid:k,market:m,intraday:tf!=='1d',n:(by[k]||[]).length})}
 featurize(all,contextOf(Object.fromEntries(Object.entries(daily).map(([k,d])=>[k,d.c])),vix));
 const rows=all.filter(t=>t.x&&Number.isFinite(rOf(t))).sort((a,b)=>a.entryT-b.entryT).map(t=>[t.entryT,t.exitT,t.market,t.sid,t.intraday?1:0,t.n,+rOf(t).toFixed(4),t.pnlPct>0?1:0,t.side==='long'?1:-1,+t.entry.toFixed(4),+(t.initSl??t.sl).toFixed(4),t.x.map(v=>+(+v).toFixed(5)),t.reason,+t.exit.toFixed(4)]);
 fs.writeFileSync(path.join(DIR,`out/${process.env.JEU||'jeu'}.json`),JSON.stringify({names:[...NAMES,...CTX_NAMES],by,rows}));
 console.log(rows.length,'trades',new Set(rows.map(r=>r[3])).size,'stratégies ; sans historique :',miss.join(' '));
 const g={};for(const r of rows){const e=g[r[3]]||=[0,0,0,0,0,r[0]];const late=r[0]>=Date.UTC(2020,0,1)/1e3;e[0]++;e[1]+=r[6];e[2]+=r[7];if(late){e[3]++;e[4]+=r[6]}}
 for(const [k,e] of Object.entries(g).sort())console.log(k.padEnd(34),String(e[0]).padStart(5),`${(e[1]/e[0]).toFixed(3)} R`.padStart(9),`${Math.round(100*e[2]/e[0])} %`.padStart(5),'| dès 2020',String(e[3]).padStart(5),`${(e[4]/e[3]).toFixed(3)} R`.padStart(9),'| depuis',new Date(e[5]*1e3).toISOString().slice(0,10),'| comptes',(by[k]||[]).length);
})().catch(e=>{console.error(e);process.exit(1)});
