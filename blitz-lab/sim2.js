// Simulateur de compte générique, bougie par bougie. c : règles ; pol : politique (risque $ par trade selon phase/état)
const CV={nas100:55700,spx:36960};
function day(T,st,r,risk,L,mx){let bal=st.bal,peak=st.peak,F=st.floor,q=0,done=false,n=0;const b0=bal,open=[];const DL=r.dll?b0-r.dll:-Infinity;
 for(let b=0;b<79;b++){if(open.length){let w=0,g=0,cl=0;for(const p of open){const s=p.t.P[b-p.t.i-1];w+=p.N*(s[0]-p.t.cost)/100;g+=p.N*(s[1]-p.t.cost)/100;cl+=p.N*(s[2]-p.t.cost)/100}
   if(!r.eod){peak=Math.max(peak,bal+g);F=Math.max(F,Math.min(peak-r.D,r.lock))}
   if(bal+w<=F)return {bal:F,peak,dead:1,n};if(r.dll&&bal+w<=DL){if(r.dllHard)return {bal:DL,peak,dead:2,n};bal=DL;open.length=0;done=true;continue}
   if(bal+(open.length===1?g:cl)-b0>=L){bal=open.length===1?b0+L:bal+cl;open.length=0;done=true}
   else for(let k=open.length-1;k>=0;k--){const p=open[k],s=p.t.P[b-p.t.i-1];if(s[3]){bal+=p.N*(s[2]-p.t.cost)/100;open.splice(k,1)}}}
  while(q<T.length&&T[q].i<b)q++;while(q<T.length&&T[q].i===b){const t=T[q++];if(done||open.length>=mx)continue;const oR=open.reduce((a,p)=>a+p.R,0);let R=risk({room:bal-F,bal,day:bal-b0,n,t,open:oR,b0});if(!(R>0))continue;if(r.dll)R=Math.min(R,(bal-DL-oR)*.97);if(!(R>0))continue;let N=R/(t.sp/100);
   if(r.micros){const cv=CV[t.m];let k=Math.floor(N/cv+1e-9);k=Math.min(k,r.micros-open.reduce((a,p)=>a+p.k,0));if(k<1)continue;open.push({t,N:k*cv,k,R:k*cv*t.sp/100})}else{N=Math.min(N,r.maxN||1e12);open.push({t,N,k:0,R:N*t.sp/100})}n++}}
 return {bal,peak,dead:0,n}}
function run(D,c,pol,H=D.length){const S0=()=>({bal:0,peak:0,floor:-c.e.D});let ph=0,step=0,td=0,st=S0(),best=0,net=-c.price,ev=1,pass=0,pays=0,paid=0,fails=0,lost=0,fPay=null,fPass=null,first=null,cal=0,hold=0;let refund=c.refund?c.price:0;const byDay=pol.trace?[]:null;
 const dead=()=>{if(ph)lost++;else fails++;net-=c.price;ev++;ph=0;step=0;td=0;refund=c.refund?c.price:0;st=S0();best=0;first=null};
 for(let j=0;j<H;j++){const T=D[j];if(hold>0){hold--;continue}
  const r=ph?c.f:c.e,TG=step?c.target2:c.target;let L=Infinity;if(!ph){const need=TG-st.bal;L=Math.min(pol.LE??Infinity,Math.max(need,c.cons<1?best/c.cons-st.bal:0)+c.target*.003);}else L=pol.LF??Infinity;
  const x=day(T,st,r,s=>pol.risk(ph,s,st),L,pol.mx??2);if(x.n){td++;if(first===null)first=j}
  if(x.dead){dead();if(byDay)byDay.push(net);continue}
  const g=x.bal-st.bal;best=Math.max(best,g);st.bal=x.bal;st.peak=Math.max(st.peak,r.eod?x.bal:x.peak);const nf=r.fixed?-r.D:Math.min(st.peak-r.D,r.lock);st.floor=Math.max(st.floor,nf);if(st.bal<=st.floor){dead();if(byDay)byDay.push(net);continue}
  if(!ph){if(st.bal>=TG&&td>=(c.minDays||0)&&(c.cons>=1||best<=c.cons*st.bal+1e-6)){if(c.target2&&!step){step=1;td=0;st=S0();best=0;first=null;hold=c.review||0;if(byDay)byDay.push(net);continue}step=0;td=0;pass++;if(fPass===null)fPass=j+1;ph=1;st={bal:0,peak:0,floor:-c.f.D};best=0;first=null;hold=c.review||0}}
  else if(c.type==='ftmo'){if(first!==null&&j-first>=9&&st.bal>=(pol.minPay??1)&&(c.consF>=1||best<=c.consF*st.bal)){pays++;paid+=st.bal*c.split+refund;net+=st.bal*c.split+refund;refund=0;if(fPay===null)fPay=j+1;st={bal:0,peak:0,floor:-c.f.D};best=0;first=null;hold=c.payHold||0}}
  else{const w=st.bal-c.buffer-(pol.keep||0);if(w>=Math.max(c.minPay,pol.minPay||0)){pays++;paid+=w*c.split;net+=w*c.split;st.bal-=w;st.peak=Math.max(st.peak,c.buffer);st.floor=c.f.lock;if(fPay===null)fPay=j+1}}
  if(byDay)byDay.push(net)}
 return {net,ev,pass,pays,paid,fails,lost,fPay,fPass,byDay}}
