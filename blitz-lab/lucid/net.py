# Vote de plusieurs variantes : position nette = arrondi(échelle × somme des sens), en MNQ entiers ; exécution 1 min après, frais à chaque changement
import json,sys,os,numpy as np,numba as nb
z=np.load('nas10024.npz');M=z['M'];d=z['d'];ix={x:i for i,x in enumerate(d)};U=557.  # 1 MNQ = 557 $ par 1 %
C=M[:,:,3].copy();O=M[:,:,0].copy()
# prix de transition vers la bougie b : 1 min après la clôture b-1, sinon clôture précédente
CF=np.where(np.isfinite(C),C,np.nan)
for k in range(1,276):CF[:,k]=np.where(np.isfinite(CF[:,k]),CF[:,k],CF[:,k-1])
PX=np.full((len(d),277),np.nan);PX[:,1:]=np.where(np.isfinite(M[:,:,4]),M[:,:,4],CF);HI=np.where(np.isfinite(M[:,:,1]),M[:,:,1],CF);LO=np.where(np.isfinite(M[:,:,2]),M[:,:,2],CF)
def load_tr(nm):
    p=f'nt_{nm}.npz'
    if not os.path.exists(p):
        T=json.load(open(f'tr_{nm}.json'));q=[];s=[];e=[];sd=[];kk=[]
        for t in T:
            i=ix.get(t['d'])
            if i is None:continue
            a=((t['em']+360)%1440)//5;q.append(i);s.append(a);e.append(min(276,a+len(t['P'])));sd.append(t['side']);kk.append(str(t['k']))
        np.savez(p,q=q,s=s,e=e,sd=sd,kk=kk)
    return np.load(p)
def netpos(nm,fam=None):
    z=load_tr(nm);q,s,e,sd=z['q'],z['s'],z['e'],z['sd'].astype(float);w=np.ones(len(q)) if fam is None else np.isin(z['kk'],fam)*1.
    A=np.zeros((len(d),277));np.add.at(A,(q,s),sd*w);np.add.at(A,(q,e),-sd*w);return np.cumsum(A,1)[:,:276]
@nb.njit(parallel=True,cache=True)
def pnl(N,PX,HI,LO,U,cost,cap):
    n=N.shape[0];f=np.zeros(n);w=np.zeros(n);nt=np.zeros(n)
    for i in nb.prange(n):
        eq=0.;mn=0.;pos=0.
        for b in range(1,276):
            t=N[i,b];p0=PX[i,b]
            if not np.isfinite(p0):continue
            if t!=pos:eq-=abs(t-pos)*cost/2*U;nt[i]+=abs(t-pos)/2;pos=t
            if pos==0:continue
            p1=PX[i,b+1];x=(LO[i,b] if pos>0 else HI[i,b]);mn=min(mn,eq+pos*(x/p0-1)*100*U);eq+=pos*(p1/p0-1)*100*U
            if cap>0 and eq>=cap:
                eq-=abs(pos)*cost/2*U;pos=0.;break
        if pos!=0:eq-=abs(pos)*cost/2*U
        f[i]=eq;w[i]=min(mn,eq)
    return w,f,nt
Y=np.array([x[:4] for x in d]);k=Y>='2016';YS=[str(y) for y in range(2016,2027)];S=lambda x:x.mean()/(x.std()+1e-9)*252**.5
rnd=lambda x:np.sign(x)*np.floor(np.abs(x)+.5)
