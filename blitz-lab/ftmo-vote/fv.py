# Idée testée : les 12 stratégies qui votent (étude Lucid) sur un compte FTMO 2 étapes 200K. Moteur bougie par bougie (5 min, plus haut / plus bas), entrée 1 min après.
import os,sys,time;ICI=os.path.dirname(os.path.abspath(__file__));os.chdir(os.path.join(ICI,'../lucid'));sys.path[:0]=[ICI,'.']  # données et fonctions de ../lucid (voir ../LISEZMOI.txt, 8)
import numpy as np,numba as nb,voted
from final2 import seq_shuf,seq_win,YS
CAP=200000.;U=voted.U;A0=186;A1=264;b14=((14*60+360)%1440)//5  # 9 h 30 → 15 h 55 ; à partir de 14 h : aucune ouverture (règle FTMO des 2 heures)
def positions(nm,news='reel',deux_h=True):
    A=voted.netpos(nm)/voted.KN[nm];A=A.copy();A[voted.masque(news)]=0.
    if deux_h:
        for b in range(b14,276):
            p=A[:,b-1];t=A[:,b];A[:,b]=np.where(np.sign(p)==np.sign(t),np.sign(t)*np.minimum(np.abs(t),np.abs(p)),0.)
    m=voted.d>='2011-08-15';return voted.d[m],A[m][:,:276]
M_=voted.d>='2011-08-15';PX,HI,LO=[v[M_] for v in (voted.PX,voted.HI,voted.LO)]
@nb.njit(parallel=True,cache=True)
def ftmo(seqs,sg,A,PX,HI,LO,U,cost,CAP,ce,cf,dll,prix,part,cyc,minp,fin,lev,ralenti):
    """ce, cf : MNQ pour 3 voix en évaluation / financé ; dll : stop du jour (part du capital). Colonnes : net, évals, étape 2 réussies, financés perdus, retraits, jour du 1er retrait, dépense max avant le 1er gain, 1re éval réussie"""
    n,H=seqs.shape;R=np.zeros((n,9));D=.10*CAP;DJ=.05*CAP
    for s in nb.prange(n):
        ph=1;b=0.;net=-prix;ne=1;nf=0;bl=0;npay=0;tw=-1.;days=0;hold=0;cy=0;rem=True;mn=net;first=-1.
        for t in range(H):
            if hold>0:hold-=1;continue
            j=seqs[s,t];c=(ce if ph<3 else cf)*sg[s,t]
            if ralenti>0 and b<0:c*=max(ralenti,1.+b/D)  # plus petit quand le compte est en perte
            tgt=.10*CAP if ph==1 else .05*CAP if ph==2 else 1e18
            if ph<3 and b>=tgt: # objectif déjà atteint : il ne manque que les 4 jours de trading
                days+=1
                if days>=4:
                    ph+=1;b=0.;days=0;hold=2;cy=0
                    if ph==3:
                        nf+=1
                        if first<0:first=1.
                continue
            eq=0.;pos=0.;dead=False;done=False;traded=False
            for k in range(186,265):
                x=c*A[j,k];p0=PX[j,k]
                if not np.isfinite(p0):continue
                lim=lev*CAP/(U*100.)
                if x>lim:x=lim
                if x<-lim:x=-lim
                if x!=pos:eq-=abs(x-pos)*cost/2*U;pos=x
                if pos==0.:continue
                traded=True
                ad=LO[j,k] if pos>0 else HI[j,k];fa=HI[j,k] if pos>0 else LO[j,k]
                lo=eq+pos*(ad/p0-1)*100*U
                fl=max(-dll*CAP,-D-b,-DJ) # le plus proche : stop du jour, perte max
                if lo<=fl:
                    eq=fl-abs(pos)*cost*U;pos=0.;done=True
                    if b+eq<=-D or eq<=-DJ:dead=True
                    break
                hi=eq+pos*(fa/p0-1)*100*U
                if ph<3 and b+hi>=tgt+abs(pos)*cost/2*U:
                    eq=tgt-b;pos=0.;done=True;break
                eq+=pos*(PX[j,k+1]/p0-1)*100*U
            if pos!=0.:eq-=abs(pos)*cost/2*U
            b+=eq
            if traded:days+=1
            if dead or b<=-D:
                if ph==3:bl+=1
                if first<0:first=0.
                if H-t>fin:ph=1;b=0.;days=0;ne+=1;net-=prix;hold=1;rem=True;mn=min(mn,net);cy=0;continue
                break
            if ph<3 and b>=tgt-1e-6 and days>=4:
                ph+=1;b=0.;days=0;hold=2;cy=0
                if ph==3:
                    nf+=1
                    if first<0:first=1.
                continue
            if ph==3:
                cy+=1
                if (cy>=cyc or t==H-1) and b>=minp*CAP:
                    net+=part*b+(prix if rem else 0.);rem=False;npay+=1;b=0.;cy=0;hold=2
                    if tw<0:tw=t+1
        R[s,0]=net;R[s,1]=ne;R[s,2]=nf;R[s,3]=bl;R[s,4]=npay;R[s,5]=tw;R[s,6]=mn;R[s,7]=first;R[s,8]=ph
    return R
