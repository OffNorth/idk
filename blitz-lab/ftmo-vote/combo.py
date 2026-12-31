# Blitz (vrai moteur du bot, 847 départs réels à l'aveugle) et le vote sur FTMO 200K, mêmes dates de départ : corrélation, et les deux ensemble
from fv import *
import json,petites as Q
L=json.load(open('../out/mcb_0.json'))+json.load(open('../out/mcb_1.json'));L.sort(key=lambda x:x['from'])
fr=np.array([x['from'] for x in L]);bz=np.array([x['net'] for x in L],float);i0=np.searchsorted(d,fr);ok=i0+252<=len(d);fr,bz,i0=fr[ok],bz[ok],i0[ok];s=i0[:,None]+np.arange(252)
print(len(fr),'départs communs,',fr[0],'→',fr[-1],'| Blitz : moyenne %.0f, médiane %.0f, 10 %% pires %.0f, vert %.0f %%'%(bz.mean(),np.median(bz),np.percentile(bz,10),100*(bz>0).mean()))
f=lambda v:f"moy {v.mean():+7.0f} méd {np.median(v):+7.0f} 10% {np.percentile(v,10):+7.0f} pire {v.min():+7.0f} vert {100*(v>0).mean():3.0f}%"
luc=np.mean([Q.go('50K',Q.PLAN[1],5,nm,s)[:,0] for nm in ('avec3','sans3')],0)
print('Lucid vote 50K, 1 compte          ',f(luc),'| corrélation avec Blitz %.2f'%np.corrcoef(luc,bz)[0,1])
for lab,ce,cf,dll in (('agressif',16,13,.04),('fort',13,10,.03),('moyen',10,8,.03),('raisonnable',8,6,.03)):
    R=[go(nm,'reel',ce,cf,dll,s=s) for nm in ('avec3','sans3')];v=np.mean([r[:,0] for r in R],0)
    print(f'\n{lab:12} vote FTMO 200K      ',f(np.concatenate([r[:,0] for r in R])),'| corrélation avec Blitz %.2f'%np.mean([np.corrcoef(r[:,0],bz)[0,1] for r in R]))
    print('             Blitz + vote (400K) ',f(np.concatenate([r[:,0]+bz for r in R])));print('             2 × vote (400K)     ',f(np.concatenate([2*r[:,0] for r in R])))
    y=np.array([x[:4] for x in fr]);print('             par année de départ (k$, Blitz | vote) ',' '.join(f"{a[2:]}:{bz[y==a].mean()/1000:.0f}|{v[y==a].mean()/1000:.0f}" for a in sorted(set(y))))
print('2 × Blitz                         ',f(2*bz))
