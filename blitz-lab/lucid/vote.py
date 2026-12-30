import os,sys,numpy as np
from net import netpos,pnl,PX,HI,LO,U,d,Y,k,S,YS,rnd
SC=(.35,.5,.75,1.,1.5,2.,3.,4.,6.)
KN={'avec3':3,'sans3':3,'fitavec3':3,'znq':1}  # voix par « taille 1 »
def data(nm,cap=0.,g=0.,cost=.006,y0='2011-08-15',edge=0.):
    p=f'V_{nm}_{cap:.0f}_{g:.0f}_{cost*1000:.0f}_{edge*100:.0f}.npz'
    if not os.path.exists(p):
        A=netpos(nm)/KN[nm];W=[];F=[]
        for c in SC:
            cc=[x for x in (cap,g*c) if x>0];w,f,_=pnl(rnd(A*c),PX,HI,LO,U,cost,min(cc) if cc else 0.);W.append(w);F.append(f)
        W=np.array(W);F=np.array(F);m=(d>=y0)&(d>='2011-08-15')
        if edge:
            j=m&(d>='2016');mu=F[:,j].mean(1);F=F-edge*mu[:,None];W=np.minimum(W,F)
        np.savez(p,d=d[m],W=W[:,m],F=F[:,m])
    q=np.load(p);return q['d'],q['W'],q['F']
def strat(dd,W,F,n,y0='2016',ref=3):
    i=np.where(dd>=y0)[0];o=i[np.argsort(F[ref][i]+1e-6*W[ref][i])];return o[((np.arange(n)+.5)*len(o)/n).astype(int)]
if __name__=='__main__':
    for nm in ('avec3','sans3','fitavec3','znq'):
        for g in (0.,900.,1200.,1500.):
            dd,W,F=data(nm,0.,g);i=dd>='2016';y=np.array([x[:4] for x in dd]);print(nm,'plafond du jour par MNQ',g or 'aucun','| S '+' '.join(f"{c}:{S(F[a][i]):.2f}/{F[a][i].std():.0f}$" for a,c in enumerate(SC)),'| ×1 par an ($) '+' '.join(f"{q[2:]}:{F[3][y==q].sum():+.0f}" for q in YS))
