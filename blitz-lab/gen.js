// Trades avec leur trajet bougie par bougie (pour le simulateur de compte). gen(m, {mult, ev, stop, minStop, sc:[min,max], sides, last, multi, from}) → Map(date → [trades])
const L=require('./lib');const {prep}=require('./feat');const cache={};
const data=m=>cache[m]||=prep(m);
const COST={nas100:0.02,spx:0.016};
function score(d,side){const g=(d.O/d.pc-1)/d.atr*side,r1=d.r1/d.atr*side,ib=side>0?d.pibs:1-d.pibs;return (g>=.1?1:g<-.1?-1:0)+(r1>.8?-1:0)+(ib<.4?1:ib>.8?-1:0)+(d.ptr<.5?1:d.ptr>.75?-1:0)+(side>0?1:0)}
// trajet : pour chaque bougie après l'entrée [pire %, meilleur %, clôture %] dans le sens du trade, jusqu'à la sortie propre (stop/fin)
function path(d,i,side,slp,exitMin,rule){const e=d.c[i],P=[];let k=i+1;const n=d.M.length;for(;k<n;k++){const a=side*((side>0?d.l[k]:d.h[k])/e-1)*100,b=side*((side>0?d.h[k]:d.l[k])/e-1)*100,c=side*(d.c[k]/e-1)*100,op=side*(d.o[k]/e-1)*100;
  if(a<=-slp+1e-7){P.push([Math.min(-slp,op),op>-slp?Math.max(op,0>b?b:0):op,Math.min(-slp,op),1]);break}
  const end=d.M[k]+5>=exitMin||k===n-1||(rule&&rule(k));P.push([a,b,c,end?1:0]);if(end)break}return P}
function gen(m,o={}){const D=data(m),out=new Map(),mult=o.mult??1.25,ev=o.ev??30,lastE=o.last??900,[s0,s1]=o.sc??[-9,9];
 for(const d of D){if(!d.atr60||!d.ma200||(o.from&&d.d<o.from))continue;const l=[];let busy=-1;for(let i=0;i<d.M.length-2;i++){const em=d.M[i]+5;if((em-570)%ev!==0||em>lastE||em<(o.first??0))continue;if(i<=busy)continue;const s=d.sig[em];if(!s)continue;
   const up=Math.max(d.O,d.pc)*(1+mult*s),dn=Math.min(d.O,d.pc)*(1-mult*s),c=d.c[i],vw=d.vw[i],side=c>up?1:c<dn?-1:0;if(!side)continue;const sc=score(d,side);if(sc<s0||sc>s1){if(o.multi||o.wait)continue;break}if(o.side&&o.side!==side)continue;
   const lv=side>0?Math.max(up,vw):Math.min(dn,vw),ms=(o.minStop??0.2);let sp=o.stop==='atr'?(o.k??0.25)*d.atr*100:o.stop==='vwap'?Math.abs(c-vw)/c*100:Math.abs(c-lv)/c*100;sp=Math.max(sp,ms);if(o.maxStop)sp=Math.min(sp,o.maxStop);
   const rule=o.trail?q=>{const e2=d.M[q]+5;return (e2-570)%30===0&&(side>0?d.c[q]<d.vw[q]:d.c[q]>d.vw[q])}:null;const P=path(d,i,side,sp,Math.min(955,d.end),rule);if(!P.length)continue;l.push({m,d:d.d,i,em,side,e:c,sp,sc,P,xi:i+P.length,p:P.at(-1)[2],cost:COST[m],wd:d.wd});if(!o.multi)break;busy=i+P.length}
  if(l.length)out.set(d.d,l)}
 return out}
const stat=(M,A='0',B='9')=>{const r=[];for(const [d,l] of M)if(d>=A&&d<=B)for(const t of l)r.push((t.p-t.cost)/t.sp);const n=r.length,mm=r.reduce((a,b)=>a+b,0)/n,sd=Math.sqrt(r.reduce((a,b)=>a+(b-mm)**2,0)/n);return `n${n} R ${L.f(mm)} t ${L.f(mm/sd*Math.sqrt(n),1)}`};
const dates=()=>data('nas100').filter(d=>d.atr60&&d.ma200).map(d=>d.d);
module.exports={gen,stat,dates,data,score,path,COST};
if(require.main===module){for(const m of ['nas100','spx'])for(const mult of [1,1.25,1.5])for(const stop of ['band','vwap','atr'])console.log(m,mult,stop,'tous',stat(gen(m,{mult,stop})),'| score≥1',stat(gen(m,{mult,stop,sc:[1,9]})),'| ≥2',stat(gen(m,{mult,stop,sc:[2,9]})),'| ≥2 en attendant',stat(gen(m,{mult,stop,sc:[2,9],wait:1})),'| ≥2 multi',stat(gen(m,{mult,stop,sc:[2,9],multi:1})))}
