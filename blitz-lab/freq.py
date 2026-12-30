# SELLATE=60 node fam_wf.js nas100 0.02 et spx 0.016 (out/wf_*), puis python3 freq.py → out/freq.json. Un bot qui remet ses stratégies à jour : à chaque période, on reprend la meilleure variante de chaque famille sur les N derniers jours connus, puis on mesure la période d'après
import json,numpy as np,sys
def load(m):
    J=json.load(open(f'out/wf_{m}.json')); n=len(J['dates']); return np.array(J['names']),np.array(J['dates']),np.fromfile(f'out/wf_{m}.f32',dtype=np.float32).reshape(-1,n)
fam=lambda s: 'orb' if s.startswith('orb') else s.split(' ')[0]
D={}
for m in ('nas100','spx'):
    nm,dt,A=load(m); F=np.array([fam(s) for s in nm]); sc=np.array([' sc' in s for s in nm]); keep=sc&np.isin(F,('noise','orb','vb')); nm,F,A=nm[keep],F[keep],A[keep].astype(np.float64)
    z=lambda x: np.concatenate([np.zeros((len(x),1)),np.cumsum(x,1)],1); D[m]=(nm,dt,F,A,z(A),z(A*A),z((A!=0).astype(np.float64))); print(m,A.shape,dt[0],dt[-1],flush=True)
FR={'jour':1,'semaine':5,'mois':21,'trimestre':63,'an':252}; LB={'1 mois':21,'3 mois':63,'6 mois':126,'1 an':252,'3 ans':756,'tout':10**9}
out={};sel={}
for fn,fr in FR.items():
    for ln,lb in LB.items():
        R={};N={};ch=0;tot=0;S={}
        for m,(nm,dt,F,A,C,Q,K) in D.items():
            j0=int(np.argmax(dt>='2016-01-01'))
            for f in ('noise','orb','vb'):
                ids=np.where(F==f)[0]; prev=None
                for j in range(j0,len(dt),fr):
                    a=max(0,j-lb); n=j-a; s=C[ids,j]-C[ids,a]; q=Q[ids,j]-Q[ids,a]; k=K[ids,j]-K[ids,a]; mu=s/n; sd=np.sqrt(np.maximum(q/n-mu*mu,1e-12)); t=mu/sd*np.sqrt(n); t[k<max(4,min(15,n*0.06))]=-9
                    b=ids[int(np.argmax(t))]; tot+=1; ch+=(b!=prev); prev=b; e=min(len(dt),j+fr)
                    for d in range(j,e): R[dt[d]]=R.get(dt[d],0)+A[b,d]; N[dt[d]]=N.get(dt[d],0)+(A[b,d]!=0)
                    S.setdefault(str(dt[j]),[]).append([m,f,str(nm[b])])
        ds=sorted(R); r=np.array([R[d] for d in ds]); y=np.array([d[:4] for d in ds]); ny=len(r)/252; per={k:round(float(r[y==k].sum()),0) for k in sorted(set(y))}
        out[f'{fn}|{ln}']=dict(Ran=r.sum()/ny,Rt=r.sum()/max(1,sum(N.values())),pos=sum(v>0 for v in per.values()),n=len(per),rec=per.get('2025',0)+per.get('2026',0),per=per,chg=ch/max(1,tot),sharpe=r.mean()/r.std()*np.sqrt(252)); sel[f'{fn}|{ln}']=S
        o=out[f'{fn}|{ln}']; print(f"{fn:10s} sur {ln:7s} {o['Ran']:6.1f} R/an  {o['Rt']:+.3f} R/trade  Sharpe {o['sharpe']:.2f}  {o['pos']}/{o['n']} ans +  2025-26 {o['rec']:+.0f}  change {100*o['chg']:.0f} % | "+' '.join(f"{k[2:]}:{v:+.0f}" for k,v in per.items()),flush=True)
# repère : sans choisir (moyenne de toutes les variantes des 3 familles)
R={}
for m,(nm,dt,F,A,*_) in D.items():
    for f in ('noise','orb','vb'):
        x=A[F==f].mean(0)
        for d,v in zip(dt,x):
            if d>='2016-01-01': R[d]=R.get(d,0)+v
r=np.array([R[d] for d in sorted(R)]); print('sans choisir (moyenne de toutes les variantes)',round(r.sum()/len(r)*252,1),'R/an')
json.dump({'stats':out,'sel':sel},open('out/freq.json','w'))
