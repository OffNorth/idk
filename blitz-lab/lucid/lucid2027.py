# LucidDaily, vraies options d'achat : perte max en fin de journée dans les 2 phases, régularité 40 %, limite du jour souple, à plat pendant les annonces
import sys,numpy as np,numba as nb;from lux import seq_shuf,seq_win;import voted
SC=voted.SC;ID={c:i for i,c in enumerate(SC)};YS=[str(y) for y in range(2016,2027)];L={'avec3':'aveugle','sans3':'aveugle sans note','fitavec3':'réglages 2027','znq':'3 strat. du bot'}
TA={'50K':(2000.,3000.,165.,1200.),'100K':(3000.,6000.,270.,1800.),'150K':(4500.,9000.,385.,2700.)}
@nb.njit(parallel=True,cache=True)
def sim(seqs,WE,FE,W,F,D,T,prix,e,xe,f,xf,h2,keep,P1,K,fin,debut,cons):
    LK=D+100.;n,H=seqs.shape;R=np.zeros((n,12))
    for s in nb.prange(n):
        ph=debut;kk=K;b=0.;pk=0.;net=-prix if debut==0 else 0.;best=0.;hold=0;ne=1;tp=-1.;tw=-1.;np_=0;bl=0.;fa=0.;tb=-1.
        for t in range(H):
            if hold>0:hold-=1;continue
            j=seqs[s,t]
            if ph==1:
                kp=keep if (fin==0 or H-t>fin) else 0.
                w=b-LK-kp if b>=LK+kp+500 else P1 if (P1>0 and np_==0 and b>=LK+P1) else 0.  # 1er retrait P1 dès que possible, puis tout ce qui dépasse le coussin
                if w>0:
                    b-=w;net+=.9*w;np_+=1
                    if tw<0:tw=t+1
            fl=min(pk-D,100.);r=b-fl;q=e if ph==0 else f;x=xe if ph==0 else xf;vr=pk>=LK and r>=D-1
            a=(h2 if (ph==1 and r>=2*D) else q[3]) if vr else q[2] if r>=D-1 else q[1] if r>=x*D else q[0]
            if ph==0 and b>=T:a=0
            g=F[a,j] if ph==1 else FE[a,j];lo=W[a,j] if ph==1 else WE[a,j]
            if b+lo<=fl or b+g<=fl:
                if ph==1:bl=1.;tb=t+1;break
                fa=1.
                if kk>1:kk-=1;ne+=1;net-=prix;b=0.;pk=0.;best=0.;continue
                break
            b+=g;pk=max(pk,b)
            if ph==0:
                best=max(best,g)
                if b>=T and best<=cons*b:ph=1;tp=t+1;b=0.;pk=0.;hold=2
        R[s]=np.array([net,1. if ph==1 else 0.,tp,ne,bl,np_,tw,b,b-min(pk-D,100.),fa,tb,0.])
    return R
C={}
REGLE=((.5,1.,1.,1.5),.35,(.35,1.,3.,3.),.6,3.,1.,500.)  # tailles éval (marge basse, milieu, pleine, plancher bloqué), seuil bas/milieu ; idem financé ; taille si marge ≥ 2×D ; coussin ×D ; 1er retrait
def run(p,nm,rule,K=1,H=252,n=4000,cost=.006,edge=0.,win=False,ys=YS,seed=11,fin=0,debut=0,g=1500.,news='reel',cons=.4,dll=True,prix=None):
    D,T,px,DL=TA[p];DL=DL if dll else 0.;e,xe,f,xf,h2,kp,P1=rule;key=(nm,p,cost,edge,win,tuple(ys),H,n,seed,g,news,cons,dll)
    if key not in C:
        d,W,F=voted.data2(nm,g,0.,DL,news,cost,edge);_,WE,FE=voted.data2(nm,g,(cons-.02)*T,DL,news,cost,edge);C[key]=(seq_win(d,H) if win else seq_shuf(d,ys,H,n,seed),WE,FE,W,F)
    ii=lambda q:np.array([ID[c] for c in q]);return sim(*C[key],D,T,px if prix is None else prix,ii(e),xe,ii(f),xf,ID[h2],kp*D,P1,K,fin,debut,cons)
def st(R,lim=None):
    ok=R[:,1]>0;n=R[:,0];return dict(ok=100*ok.mean(),mois=np.median(R[ok,2])/21 if ok.any() else 0,rate=100*((R[:,9]>0)&~ok).mean(),cours=100*((R[:,9]==0)&~ok).mean(),saute=100*R[:,4].sum()/max(1,ok.sum()),ret=100*(R[:,5]>0).mean(),moy=n.mean(),med=np.median(n),q75=np.quantile(n,.75),q90=np.quantile(n,.9))
def tx(R):
    s=st(R);return f"réussie {s['ok']:.0f} % ({s['mois']:.1f} mois), ratée {s['rate']:.0f} %, en cours {s['cours']:.0f} % | financés sautés {s['saute']:.0f} % | retrait {s['ret']:.0f} % | gain moyen {s['moy']:.0f}, médian {s['med']:.0f}, 1/4 ≥ {s['q75']:.0f}, 1/10 ≥ {s['q90']:.0f}"
