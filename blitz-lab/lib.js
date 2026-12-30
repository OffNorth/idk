// Outils du labo : journées par marché, simulation d'un trade (stop d'abord, trou de cotation = prix d'ouverture), statistiques
const fs=require('fs');
const NYF=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hour12:false});const oc=new Map();
const nyOff=t=>{const d=Math.floor(t/86400);let o=oc.get(d);if(o===undefined){o=(12-(Number(NYF.format(new Date((d*86400+43200)*1e3)))%24))*60;oc.set(d,o)}return o};
// a..b : minutes de New York de la séance gardée (b exclu) ; b>1440 ou a<0 : séance qui commence la veille au soir (jour = date de fin)
function days(m,a,b,minBars){const f=fs.readFileSync(__dirname+`/${m}.bin`),x=new Float64Array(f.buffer,f.byteOffset,f.length/8),D=[];let cur=null;const COLF={60:1,120:2,180:3,300:4}[process.env.SELLATE],ff=COLF?fs.readFileSync(__dirname+`/${m}_fwd.bin`):null,fx=ff?new Float64Array(ff.buffer,ff.byteOffset,ff.length/8):null; // SELLATE=60 : entrée 1 min après la bougie
 for(let i=0;i<x.length;i+=5){const t=x[i],loc=t-nyOff(t)*60;let day=Math.floor(loc/86400),min=Math.round((loc-day*86400)/60);if(a<0&&min>=1440+a){day++;min-=1440}
  if(min<a||min>=b)continue;const wd=((day+4)%7+7)%7;if(wd===0||wd===6)continue;
  if(!cur||cur.k!==day){cur={k:day,wd,d:new Date(day*864e5).toISOString().slice(0,10),T:[],M:[],o:[],h:[],l:[],c:[],f:[]};D.push(cur)}
  cur.T.push(t);cur.M.push(min);cur.o.push(x[i+1]);cur.h.push(x[i+2]);cur.l.push(x[i+3]);cur.c.push(x[i+4]);cur.f.push(fx&&Number.isFinite(fx[i+COLF])?fx[i+COLF]:x[i+4])}
 return D.filter(d=>d.M.length>=minBars)}
// indice de la bougie qui FINIT à la minute min (clôture connue à min) ; -1 si absente
const at=(d,min)=>{let lo=0,hi=d.M.length-1;while(lo<=hi){const k=(lo+hi)>>1;if(d.M[k]+5===min)return k;if(d.M[k]+5<min)lo=k+1;else hi=k-1}return -1};
const last=(d,min)=>{let r=-1;for(let k=0;k<d.M.length&&d.M[k]+5<=min;k++)r=k;return r};
// trade : entrée à la clôture de la bougie i ; side ±1 ; sl prix ; tp prix ou null ; exitMin : sortie à la clôture de la bougie qui finit à exitMin ; rule(k) → true : sortie à la clôture de k ; trail(k) → nouveau stop
function trade(d,i,side,sl,tp,exitMin,rule,trail){const e=d.f[i];if(side*(e-sl)<=0)return {d:d.d,t:d.T[i]+300,x:d.T[i]+301,s:side,e,l:sl,p:0,w:0,sp:1,skip:1};let w=0,s0=sl,x=null,k=i;const n=d.M.length;
 for(k=i+1;k<n;k++){const o=d.o[k],h=d.h[k],l=d.l[k];const adv=side>0?l:h;w=Math.min(w,side*((side>0?Math.max(l,Math.min(sl,o)):Math.min(h,Math.max(sl,o)))/e-1));
  if(side>0?l<=sl:h>=sl){x=side>0?Math.min(sl,o):Math.max(sl,o);break}
  if(tp!==null&&(side>0?h>=tp:l<=tp)){x=tp;break}
  if(d.M[k]+5>=exitMin||k===n-1||(rule&&rule(k))){x=d.c[k];break}
  if(trail){const s=trail(k);if(Number.isFinite(s))sl=side>0?Math.max(sl,s):Math.min(sl,s)}}
 if(x===null){k=Math.min(k,n-1);x=d.c[k]}
 return {d:d.d,t:d.T[i]+300,x:d.T[k]+300,s:side,e,l:s0,p:side*(x/e-1)*100,w:w*100,sp:Math.abs(e-s0)/e*100}}
const R=(t,cost)=>(t.p-cost)/t.sp;
function stat(tr,cost,from='0',to='9'){let n=0,s=0,q=0,w=0;const y={};for(const t of tr){if(t.d<from||t.d>to)continue;const r=R(t,cost);n++;s+=r;q+=r*r;w+=r>0;const k=t.d.slice(0,4);(y[k]||=[0,0]);y[k][0]+=r;y[k][1]++}
 const m=s/n,sd=Math.sqrt(Math.max(1e-9,q/n-m*m));const ys=Object.entries(y);return{n,m,t:m/sd*Math.sqrt(n),w:w/n,yp:ys.filter(([,v])=>v[0]>0).length,yn:ys.length,sd,y}}
const f=(x,k=3)=>(x>=0?'+':'')+x.toFixed(k);
module.exports={days,at,last,trade,R,stat,f,nyOff};
