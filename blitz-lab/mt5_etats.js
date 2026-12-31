// États successifs du compte Blitz (vrai moteur du bot, replay.js) pour rejouer le programme MT5 démo : Y0=2024 LATE=60 node mt5_etats.js → out/mt5_etats.json, puis mt5_rejeu.py
const FA=require('../src/ftmoAccount'),orig=FA.createFtmo,log=[],trades=[];let k0;
const pos=p=>({market:p.market,sid:p.sid,side:p.side,entry:p.entry,sl:p.sl,sl0:p.sl0??p.sl,entryT:p.entryT+305,risk:p.risk,notional:p.notional}); // en direct, entryT = quelques secondes après la fin de la bougie
FA.createFtmo=o=>{const f=orig(o),on=f.onCycle;f.onCycle=(evs,px,t,...r)=>{const out=on.call(f,evs,px,t,...r),s=o.store.loadJson('blitz.json',null);
  if(s){const open=Object.values(s.open||{}).map(pos),k=JSON.stringify([open.map(p=>p.market+p.sid+p.entryT),s.attempt,s.phase]);if(k!==k0){k0=k;log.push([Math.ceil(t),{phase:s.phase,attempt:s.attempt,capital:s.capital,balance:s.balance,open}])}}
  for(const e of out)if(e.type==='trade')trades.push({...pos(e.p),exit:e.p.exit,exitT:e.p.exitT,pnl:e.p.pnl,reason:e.p.reason});return out};return f};
process.env.QUIET='1';const R=require('./replay'),z=R.run(0,R.DAYS.length);require('fs').writeFileSync(__dirname+'/out/mt5_etats.json',JSON.stringify({log,trades}));
console.log(R.DAYS[0].date,'→',R.DAYS.at(-1).date,log.length,'états',trades.length,'trades, net',Math.round(z.net));
