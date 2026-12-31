# Plan « petites évals » : au lieu d'une grosse éval prudente, plusieurs petites évals LucidDaily rachetées dans l'année si besoin.
# python3 petites.py bilan | duel | stress | annees | verif | exporter | passe 50K 24 20 | grille 50K 5     (nas10024.npz et tr_*.json d'abord, voir LISEZMOI.txt)
import sys,time,math,numpy as np,numba as nb
import voted;from intra import pmax;from final2 import seq_shuf,seq_win,YS
SC=(.35,.42,.5,.6,.75,1.,1.25,1.5,2.,3.,.12,.16,.2,.25,.3);ID={c:i for i,c in enumerate(SC)}
# taille : (perte max, objectif, limite du jour, prix éval fin de journée + financé en séance, prix fin de journée partout), code de 30 % compris
TA={'25K':(1000.,1250.,600.,60.,115.),'50K':(2000.,3000.,1200.,85.,165.),'100K':(3000.,6000.,1800.,140.,270.),'150K':(4500.,9000.,2700.,200.,385.)}
AV=('avec3','sans3');OP=('fitavec3','znq');NOM={'avec3':'aveugle','sans3':'aveugle sans note','fitavec3':'réglages 2027','znq':'3 strat. du bot'}
# règle : taille en éval, financé avant le coussin, après, coussin plein ; coussin gardé (× perte max) ; 1er retrait ; taille quand l'objectif est atteint mais pas encore les 40 %
PLAN=('50K',(1.5,.5,.5,3.,1.,500.,.75))
J={}
def jours(p,nm,cost=.006,news='reel',edge=0.):
    """résultat, plus bas et plus haut de chaque journée, pour chaque taille : en éval (gain du jour plafonné à 38 % de l'objectif) et en financé"""
    k=(p,nm,cost,news,edge)
    if k in J:return J[k]
    D,T,DL=TA[p][:3];A=voted.netpos(nm)/voted.KN[nm];A[voted.masque(news)]=0.;m=voted.d>='2011-08-15';d=voted.d[m];o=[]
    for cap in (.38*T,1e9):
        q=[pmax(voted.rnd(A*c),voted.PX,voted.HI,voted.LO,voted.U,cost,min(cap,1500.*c),DL) for c in SC];W,F,M=[np.array([x[i] for x in q])[:,m] for i in range(3)]
        if edge:F=F-edge*F[:,d>='2016'].mean(1)[:,None];W=np.minimum(W,F)
        o+=[W,F,M]
    J[k]=(d,*o);return J[k]
@nb.njit(parallel=True,cache=True)
def moteur(seqs,WE,FE,ME,W,F,M,D,T,prix,ae,a0,a1,a2,keep,P1,ac,iF,K,stop):
    """colonnes : argent net, évals achetées, évals réussies, comptes financés sautés, retraits, jour du 1er retrait"""
    LK=D+100.;n,H=seqs.shape;R=np.zeros((n,6))
    for s in nb.prange(n):
        ph=0;b=0.;pk=0.;net=-prix;best=0.;hold=0;ne=1;npay=0;nf=0;bl=0;tw=-1.;pay=0;tot=0.
        for t in range(H):
            if hold>0:hold-=1;continue
            j=seqs[s,t]
            if ph==1:
                kp=0. if H-t<=21 else keep
                w=b-LK-kp if b>=LK+kp+500 else P1 if (P1>0 and pay==0 and b>=LK+P1) else 0.
                if w>0:
                    b-=w;net+=.9*w;tot+=w;npay+=1;pay+=1
                    if tw<0:tw=t+1
                    if tot>=stop:net-=.9*(tot-stop);break
            fl=min(pk-D,100.);r=b-fl;vr=pk>=LK and r>=D-1
            if ph==0:a=ac if b>=T else ae
            else:a=(a2 if r>=2*D-1 else a1) if vr else a0
            if ph==1:g=F[a,j];lo=W[a,j];p2=max(pk,b+M[a,j]) if iF else pk
            else:g=FE[a,j];lo=WE[a,j];p2=pk
            f2=min(p2-D,100.)
            if b+lo<=f2 or b+g<=f2:
                bl+=ph
                if ne<K and H-t>30:ph=0;b=0.;pk=0.;best=0.;ne+=1;net-=prix;pay=0;continue
                break
            b+=g;pk=max(p2,b)
            if ph==0:
                best=max(best,g)
                if b>=T and best<=.4*b:ph=1;nf+=1;b=0.;pk=0.;hold=2;pay=0
        R[s]=np.array([net,ne,nf,bl,npay,tw])
    return R
