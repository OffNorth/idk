# Compte Lucid complet au niveau « jour ». État : marge r avant la perte max, pic de fin de journée pk (jusqu'au verrou D+100).
# Éval(s) puis compte financé et retraits. Optimise : 0,9×retraits + B×(réussite) − lb×(compte financé sauté) − prix des rachats.
import sys,time,os,numpy as np,numba as nb
def seq_shuf(d,years,H,n,seed=1):  # journées tirées au hasard dans ces années
    g=np.random.default_rng(seed);Y=np.array([x[:4] for x in d]);s=np.where(np.isin(Y,years))[0];return s[g.integers(0,len(s),(n,H))]
def seq_win(d,H,step=3,y0='2016'):  # vraies périodes, dans l'ordre
    s=np.where(d>=y0)[0];return np.array([np.arange(a,a+H) for a in range(s[0],s[-1]-H+2,step)])
# D, T, prix promo, type (0 Pro, 1 Flex, 2 Daily fin de journée), plafond retrait 1, plafond suivants, but du cycle, jour gagnant mini
PR={'Pro 150K':(4500,9000,255,0,3000,3500,1000,0),'Pro 100K':(3000,6000,190,0,2500,3000,750,0),'Pro 50K':(2000,3000,126,0,2000,2500,500,0),'Pro 25K':(1000,1250,81,0,1000,1500,250,0),
    'Flex 150K':(4500,9000,226,1,3000,3000,0,250),'Flex 100K':(3000,6000,151,1,2500,2500,0,200),'Flex 50K':(2000,3000,89,1,2000,2000,0,150),'Flex 25K':(1000,1250,53,1,1000,1000,0,100),
    'Daily 150K':(4500,9000,385,2,1e9,1e9,0,0),'Daily 100K':(3000,6000,270,2,1e9,1e9,0,0),'Daily 50K':(2000,3000,165,2,1e9,1e9,0,0),'Daily 25K':(1000,1250,115,2,1e9,1e9,0,0)}
GR={4500:(225.,230.),3000:(150.,155.),2000:(100.,105.),1000:(50.,55.)} # pas de la marge, pas du pic
@nb.njit(cache=True)
def val(V,r,pk,step,dk):
    n=V.shape[0]-1;m=V.shape[1]-1;x=r/step;i0=int(x);z=x-i0
    if i0>=n:i0=n-1;z=1.
    y=pk/dk;k0=int(y+1e-9)
    if k0>=m:return V[i0,m]*(1-z)+V[i0+1,m]*z
    zy=y-k0
    return (V[i0,k0]*(1-z)+V[i0+1,k0]*z)*(1-zy)+(V[i0,k0+1]*(1-z)+V[i0+1,k0+1]*z)*zy
@nb.njit(parallel=True,cache=True)
def solveF(W,F,D,typ,cap1,cap2,H,step,dk,rmax,every,maxpay,lb,stay):
    LK=D+100.;npx=int(round(LK/dk))+1;nr=int(round(rmax/step))+1;nA,nJ=W.shape;Q=maxpay
    VF=np.zeros((Q+1,H+1,nr,npx));PF=np.full((Q,H+1,nr,npx),-1,nb.int8);WD=np.zeros((Q,H+1,nr,npx),nb.float32)
    for q in range(Q):VF[q,0]=stay
    VF[Q]=stay
    for t in range(1,H+1):
        for q in range(Q-1,-1,-1):
            cap=cap1 if q==0 else cap2
            for i in nb.prange(nr):
                r=i*step
                for k in range(npx):
                    pk=k*dk
                    if i==0:VF[q,t,i,k]=-lb;continue
                    if k<npx-1 and r>D+1e-6:VF[q,t,i,k]=VF[q,t,int(D/step+1e-6),k];continue
                    b=r+min(pk-D,100.);av=0.
                    if t%every==0:av=min(b-LK,cap) if typ!=1 else min(.5*b,cap)
                    bestv=-1e18;bw=0.;ba=-1;nw=1+(int(av/500+1e-6) if av>=500 else 0)
                    for u in range(nw):
                        ww=500.*u;q2=q+(1 if (u>0 and typ!=2) else 0);b1=b-ww;p1=LK if u>0 else pk;f1=min(p1-D,100.)
                        if b1-f1<=1e-6:continue
                        V=VF[q2,t-1];bv=val(V,b1-f1,p1,step,dk) if q2<Q else stay;aa=-1
                        if q2<Q:
                            for a in range(nA):
                                s=0.
                                for j in range(nJ):
                                    b2=b1+F[a,j]
                                    if b1+W[a,j]<=f1 or b2<=f1:s-=lb;continue
                                    p2=min(max(p1,b2),LK);s+=val(V,b2-min(p2-D,100.),p2,step,dk)
                                s/=nJ
                                if s>bv+1e-6:bv=s;aa=a
                        bv+=.9*ww
                        if bv>bestv+1e-6:bestv=bv;bw=ww;ba=aa
                    VF[q,t,i,k]=bestv;PF[q,t,i,k]=ba;WD[q,t,i,k]=bw
    return VF,PF,WD
