# Compte « LucidDaily 50K vote » dans la Monte Carlo du site : python3 site.py <dossier public/data/mc>   (d'abord petites.py exporter, node site_jours.js, et ../out/pf/ftmo1.json pour les départs)
# Écrit lucidvote.json (test aveugle : 40 parcours animés + statistiques), et ajoute le compte à index.json, years.json et portfolio.json. Jours fériés américains retirés, comme dans le bot.
import sys,json,math,datetime as dt,numpy as np,petites as P,voted
OUT=sys.argv[1];TA,RE=P.PLAN;AE,A0,A1,A2,KP,P1,AC=RE;D,T,DL,PX,_=P.TA[TA];LK=D+100.;K=5;STOP=15000.;CAP=50000;ID=P.ID
X=json.load(open('exp/site.json'));fer=set(X['feries']);allj=np.where(voted.d>='2011-08-15')[0]
G={}  # par jeu de stratégies : positions voulues par bougie, et résultats par jour sans les fériés
for nm in P.AV+P.OP:
    d,*R=P.jours(TA,nm);m=np.array([str(x) not in fer for x in d]);P.J[(TA,nm,.006,'reel',0.)]=(d[m],*[r[:,m] for r in R])
    A=voted.netpos(nm)/voted.KN[nm];A[voted.masque('reel')]=0.;G[nm]=(A[allj][m],d[m],[r[:,m] for r in R])
QX,QH,QL=[v[allj][m] for v in (voted.PX,voted.HI,voted.LO)];U=voted.U;DATES=[dt.date.fromisoformat(str(x)) for x in G['avec3'][1]]
CAL=[(dt.date.fromisoformat(x)-dt.date.fromisoformat(X['seances'][0])).days for x in X['seances']]  # séance n → jour de l'année simulée (2027)

def trades(nm,j,c,cap,sol=None):
    """trades d'une journée : [heure, sens, MNQ au plus, gain], frais compris ; sol : le compte est perdu dès que le gain du jour touche ce niveau"""
    net=G[nm][0][j];eq=deb=0.;pos=n=0;o=[];lim=min(1500.*c,cap);h=lambda b:((b*5-360)%1440+1)/1440
    def ferme(b):
        nonlocal deb,n
        o.append([h(b),1 if pos>0 else -1,n,eq-deb]);deb=eq;n=0
    for b in range(1,276):
        p=QX[j,b]
        if not math.isfinite(p):continue
        x=net[b]*c;t=int(math.floor(abs(x)+.5))*(1 if x>0 else -1)
        if t!=pos:
            if pos and t*pos<=0:eq-=abs(pos)*.003*U;ferme(b);eq-=abs(t)*.003*U
            else:eq-=abs(t-pos)*.003*U
            pos=t
        if not pos:continue
        n=max(n,abs(pos));bas=eq+pos*((QL if pos>0 else QH)[j,b]/p-1)*100*U
        if sol is not None and bas<=sol:eq=sol;ferme(b+1);return o
        if bas<=-DL:eq=-DL-abs(pos)*.006*U;ferme(b+1);return o
        eq+=pos*(QX[j,b+1]/p-1)*100*U
        if eq>=lim:eq-=abs(pos)*.003*U;ferme(b+1);return o
    if pos:eq-=abs(pos)*.003*U;ferme(276)
    return o

