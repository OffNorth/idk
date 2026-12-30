// Familles de stratégies de séance (9 h 30 – 16 h NY) : node fam_idx.js marché coût% → out/<marché>.json (résumés) + trades des meilleures
const L=require('./lib'),fs=require('fs');const [m,costS]=process.argv.slice(2),cost=+costS;const D=L.days(m,570,960,40);
// contexte connu avant l'ouverture : clôture veille, amplitudes, σ par minute (moyenne |c/open−1| sur 14 jours), VWAP du jour
const mv=new Map();const N=D.length;
D.forEach((d,j)=>{const p=D[j-1];d.pc=p?p.c.at(-1):null;d.ph=p?Math.max(...p.h):null;d.pl=p?Math.min(...p.l):null;d.O=d.o[0];d.H=Math.max(...d.h);d.Lo=Math.min(...d.l);
 const pr=D.slice(Math.max(0,j-14),j);d.atr=pr.length===14?pr.reduce((a,x)=>a+(x.H-x.Lo)/x.O,0)/14:null;const p5=D.slice(Math.max(0,j-60),j);d.atr60=p5.length===60?p5.reduce((a,x)=>a+(x.H-x.Lo)/x.O,0)/60:null;
 d.ma=j>=200?D.slice(j-200,j).reduce((a,x)=>a+x.c.at(-1),0)/200:null;d.ma20=j>=20?D.slice(j-20,j).reduce((a,x)=>a+x.c.at(-1),0)/20:null;
 d.sig={};d.vw=[];let pv=0,vv=0;d.M.forEach((mm,k)=>{const h=mv.get(mm)||[];if(h.length>=14)d.sig[mm+5]=h.slice(-14).reduce((a,b)=>a+b,0)/14;pv+=(d.h[k]+d.l[k]+d.c[k])/3;vv++;d.vw.push(pv/vv)});
 d.M.forEach((mm,k)=>{const h=mv.get(mm)||[];h.push(Math.abs(d.c[k]/d.O-1));if(h.length>40)h.splice(0,h.length-14);mv.set(mm,h)});d.end=d.M.at(-1)+5});
const res=[];const add=(id,tr)=>{if(tr.length<150)return;const a=L.stat(tr,cost),b1=L.stat(tr,cost,'2010','2018-99'),b2=L.stat(tr,cost,'2019','2027');res.push({id,n:a.n,m:a.m,t:a.t,w:a.w,yp:a.yp,yn:a.yn,m1:b1.m,t1:b1.t,m2:b2.m,t2:b2.t,tr})};
const EX=955;const flat=d=>Math.min(EX,d.end-5>0?d.end:EX);
// 1. zone de bruit : bornes ×mult, contrôle toutes les `ev` min, sortie VWAP/borne ou non, objectif k
for(const ev of [30,60])for(const mult of [0.8,1,1.25,1.5])for(const ref of ['gap','open'])for(const rule of ['vw','no'])for(const k of [null,1,2,3])for(const one of [0,1]){const tr=[];
 for(const d of D){if(!d.pc||!d.atr)continue;let i=0,cnt=0;while(i<d.M.length-2){const em=d.M[i]+5;if((em-570)%ev!==0||em>=EX-5){i++;continue}const s=d.sig[em];if(!s){i++;continue}
  const up=(ref==='gap'?Math.max(d.O,d.pc):d.O)*(1+mult*s),dn=(ref==='gap'?Math.min(d.O,d.pc):d.O)*(1-mult*s),c=d.c[i],vw=d.vw[i];let side=c>up?1:c<dn?-1:0;if(!side){i++;continue}
  const lv=side>0?Math.max(up,vw):Math.min(dn,vw),risk=Math.max(Math.abs(c-lv),c*0.002),sl=c-side*risk;
  const t=L.trade(d,i,side,sl,k?c+side*k*risk:null,flat(d),rule==='vw'?q=>{const e2=d.M[q]+5;if((e2-570)%ev!==0)return false;const s2=d.sig[e2]||s;const u2=(ref==='gap'?Math.max(d.O,d.pc):d.O)*(1+mult*s2),n2=(ref==='gap'?Math.min(d.O,d.pc):d.O)*(1-mult*s2);return side>0?d.c[q]<Math.max(u2,d.vw[q]):d.c[q]>Math.min(n2,d.vw[q])}:null);
  tr.push(t);cnt++;if(one)break;while(i<d.M.length&&d.T[i]+300<t.x)i++;}}
 add(`noise ev${ev} x${mult} ${ref} ${rule} k${k} ${one?'1/j':'multi'}`,tr)}
