# Compte « Vote FTMO 200K » dans la Monte Carlo du site : python3 site.py <dossier public/data/mc> [chiffres]   (d'abord dans ../lucid : petites.py exporter, node site_jours.js ; et ../out/pf/ftmo1.json pour les départs)
# Écrit ftmovote.json (test aveugle : 40 parcours animés + statistiques), et ajoute le compte à index.json, years.json et portfolio.json. « chiffres » : affiche seulement, n'écrit rien.
# Comme le bot : jours fériés américains retirés, stop aussi regardé pendant la minute entre la bougie et l'ordre (HI2, LO2). D'où des chiffres un peu différents de l'étude.
import sys,os,json,math,datetime as dt;OUT=os.path.abspath(sys.argv[1]);SEC=len(sys.argv)>2
from fv import *
from exporter import HI2,LO2
import petites as Q
CE,CF,DLL,COST,PRIX,PART,LEV,FIN=10.,8.,.03,.02,1147.,.8,12.,30;D=.1*CAP;DJ=.05*CAP;AV=('avec3','sans3');OP=('fitavec3','znq');ID='ftmovote';LAB='FTMO Vote 200K'
X=json.load(open('exp/site.json'));fer=set(X['feries']);m=np.array([str(x) not in fer for x in d]);dj=np.array([str(x) for x in d[m]]);vide=len(dj)  # vide : séance sans cours, aucun ordre
pad=lambda v,x:np.concatenate([v[m],np.full((1,v.shape[1]),x)]);PX,HI,LO=[pad(v,np.nan) for v in (PX,HI2,LO2)];PA={nm:pad(P[nm][1],0.) for nm in P};DATES=[dt.date.fromisoformat(x) for x in dj]
CAL=[(dt.date.fromisoformat(x)-dt.date.fromisoformat(X['seances'][0])).days for x in X['seances']]  # séance n → jour de l'année simulée (2027)
def vite(nm,s,hasard=False,cost=COST):
    sg=np.where(np.random.default_rng(5).random(s.shape)<.5,-1.,1.) if hasard else np.ones(s.shape);return ftmo(s,sg,PA[nm],PX,HI,LO,U,cost,CAP,CE,CF,DLL,PRIX,PART,10,.005,FIN,LEV,0.)
@nb.njit(cache=True)
def jour(A,PX,HI,LO,U,c,b,tgt):
    """une séance : gain, compte perdu, au moins un ordre (mêmes règles que fv.ftmo)"""
    eq=0.;pos=0.;tr=False;lim=LEV*CAP/(U*100.)
    for k in range(186,265):
        p0=PX[k]
        if not np.isfinite(p0):continue
        x=min(lim,max(-lim,c*A[k]))
        if x!=pos:eq-=abs(x-pos)*COST/2*U;pos=x
        if pos==0.:continue
        tr=True;ad=LO[k] if pos>0 else HI[k];fa=HI[k] if pos>0 else LO[k];fl=max(-DLL*CAP,-D-b,-DJ)
        if eq+pos*(ad/p0-1)*100*U<=fl:eq=fl-abs(pos)*COST*U;return eq,(b+eq<=-D or eq<=-DJ),tr
        if b+eq+pos*(fa/p0-1)*100*U>=tgt+abs(pos)*COST/2*U:return tgt-b,False,tr
        eq+=pos*(PX[k+1]/p0-1)*100*U
    return eq-abs(pos)*COST/2*U,False,tr