def go(p,r,K,nm,s,seance=1,prix=None,stop=15000.,**kw):
    D,T,_,px1,px0=TA[p];ae,a0,a1,a2,kp,P1,ac=r;return moteur(s,*jours(p,nm,**kw)[1:],D,T,prix or (px1 if seance else px0),ID[ae],ID[a0],ID[a1],ID[a2],kp*D,P1,ID[ac],seance,K,stop)
def annees_seules(d,ys,H,n,seed=9):
    """chaque « 2027 » simulé tire toutes ses journées d'une seule année passée"""
    g=np.random.default_rng(seed);Y=np.array([x[:4] for x in d]);ix=[np.where(Y==y)[0] for y in ys];o=np.empty((n,H),int)
    for i in range(n):q=ix[i%len(ys)];o[i]=q[g.integers(0,len(q),H)]
    return o
def suites(p,nm,quoi,H=252,n=2200):
    d=jours(p,nm)[0];return seq_shuf(d,YS,H,n,11) if quoi=='mel' else seq_win(d,H) if quoi=='reel' else annees_seules(d,YS,H,n)
def res(R):
    q=R[:,0];return dict(f=100*(R[:,2]>0).mean(),v=100*(q>0).mean(),m=q.mean(),md=np.median(q),lo=np.percentile(q,10),hi=np.percentile(q,90),e=R[:,1].mean(),s=100*(R[:,3]>0).mean(),t=np.median(R[R[:,5]>0,5])/21 if (R[:,5]>0).any() else np.nan)
moy=lambda L:{k:np.nanmean([x[k] for x in L]) for k in L[0]}
def lig(o):return f"financé {o['f']:3.0f} %, dans le vert {o['v']:3.0f} %, moyenne {o['m']:+6.0f}, médiane {o['md']:+6.0f}, 1 sur 10 {o['lo']:+5.0f} / {o['hi']:+6.0f}, évals {o['e']:.1f}, financé sauté {o['s']:2.0f} %, 1er retrait {o['t']:.1f} mois"
def cas(p,r,K,H=252,q=('mel','reel'),**kw):return [(lab,moy([res(go(p,r,K,nm,suites(p,nm,k,H),**kw)) for nm in sets for k in q])) for lab,sets in (('aveugle',AV),('optimiste',OP))]
def prudent(nm,s,stop=15000.):
    """argent net du plan précédent (150K, une éval à 385 $, règle de lucid2027.py), arrêté lui aussi à 15 000 $ retirés"""
    import lucid2027 as L;D,T,px,DL=L.TA['150K'];_,W,F=voted.data2(nm,1500.,0.,DL,'reel');_,WE,FE=voted.data2(nm,1500.,.38*T,DL,'reel');e,xe,f,xf,h2,kp,P1=L.REGLE;I=lambda q:np.array([L.ID[c] for c in q])
    R=L.sim(s,WE,FE,W,F,D,T,px,I(e),xe,I(f),xf,L.ID[h2],kp*D,P1,1,21,0,.4);return np.minimum(R[:,0],.9*stop-px),R[:,1]+R[:,4]
def bilan():
    p,r=PLAN
    for H in (252,504):
        for lab,sets in (('aveugle',AV),('optimiste',OP)):x=[prudent(nm,suites(p,nm,k,H)) for nm in sets for k in ('mel','reel')];g=lambda f:np.mean([f(a) for a in x]);print(f"150K prudent, 1 éval 385 $, {H//21} mois, {lab:9} : financé {g(lambda a:100*(a[1]>0).mean()):3.0f} %, dans le vert {g(lambda a:100*(a[0]>0).mean()):3.0f} %, moyenne {g(lambda a:a[0].mean()):+6.0f}, médiane {g(lambda a:np.median(a[0])):+6.0f}")
    for H,Ks in ((252,(1,2,3,5)),(504,(5,10))):
        for K in Ks:
            for lab,o in cas(p,r,K,H):print(f"{p} {TA[p][3]:.0f} $, {K:2} essais max, {H//21} mois, {lab:9} : {lig(o)}")
    for lab,o in cas(p,r,5,q=('an',)):print(f"{p} 5 essais, 12 mois tirés d'une seule année, {lab:9} : {lig(o)}")