def parcours(nm,seq,cal,K=K,log=False):
    """un an simulé (mêmes règles que petites.moteur), avec les étapes ; log : chaque trade aussi"""
    WE,FE,_,W,F,M=G[nm][2];H=len(seq);ph=0;b=pk=best=0.;net=-PX;hold=0;ne=1;pay=0;tot=0.;ev=[['B',0,PX]];r=dict(ok1=0,pas=None,fin=0,saut=0,nr=0,fp=0,del_=[]);t0=0
    for t in range(H):
        if hold:hold-=1;continue
        j=seq[t];c0=cal[t]
        if ph==1 and t0<0:t0=t;ev.append(['S',c0])
        if ph==1:
            kp=0. if H-t<=21 else KP*D;w=b-LK-kp if b>=LK+kp+500 else P1 if (P1>0 and pay==0 and b>=LK+P1) else 0.
            if w>0:
                b-=w;mine=.9*w;tot+=w;fini=tot>=STOP;mine-=.9*(tot-STOP) if fini else 0.;net+=mine;r['nr']+=1
                if not pay:r['fp']+=1;r['del_'].append(cal[t]-cal[t0])
                pay+=1;ev.append(['W',c0+.39,round(w),round(mine)])
                if fini:ev.append(['Z',c0+.39]);break
        fl=min(pk-D,100.);z=b-fl;vr=pk>=LK and z>=D-1;a=(AC if b>=T else AE) if ph==0 else (A2 if z>=2*D-1 else A1) if vr else A0;i=ID[a]
        g,lo=(F[i,j],W[i,j]) if ph else (FE[i,j],WE[i,j]);p2=max(pk,b+M[i,j]) if ph else pk;f2=min(p2-D,100.);mort=b+lo<=f2 or b+g<=f2;cap=1e9 if ph else .38*T
        if log:
            q=trades(nm,j,a,cap,f2-b if mort else None);s=b
            if not mort:assert abs(sum(x[3] for x in q)-g)<1e-6,(nm,j,a,sum(x[3] for x in q),g)
            elif abs(b+sum(x[3] for x in q)-f2)>1e-6:q[-1][3]+=f2-b-sum(x[3] for x in q)  # perdu à la clôture : ramené au plancher
            for x in q:s+=x[3];ev.append(['T',round(c0+x[0],3),0,min(x[2],12)-1,x[1],round(x[3]),round(CAP+s),'f' if ph else 'e'])
        fc=c0+.665
        if mort:
            r['saut']+=ph;ev.append(['L' if ph else 'F',fc,'maxloss'])
            if ne<K and H-t>30:ph=0;b=pk=best=0.;ne+=1;net-=PX;pay=0;ev.append(['B',round(fc+.01,3),PX]);continue
            break
        b+=g;pk=max(p2,b)
        if ph==0:
            best=max(best,g)
            if b>=T and best<=.4*b:
                ph=1;r['fin']+=1;r['ok1']|=ne==1;r['pas']=fc if r['pas'] is None else r['pas'];b=pk=0.;hold=2;pay=0;t0=-1;ev.append(['P',fc,'target'])
    else:
        if ph==0:ev.append(['X',cal[H-1]+.7])
    return dict(r,net=net,ne=ne,ev=ev)

vrai=lambda s:[(DATES[j]-DATES[s[0]]).days for j in s]
q=lambda l,p:sorted(l)[int((len(l)-1)*p)];moy=lambda l:sum(l)/len(l)
# 1. Un an, test aveugle : 2 jeux de stratégies × (journées mélangées, vraies périodes dans l'ordre), 800 parcours chacun, pris à intervalles réguliers du pire au meilleur
#    (mêmes chiffres que le calcul complet de petites.py bilan)
L=[]
for nm in P.AV:
    for quoi in ('mel','reel'):
        S=P.suites(TA,nm,quoi);R=P.go(TA,RE,K,nm,S);k=np.argsort(R[:,0],kind='stable')[((np.arange(800)+.5)*len(S)/800).astype(int)];S=S[k];R=R[k]
        for s,r in zip(S,R):
            x=parcours(nm,s,CAL if quoi=='mel' else vrai(s));assert abs(x['net']-r[0])<1e-6 and x['ne']==r[1] and x['fin']==r[2] and x['nr']==r[4],(x['net'],r)
            L.append(dict(x,nm=nm,s=s,quoi=quoi))
nets=[round(x['net']) for x in L];fin=sum(x['fin'] for x in L);n=len(L);jr=[x['pas'] for x in L if x['pas'] is not None];de=[v for x in L for v in x['del_']]
st=dict(paths=n,med=q(nets,.5),p10=q(nets,.1),p90=q(nets,.9),pos=round(100*moy([v>0 for v in nets])),firstPass=round(100*moy([x['ok1'] for x in L])),passDays=round(q(jr,.5)),payP=round(100*sum(x['fp'] for x in L)/fin),payDays=round(q(de,.5)),
    actN=round(fin/n,2),actCost=0,nPay=round(moy([x['nr'] for x in L]),1),lostF=round(moy([x['saut'] for x in L]),1),bought=round(moy([x['ne'] for x in L]),1),fundP=round(100*moy([x['fin']>0 for x in L])),moy=round(moy(nets)))
tri=sorted(range(n),key=lambda i:nets[i]);ch=[tri[int((k+.5)*n/40)] for k in range(40)];g=np.random.default_rng(4);g.shuffle(ch);paths=[]
for i in ch:
    x=L[i];y=parcours(x['nm'],x['s'],CAL if x['quoi']=='mel' else vrai(x['s']),log=True);assert abs(y['net']-x['net'])<1e-6;ev=[[e[0],round(min(e[1],365),3),*e[2:]] for e in y['ev']];paths.append(dict(net=round(y['net']),**({'from':str(DATES[x['s'][0]])} if x['quoi']=='reel' else {}),ev=ev))