def trades(nm,j,c,b,tgt):
    """la même séance, trade par trade : [heure, sens, taille au plus (K$ de Nasdaq), gain], frais compris"""
    A=PA[nm][j];eq=deb=pos=n=0.;o=[];lim=LEV*CAP/(U*100);h=lambda k:((k*5-360)%1440+1)/1440
    def ferme(k):
        nonlocal deb,n
        o.append([h(k),1 if pos>0 else -1,round(n*U/10),eq-deb]);deb=eq;n=0.
    for k in range(186,265):
        p=PX[j,k]
        if not math.isfinite(p):continue
        x=min(lim,max(-lim,c*A[k]))
        if x!=pos:
            if pos and x*pos<=0:eq-=abs(pos)*COST/2*U;ferme(k);eq-=abs(x)*COST/2*U
            else:eq-=abs(x-pos)*COST/2*U
            pos=x
        if not pos:continue
        n=max(n,abs(pos));ad,fa=(LO[j,k],HI[j,k]) if pos>0 else (HI[j,k],LO[j,k]);fl=max(-DLL*CAP,-D-b,-DJ)
        if eq+pos*(ad/p-1)*100*U<=fl:eq=fl-abs(pos)*COST*U;ferme(k+1);return o
        if b+eq+pos*(fa/p-1)*100*U>=tgt+abs(pos)*COST/2*U:eq=tgt-b;ferme(k+1);return o
        eq+=pos*(PX[j,k+1]/p-1)*100*U
    if pos:eq-=abs(pos)*COST/2*U;ferme(265)
    return o
TAILLES=[]
def parcours(nm,seq,cal,log=False):
    """un an simulé, avec les étapes ; log : chaque trade aussi"""
    A=PA[nm];H=len(seq);ph=1;b=0.;net=-PRIX;ne=1;days=hold=cy=pay=0;t0=None;ev=[['B',0,PRIX]];r=dict(ok1=0,pas=None,fin=0,saut=0,nr=0,fp=0,del_=[])
    def reussi(fc):
        nonlocal ph,b,days,hold,cy,pay,t0
        ev.append(['Q',fc] if ph==1 else ['P',fc,'target']);ph+=1;b=0.;days=0;hold=2;cy=0
        if ph==3:r['fin']+=1;r['ok1']|=ne==1;r['pas']=fc if r['pas'] is None else r['pas'];pay=0;t0=None
    for t in range(H):
        if hold:hold-=1;continue
        j=seq[t];c0=cal[t];fc=c0+.665;tgt=.1*CAP if ph==1 else .05*CAP if ph==2 else 1e18
        if ph==3 and t0 is None:t0=c0;ev.append(['S',c0])
        if ph<3 and b>=tgt:  # objectif atteint : il ne manque que des jours de trading
            days+=1
            if days>=4:reussi(fc)
            continue
        c=CE if ph<3 else CF;eq,mort,tr=jour(A[j],PX[j],HI[j],LO[j],U,c,b,tgt)
        if log:
            q=trades(nm,j,c,b,tgt);assert abs(sum(x[3] for x in q)-eq)<1e-6,(nm,j,eq,q);s=b
            for x in q:
                s+=x[3]
                if x[2] not in TAILLES:TAILLES.append(x[2])
                ev.append(['T',round(c0+x[0],3),0,TAILLES.index(x[2]),x[1],round(x[3]),round(CAP+s),'e' if ph<3 else 'f'])
        b+=eq;days+=tr
        if mort or b<=-D:
            r['saut']+=ph==3;ev.append(['L' if ph==3 else 'F',fc,'maxloss'])
            if H-t>FIN:ph=1;b=0.;days=cy=0;ne+=1;net-=PRIX;hold=1;ev.append(['B',round(fc+.01,3),PRIX]);continue
            break
        if ph<3 and b>=tgt-1e-6 and days>=4:reussi(fc);continue
        if ph==3:
            cy+=1
            if (cy>=10 or t==H-1) and b>=.005*CAP:
                mine=PART*b+(0. if pay else PRIX);net+=mine;r['nr']+=1;ev.append(['W',c0+.7,round(b),round(mine)])
                if not pay:r['fp']+=1;r['del_'].append(c0-t0)
                pay+=1;b=0.;cy=0;hold=2
    else:
        if ph<3:ev.append(['X',cal[H-1]+.7])
    return dict(r,net=net,ne=ne,ev=ev)
