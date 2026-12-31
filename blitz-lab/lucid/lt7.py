# Compte complet avec le système « vote ». usage : produits, B, K, H, lb, apprentissage, plafond éval (part de l'objectif), plafond du jour par MNQ
import sys;from lux import PR,GR,solveF,solveE,replay,summ,YS,seq_shuf,seq_win,np,time;import importlib;vote=importlib.import_module(sys.argv[11] if len(sys.argv)>11 else 'vote')
prod=sys.argv[1].split(',');Bs=[float(x) for x in sys.argv[2].split(',')];Ks=[int(x) for x in sys.argv[3].split(',')];H=int(sys.argv[4]);lb=float(sys.argv[5]);TR=sys.argv[6].split('+');cp=float(sys.argv[7]);g=float(sys.argv[8]);tag=sys.argv[9]
N3=('avec3','sans3','fitavec3','znq');LB=('aveugle','sans score','choix 2027','bot')
R0={n:vote.data(n,0.,g) for n in N3}
ND=int(sys.argv[10]) if len(sys.argv)>10 else 480
def fit(x,W,F,d0):
    # échantillon de journées recalé sur la moyenne et l'écart-type de toutes les journées (action par action)
    m=d0>='2016';Wx=W[:,x].copy();Fx=F[:,x].copy()
    for a in range(len(F)):
        g=F[a][m];k=Fx[a].std();r=g.std()/max(k,1e-9);Fx[a]*=r;Wx[a]*=r;nz=Fx[a]!=0;sh=(g.mean()-Fx[a].mean())*len(x)/max(1,nz.sum());Fx[a][nz]+=sh;Wx[a]=np.minimum(Wx[a]+np.where(nz,min(0,sh),0),Fx[a]);Wx[a]=np.minimum(Wx[a],0)
    return Wx,Fx
def tr(ds):
    o=[fit(vote.strat(*R0[n],ND//len(TR)),ds[n][1],ds[n][2],ds[n][0]) for n in TR];return np.concatenate([x[0] for x in o],1),np.concatenate([x[1] for x in o],1)
for p in prod:
    D,T,prix,typ,c1,c2,goal,md=PR[p];step,dk=GR[D];rm={4500:12000.,3000:8000.,2000:6000.,1000:3000.}[D];ev=5 if typ!=2 else 1;mp=5 if typ!=2 else 1;ce=.4 if typ==1 else .4 if typ==2 else 0.;E0={n:vote.data(n,cp*T,g) for n in N3}
    W,F=tr(R0);We,Fe=tr(E0);t=time.time();VF,PF,WD=solveF(W,F,float(D),typ,float(c1),float(c2),H,step,dk,rm,ev,mp,lb,0.);v0=VF[0,:,int(round(D/step)),0].copy();print(f"{p} compte financé neuf (valeur calculée) : {v0[H]:.0f} $ sur {H/21:.0f} mois [{time.time()-t:.0f}s]",flush=True)
    for K in Ks:
        for B in Bs:
            t=time.time();VE,PE=solveE(We,Fe,float(D),float(T),H,step,dk,rm,B,K,float(prix),v0);o=[]
            for nm,n in zip(LB,N3):
                d,w,f=R0[n];we,fe=E0[n][1:]
                for lab,S in (('mél',seq_shuf(d,YS,H,4000)),('vrai',seq_win(d,H))):
                    if lab=='vrai' and nm=='choix 2027':continue
                    R=replay(S,we,fe,w,f,PE,PF,WD,float(D),float(T),float(prix),typ,float(c1),float(c2),float(goal),float(md),step,dk,ev,ce,.4 if typ==0 else 0.,mp,False);o.append(f"{nm} {lab} {summ(R)}")
            print(f"{p:10} B{B:.0f} K{K} | "+' | '.join(o)+f" [{time.time()-t:.0f}s]",flush=True);np.savez(f"V{tag}_{p.replace(' ','')}_{B:.0f}_{K}_{H}.npz",PE=PE,PF=PF,WD=WD)
