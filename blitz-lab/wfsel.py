# Sélection année par année (sans regarder l'année jouée) → out/wfsel.json
import json,numpy as np
exec(open('wf2.py').read().split("F=('noise'")[0])
def sel(topk,fams,score,start=2015,neigh=False):
    out={}
    for m,(nm,dt,A) in D.items():
        yr=np.array([d[:4] for d in dt]).astype(int); F=np.array([fam(s) for s in nm]); isc=np.array([' sc' in s for s in nm])
        for Y in range(start,2028):
            tr=yr<Y; X=A[:,tr]; t=X.mean(1)/np.maximum(X.std(1),1e-9)*np.sqrt(tr.sum())
            for f in fams:
                ids=np.where((F==f)&(isc if score else np.ones(len(F),bool)))[0]; b=ids[np.argsort(-t[ids])[:topk]]
                for i in b: out.setdefault(str(Y),[]).append([m,f,str(nm[i]),round(float(t[i]),2),round(float(X[i].mean()*252),1)])
    return out
r={'top1':sel(1,('noise','orb','vb','elan','gap'),True),'top3':sel(3,('noise','orb','vb','elan','gap'),True)}
json.dump(r,open('out/wfsel.json','w'))
for Y in ('2016','2020','2024','2026','2027'): print(Y,' || '.join(f"{m[0]} {n} (t{t})" for m,f,n,t,R in r['top1'][Y]))
