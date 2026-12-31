# Deuxième calcul, écrit autrement (compte en dollars, plancher et objectif en solde), sur des années tirées au sort : doit donner la même chose
from fv import *
import math
def lent(seq,nm,ce,cf,dll,cost=.02,prix=1147.):
    A=P[nm][1];argent=-prix;evals=1;etape='E1';solde=CAP;jours=0;pause=0;cyc=0;rembourse=False;retraits=0;reussies=0;sautes=0;H=len(seq)
    for t,j in enumerate(seq):
        if pause:pause-=1;continue
        taille=cf if etape=='F' else ce
        objectif={'E1':CAP*1.10,'E2':CAP*1.05,'F':math.inf}[etape]
        if etape!='F' and solde>=objectif:
            jours+=1
            if jours>=4:
                if etape=='E1':etape='E2'
                else:etape='F';reussies+=1
                solde=CAP;jours=0;pause=2;cyc=0
            continue
        plancher=max(solde-dll*CAP,CAP*.90,solde-.05*CAP);cash=solde;n=0.;prec=None;trade=False;perdu=False
        for k in range(186,265):
            p=PX[j,k]
            if math.isnan(p):continue
            voulu=max(-12*CAP/(U*100),min(12*CAP/(U*100),taille*A[j,k]))
            if voulu!=n:cash-=abs(voulu-n)*cost/2*U;n=voulu
            if n==0:continue
            trade=True;dol=lambda q:n*(q/p-1)*100*U
            pire,mieux=(LO[j,k],HI[j,k]) if n>0 else (HI[j,k],LO[j,k])
            if cash+dol(pire)<=plancher:
                cash=plancher-abs(n)*cost*U;n=0;perdu=cash<=CAP*.90 or cash<=solde-.05*CAP;break
            if cash+dol(mieux)>=objectif+abs(n)*cost/2*U:cash=objectif;n=0;break
            cash+=dol(PX[j,k+1])
        if n:cash-=abs(n)*cost/2*U
        solde=cash;jours+=trade
        if perdu or solde<=CAP*.90:
            sautes+=etape=='F'
            if H-t>30:etape='E1';solde=CAP;jours=0;evals+=1;argent-=prix;pause=1;rembourse=False;cyc=0;continue
            break
        if etape!='F' and solde>=objectif-1e-6 and jours>=4:
            if etape=='E1':etape='E2'
            else:etape='F';reussies+=1
            solde=CAP;jours=0;pause=2;cyc=0;continue
        if etape=='F':
            cyc+=1
            if (cyc>=10 or t==H-1) and solde-CAP>=.005*CAP:
                argent+=.8*(solde-CAP)+(0 if rembourse else prix);rembourse=True;retraits+=1;solde=CAP;cyc=0;pause=2
    return argent,evals,reussies,sautes,retraits
g=np.random.default_rng(3);bad=0;n=0
for nm in ('avec3','sans3'):
    for ce,cf,dll in ((16,13,.04),(10,8,.03),(8,6,.03)):
        s=seqs('mel',n=1200)[g.integers(0,1200,12)];R=go(nm,'mel',ce,cf,dll,s=s)
        for a,q in zip(R,s):
            r=lent(q,nm,ce,cf,dll);n+=1
            if abs(r[0]-a[0])>.01 or tuple(r[1:])!=tuple(a[1:5]):bad+=1;print('écart',nm,ce,a[:5],r)
print('années refaites',n,'écarts',bad)