def stress():
    p,r=PLAN
    for nom,kw in (('normal',{}),('prix sans code 122 $',dict(prix=122.)),('gains −30 %',dict(edge=.3)),('gains −50 %',dict(edge=.5)),('aucun avantage',dict(edge=1.)),('frais doublés',dict(cost=.012)),('annonces tous les jours',dict(news='max'))):
        for lab,o in cas(p,r,5,**kw):print(f"{nom:24} {lab:9} : {lig(o)}",flush=True)
def depart(nm,H,y0,y1):
    d=jours('50K',nm)[0]
    for y in range(y0,y1):
        i=int(np.searchsorted(d,f'{y}-01-01'));q=np.arange(i,min(i+H,len(d)))
        if len(q)>=.75*H:yield y,q[None,:]
def duel():
    """vraies années dans l'ordre, départ le 1er janvier : ce plan contre le 150K prudent"""
    p,r=PLAN
    for H,K in ((252,5),(504,10)):
        for lab,f in ((f'50K, {K} essais max',lambda nm,q:go(p,r,K,nm,q)[0,0]),('150K prudent, 1 éval',lambda nm,q:prudent(nm,q)[0][0])):
            n=t=0
            for nm in AV+OP:
                a=[(y,f(nm,q)) for y,q in depart(nm,H,2016 if nm in AV else 2012,2027 if H==252 else 2026)];x=np.array([z[1] for z in a]);n+=(x>0).sum();t+=len(x)
                print(f"{H//21} mois, {lab:20}, {NOM[nm]:17} : {(x>0).sum():2}/{len(x)} dans le vert, moyenne {x.mean():+.0f}, médiane {np.median(x):+.0f} | "+' '.join(f"{y}:{z:+.0f}" for y,z in a))
            print(f"   total {lab}, {H//21} mois : {n}/{t} dans le vert")
def annees():
    p,r=PLAN
    for nm in AV+OP:
        ys=[str(y) for y in range(2016 if nm in AV else 2013,2027)];s=annees_seules(jours(p,nm)[0],ys,252,600*len(ys));R=go(p,r,5,nm,s);i=np.arange(len(s))%len(ys)
        for k,y in enumerate(ys):o=res(R[i==k]);print(f"{NOM[nm]:17} {y} : financé {o['f']:3.0f} %, dans le vert {o['v']:3.0f} %, moyenne {o['m']:+6.0f}, médiane {o['md']:+6.0f}")
def grille(p,K):
    """petite grille de règles simples ; règle choisie sur les années paires et jugée sur les impaires, puis l'inverse"""
    G=[(ae,a0,a1,a2,kp,500.,ac) for ae in (.75,1.,1.5,2.) for ac in (.35,.5,.75,1.) if ac<=ae for a0 in (.35,.5,.75,1.) for a1 in (.35,.5,1.) for a2,kp in ((a1,0.),(1.,1.),(3.,1.)) if a2>=a1]
    if p=='25K':G=[(ae,a0,a1,a2,kp,500.,ac) for ae in (.42,.5,.75,1.,1.25) for ac in (.35,.5,.75,1.) if ac<=ae for a0 in (.25,.3,.35,.42,.5) for a1 in (.3,.35,.5,.75) for a2,kp in ((a1,0.),(.5,1.),(1.,1.),(1.5,1.)) if a2>=a1]
    n=100*len(YS);yi=np.arange(n)%len(YS);S={nm:annees_seules(jours(p,nm)[0],YS,252,n,5) for nm in AV+OP};X=np.zeros((len(G),4,len(YS),5))
    for i,r in enumerate(G):
        for a,nm in enumerate(AV+OP):
            R=go(p,r,K,nm,S[nm]);Q=np.stack([R[:,0],R[:,0]>0,R[:,2]>0,R[:,3]>0,R[:,1]],1)
            for y in range(len(YS)):X[i,a,y]=Q[yi==y].mean(0)
    ev=np.array([int(y)%2==0 for y in YS]);f=lambda q:f"dans le vert {100*q[1]:.0f} %, moyenne {q[0]:+.0f}, financé {100*q[2]:.0f} %, sauté {100*q[3]:.0f} %, évals {q[4]:.1f}"
    U=lambda k:(lambda a:100*a[:,1]-40*a[:,3]+a[:,0]/60.)(X[:,:2][:,:,k].mean((1,2)));o=[0,0]
    for A,B in ((ev,~ev),(~ev,ev)):
        i=int(np.argmax(U(A)));print('   choisie :',G[i])
        for z,h in enumerate((slice(0,2),slice(2,4))):o[z]=o[z]+X[i,h][:,B].mean((0,1))*B.sum()/len(YS)
    i=int(np.argmax(U(ev|~ev)));print(p,K,'essais | années jamais vues : aveugle',f(o[0]),'| optimiste',f(o[1]),'\n   meilleure sur tout :',G[i],f(X[i,:2].mean((0,1))))
