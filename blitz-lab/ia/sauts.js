// Pourquoi un compte ne prend pas un signal : compteurs du moteur par marché. ACC=… node sauts.js
const src=require('fs').readFileSync(__dirname+'/rejeu.js','utf8');const cut=src.indexOf('const st=l=>');const M=new module.constructor();M.paths=module.paths;M.filename=__dirname+'/rejeu.js';M.id=M.filename;
M._compile(src.slice(0,cut).replace('const mem={},store=','const mem=globalThis.MEM={},store=')+`
const n={};for(const t of TR)if(new Date(t.entryT*1e3).getUTCFullYear()===2024)n[t.m]=(n[t.m]||0)+1;console.log(ACC,'signaux 2024',JSON.stringify(n));
run(DAYS.findIndex(d=>d.date>='2024-01-01'),252);const s=globalThis.MEM[A.file];const o={};for(const k in s)if(typeof s[k]==='number')o[k]=s[k];console.log(JSON.stringify(o));const c={};for(const t of s.closed||[])c[t.market]=(c[t.market]||0)+1;console.log('fermés (derniers)',JSON.stringify(c));console.log('journal',JSON.stringify((s.log||[]).slice(-3)).slice(0,400));`,M.filename);
