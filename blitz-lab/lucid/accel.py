# Règle normale + accélération pendant les A derniers jours de 2027 ; mesure à fin 2027 (jour 252) et à 24 mois
from final2 import *;import itertools,time
@nb.njit(parallel=True,cache=True)
def sim3(seqs,WE,FE,W,F,D,T,prix,E,xe,G,xf,h2,keep,A,cut,cons):
    LK=D+100.;n,H=seqs.shape;R=np.zeros((n,9))
    for s in nb.prange(n):
        ph=0;b=0.;pk=0.;net=-prix;best=0.;hold=0;tp=-1.;np_=0;bl=0.;fa=0.;n1=-prix;p1=0;bl1=0.;dead=False
        for t in range(H):
            if t==cut:n1=net;p1=np_;bl1=bl
            if dead:continue
            if hold>0:hold-=1;continue
            j=seqs[s,t];u=1 if (t<cut and cut-t<=A) else 0
            if ph==1:
                kp=0. if (t<cut and cut-t<=21) else keep[u]
                if b>=LK+kp+500:w=b-LK-kp;b-=w;net+=.9*w;np_+=1
            fl=min(pk-D,100.);r=b-fl;vr=pk>=LK and r>=D-1
            if ph==0:a=E[u,3] if vr else E[u,2] if r>=D-1 else E[u,1] if r>=xe*D else E[u,0]
            else:a=(h2[u] if r>=2*D else G[u,3]) if vr else G[u,2] if r>=D-1 else G[u,1] if r>=xf*D else G[u,0]
            if ph==0 and b>=T:a=0
            g=F[a,j] if ph==1 else FE[a,j];lo=W[a,j] if ph==1 else WE[a,j]
            if b+lo<=fl or b+g<=fl:
                if ph==1:bl=1.
                else:fa=1.
                dead=True;continue
            b+=g;pk=max(pk,b)
            if ph==0:
                best=max(best,g)
                if b>=T and best<=cons*b:ph=1;tp=t+1;b=0.;pk=0.;hold=2
        if H<=cut:n1=net;p1=np_;bl1=bl
        R[s]=np.array([n1,p1,bl1,tp,fa,net,np_,bl,b])
    return R
I=lambda q:np.array([ID[c] for c in q])
def go(p,nm,r,win,n=1000,H=504,ys=YS):
    run(p,nm,((.5,1.,1.,1.5),.35,(.35,1.,3.,3.),.6,3.,1.),H=H,n=n,win=win,ys=ys);D,T,px,_=TA[p];key=(nm,p,.006,0.,win,tuple(ys),H,n,11,1500.,'reel',.4,True);e1,e2,xe,g1,g2,xf,h2,kp,A=r
    return sim3(*C[key],D,T,px,np.array([I(e1),I(e2)]),xe,np.array([I(g1),I(g2)]),xf,I(h2),np.array(kp)*D,A,252,.4)
def res(R):
    ok=R[:,3]>0;o12=ok&(R[:,3]<=252);return np.array([100*o12.mean(),100*ok.mean(),R[:,0].mean(),100*(R[:,1]>0).mean(),100*R[:,2].sum()/max(1,o12.sum()),R[:,5].mean(),100*R[:,7].sum()/max(1,ok.sum())])
if __name__=='__main__':
    p='150K';t0=time.time();o=[];B=((.5,1.,1.,1.5),(.35,1.,3.,3.))
    for e1,e2,g1,g2,A in itertools.product(((.5,1.,1.,1.5),(.5,1.,3.,1.5)),((.5,1.,1.,1.5),(1.,1.,3.,1.5),(1.,1.5,3.,2.),(1.,1.5,4.,3.),(1.,2.,4.,4.)),((.35,1.,3.,3.),(.35,1.,4.,1.5),(.35,1.,4.,3.)),((.35,1.,3.,3.),(.5,1.,4.,3.),(.5,1.5,6.,3.),(1.,1.5,6.,4.),(1.,2.,6.,6.)),(63,105,150,200)):
        r=(e1,e2,.35,g1,g2,.6,(3.,max(3.,g2[3])),(1.,.5),A);m=np.mean([res(go(p,nm,r,w)) for nm in('avec3','sans3') for w in(False,True)],0);o.append((m,r))
    print(len(o),'règles',round(time.time()-t0),'s ; colonnes : éval réussie fin 2027, à 24 mois, gain moyen 2027, retrait en 2027, financés sautés 2027, gain moyen 24 mois, financés sautés 24 mois')
    base=[x for x in o if x[1][0]==B[0] and x[1][1]==B[0] and x[1][3]==B[1] and x[1][4]==B[1]][0];print('normale       ',base[0].round(0))
    for lim in (76,74,72,70,66,0):
        q=[x for x in o if x[0][1]>=lim and x[0][4]<=8]
        if q:x=max(q,key=lambda z:z[0][2]);print(f"24 mois ≥{lim} % :",x[0].round(0),x[1])