P={nm:positions(nm) for nm in ('avec3','sans3','fitavec3','znq')};d=P['avec3'][0]
def seqs(q,H=252,n=1500):return seq_shuf(d,YS,H,n,11) if q=='mel' else seq_win(d,H)
def go(nm,q,ce,cf,dll=.03,cost=.02,prix=1147.,hasard=False,part=.8,cyc=10,minp=.005,fin=30,lev=12.,ralenti=0.,H=252,s=None):
    s=seqs(q,H) if s is None else s;g=np.random.default_rng(5);sg=np.where(g.random(s.shape)<.5,-1.,1.) if hasard else np.ones(s.shape)
    return ftmo(s,sg,P[nm][1],PX,HI,LO,U,cost,CAP,ce,cf,dll,prix,part,cyc,minp,fin,lev,ralenti)
def lig(L):
    f=lambda g:np.mean([g(R) for R in L]);w=lambda R:R[R[:,5]>0,5]
    return f"moy {f(lambda R:R[:,0].mean()):+7.0f} méd {f(lambda R:np.median(R[:,0])):+7.0f} 10% {f(lambda R:np.percentile(R[:,0],10)):+7.0f} vert {f(lambda R:100*(R[:,0]>0).mean()):3.0f}% évals {f(lambda R:R[:,1].mean()):4.1f} 1re {f(lambda R:100*(R[:,7]==1).sum()/max(1,(R[:,7]>=0).sum())):3.0f}% financé≥1 {f(lambda R:100*(R[:,2]>0).mean()):3.0f}% sauté {f(lambda R:R[:,3].mean()):.1f} 1er retrait j{f(lambda R:np.median(w(R)) if len(w(R)) else np.nan):3.0f} creux {f(lambda R:np.percentile(R[:,6],10)):+6.0f}"
if __name__=='__main__':
    t=time.time();y=np.array([x[:4] for x in d]);i=d>='2016'
    for nm in P: # valeur du système après frais CFD, avec la règle des 2 heures : Sharpe annuel, par an
        for cost,h2 in ((.006,False),(.02,False),(.02,True)):
            A=positions(nm,'reel',h2)[1];w,f,_=voted.pnl2(A,PX,HI,LO,U,cost,0.,0.);S=lambda v:v.mean()/v.std()*252**.5
            print(f"{nm:9} frais {cost} 2h {h2} : Sharpe {S(f[i]):.2f}, par jour {f[i].mean():+.0f} ± {f[i].std():.0f} $ (1 MNQ pour 3 voix), par an",' '.join(f"{q[2:]}:{f[y==q].sum():+.0f}" for q in YS))
    print(f'{time.time()-t:.0f} s')
