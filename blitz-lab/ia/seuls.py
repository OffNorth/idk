# chaque indice seul : R moyen par tranche de 20 %, sur 2011–19 puis 2020–26 (classés par stabilité entre les deux périodes)
import numpy as np, sys
from base import *
Z=np.load('out/indices.npz'); A=np.load('out/accord.npz'); F=np.column_stack([Z['E'],A['A'],X[:,5:9]]); C=list(Z['col'])+list(A['col'])+['forme20','gagn50','Rmoy50','marche30']
def go(g,b,top=14,only=None):
    print('\n==',g,int(b.sum()),'signaux, moyenne %+.4f'%dmean(R[b],N[b],day[b])[0]); out=[]
    for i,c in enumerate(C):
        if only and c not in only: continue
        f=F[:,i]; ok=b&np.isfinite(f)
        if ok.sum()<500: continue
        qs=np.unique(np.quantile(f[ok],[.2,.4,.6,.8])); k=np.digitize(f,qs); r=[]
        for P0 in (ok&(yr<2020),ok&(yr>=2020)): r.append([dmean(R[P0&(k==z)],N[P0&(k==z)],day[P0&(k==z)]) for z in range(len(qs)+1)])
        sl=[(x[-1][0]-x[0][0])/np.hypot(x[-1][1],x[0][1]) for x in r]; out.append((min(abs(sl[0]),abs(sl[1])) if sl[0]*sl[1]>0 else 0,c,r,sl))
    for z,c,r,sl in sorted(out,key=lambda x:-x[0])[:top]: print(f'{c:13s}','11–19:',' '.join('%+.3f'%m for m,_ in r[0]),'(t %+.1f)'%sl[0],'| 20–26:',' '.join('%+.3f'%m for m,_ in r[1]),'(t %+.1f)'%sl[1])
b=(N>0)&(intr==1)
go('or',b&(mk=='gold')); go('argent',b&(mk=='silver'),8)
fa=np.array([(s.split(':')[1].split('_')+['-'])[1] for s in sid]) 
for f in ('noise','orb15','orb10l','orb30l','or60','wvb05','wvb07','mom10','crabel4','orb5s'): go('Nasdaq '+f,b&(mk=='nas100')&(fa==f),5)