@nb.njit(parallel=True,cache=True)
def une(seqs,W,F,D,T,e,x1,x2):
    LK=D+100.;n,H=seqs.shape;R=np.zeros((n,2))
    for s in nb.prange(n):
        b=0.;pk=0.;best=0.;R[s,1]=H
        for t in range(H):
            j=seqs[s,t];fl=min(pk-D,100.);r=b-fl;a=e[4] if b>=T else e[3] if (pk>=LK and r>=D-1) else e[2] if r>=x2*D else e[1] if r>=x1*D else e[0];g=F[a,j]
            if b+W[a,j]<=fl or b+g<=fl:R[s,0]=-1;R[s,1]=t+1;break
            b+=g;pk=max(pk,b);best=max(best,g)
            if b>=T and best<=.4*b:R[s,0]=1;R[s,1]=t+1;break
    return R
def passe(p,mois,sec):
    """une seule éval : meilleure réussite possible, tailles choisies selon la marge (recherche au hasard puis coordonnée par coordonnée)"""
    D,T=TA[p][:2];S={nm:[suites(p,nm,k,504,700) for k in ('mel','reel')] for nm in AV+OP};mx={'25K':.75,'50K':1.5,'100K':2.,'150K':3.}[p];L=[c for c in SC if c<=mx];CH=[L]*5+[(.35,.5,.65),(.8,.999)]
    def note(x,sets):return np.array([[100*((R[:,0]==1)&(R[:,1]<=252)).mean(),100*(R[:,0]==1).mean()] for nm in sets for s in S[nm] for R in [une(s,*jours(p,nm)[1:3],D,T,np.array([ID[c] for c in x[:5]]),x[5],x[6])]])
    g=np.random.default_rng(5);t0=time.time();best=(-1,None);U=lambda x:note(x,AV).mean(0)[0 if mois==12 else 1]
    while time.time()-t0<sec:
        x=[c[g.integers(len(c))] for c in CH];u=U(x);imp=True
        while imp and time.time()-t0<sec:
            imp=False
            for i in g.permutation(len(CH)):
                for c in CH[i]:
                    y=list(x);y[i]=c;q=U(y)
                    if q>u+1e-9:u=q;x=y;imp=True
        if u>best[0]:best=(u,x)
    a,o=note(best[1],AV),note(best[1],OP);print(f"{p} une éval, réglée pour {mois} mois | aveugle 12 mois {a.mean(0)[0]:.0f} %, 24 mois {a.mean(0)[1]:.0f} % | optimiste {o.mean(0)[0]:.0f} %, {o.mean(0)[1]:.0f} % | {best[1]}")
