# « Boule de neige » : on part d'un petit budget, on ne remet jamais d'argent. Lucid vote 50K (85 $) d'abord, puis FTMO (100K à 540 $ ou 200K à 1 147 $) dès que la caisse le permet.
from fv import *
import petites as Q
_n=voted.netpos
voted.netpos=lambda nm,fam=None:-_n(nm[:-1],fam) if nm.endswith('-') else _n(nm,fam)
for a in ('avec3','sans3','fitavec3','znq'):voted.KN[a+'-']=voted.KN[a]
RL=Q.PLAN[1];ae,a0,a1,a2,kp,P1,ac=RL;IDS=tuple(Q.ID[x] for x in (ae,a0,a1,a2,ac))
@nb.njit(cache=True)
def jf(A,PX,HI,LO,U,j,c,b,tgt,dll,CAP,cost,lev,D):
    eq=0.;pos=0.;tr=False
    for k in range(186,265):
        p0=PX[j,k]
        if not np.isfinite(p0):continue
        lim=lev*CAP/(U*100.);x=min(max(c*A[j,k],-lim),lim)
        if x!=pos:eq-=abs(x-pos)*cost/2*U;pos=x
        if pos==0.:continue
        tr=True;ad=LO[j,k] if pos>0 else HI[j,k];fa=HI[j,k] if pos>0 else LO[j,k]
        lo=eq+pos*(ad/p0-1)*100*U;fl=max(-dll*CAP,-D-b)
        if lo<=fl:return fl-abs(pos)*cost*U,b+fl-abs(pos)*cost*U<=-D,tr
        if b+eq+pos*(fa/p0-1)*100*U>=tgt+abs(pos)*cost/2*U:return tgt-b,False,tr
        eq+=pos*(PX[j,k+1]/p0-1)*100*U
    return eq-abs(pos)*cost/2*U,b+eq-abs(pos)*cost/2*U<=-D,tr
@nb.njit(parallel=True,cache=True)
def boule(seqs,sg,A,PX,HI,LO,U,Lp,Lm,ids,kp,P1,caisse0,ce,cf,dll,lucid,ftmo,cost,lev,fin,maxf):
    """colonnes : argent à la fin − départ, évals Lucid, évals FTMO, retraits Lucid, retraits FTMO, jour du 1er achat FTMO, comptes FTMO financés, caisse mini"""
    n,H=seqs.shape;R=np.zeros((n,8));D=2000.;T=3000.;LK=2100.;ie,i0,i1,i2,ic=ids
    for s in nb.prange(n):
        cash=caisse0;mini=cash;tf=-1.;nl=0;nF=0;wl=0;wf=0;nfin=0
        L=False;ph=0;b=0.;pk=0.;best=0.;hold=0;pay=0;tot=0. # Lucid
        F=False;fp=1;fb=0.;fd=0;fh=0;cy=0;CAP=200000.;prix=0.;rem=True # FTMO
        for t in range(H):
            j=seqs[s,t];sens=sg[s,t]
            if H-t>fin:
                if ftmo and not F and nF<maxf:
                    if cash>=1147.:F=True;CAP=200000.;prix=1147.
                    elif cash>=540.:F=True;CAP=100000.;prix=540.
                    if F:
                        cash-=prix;nF+=1;fp=1;fb=0.;fd=0;fh=0;cy=0;rem=True
                        if tf<0:tf=t
                if lucid and not L and cash>=85.:L=True;cash-=85.;nl+=1;ph=0;b=0.;pk=0.;best=0.;hold=0;pay=0;tot=0.
            mini=min(mini,cash)
            if L:
                if hold>0:hold-=1
                else:
                    X=Lp if sens>0 else Lm
                    vivant=True
                    if ph==1:
                        k=0. if H-t<=21 else kp*D
                        w=b-LK-k if b>=LK+k+500 else P1 if (P1>0 and pay==0 and b>=LK+P1) else 0.
                        if w>0:
                            w=min(w,15000.-tot);b-=w;cash+=.9*w;tot+=w;wl+=1;pay+=1
                            if tot>=15000.:L=False;vivant=False
                    if vivant:
                        fl=min(pk-D,100.);r=b-fl;vr=pk>=LK and r>=D-1
                        if ph==0:a=ic if b>=T else ie;W,G,M=X[0],X[1],X[2]
                        else:a=(i2 if r>=2*D-1 else i1) if vr else i0;W,G,M=X[3],X[4],X[5]
                        g=G[a,j];p2=max(pk,b+M[a,j]) if ph==1 else pk;f2=min(p2-D,100.)
                        if b+W[a,j]<=f2 or b+g<=f2:L=False
                        else:
                            b+=g;pk=max(p2,b)
                            if ph==0:
                                best=max(best,g)
                                if b>=T and best<=.4*b:ph=1;b=0.;pk=0.;hold=2;pay=0;tot=0.
            if F:
                if fh>0:fh-=1
                else:
                    tgt=.10*CAP if fp==1 else .05*CAP if fp==2 else 1e18
                    if fp<3 and fb>=tgt-1e-6:fd+=1;dead=False
                    else:
                        eq,dead,tr=jf(A,PX,HI,LO,U,j,(ce if fp<3 else cf)*sens*CAP/200000.,fb,tgt,dll,CAP,cost,lev,.1*CAP);fb+=eq;fd+=tr
                    if dead:F=False
                    elif fp<3 and fb>=tgt-1e-6 and fd>=4:
                        fp+=1;fb=0.;fd=0;fh=2;cy=0;nfin+=fp==3
                    elif fp==3:
                        cy+=1
                        if (cy>=10 or t==H-1) and fb>=.005*CAP:cash+=.8*fb+(prix if rem else 0.);rem=False;wf+=1;fb=0.;cy=0;fh=2
        R[s]=np.array([cash-caisse0,nl,nF,wl,wf,tf,nfin,mini])
    return R