// 2. élan à une heure : r = clôture(m0)/réf − 1 au-delà de th×σ → suivre jusqu'à m1 ; stop = f×|mouvement|
for(const m0 of [585,600,615,630,660,690,720,780,840,870,900,930])for(const ref of ['O','pc'])for(const th of [0.5,1,1.5,2])for(const f of [0.5,1])for(const k of [null,2])for(const dir of [1,-1]){const tr=[];
 for(const d of D){if(!d.pc||!d.atr||d.end<960)continue;const i=L.at(d,m0),s=d.sig[m0];if(i<0||!s)continue;const c=d.c[i],base=ref==='O'?d.O:d.pc,r=c/base-1;if(Math.abs(r)<th*s)continue;const side=Math.sign(r)*dir,risk=Math.max(f*Math.abs(c-base),c*0.0015,0.1*d.atr*c);
  tr.push(L.trade(d,i,side,c-side*risk,k?c+side*k*risk:null,EX,null))}
 add(`elan ${m0/60|0}h${String(m0%60).padStart(2,0)} ${ref} th${th} stop${f} k${k} ${dir>0?'suivre':'contre'}`,tr)}
// 3. cassure du range d'ouverture
for(const len of [5,15,30,60])for(const sd of ['L','S','B'])for(const st of ['opp','half'])for(const k of [null,1,2,3])for(const flt of ['','gap','ctr','nr','wide','ma'])for(const cut of [720,900]){const tr=[];
 for(const d of D){if(!d.pc||!d.atr||!d.ma)continue;const i0=L.at(d,570+len);if(i0<0)continue;let H=-1e9,B=1e9;for(let q=0;q<=i0;q++){H=Math.max(H,d.h[q]);B=Math.min(B,d.l[q])}
  if(flt==='nr'&&(H-B)/d.O>d.atr*({5:.25,15:.35,30:.42,60:.55})[len])continue;if(flt==='wide'&&(H-B)/d.O<d.atr*({5:.25,15:.35,30:.42,60:.55})[len])continue;
  for(let i=i0+1;i<d.M.length-2&&d.M[i]+5<=cut;i++){const c=d.c[i],side=c>H?1:c<B?-1:0;if(!side)continue;if((sd==='L'&&side<0)||(sd==='S'&&side>0)){if(sd!=='B')continue}
   if(flt==='gap'&&Math.sign(d.O-d.pc)!==side)break;if(flt==='ctr'&&Math.sign(d.O-d.pc)===side)break;if(flt==='ma'&&Math.sign(d.pc-d.ma)!==side)break;
   const risk=Math.max(st==='opp'?(side>0?c-B:H-c):(side>0?c-B:H-c)/2,c*0.0015);tr.push(L.trade(d,i,side,c-side*risk,k?c+side*k*risk:null,flat(d),null));break}}
 add(`orb${len} ${sd} ${st} k${k} ${flt||'-'} <${cut/60}h`,tr)}
// 4. cassure de volatilité : ouverture ± x × amplitude de la veille (ou ATR14)
for(const x of [0.3,0.5,0.7,1])for(const b of ['prev','atr'])for(const sd of ['L','S','B'])for(const st of [0.5,1])for(const k of [null,1,2])for(const flt of ['','ma','rev']){const tr=[];
 for(const d of D){if(!d.pc||!d.atr||!d.ma)continue;const w=(b==='prev'?(d.ph-d.pl):d.atr*d.O)*x,U=d.O+w,B=d.O-w;
  for(let i=0;i<d.M.length-2&&d.M[i]+5<=930;i++){const c=d.c[i],side=c>U?1:c<B?-1:0;if(!side)continue;if((sd==='L'&&side<0)||(sd==='S'&&side>0))break;if(flt==='ma'&&Math.sign(d.pc-d.ma)!==side)break;if(flt==='rev'&&Math.sign(d.pc-d.ma)===side)break;
   const risk=Math.max(st*w,c*0.0015);tr.push(L.trade(d,i,side,c-side*risk,k?c+side*k*risk:null,flat(d),null));break}}
 add(`vb ${x}×${b} ${sd} stop${st} k${k} ${flt||'-'}`,tr)}