const lucid=(o={})=>({type:'lucid',target:9000,cons:.52,price:300,e:{D:4500,lock:100,eod:true,micros:100},f:{D:4500,lock:100,eod:false,micros:100},buffer:4600,minPay:500,split:.9,...o});
const ftmo=(k=200000,o={})=>({type:'ftmo',target:.1*k,cons:.5,consF:.5,price:k===200000?1060:530,e:{D:.1*k,lock:Infinity,eod:true,dll:.03*k,dllHard:true,maxN:20*k},f:{D:.1*k,lock:Infinity,eod:true,dll:.03*k,dllHard:true,maxN:20*k},split:.9,review:2,payHold:2,...o});
const ftmo2=(k=200000,o={})=>({type:'ftmo',target:.1*k,target2:.05*k,minDays:4,cons:1,consF:1,price:k===200000?1147:573,refund:true,e:{D:.1*k,fixed:true,lock:Infinity,eod:true,dll:.05*k,dllHard:true,maxN:20*k},f:{D:.1*k,fixed:true,lock:Infinity,eod:true,dll:.05*k,dllHard:true,maxN:20*k},split:.8,review:2,payHold:2,...o});
const ftfut=(o={})=>({type:'lucid',target:9000,cons:.5,price:269,e:{D:6000,lock:0,eod:true,dll:2000,dllHard:true,micros:150},f:{D:6000,lock:0,eod:true,dll:2000,dllHard:true,micros:150},buffer:6000,minPay:500,split:.9,...o});
function evalP(D,c,pol,A=0,B=D.length,H=250,step=10){const r=[];for(let s=A;s+H<=B;s+=step)r.push(run(D.slice(s,s+H),c,pol));const n=r.map(x=>x.net).sort((a,b)=>a-b),q=p=>n[Math.floor((n.length-1)*p)],av=f=>r.reduce((a,x)=>a+f(x),0)/r.length;const at=(h)=>{let a=0,k=0;for(let s=A;s+h<=B;s+=step){a+=run(D.slice(s,s+h),c,pol).net;k++}return a/k};const fp=r.map(x=>x.fPay??999).sort((a,b)=>a-b);
 return {mean:av(x=>x.net),med:q(.5),p10:q(.1),p90:q(.9),pos:n.filter(x=>x>0).length/n.length,ev:av(x=>x.ev),pass:av(x=>x.pass),pr:av(x=>x.pass)/Math.max(1e-9,av(x=>x.pass+x.fails)),pays:av(x=>x.pays),fp:fp[fp.length>>1],q63:fp.filter(x=>x<=63).length/fp.length,q125:fp.filter(x=>x<=125).length/fp.length,at}}
module.exports={run,evalP,lucid,ftmo,ftmo2,ftfut,day};