gen=dt.date.today().isoformat();lab='LucidDaily 50K vote';firm='Lucid Trading'
doc=dict(id='lucidvote',label=lab,firm=firm,price=int(PX),cap=CAP,split=.9,days=365,maxLoss=int(D),target=int(T),maxEv=K,note='noteVote',gen=gen,stats=st,nets=sorted(nets),M=['nas100'],S=[f'nas100:vote {k} MNQ' for k in range(1,13)],act=0,paths=paths)
json.dump(doc,open(f'{OUT}/lucidvote.json','w'),ensure_ascii=False,separators=(',',':'));print(st,'parcours affichés :',[p['net'] for p in paths])
# 2. Année par année : 1 200 années de 252 séances tirées dans une seule année passée ; aveugle à partir de 2016, réglages choisis sur les mêmes années avant (marqués « fit »)
ans={}
for y in range(2012,2027):
    v=np.concatenate([P.go(TA,RE,K,nm,P.annees_seules(G[nm][1],[str(y)],252,600))[:,0] for nm in (P.AV if y>=2016 else P.OP)]);ans[y]=dict(med=round(q(v,.5)),p10=round(q(v,.1)),p90=round(q(v,.9)),pos=round(100*(v>0).mean()))
# vraies années rejouées dans l'ordre par le code du bot (node direct_compte.js reel), départ le 1er janvier, réglages 2027
REEL=dict(zip(range(2012,2027),(25,-425,5059,-340,-425,10965,6689,-340,2978,13188,13330,-170,4453,-340,365)));Y=json.load(open(f'{OUT}/years.json'));Y['accounts']['lucidvote']=dict(blind=True,draws=1200,years=ans,fit=[y for y in ans if y<2016],txt='Vote',reel=REEL)
json.dump(Y,open(f'{OUT}/years.json','w'),ensure_ascii=False,separators=(',',':'));print({y:(o['med'],o['pos']) for y,o in ans.items()})
# 3. Plusieurs comptes : mêmes départs 2016–2024 et mêmes tirages de journées que les autres comptes (jeu aveugle principal)
nm='avec3';dj=np.array([str(x) for x in G[nm][1]]);H=X['H'];vide=len(dj);P.J[(TA,nm,.006,'reel',0.)]=(G[nm][1],*[np.pad(r,((0,0),(0,1))) for r in G[nm][2]])
dep=json.load(open('../out/pf/ftmo1.json'))['from'];S1=np.array([np.arange(i,i+252) for i in np.searchsorted(dj,dep)]);O=P.go(TA,RE,K,nm,S1)
ix={x:i for i,x in enumerate(dj)};m=np.array([ix.get(x,vide) for x in X['dates']]);t=m[np.fromfile('exp/tirages.bin',np.int32)].reshape(2,1000,H);N0,N2=[P.go(TA,RE,K,nm,s) for s in t];print('jours sans séance dans les tirages :',[x for x in X['dates'] if x not in ix])
net=lambda r:[round(v) for v in r[:,0]];F=json.load(open(f'{OUT}/portfolio.json'));assert len(O)==F['oldN'] and len(N0)==F['paths'];av=lambda r,k:round(float(r[:,k].mean()),2)
a=dict(id='lucidvote',label=lab,firm=firm,price=int(PX),b0=av(N0,1),b2=av(N2,1),n0=net(N0),n2=net(N2),p0=net(N0),c0=av(N0,2),p2=net(N2),c2=av(N2,2),act=0,n1=net(O),b1=av(O,1),c1=av(O,2));F['accounts']=[z for z in F['accounts'] if z['id']!='lucidvote']+[a];F['gen']=gen
json.dump(F,open(f'{OUT}/portfolio.json','w'),ensure_ascii=False,separators=(',',':'))
for k,r in (('2016–2024',O),('toutes les données',N0),('2e moitié',N2)):print(k,'médiane',round(np.median(r[:,0])),'moyenne',round(r[:,0].mean()),'dans le vert',round(100*(r[:,0]>0).mean()),'évals',av(r,1))
I=json.load(open(f'{OUT}/index.json'));I['accounts']=sorted([z for z in I['accounts'] if z['id']!='lucidvote']+[dict(id='lucidvote',label=lab,firm=firm,price=int(PX),med=st['med'],blind=1)],key=lambda z:-z['med']);I['gen']=gen
for z in I['accounts']:
    if z['id']=='blitz':z['blind']=1
json.dump(I,open(f'{OUT}/index.json','w'),ensure_ascii=False,separators=(',',':'))
