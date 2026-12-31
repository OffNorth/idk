# Journées du système de vote avec les vraies options LucidDaily : limite de perte du jour (souple), pause pendant les annonces
import os,numpy as np,numba as nb,datetime as dt
from net import netpos,PX,HI,LO,U,d,Y,S,YS,rnd
from vote import SC,KN
@nb.njit(parallel=True,cache=True)
def pnl2(N,PX,HI,LO,U,cost,cap,dll):
    n=N.shape[0];f=np.zeros(n);w=np.zeros(n);nt=np.zeros(n)
    for i in nb.prange(n):
        eq=0.;mn=0.;pos=0.;stop=False
        for b in range(1,276):
            t=N[i,b];p0=PX[i,b]
            if not np.isfinite(p0):continue
            if t!=pos:eq-=abs(t-pos)*cost/2*U;nt[i]+=abs(t-pos)/2;pos=t
            if pos==0:continue
            p1=PX[i,b+1];x=(LO[i,b] if pos>0 else HI[i,b]);lo=eq+pos*(x/p0-1)*100*U
            if dll>0 and lo<=-dll:
                eq=-dll-abs(pos)*cost*U;mn=min(mn,eq);pos=0.;break
            mn=min(mn,lo);eq+=pos*(p1/p0-1)*100*U
            if cap>0 and eq>=cap:
                eq-=abs(pos)*cost/2*U;pos=0.;break
        if pos!=0:eq-=abs(pos)*cost/2*U
        f[i]=eq;w[i]=min(mn,eq)
    return w,f,nt
# Annonces : cases de 5 min où il faut être à plat (la position d'une case va de +1 à +6 min)
b=lambda h,m:((h*60+m+360)%1440)//5
def masque(mode):
    X=np.zeros((len(d),276),bool)
    if mode=='non':return X
    D=[dt.date.fromisoformat(x) for x in d];rk={}
    for i,x in enumerate(D):rk.setdefault((x.year,x.month),[]).append(i)
    ten=set();pmi=set();fed=set()
    for (y,m),ii in rk.items():
        ten.update([ii[0]]+([ii[2]] if len(ii)>2 else []));tu=[i for i in ii if D[i].weekday()==1];fr=[i for i in ii if D[i].weekday()==4];we=[i for i in ii if D[i].weekday()==2]
        if tu:ten.update([tu[-1],tu[0]])
        if len(fr)>1:ten.add(fr[1])
        if len(ii)>16:pmi.add(ii[15])
        fed.update(we if mode=='max' else we[1:4:2] if len(we)>3 else we[-1:])
    for i in range(len(D)):
        if mode=='max' or i in ten:X[i,[b(10,0)-1,b(10,0)]]=True
        if mode=='max' or i in pmi:X[i,[b(9,45)-1,b(9,45)]]=True
        if i in fed:X[i,[b(14,0)-1,b(14,0),b(14,30)-1,b(14,30)]]=True
    return X
def data2(nm,g=1500.,cap=0.,dll=0.,news='non',cost=.006,edge=0.):
    p=f'W_{nm}_{g:.0f}_{cap:.0f}_{dll:.0f}_{news}_{cost*1000:.0f}_{edge*100:.0f}.npz'
    if not os.path.exists(p):
        A=netpos(nm)/KN[nm];A[masque(news)]=0.;W=[];F=[]
        for c in SC:
            cc=[x for x in (cap,g*c) if x>0];w,f,_=pnl2(rnd(A*c),PX,HI,LO,U,cost,min(cc) if cc else 0.,dll);W.append(w);F.append(f)
        W=np.array(W);F=np.array(F);m=d>='2011-08-15'
        if edge:j=m&(d>='2016');mu=F[:,j].mean(1);F=F-edge*mu[:,None];W=np.minimum(W,F)
        np.savez(p,d=d[m],W=W[:,m],F=F[:,m])
    q=np.load(p);return q['d'],q['W'],q['F']
if __name__=='__main__':
    for nm in ('avec3','sans3','fitavec3','znq'):
        o=[]
        for lab,kw in (('sans pause ni limite',{}),('limite 2700',dict(dll=2700.)),('pause réaliste',dict(news='reel')),('pause max',dict(news='max'))):
            dd,W,F=data2(nm,**kw);i=dd>='2016';o.append(f"{lab}: "+' '.join(f"{c}:{S(F[a][i]):.2f}/{F[a][i].mean()*252:.0f}$" for a,c in enumerate(SC) if c in(.35,1.,2.,3.)))
        print(nm,'\n   '+'\n   '.join(o),flush=True)
    for q in ('reel','max'):print(q,'jours touchés',masque(q).any(1)[d>='2016'].mean().round(2))
