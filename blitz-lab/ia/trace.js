// Quels trades un compte prend vraiment (moteur du bot), par marché, et leur R moyen : ACC=… MODE=… node trace.js
process.env.TRACE='1';const src=require('fs').readFileSync(__dirname+'/rejeu.js','utf8').replace("eat=(out,j)=>{for(const e of out){","eat=(out,j)=>{for(const e of out){if(globalThis.TR0)globalThis.TR0(e,j);");
const cut=src.indexOf('const st=l=>');const M=new module.constructor();M.paths=module.paths;M.filename=__dirname+'/rejeu.js';M.id=M.filename;
M._compile(src.slice(0,cut)+`
const key=new Map();for(const t of TR)key.set(t.m+':'+t.id+':'+t.entryT,(t.side*(t.exit-t.entry))/Math.abs(t.entry-t.sl));
const C={};let shown=0;globalThis.TR0=(e,j)=>{if(e.type==='open'){if(!shown++&&process.env.VOIR)console.log(JSON.stringify(e).slice(0,600));const p=e.pos||e.p||Object.values(e.s.open).at(-1);const k=p.market+':'+p.sid+':'+p.entryT;const r=key.get(k);const y=DAYS[cur+j].date.slice(0,4)<'2020'?'15–19':'20–26';const m=k.split(':')[0];for(const q of [m,'tout']){const z=(C[y+' '+q]||=[0,0,0,0]);z[0]++;if(r===undefined)z[3]++;else{z[1]+=r;z[2]+=r>0}}}};
let cur=0;for(let a=DAYS.findIndex(d=>d.date>='2015-01-01');a+252<=DAYS.length;a+=252){cur=a;run(a,252)}
console.log(ACC,MODE,Object.entries(C).sort().map(([k,z])=>k+' : '+z[0]+' trades '+(z[1]/Math.max(1,z[0]-z[3])).toFixed(3)+' R '+Math.round(100*z[2]/Math.max(1,z[0]-z[3]))+' % (sans prix '+z[3]+')').join(' | '));
`,__dirname+'/rejeu.js');