def verif():
    """deuxième calcul écrit à part, en Python simple, depuis les bougies de 5 minutes"""
    p,(ae,a0,a1,a2,kp,P1,ac)=PLAN;D,T,DL,px,_=TA[p];PX,HI,LO,U=voted.PX,voted.HI,voted.LO,voted.U;pire=0.;tot=0
    def journee(net,kn,i,c,plafond):
        eq=bas=haut=0.;pos=0;lim=min(1500.*c,plafond)
        for b in range(1,276):
            if not math.isfinite(PX[i,b]):continue
            x=c*net[i,b]/kn;cible=int(math.floor(abs(x)+.5))*(1 if x>0 else -1)
            if cible!=pos:eq-=abs(cible-pos)*.003*U;pos=cible
            if pos==0:continue
            e=PX[i,b];ad,fa=(LO,HI) if pos>0 else (HI,LO);x=eq+pos*(ad[i,b]/e-1)*100*U
            if x<=-DL:r=-DL-abs(pos)*.006*U;return r,min(bas,r),haut
            bas=min(bas,x);haut=max(haut,eq+pos*(fa[i,b]/e-1)*100*U);eq+=pos*(PX[i,b+1]/e-1)*100*U
            if eq>=lim:eq-=abs(pos)*.003*U;pos=0;break
        if pos:eq-=abs(pos)*.003*U
        return eq,min(bas,eq),max(haut,eq)
    for nm in ('avec3','znq'):
        net=voted.netpos(nm).copy();net[voted.masque('reel')]=0.;vrais=np.where(voted.d>='2011-08-15')[0];S=suites(p,nm,'an',n=1100)[::37][:22];R=go(p,PLAN[1],5,nm,S)
        for k,s in enumerate(S):
            argent=-px;ess=1;solde=som=mx=0.;fin=False;att=nr=0;tr=0.;saut=ok=0
            for t,j in enumerate(s):
                if att:att-=1;continue
                if fin:
                    cou=0 if len(s)-t<=21 else kp*D;w=solde-(D+100+cou) if solde>=D+600+cou else P1 if (nr==0 and solde>=D+100+P1) else 0
                    if w:
                        solde-=w;argent+=.9*w;tr+=w;nr+=1
                        if tr>=15000:argent-=.9*(tr-15000);break
                pl=min(som-D,100);marge=solde-pl;c=(ac if solde>=T else ae) if not fin else (a2 if marge>=2*D-1 else a1) if (som>=D+100 and marge>=D-1) else a0
                g,bas,haut=journee(net,voted.KN[nm],vrais[j],c,1e9 if fin else .38*T);s2=max(som,solde+haut) if fin else som;pl=min(s2-D,100)
                if solde+bas<=pl or solde+g<=pl:
                    saut+=fin
                    if ess<5 and len(s)-t>30:ess+=1;argent-=px;solde=som=mx=0.;fin=False;nr=0;continue
                    break
                solde+=g;som=max(s2,solde)
                if not fin:
                    mx=max(mx,g)
                    if solde>=T and mx<=.4*solde:fin=True;ok+=1;solde=som=0.;att=2;nr=0
            pire=max(pire,*[abs(a-b) for a,b in zip((argent,ess,ok,saut),R[k,:4])]);tot+=1
    print(tot,'années simulées refaites, écart maximal',round(pire,6))
def exporter():
    """dossier exp/ pour direct_vote.js et direct_compte.js : voix, annonces, plus hauts du jour et résultat de chaque vraie année. Séances entières seulement (78 bougies), et sans
    les 9 séances où le cours est déjà au stop une minute après le signal : la simulation annule ce vote, le bot le garde jusqu'à la bougie suivante (effet nul sur 15 ans)"""
    import os,json,net,datetime as dt;os.makedirs('exp',exist_ok=True);nm='fitavec3';p,r=PLAN;d,*_,M=jours(p,nm);i0=len(voted.d)-len(d)
    voted.netpos(nm).astype(np.int8).tofile('exp/net_fitavec3.bin');voted.masque('reel').astype(np.int8).tofile('exp/masque.bin');json.dump([str(x) for x in voted.d],open('exp/jours.json','w'))
    def court(x):
        D=dt.date.fromisoformat(str(x));return (D.month==11 and D.weekday()==4 and 23<=D.day<=29) or (D.weekday()<4 and (D.month,D.day) in ((7,3),(12,24)))
    n=np.isfinite(net.M[i0:,186:264,3]).sum(1);sauf=set('2016-01-20 2018-03-29 2018-12-19 2020-03-18 2022-07-14 2022-09-21 2022-11-10 2026-05-15 2026-10-12'.split());ok=np.array([k==78 and not court(x) and str(x) not in sauf for k,x in zip(n,d)]);Y=np.array([x[:4] for x in d]);out={}
    for y in range(2012,2027):
        q=np.where((Y==str(y))&ok)[0];out[y]=dict(jours=[str(d[i]) for i in q],res=go(p,r,5,nm,q[None,:])[0].tolist())
    json.dump(dict(annees=out,haut={str(c):dict(zip(map(str,d),np.round(M[ID[c]],6).tolist())) for c in (r[1],r[2],r[3])}),open('exp/annees.json','w'));print({y:[round(v) for v in o['res']]+[len(o['jours'])] for y,o in out.items()})
if __name__=='__main__':
    a=sys.argv[1:] or ['bilan'];f=dict(bilan=bilan,stress=stress,duel=duel,annees=annees,verif=verif,exporter=exporter,passe=lambda:passe(a[1],int(a[2]),float(a[3])),grille=lambda:grille(a[1],int(a[2])));f[a[0]]()