vrai=lambda s:[(DATES[j]-DATES[s[0]]).days for j in s];q=lambda l,p:sorted(l)[int((len(l)-1)*p)];moy=lambda l:sum(l)/len(l)
SU={'mel':seq_shuf(dj,YS,252,2200,11),'reel':seq_win(dj,252)}
if SEC:  # chiffres pour les textes : aveugle, réglages 2027, sens tiré au sort
    v=lambda R:f"moyenne {np.mean([r[:,0].mean() for r in R]):+.0f} médiane {np.mean([np.median(r[:,0]) for r in R]):+.0f} 10 % pires {np.mean([np.percentile(r[:,0],10) for r in R]):+.0f} vert {np.mean([100*(r[:,0]>0).mean() for r in R]):.0f} % évals {np.mean([r[:,1].mean() for r in R]):.1f} financé {np.mean([100*(r[:,2]>0).mean() for r in R]):.0f} % pire {min(r[:,0].min() for r in R):.0f} 1re réussie {np.mean([100*(r[:,7]==1).sum()/(r[:,7]>=0).sum() for r in R]):.0f} % (terminées)"
    for lab,nn in (('aveugle',AV),('réglages 2027',OP)):
        for h in (False,True):print(f'{lab:14}','sens au hasard' if h else 'vrai sens     ',v([vite(nm,s,h) for nm in nn for s in SU.values()]))
# 1. Un an, test aveugle : 2 jeux de stratégies × (journées mélangées, vraies périodes dans l'ordre), 800 parcours chacun, pris à intervalles réguliers du pire au meilleur
L=[]
for nm in AV:
    for quoi,S in SU.items():
        R=vite(nm,S);k=np.argsort(R[:,0],kind='stable')[((np.arange(800)+.5)*len(S)/800).astype(int)]
        for s,r in zip(S[k],R[k]):
            x=parcours(nm,s,CAL if quoi=='mel' else vrai(s));assert abs(x['net']-r[0])<1e-6 and (x['ne'],x['fin'],x['saut'],x['nr'])==tuple(r[1:5]),(x['net'],r);L.append(dict(x,nm=nm,s=s,quoi=quoi))
nets=[round(x['net']) for x in L];fin=sum(x['fin'] for x in L);n=len(L);jr=[x['pas'] for x in L if x['pas'] is not None];de=[v for x in L for v in x['del_']]
st=dict(paths=n,med=q(nets,.5),p10=q(nets,.1),p90=q(nets,.9),pos=round(100*moy([v>0 for v in nets])),firstPass=round(100*moy([x['ok1'] for x in L])),passDays=round(q(jr,.5)),payP=round(100*sum(x['fp'] for x in L)/fin),payDays=round(q(de,.5)),
    actN=round(fin/n,2),actCost=0,nPay=round(moy([x['nr'] for x in L]),1),lostF=round(moy([x['saut'] for x in L]),1),bought=round(moy([x['ne'] for x in L]),1),fundP=round(100*moy([x['fin']>0 for x in L])),moy=round(moy(nets)))
tri=sorted(range(n),key=lambda i:nets[i]);ch=[tri[int((k+.5)*n/40)] for k in range(40)];g=np.random.default_rng(4);g.shuffle(ch);paths=[]
for i in ch:
    x=L[i];y=parcours(x['nm'],x['s'],CAL if x['quoi']=='mel' else vrai(x['s']),log=True);assert abs(y['net']-x['net'])<1e-6;ev=[[e[0],round(min(e[1],365),3),*e[2:]] for e in y['ev']];paths.append(dict(net=round(y['net']),**({'from':str(DATES[x['s'][0]])} if x['quoi']=='reel' else {}),ev=ev))
print(st,'pire',min(nets),'| parcours affichés :',[p['net'] for p in paths],'| tailles',TAILLES);gen=dt.date.today().isoformat()
# 2. Année par année : 1 200 années de 252 séances tirées dans une seule année passée ; aveugle à partir de 2016, réglages choisis sur les mêmes années avant (marqués « fit »)
ans={}
for y in range(2012,2027):
    v=np.concatenate([vite(nm,Q.annees_seules(dj,[str(y)],252,600))[:,0] for nm in (AV if y>=2016 else OP)]);ans[y]=dict(med=round(q(v,.5)),p10=round(q(v,.1)),p90=round(q(v,.9)),pos=round(100*(v>0).mean()))
