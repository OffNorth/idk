// Et si le bot remettait ses stratégies à jour chaque jour, semaine, mois… ? Vrai compte Blitz avec les choix datés de freq.py (out/freq.json), entrée 1 min après le signal.
// FREQ="semaine|3 ans" node --max-old-space-size=3500 freqsim.js <part> <parts> 9 → out/fs_*.json, lu par freq_lire.py ; "an|tout" = méthode actuelle
Object.assign(process.env,{DIST:'1',QUIET:'1',BLIND:'1',Y0:'2016',LATE:'60'});const [,,part,parts,step]=process.argv.map(Number);process.chdir(__dirname);
const fs=require('fs'),V=require('./variants'),{dates}=require('./gen'),W=require('./wfacct');const DT=dates().filter(d=>d>='2016'),SEL=JSON.parse(fs.readFileSync('out/freq.json')).sel[process.env.FREQ];
const T={};for(const [d,l] of Object.entries(SEL))for(const [m,f,n] of l)(T[m[0]+f]||=[]).push([d,m,n]);for(const k in T)T[k].sort((a,b)=>a[0]<b[0]?-1:1);
// la variante de chaque famille vient de la dernière mise à jour connue ce jour-là
W.wfdays=(which,keep)=>{const by=new Map(DT.map(d=>[d,[]]));for(const k of keep){const s=T[k],want=new Map();let i=-1;for(const d of DT){while(i+1<s.length&&s[i+1][0]<=d)i++;if(i<0)continue;const id=s[i][1]+'\n'+s[i][2];(want.get(id)||want.set(id,[]).get(id)).push(d)}
  for(const [id,ds] of want){const [m,n]=id.split('\n'),M=V.trades(m,n);for(const d of ds)for(const t of M.get(d)||[])by.get(d).push(t);V.forget()}}return {D:DT.map(d=>by.get(d).sort((a,b)=>a.i-b.i)),dts:DT}};
const R=require('./replay'),D=R.DAYS,q=[];for(let a=0,k=0;a+252<=D.length;a+=step,k++){if(k%parts!==part)continue;const z=R.run(a,252,{});q.push([D[a].date,Math.round(z.net),z.ev,z.fPay,z.pays])}
fs.writeFileSync(`${__dirname}/out/fs_${process.env.FREQ.replace(/[| ]/g,'_')}_${part}.json`,JSON.stringify({n:R.TR.length,r:R.TR.reduce((a,t)=>a+t.r,0),q}));
