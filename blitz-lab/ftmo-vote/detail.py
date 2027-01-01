from fv import *
y=np.array([x[:4] for x in d]);g=np.random.default_rng(9)
for lab,ce,cf,dll in (('moyen',10,8,.03),('agressif',16,13,.04)):
    for nm in ('avec3','sans3','fitavec3'):
        o=[]
        for a in [str(v) for v in range(2012 if nm=='fitavec3' else 2016,2027)]:
            ix=np.where(y==a)[0];s=ix[np.random.default_rng(int(a)).integers(0,len(ix),(1500,252))];r=go(nm,'mel',ce,cf,dll,s=s)[:,0];o.append(f"{a[2:]}:{np.median(r)/1000:+.0f}({100*(r>0).mean():.0f}%)")
        print(f'{lab:9}{nm:9}',' '.join(o))
# délais et dépenses, risque moyen
R=np.concatenate([go(nm,q,10,8,.03,s=seqs(q,n=1500)) for nm in ('avec3','sans3') for q in ('mel','reel')])
w=R[R[:,5]>0,5];print('moyen : 1er retrait ≤ 3 mois %.0f %%, ≤ 6 mois %.0f %%, ≤ 12 mois %.0f %% | avancé avant le 1er gain : médiane %.0f, 1 sur 10 %.0f | 1re éval réussie %.0f %% | évals ≥ 5 : %.0f %% | perte totale moyenne quand l\'année est rouge %.0f, pire %.0f | retraits/an %.1f'%(100*(R[:,5].clip(0)*(R[:,5]>0)<=63)[R[:,5]>0].sum()/len(R),100*((R[:,5]>0)&(R[:,5]<=126)).mean(),100*(R[:,5]>0).mean(),np.median(R[:,6]),np.percentile(R[:,6],10),100*(R[:,7]==1).sum()/(R[:,7]>=0).sum(),100*(R[:,1]>=5).mean(),R[R[:,0]<=0,0].mean(),R[:,0].min(),R[:,4].mean()))