print({y:(o['med'],o['pos']) for y,o in ans.items()})
# vraies années rejouées dans l'ordre par le code du bot (node direct.js reel), départ le 1er janvier, réglages 2027
REEL=dict(zip(range(2012,2027),(38986,-5735,28255,4105,20397,52670,43431,8927,62436,59666,71373,23869,42247,25832,52038)))
# 3. Plusieurs comptes : mêmes départs 2016–2024 et mêmes tirages de journées que les autres comptes (jeu aveugle principal) ; et avec Blitz, jour pour jour (2 comptes 200K, le maximum chez FTMO)
H=X['H'];dep=json.load(open('../out/pf/ftmo1.json'))['from'];O=vite('avec3',np.array([np.arange(i,i+252) for i in np.searchsorted(dj,dep)]));ix={x:i for i,x in enumerate(dj)};t=np.array([ix.get(x,vide) for x in X['dates']])[np.fromfile('exp/tirages.bin',np.int32)].reshape(2,1000,H)
N0,N2=[vite('avec3',s) for s in t];F=json.load(open(f'{OUT}/portfolio.json'));assert len(O)==F['oldN'] and len(N0)==F['paths'];net=lambda r:[round(v) for v in r[:,0]];av=lambda r,k:round(float(r[:,k].mean()),2)
a=dict(id=ID,label=LAB,firm='FTMO',price=int(PRIX),b0=av(N0,1),b2=av(N2,1),n0=net(N0),n2=net(N2),p0=net(N0),c0=av(N0,2),p2=net(N2),c2=av(N2,2),act=0,n1=net(O),b1=av(O,1),c1=av(O,2));B=[z for z in F['accounts'] if z['id']=='blitz'][0]
e={k:([x+y for x,y in zip(a[k],B[k])] if isinstance(a[k],list) else round(a[k]+B[k],2)) for k in ('b0','b2','n0','n2','p0','c0','p2','c2','n1','b1','c1')};e=dict(id='blitzvote',label='FTMO Blitz + Vote (2 × 200K)',firm='FTMO',price=int(PRIX),act=0,k=2,**e)
for lab,z in (('vote',a),('Blitz',B),('les deux',e)):print(lab,' | '.join(f"{k} médiane {np.median(z[k]):.0f} moyenne {np.mean(z[k]):.0f} vert {100*np.mean(np.array(z[k])>0):.0f} % 10 % pires {np.percentile(z[k],10):.0f}" for k in ('n1','n0','n2')),'évals',z['b1'],z['b0'])
if SEC:sys.exit()
ec=lambda nom,o:json.dump(o,open(f'{OUT}/{nom}.json','w'),ensure_ascii=False,separators=(',',':'));dec=lambda nom:json.load(open(f'{OUT}/{nom}.json'))
ec(ID,dict(id=ID,label=LAB,firm='FTMO',price=int(PRIX),cap=int(CAP),split=PART,days=365,maxLoss=int(D),target=20000,target2=10000,steps=2,note='noteVoteF',gen=gen,stats=st,nets=sorted(nets),M=['nas100'],S=[f'nas100:vote {k} K$' for k in TAILLES],act=0,paths=paths))
Y=dec('years');Y['accounts'][ID]=dict(blind=True,draws=1200,years=ans,fit=[y for y in ans if y<2016],txt='VoteF',reel=REEL);ec('years',Y)
F['accounts']=[z for z in F['accounts'] if z['id'] not in (ID,'blitzvote')]+[a,e];F['gen']=gen;ec('portfolio',F)
I=dec('index');I['accounts']=sorted([z for z in I['accounts'] if z['id']!=ID]+[dict(id=ID,label=LAB,firm='FTMO',price=int(PRIX),med=st['med'],blind=1)],key=lambda z:-z['med']);I['gen']=gen;ec('index',I)
