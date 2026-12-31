from fv import *
t=time.time();S={q:seqs(q,n=1500) for q in ('mel','reel')};AV=('avec3','sans3');OP=('fitavec3','znq')
def bloc(lab,ce,cf,dll,**kw):
    print(f'\n== {lab} : éval {ce}, financé {cf} MNQ pour 3 voix, stop du jour {dll:.0%}')
    for l,nn in (('aveugle',AV),('réglages 2027',OP)):print(f'  {l:14}',lig([go(nm,q,ce,cf,dll,s=S[q],**kw) for nm in nn for q in S]))
    print('  sans avantage ',lig([go(nm,q,ce,cf,dll,s=S[q],hasard=True,**kw) for nm in AV for q in S]))
    # année par année : 252 journées tirées dans une seule année
    y=np.array([x[:4] for x in d]);g=np.random.default_rng(9);o=[]
    for a in [str(v) for v in range(2016,2027)]:
        ix=np.where(y==a)[0];s=ix[g.integers(0,len(ix),(600,252))];R=[go(nm,'mel',ce,cf,dll,s=s,**kw) for nm in AV];o.append(f"{a[2:]}:{np.mean([np.median(r[:,0]) for r in R])/1000:+.0f}k ({np.mean([100*(r[:,0]>0).mean() for r in R]):.0f}%)")
    print('  par année (médiane, % gagnantes) ',' '.join(o))
bloc('agressif',16,13,.04);bloc('fort',13,10,.03);bloc('moyen',10,8,.03);bloc('raisonnable',8,6,.03);bloc('calme',6,4,.03);print(f'{time.time()-t:.0f} s')