S_={}
def B(nm,q,caisse,ce=10,cf=8,dll=.03,lucid=True,ftmo=True,H=252,hasard=False,n=1500,maxf=99):
    k=(q,H,n)
    if k not in S_:S_[k]=seqs(q,H,n)
    s=S_[k];g=np.random.default_rng(5);sg=np.where(g.random(s.shape)<.5,-1.,1.) if hasard else np.ones(s.shape)
    Lp=np.array(Q.jours('50K',nm)[1:]);Lm=np.array(Q.jours('50K',nm+'-')[1:]) if hasard else Lp
    return boule(s,sg,P[nm][1],PX,HI,LO,U,Lp,Lm,IDS,kp,P1,caisse,ce,cf,dll,lucid,ftmo,.02,12.,30,maxf)
f=lambda L,g:np.mean([g(R) for R in L])
def li(L,c):return f"moyenne {f(L,lambda R:R[:,0].mean()):+7.0f} médiane {f(L,lambda R:np.median(R[:,0])):+7.0f} | gagnant {f(L,lambda R:100*(R[:,0]>0).mean()):3.0f}% tout perdu {f(L,lambda R:100*(R[:,0]<=-.8*c).mean()):3.0f}% ≥ +10k$ {f(L,lambda R:100*(R[:,0]>=1e4).mean()):3.0f}% | FTMO acheté {f(L,lambda R:100*(R[:,2]>0).mean()):3.0f}% financé {f(L,lambda R:100*(R[:,6]>0).mean()):3.0f}% | évals Lucid {f(L,lambda R:R[:,1].mean()):.1f} FTMO {f(L,lambda R:R[:,2].mean()):.1f}"
if __name__=='__main__':
    t=time.time();AV=('avec3','sans3')
    z=B('avec3','mel',425.,lucid=True,ftmo=False);r=Q.go('50K',RL,5,'avec3',S_[('mel',252,1500)]);print('contrôle Lucid seul (5 évals à 85 $) : écart max',np.abs(z[:,0]-r[:,0]).max().round(2),'| moyennes',z[:,0].mean().round(),r[:,0].mean().round())
    z=B('avec3','mel',1e6,lucid=False);r=go('avec3','mel',10,8,.03,s=S_[('mel',252,1500)]);print('contrôle FTMO seul : écart max',np.abs(z[:,0]-r[:,0]).max().round(2),'| moyennes',z[:,0].mean().round(),r[:,0].mean().round())
    for H in (252,504):
        for ce,cf,dll,lab in ((8,6,.03,'raisonnable'),(10,8,.03,'moyen'),(16,13,.04,'agressif')):
            print(f'\n== {H//21} mois, FTMO {lab}, test aveugle')
            for c,lu,ft,nom in ((425.,True,False,'425 $, Lucid seul'),(425.,True,True,'425 $, Lucid puis FTMO'),(850.,True,True,'850 $, les deux'),(1147.,False,True,'1147 $, FTMO seul'),(1500.,True,True,'1500 $, les deux'),(3000.,True,True,'3000 $, les deux')):
                print(f'  {nom:24}',li([B(nm,q,c,ce,cf,dll,lu,ft,H) for nm in AV for q in ('mel','reel')],c))
    print(f'{time.time()-t:.0f} s')
