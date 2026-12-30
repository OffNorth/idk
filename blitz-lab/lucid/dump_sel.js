// Trades (trajet de 5 min, entrée 1 min après) des variantes choisies chaque année : node dump_sel.js <jeu> ; « fit » = variantes 2027 sur toutes les années ; « z » = stratégies NQ de Blitz
const fs=require('fs');const V=require('../variants'),G=require('../gen'),L=require('../lib');const SEL=JSON.parse(fs.readFileSync(__dirname+'/sel.json'));const [,,jeu]=process.argv;const m='nas100';
const f=fs.readFileSync(__dirname+`/../${m}_fwd.bin`),a=new Float64Array(f.buffer,f.byteOffset,f.length/8),FW=new Map();for(let i=0;i<a.length;i+=5)FW.set(a[i],a[i+1]);
const D=G.data(m),ix=new Map(D.map(d=>[d.d,d]));const out=[];let drop=0;
const put=(k,name,from,to)=>{for(const [dd,l] of V.trades(m,name)){if(dd<from||dd>to)continue;for(const t of l){const d=ix.get(dd),e2=FW.get(d.T[t.i]);const sl=t.e*(1-t.side*t.sp/100);let e=t.e,P=t.P,sp=t.sp;if(Number.isFinite(e2)){if(t.side*(e2-sl)<=0){drop++;continue}const g=x=>t.side*(t.e*(1+t.side*x/100)/e2-1)*100;P=t.P.map(b=>[g(b[0]),g(b[1]),g(b[2]),b[3]]);e=e2;sp=Math.abs(e2-sl)/e2*100}
 out.push({k,d:dd,em:t.em,side:t.side,sp:+sp.toFixed(5),P:P.map(b=>[+b[0].toFixed(4),+b[1].toFixed(4),+b[2].toFixed(4)])})}}};
if(jeu.startsWith('fit')){for(const [k,n] of SEL[jeu.slice(3)]['2027'])put(k,n,'2011-08-15','2026-12-31')}
else for(const Y of Object.keys(SEL[jeu])){if(Y==='2027')continue;for(const [k,n] of SEL[jeu][Y])put(k,n,Y+'-01-01',Y+'-12-31')}
fs.writeFileSync(__dirname+`/tr_${jeu}.json`,JSON.stringify(out));const R=out.map(t=>(t.P.at(-1)[2]-.006)/t.sp);console.log(jeu,out.length,'trades',(R.reduce((x,y)=>x+y,0)/R.length).toFixed(3),'R, déjà au stop',drop,'stop médian %',out.map(t=>t.sp).sort((x,y)=>x-y)[out.length>>1]);
