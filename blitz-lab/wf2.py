# Choix honnête : pour chaque année Y, on choisit les meilleures variantes sur les seules années d'avant, puis on mesure l'année Y.
import json,numpy as np,sys
def load(m):
    J=json.load(open(f'out/wf_{m}.json')); n=len(J['dates']); A=np.fromfile(f'out/wf_{m}.f32',dtype=np.float32).reshape(-1,n); return np.array(J['names']),np.array(J['dates']),A
D={m:load(m) for m in ('nas100','spx')}
fam=lambda s: s.split(' ')[0].rstrip('0123456789') if s.startswith('orb') else s.split(' ')[0]
S=lambda a: a.mean()/a.std()*np.sqrt(252) if len(a) and a.std()>0 else 0
def wf(topk,fams,mode='t',score=True,verbose=False):
    out={};tot=0;ntr=0
    for m,(nm,dt,A) in D.items():
        yr=np.array([d[:4] for d in dt]).astype(int); F=np.array([fam(s) for s in nm]); isc=np.array([' sc' in s for s in nm])
        for Y in range(2016,2027):
            tr=yr<Y; te=yr==Y; X=A[:,tr]; mean=X.mean(1); sd=X.std(1); t=mean/np.maximum(sd,1e-9)*np.sqrt(tr.sum())
            if mode=='recent':  # moitié du poids sur les 4 dernières années
                rr=(yr<Y)&(yr>=Y-4); X2=A[:,rr]; t=(t+X2.mean(1)/np.maximum(X2.std(1),1e-9)*np.sqrt(rr.sum()))/2
            for f in fams:
                ok=(F==f)&(isc if score=='only' else (~isc if not score else np.ones(len(F),bool))); ids=np.where(ok)[0]
                if not len(ids): continue
                b=ids[np.argsort(-t[ids])[:topk]]
                for i in b:
                    r=A[i,te]; out.setdefault((m,f),[]).append((Y,nm[i],t[i],r.sum()/len(b),(r!=0).sum()/len(b),mean[i]*252,r/len(b),dt[te]))
    return out
def rep(out,lab):
    alld={};print('##',lab)
    for (m,f),l in out.items():
        R=sum(x[3] for x in l); n=sum(x[4] for x in l); IS=np.mean([x[5] for x in l]); ny=len({x[0] for x in l}); ys={}
        for x in l:
            ys[x[0]]=ys.get(x[0],0)+x[3]
            for d,r in zip(x[7],x[6]): alld[d]=alld.get(d,0)+r
        print(f"  {m:6s} {f:6s} vu avant {IS:5.1f} R/an → année suivante {R/ny:5.1f} R/an, {R/n:+.3f} R/trade, {sum(v>0 for v in ys.values())}/{ny} années + | "+' '.join(f"{y%100}:{v:+.0f}" for y,v in sorted(ys.items())))
    a=np.array([alld[d] for d in sorted(alld)]); yr=np.array([d[:4] for d in sorted(alld)]); print(f"  TOTAL {a.sum()/len(a)*252:.1f} R/an Sharpe {S(a):.2f} · par année "+' '.join(f"{y[2:]}:{a[yr==y].sum():+.0f}" for y in sorted(set(yr))))
F=('noise','orb','gap','vb','elan')
rep(wf(1,F,score=False),'1 variante par famille, sans filtre')
rep(wf(5,F,score=False),'5 variantes par famille, sans filtre')
rep(wf(1,F,score='only'),'1 variante par famille, avec filtre')
rep(wf(5,F,score='only'),'5 variantes par famille, avec filtre')
