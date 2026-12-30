from lucid2027 import *
from net import netpos
p='150K';r=REGLE
o=[]
for nm in L:
    for w in(False,True):
        c=run(p,nm,r,debut=1,win=w);m=c[:,8];viv=c[:,4]==0;o.append((100*c[:,4].mean(),100*(viv&(m<1000)).mean(),100*(viv&(m<2700)).mean(),100*(viv&(m>=4500)).mean()))
o=np.array(o);print('financé après 12 mois : sauté, vivant mais < 1000 $ de marge, < 2700 $, marge pleine ; aveugle',o[:4].mean(0).round(),'optimiste',o[4:].mean(0).round())
for H in (252,378,504,756):
    a=[100*run(p,nm,r,H=H,win=w)[:,1].mean() for nm in L for w in(False,True)];print(f"réussite après {H/21:.0f} mois : aveugle {np.mean(a[:4]):.0f} % optimiste {np.mean(a[4:]):.0f} %")
k=voted.d>='2016'
for nm in L:
    A=netpos(nm)/voted.KN[nm];A[voted.masque('reel')]=0.;s=[]
    for c in (1.,3.):
        N=voted.rnd(A*c)[k];ch=(np.diff(N,axis=1)!=0).sum(1);s.append(f"taille {c:.0f} : {ch.mean():.1f} ordres/jour (jours sans trade {100*(np.abs(N).max(1)==0).mean():.0f} %), max {np.abs(N).max():.0f} MNQ, moyenne en position {np.abs(N)[N!=0].mean():.1f}")
    print(L[nm],' | '.join(s))
d_,W,F=voted.data2('avec3',1500.,0.,2700.,'reel');i=d_>='2016'
for nm in L:
    d_,W,F=voted.data2(nm,1500.,0.,2700.,'reel');i=d_>='2016';print(L[nm],'par jour, taille 1 : moyenne %.0f $, écart-type %.0f $, jours gagnants %.0f %%, pire jour %.0f $ | taille 3 : moyenne %.0f, écart-type %.0f, pire %.0f'%(F[3][i].mean(),F[3][i].std(),100*(F[3][i]>0).sum()/(F[3][i]!=0).sum(),F[3][i].min(),F[6][i].mean(),F[6][i].std(),F[6][i].min()))
