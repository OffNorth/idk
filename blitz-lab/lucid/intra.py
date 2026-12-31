# Compte financé (ou les 2 phases) en perte max « intraday » : le plancher suit le plus haut du jour, position ouverte comprise
from final2 import *
@nb.njit(parallel=True,cache=True)
def pmax(N,PX,HI,LO,U,cost,cap,dll):
    n=N.shape[0];f=np.zeros(n);w=np.zeros(n);mx=np.zeros(n)
    for i in nb.prange(n):
        eq=0.;mn=0.;m=0.;pos=0.
        for b in range(1,276):
            t=N[i,b];p0=PX[i,b]
            if not np.isfinite(p0):continue
            if t!=pos:eq-=abs(t-pos)*cost/2*U;pos=t
            if pos==0:continue
            p1=PX[i,b+1];x=(LO[i,b] if pos>0 else HI[i,b]);y=(HI[i,b] if pos>0 else LO[i,b]);lo=eq+pos*(x/p0-1)*100*U
            if dll>0 and lo<=-dll:eq=-dll-abs(pos)*cost*U;mn=min(mn,eq);pos=0.;break
            mn=min(mn,lo);m=max(m,eq+pos*(y/p0-1)*100*U);eq+=pos*(p1/p0-1)*100*U
            if cap>0 and eq>=cap:eq-=abs(pos)*cost/2*U;pos=0.;break
        if pos!=0:eq-=abs(pos)*cost/2*U
        f[i]=eq;w[i]=min(mn,eq);mx[i]=max(m,eq,0.)
    return w,f,mx
def jour(nm,cap,dll,g=1500.):
    A=voted.netpos(nm)/voted.KN[nm];A[voted.masque('reel')]=0.;o=[]
    for c in SC:
        cc=[x for x in (cap,g*c) if x>0];o.append(pmax(voted.rnd(A*c),voted.PX,voted.HI,voted.LO,voted.U,.006,min(cc),dll))
    m=voted.d>='2011-08-15';return voted.d[m],*[np.array([x[i] for x in o])[:,m] for i in range(3)]
@nb.njit(parallel=True,cache=True)
def simi(seqs,WE,FE,ME,W,F,M,D,T,prix,e,xe,f,xf,h2,keep,iE,iF,debut,cons):
    LK=D+100.;n,H=seqs.shape;R=np.zeros((n,12))
    for s in nb.prange(n):
        ph=debut;b=0.;pk=0.;net=-prix if debut==0 else 0.;best=0.;hold=0;tp=-1.;np_=0;bl=0.;fa=0.
        for t in range(H):
            if hold>0:hold-=1;continue
            j=seqs[s,t]
            if ph==1 and b>=LK+keep+500:w=b-LK-keep;b-=w;net+=.9*w;np_+=1
            fl=min(pk-D,100.);r=b-fl;q=e if ph==0 else f;x=xe if ph==0 else xf;vr=pk>=LK and r>=D-1
            a=(h2 if (ph==1 and r>=2*D) else q[3]) if vr else q[2] if r>=D-1 else q[1] if r>=x*D else q[0]
            if ph==0 and b>=T:a=0
            g=F[a,j] if ph==1 else FE[a,j];lo=W[a,j] if ph==1 else WE[a,j];mm=M[a,j] if ph==1 else ME[a,j];it=iF if ph==1 else iE
            p2=max(pk,b+mm) if it else pk;f2=min(p2-D,100.)
            if b+lo<=fl or b+g<=f2:
                if ph==1:bl=1.
                else:fa=1.
                break
            b+=g;pk=max(p2,b)
            if ph==0:
                best=max(best,g)
                if b>=T and best<=cons*b:ph=1;tp=t+1;b=0.;pk=0.;hold=2
        R[s]=np.array([net,1. if ph==1 else 0.,tp,1,bl,np_,-1.,b,b-min(pk-D,100.),fa,-1.,0.])
    return R
if __name__=='__main__':
    I=lambda q:np.array([ID[c] for c in q]);D,T=4500.,9000.
    for nm in L:
        d,W,F,M=jour(nm,0.,2700.);_,WE,FE,ME=jour(nm,.38*T,2700.);S5=seq_shuf(d,YS,504,3000,11);S2=S5[:,:252];_,W0,F0=voted.data2(nm,1500.,0.,2700.,'reel');assert np.allclose(F,F0) and np.allclose(W,W0);print('--',L[nm])
        for lab,px,iE,iF in (('fin de journée partout (385 $)',385.,0,0),('financé intraday (200 $)',200.,0,1),('intraday partout (160 $)',160.,1,1)):
            r=(I((.5,1.,1.,1.5)),.35,I((.35,1.,3.,3.)),.6,ID[3.],4500.);a=simi(S2,WE,FE,ME,W,F,M,D,T,px,*r,iE,iF,0,.4);b=simi(S5,WE,FE,ME,W,F,M,D,T,px,*r,iE,iF,0,.4);c=simi(S2,WE,FE,ME,W,F,M,D,T,px,*r,iE,iF,1,.4);r2=(I((.5,1.,1.,1.5)),.35,I((.35,.75,1.,2.)),.6,ID[3.],4500.);c2=simi(S2,WE,FE,ME,W,F,M,D,T,px,*r2,iE,iF,1,.4)
            print(f"   {lab:32} éval 12 m {100*a[:,1].mean():.0f} %, 24 m {100*b[:,1].mean():.0f} % | financé 12 m : sauté {100*c[:,4].mean():.0f} %, retrait {100*(c[:,5]>0).mean():.0f} %, moyen {c[:,0].mean():.0f} (réglage plus doux : sauté {100*c2[:,4].mean():.0f} %, retrait {100*(c2[:,5]>0).mean():.0f} %, moyen {c2[:,0].mean():.0f}) | net 24 m {b[:,0].mean():.0f}")
