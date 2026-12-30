# Vote de jour + q MNQ achetés la nuit (20 h → 8 h 10) : actions combinées (taille de jour, q) ; surcoût de nuit pour le portage du future
import os,sys,itertools
from lucid2027 import *
from net import netpos,PX,HI,LO,U,d as DD
from voted import masque,KN,rnd,S
b=lambda h,m:((h*60+m+360)%1440)//5
AC=[(.35,0),(.5,0),(.75,0),(1.,0),(1.5,0),(2.,0),(3.,0),(0.,1),(.35,1),(.5,1),(.75,1),(1.,1),(1.5,1),(2.,1),(3.,1),(1.5,2),(2.,2),(3.,2),(3.,3)];IX={a:i for i,a in enumerate(AC)}
@nb.njit(parallel=True,cache=True)
def pn(N,PX,HI,LO,U,cost,cap,dll,extra,z0):
    # z0 : case où finit la nuit ; extra : surcoût (en % par MNQ) d'une nuit tenue ; le plafond de gain ne coupe pas la nuit elle-même
    n=N.shape[0];f=np.zeros(n);w=np.zeros(n)
    for i in nb.prange(n):
        eq=0.;mn=0.;pos=0.
        for b in range(1,276):
            t=N[i,b];p0=PX[i,b]
            if not np.isfinite(p0):continue
            if b==z0 and pos!=0:eq-=abs(pos)*extra*U
            if t!=pos:eq-=abs(t-pos)*cost/2*U;pos=t
            if pos==0:continue
            p1=PX[i,b+1];x=(LO[i,b] if pos>0 else HI[i,b]);lo=eq+pos*(x/p0-1)*100*U
            if dll>0 and lo<=-dll:eq=-dll-abs(pos)*cost*U;mn=min(mn,eq);pos=0.;break
            mn=min(mn,lo);eq+=pos*(p1/p0-1)*100*U
            if cap>0 and eq>=cap and b>=z0:eq-=abs(pos)*cost/2*U;pos=0.;break
        if pos!=0:eq-=abs(pos)*cost/2*U
        f[i]=eq;w[i]=min(mn,eq)
    return w,f
def data3(nm,cap,dll,g=1500.,extra=.006,a=b(20,0),z=b(8,10),cost=.006,edge=0.,cond=None):
    A=netpos(nm)/KN[nm];A[masque('reel')]=0.;W=[];F=[]
    for c,q in AC:
        N=rnd(A*c)
        if q:
            m=np.ones(len(N),bool) if cond is None else cond;N[np.ix_(m,range(a,z))]+=q
        cc=[x for x in (cap,g*max(c,.35)+(500.*q)) if x>0];w,f=pn(N,PX,HI,LO,U,cost,min(cc),dll,extra,z);W.append(w);F.append(f)
    m=DD>='2011-08-15';W=np.array(W)[:,m];F=np.array(F)[:,m];d=DD[m]
    if edge:mu=F[:,d>='2016'].mean(1);F=F-edge*mu[:,None];W=np.minimum(W,F)
    return d,W,F
D,T,px,DL=TA['150K'];Q={}
def prep3(n=1500,**kw):
    Q.clear()
    for nm in L:
        d,W,F=data3(nm,0.,DL,**kw);_,WE,FE=data3(nm,.38*T,DL,**kw)
        for w in(False,True):Q[nm,w]=(seq_win(d,504) if w else seq_shuf(d,YS,504,n,11),WE,FE,W,F,d)
def ev(e,xe,f,xf,h2,kp,P1,sets=tuple(L)):
    ii=lambda q:np.array([IX[c] for c in q]);o=[]
    for nm in sets:
        for w in(False,True):
            S5,WE,FE,W,F,_=Q[nm,w];A=(WE,FE,W,F,D,T,px,ii(e),xe,ii(f),xf,IX[h2],kp*D,P1,1)
            a=sim(S5[:,:252],*A,21,0,.4);z=sim(S5,*A,0,0,.4);c=sim(S5[:,:252],*A,0,1,.4)
            o.append([100*a[:,1].mean(),100*z[:,1].mean(),a[:,0].mean(),100*(a[:,5]>0).mean(),z[:,0].mean(),100*(z[:,5]>0).mean(),100*z[:,4].sum()/max(1,z[:,1].sum()),c[:,0].mean(),100*(c[:,5]>0).mean(),100*c[:,4].mean(),100*((c[:,4]==0)&(c[:,8]<2700)).mean()])
    return np.array(o)
ft=lambda x:f"12m {x[0]:.0f} % 24m {x[1]:.0f} % | 2027 {x[2]:+.0f} (retrait {x[3]:.0f} %) | 24m {x[4]:+.0f} (retrait {x[5]:.0f} %, sautés {x[6]:.0f} %) | financé 12m {x[7]:+.0f}, retrait {x[8]:.0f} %, sauté {x[9]:.0f} %, au ralenti {x[10]:.0f} %"
if __name__=='__main__':
    prep3()
    for nm in L:
        d,W,F=Q[nm,False][5],*Q[nm,False][3:5];i=d>='2016';print(L[nm],' '.join(f"{a}:{S(F[IX[a]][i]):.2f}/{F[IX[a]][i].std():.0f}$" for a in ((1.,0),(0.,1),(.5,1),(1.,1),(1.5,1),(3.,0),(3.,1),(3.,2))))
    B0=(((.5,0),(1.,0),(1.,0),(1.5,0)),.35,((.35,0),(1.,0),(3.,0),(3.,0)),.6,(3.,0),1.,500.)
    for lab,r in (('sans nuit',B0),('nuit 1 en éval, marge ≥ 35 %',(((.5,0),(1.,1),(1.,1),(1.5,1)),*B0[1:])),('nuit 1 partout sauf marge basse',(((.5,0),(1.,1),(1.,1),(1.5,1)),.35,((.35,0),(1.,1),(3.,1),(3.,1)),.6,(3.,1),1.,500.)),('nuit 1, jour 0.5 en éval',(((.35,0),(.5,1),(.75,1),(1.,1)),.35,((.35,0),(.75,1),(3.,1),(3.,1)),.6,(3.,1),1.,500.)),('nuit 1 même marge basse',(((.35,1),(1.,1),(1.,1),(1.5,1)),.35,((.35,0),(1.,1),(3.,1),(3.,1)),.6,(3.,1),1.,500.))):
        o=ev(*r);print(f"{lab}\n   aveugle   {ft(o[:4].mean(0))}\n   optimiste {ft(o[4:].mean(0))}\n   24 m par cas {o[:,1].round()}",flush=True)