// 5. écart d'ouverture : suivre / combler, seuil en ATR ; confirmation 15/30 min ou non
for(const lo of [0.15,0.3,0.5])for(const hi of [0.6,9])for(const dir of [1,-1])for(const cf of [0,15,30])for(const k of [null,1,2])for(const sm of [0.25,0.5]){if(hi<=lo)continue;const tr=[];
 for(const d of D){if(!d.pc||!d.atr)continue;const g=d.O/d.pc-1;if(Math.abs(g)<lo*d.atr||Math.abs(g)>hi*d.atr)continue;const i=cf?L.at(d,570+cf):0;if(i<0)continue;const c=d.c[i],side=Math.sign(g)*dir;if(cf&&Math.sign(c-d.O)!==side)continue;const risk=sm*d.atr*c;tr.push(L.trade(d,i,side,c-side*risk,k?c+side*k*risk:null,flat(d),null))}
 add(`gap ${lo}-${hi} ${dir>0?'suivre':'combler'} conf${cf} k${k} stop${sm}atr`,tr)}
// 6. contexte journalier : achat/vente à l'ouverture après baisse/hausse, sortie clôture
for(const c0 of ['dn1','dn2','dn3','up1','up2','up3','ibsL','ibsH','big-','big+','in'])for(const side of [1,-1])for(const flt of ['','ma+','ma-'])for(const k of [null,1,2])for(const sm of [0.5,1]){const tr=[];
 for(let j=201;j<N;j++){const d=D[j],p=D[j-1],q=D[j-2],r=D[j-3],z=D[j-4];const C=x=>x.c.at(-1);const dn=[C(p)<C(q),C(q)<C(r),C(r)<C(z)],ib=(C(p)-p.Lo)/(p.H-p.Lo||1),rt=C(p)/C(q)-1;
  const ok={dn1:dn[0]&&!dn[1],dn2:dn[0]&&dn[1]&&!dn[2],dn3:dn[0]&&dn[1]&&dn[2],up1:!dn[0]&&dn[1],up2:!dn[0]&&!dn[1]&&dn[2],up3:!dn[0]&&!dn[1]&&!dn[2],ibsL:ib<0.2,ibsH:ib>0.8,'big-':rt<-1*d.atr,'big+':rt>1*d.atr,in:p.H<q.H&&p.Lo>q.Lo}[c0];if(!ok)continue;
  if(flt==='ma+'&&!(d.pc>d.ma))continue;if(flt==='ma-'&&!(d.pc<d.ma))continue;const c=d.c[0],risk=sm*d.atr*c;tr.push(L.trade(d,0,side,c-side*risk,k?c+side*k*risk:null,flat(d),null))}
 add(`ctx ${c0} ${side>0?'achat':'vente'} ${flt||'-'} k${k} stop${sm}atr`,tr)}
res.sort((a,b)=>b.t-a.t);fs.mkdirSync(__dirname+'/out',{recursive:true});fs.writeFileSync(__dirname+`/out/${m}.json`,JSON.stringify(res.map(({tr,...r})=>r)));
const fam={};for(const r of res){const F=r.id.split(' ')[0];(fam[F]||=[]).push(r)}
console.log(`## ${m} : ${res.length} variantes, coût ${cost} %`);for(const [F,l] of Object.entries(fam)){console.log(`-- ${F} : ${l.length} variantes, ${l.filter(x=>x.m>0).length} positives, t médian ${L.f(l.map(x=>x.t).sort((a,b)=>a-b)[l.length>>1],2)}`);for(const r of l.slice(0,F.startsWith('noise')||F==='elan'?9:5))console.log(`   ${r.id.padEnd(46)} n ${String(r.n).padStart(5)} R ${L.f(r.m)} t ${L.f(r.t,2)} gagn ${(100*r.w).toFixed(0)} % · 2010-18 ${L.f(r.m1)} (${L.f(r.t1,1)}) · 2019-26 ${L.f(r.m2)} (${L.f(r.t2,1)}) · années + ${r.yp}/${r.yn}`)}
