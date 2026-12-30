// Monte Carlo du site pour Blitz : vrai moteur, trades choisis à l'aveugle (2016–2026), années réelles (une par date de départ, tous les STEP jours de bourse)
// node mcblitz.js <fichier> <part/parts> ; puis mcblitz_join.js pour le format du site (scripts/year-mc.js PATHLOG)
process.env.DIST=1;process.env.QUIET=1;process.env.BLIND='1';process.env.Y0='2016';const file=require('path').resolve(process.argv[2]);const [part,parts]=(process.argv[3]||'0/1').split('/').map(Number);
const R=require('./replay'),fs=require('fs');const D=R.DAYS,STEP=+(process.env.STEP||3),FEE=1147,CAP=2e5;const ms=d=>Date.parse(d+'T00:00:00Z')/864e5;const out=[];let k=0;
for(let a=0;a<D.length;a+=STEP,k++){const d0=ms(D[a].date);if(d0+365>ms(D.at(-1).date)+1)break;if(k%parts!==part)continue;let n=0;while(a+n<D.length&&ms(D[a+n].date)<d0+365)n++;
 const ev=[['B',0,FEE]];let bal=CAP,ph='e',refund=FEE,clock=0,since=0,first=null,passAt=null,nT=0,funded=0,fPaid=0,hadPay=true;const delays=[];const rd=x=>Math.round(x*1000)/1000;
 const z=R.run(a,n,{rec:(e,j)=>{const base=ms(D[a+j].date)-d0;if(clock<base)clock=base+.6;
  if(e.type==='trade'){const p=e.p;const x=rd(p.exitT/86400-d0);clock=Math.max(clock,x);bal+=p.pnl;nT++;ev.push(['T',x,p.market,`${p.market}:${p.sid}`,p.side==='long'?1:-1,Math.round(p.pnl),Math.round(bal),ph])}
  else if(e.type==='pass'){if(e.phase===1){ev.push(['Q',rd(clock)]);bal=CAP}else{ev.push(['P',rd(clock),'target']);if(!first)first='target';passAt??=clock;funded++;hadPay=false;ph='f';bal=CAP;/* 2 jours ouvrés d'attente */let d=Math.floor(clock),m=2;while(m>0){d++;if(![0,6].includes(new Date((d0+d)*864e5).getUTCDay()))m--}since=d;if(d<365)ev.push(['S',d])}}
  else if(e.type==='payout'){bal-=e.amount;const mine=e.trader+refund;refund=0;ev.push(['W',rd(clock),Math.round(e.amount),Math.round(mine)]);if(!hadPay){hadPay=true;fPaid++;delays.push(clock-since)}}
  else if(e.type==='fail'){const f=/funded/.test(e.why);ev.push([f?'L':'F',rd(clock),/daily/.test(e.why)?'daily':'maxloss']);if(!f&&!first)first='fail';ph='e';bal=CAP;refund=FEE;let d=Math.floor(clock)+1;while([0,6].includes(new Date((d0+d)*864e5).getUTCDay()))d++;ev.push(['B',Math.min(365,d),FEE])}}});
 if(ph==='e')ev.push(['X',365,'open']);
 // contrôle : gain net de l'animation = gain net du moteur
 const chk=ev.reduce((s,e)=>s+(e[0]==='B'?-e[2]:e[0]==='W'?e[3]:0),0);if(Math.abs(chk-z.net)>5)throw new Error(`${D[a].date} ${chk} ${z.net}`);
 out.push({from:D[a].date,net:Math.round(z.net),ev,first:first||'open',passAt,funded,fPaid,delays,pays:z.pays,lost:z.lost,bought:z.ev,nT})}
fs.writeFileSync(file,JSON.stringify(out));console.log(part,out.length,'parcours')