@nb.njit(parallel=True,cache=True)
def solveE(W,F,D,T,H,step,dk,rmax,B,K,fee,VF0):
    LK=D+100.;npx=int(round(LK/dk))+1;nr=int(round(rmax/step))+1;nA,nJ=W.shape
    iD=int(round(D/step));VE=np.zeros((K+1,H+1,nr,npx));PE=np.full((K+1,H+1,nr,npx),-1,nb.int8)
    for kk in range(1,K+1):
        for t in range(1,H+1):
            vp=VF0[max(0,t-2)]+B;fv=0.
            if kk>1:fv=max(0.,VE[kk-1,t-1,iD,0]-fee)
            for i in nb.prange(nr):
                r=i*step
                for k in range(npx):
                    pk=k*dk
                    if i==0:VE[kk,t,i,k]=fv;continue
                    if k<npx-1 and r>D+1e-6:VE[kk,t,i,k]=VE[kk,t,int(D/step+1e-6),k];continue
                    fl=min(pk-D,100.);b=r+fl
                    if b>=T-1e-6:VE[kk,t,i,k]=vp;PE[kk,t,i,k]=0;continue
                    V=VE[kk,t-1];bv=val(V,r,pk,step,dk);aa=-1
                    for a in range(nA):
                        s=0.
                        for j in range(nJ):
                            b2=b+F[a,j]
                            if b+W[a,j]<=fl or b2<=fl:s+=fv;continue
                            if b2>=T:s+=vp;continue
                            p2=min(max(pk,b2),LK);s+=val(V,b2-min(p2-D,100.),p2,step,dk)
                        s/=nJ
                        if s>bv+1e-7*max(1.,B):bv=s;aa=a
                    VE[kk,t,i,k]=bv;PE[kk,t,i,k]=aa
    return VE,PE
@nb.njit(parallel=True,cache=True)
def replay(seqs,WE,FE,W,F,PE,PF,WD,D,T,prix,typ,cap1,cap2,goal,mday,step,dk,every,consE,consF,maxpay,fixe):
    LK=D+100.;npx=PE.shape[3];nr=PE.shape[2];K=PE.shape[0]-1;n,H=seqs.shape;R=np.zeros((n,9))
    # R : net, réussite, jour de réussite, nb d'évals, sauté, nb retraits, 1er retrait (jour), solde final, 1re éval réussie
    for s in nb.prange(n):
        ph=0;kk=K;b=0.;pk=0.;net=-prix;best=0.;cyc=0.;cb=0.;wd=0;hold=0;ne=1;tp=-1.;tw=-1.;np_=0;bl=0.
        for t in range(H):
            if hold>0:hold-=1;continue
            j=seqs[s,t];left=PE.shape[1]-1 if fixe else H-t;fl=min(pk-D,100.)
            i=min(max(1,int(round((b-fl)/step))),nr-1);k=min(int(round(min(pk,LK)/dk)),npx-1)
            if ph==0:
                a=PE[kk,left,i,k]
                if b>=T:a=0
            else:
                qp=min(np_,maxpay-1) if typ==2 else np_
                if (np_<maxpay or typ==2) and (t%every==0):
                    w=WD[qp,left-(left%every),i,k];cap=cap1 if np_==0 else cap2;ok=w>=500
                    if typ==0:ok=ok and cyc>=goal and cb<=consF*cyc
                    elif typ==1:ok=ok and wd>=5 and cyc>0
                    elif consF>0:ok=ok and cb<=consF*cyc
                    w=min(w,cap,(.5*b if typ==1 else b-LK))
                    if ok and w>=500:
                        b-=w;net+=.9*w;np_+=1;pk=max(pk,LK);cyc=0.;cb=0.;wd=0;fl=100.
                        if tw<0:tw=t
                        i=min(max(1,int(round((b-fl)/step))),nr-1);k=npx-1
                if np_>=maxpay and typ!=2:break
                a=PF[qp if typ==2 else np_,left,i,k]
            if a<0:continue
            g=F[a,j] if ph==1 else FE[a,j];lo=W[a,j] if ph==1 else WE[a,j]
            if b+lo<=fl or b+g<=fl:
                if ph==1:bl=1.;break
                if kk>1:kk-=1;ne+=1;net-=prix;b=0.;pk=0.;best=0.;continue
                break
            b+=g;pk=max(pk,b)
            if ph==0:
                best=max(best,g)
                if b>=T and (consE==0 or best<=consE*b):ph=1;tp=t+1;b=0.;pk=0.;hold=2;cyc=0.;cb=0.;wd=0
            else:
                cyc+=g;cb=max(cb,g)
                if g>=mday:wd+=1
        R[s]=np.array([net,1. if ph==1 else 0.,tp,ne,bl,np_,tw,b,1. if (ph==1 and ne==1) else 0.])
    return R
def summ(R):
    p=R[:,1]>0;n=R[:,0];return f"{100*p.mean():.0f} % en {np.median(R[p,2])/21 if p.any() else 0:.1f} m, saute {100*R[:,4].sum()/max(1,p.sum()):.0f}, retrait {100*(R[:,5]>0).mean():.0f} %, net {n.mean():.0f}/{np.median(n):.0f}"
YS=[str(y) for y in range(2016,2027)]
