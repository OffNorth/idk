# Même sélection à l'aveugle, mais sans aucun filtre « score » → out/wfsel_ns.json
import json,numpy as np
src=open('wfsel.py').read().split('def sel(')[0]
exec(src)
out={}
for m,(nm,dt,A) in D.items():
    yr=np.array([d[:4] for d in dt]).astype(int); F=np.array([fam(s) for s in nm]); ns=np.array([' sc' not in s for s in nm])
    for Y in range(2015,2028):
        tr=yr<Y; X=A[:,tr]; t=X.mean(1)/np.maximum(X.std(1),1e-9)*np.sqrt(tr.sum())
        for f in ('noise','orb','vb'):
            ids=np.where((F==f)&ns)[0]; b=ids[np.argmax(t[ids])]; out.setdefault(str(Y),[]).append([m,f,str(nm[b]),round(float(t[b]),2),round(float(X[b].mean()*252),1)])
json.dump({'top1':out},open('out/wfsel_ns.json','w'))
for Y in ('2016','2021','2026'): print(Y,' || '.join(f"{m[0]} {n} (t{t})" for m,f,n,t,R in out[Y]))
