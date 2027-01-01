from fv import *
import datetime as dt
t=time.time();S={q:seqs(q,n=1200) for q in ('mel','reel')};AV=('avec3','sans3')
RG=(('agressif',16,13,.04),('moyen',10,8,.03),('raisonnable',8,6,.03))
def partiel(nm,q,ce,cf,dll,frac,**kw): # avantage réduit : une part des journées jouée à l'envers (frac/2)
    s=S[q];g=np.random.default_rng(5);sg=np.where(g.random(s.shape)<frac/2,-1.,1.);return ftmo(s,sg,P[nm][1],PX,HI,LO,U,kw.get('cost',.02),CAP,ce,cf,dll,1147.,.8,10,.005,30,12.,0.)
c=lambda L:f"{np.mean([R[:,0].mean() for R in L]):+7.0f} $ ({np.mean([100*(R[:,0]>0).mean() for R in L]):3.0f} % vert)"
for lab,ce,cf,dll in RG:
    print(f'\n== {lab}')
    print('  avec note / sans note     ',*[c([go(nm,q,ce,cf,dll,s=S[q]) for q in S]) for nm in AV])
    print('  mélangé / vraies périodes ',*[c([go(nm,q,ce,cf,dll,s=S[q]) for nm in AV]) for q in S])
    print('  frais .01 .02 .03 .04 %   ',*[c([go(nm,q,ce,cf,dll,cost=k,s=S[q]) for nm in AV for q in S]) for k in (.01,.02,.03,.04)])
    print('  avantage −30 % −50 % −70 %',*[c([partiel(nm,q,ce,cf,dll,f) for nm in AV for q in S]) for f in (.3,.5,.7)])
    sv={nm:P[nm] for nm in AV}
    o=[]
    for r in (1,2): # position prise r bougies (5 min) plus tard que prévu
        for nm in AV:B=np.zeros_like(sv[nm][1]);B[:,r:]=sv[nm][1][:,:-r];B[:,264:]=0.;P[nm]=(sv[nm][0],B)
        o.append(c([go(nm,q,ce,cf,dll,s=S[q]) for nm in AV for q in S]))
    for nm in AV:P[nm]=sv[nm]
    print('  retard 6 min / 11 min     ',*o)
    # vraies années dans l'ordre, départ 1re séance de janvier
    o=[]
    for a in range(2016,2027):
        i0=int(np.searchsorted(d,f'{a}-01-01'));n=min(252,len(d)-i0);s=np.arange(i0,i0+n)[None,:];o.append(f"{a%100}: "+' / '.join(f"{ftmo(s,np.ones(s.shape),P[nm][1],PX,HI,LO,U,.02,CAP,ce,cf,dll,1147.,.8,10,.005,30,12.,0.)[0,0]/1000:+.0f}" for nm in AV))
    print('  vraies années, 1er janvier (k$, avec note / sans) ',' | '.join(o))
print(f'{time.time()-t:.0f} s')
