# Le programme MT5 démo (../mt5-demo/blitz_demo.py) rejoué seconde par seconde sur les bougies 1 min HistData, avec un faux MT5 et les états du vrai compte (mt5_etats.js)
#   for i in 0 1 2 3; do python3 mt5_rejeu.py $i 4 & done; wait; python3 mt5_rejeu.py bilan      (environ 3 min)
import sys,json,glob,zipfile,bisect,os,tempfile,collections,statistics as st
H=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,H+'/../mt5-demo');sys.dont_write_bytecode=True
D=json.load(open(H+'/out/mt5_etats.json'));T=[x[0] for x in D['log']];PUB=65  # état publié 65 s après la fin de la bougie : le compte simulé entre à +60 s (LATE=60)
def m1(sym):
    import numpy as np,pandas as pd;t=[];x=[];y0=int(os.environ.get('Y0','2024'))-1
    for f in sorted(glob.glob(f'{H}/../data/research/histdata/{sym}_M1_*.zip')):
        if int(f.rsplit('_',1)[1][:4])<y0:continue
        z=zipfile.ZipFile(f);d=pd.read_csv(z.open([n for n in z.namelist() if n.lower().endswith('.csv')][0]),sep=';',header=None,names=['d','o','h','l','c','v'])
        t.append((pd.to_datetime(d.d,format='%Y%m%d %H%M%S').astype('datetime64[s]').astype('int64')+5*3600).to_numpy());x.append(d[['o','h','l','c']].to_numpy())
    t=np.concatenate(t);u=pd.DatetimeIndex(pd.to_datetime(t,unit='s',utc=True));e=lambda z:(np.array(u.tz_convert(z).tz_localize(None)-u.tz_localize(None))/np.timedelta64(1,'h'))
    t=t-np.where(u.year<2019,e('America/New_York')==-4,e('Europe/Paris')==2).astype(int)*3600;return dict(zip(t.tolist(),np.concatenate(x).tolist()))  # heure d'été : comme bougies-1min.py
def partie(P,N):
    import blitz_demo as B;from faux_mt5 import Monde,FauxMT5
    M={'USTEC':m1('NSXUSD'),'US500':m1('SPXUSD')};der={n:next(iter(m.values()))[0] for n,m in M.items()}
    def cours(n,t):  # dans la minute : ouverture, puis les deux extrêmes, puis clôture
        m=int(t)//60*60;k=M[n].get(m)
        if k:o,h,l,c=k;q=(o,l,h,c) if c>=o else (o,h,l,c);x=(t-m)/20;i=min(2,int(x));der[n]=q[i]+(q[i+1]-q[i])*(x-i)
        return der[n]
    class Rejeu(Monde):
        def publications(s,a,b):
            att=[(t,t+PUB) for t in T if a-900<=t<=b];s.P=sorted({m+20 for m in range(int(a)//60*60-600,int(b),60) if not any(x<=m+20<y for x,y in att)}|{y for _,y in att})
        def lire(s,url,d):
            s.lectures+=1;at=s.P[bisect.bisect_right(s.P,s.vrai)-1];i=bisect.bisect_right(T,at-PUB)-1;a=D['log'][i][1] if i>=0 else {'open':[],'capital':200000}
            return json.loads(json.dumps({'now':int(s.vrai*1000),'at':at*1000,'version':'rejeu','acct':{'id':'blitz',**a},'markets':{m:{'price':cours(n,s.vrai),'feed':'mt5'} for m,n in (('nas100','USTEC'),('spx','US500'))}}))
    jours=collections.OrderedDict()
    for t in T:jours.setdefault(t//86400,t)
    jours=list(jours.values());jours=jours[P*len(jours)//N:(P+1)*len(jours)//N]
    w=Rejeu(jours[0]-400);w.cours,w.publie=cours,False;mt5,dos,log=FauxMT5(w),tempfile.mkdtemp(),[];B.ecrire_json(dos+'/reglages.json',{'compte':555001,'capital':100000.0})
    b=B.Blitz(mt5,dos,lire=w.lire,horloge=w.horloge,mono=w.mono,dormir=w.dormir,dire=log.append)
    for t0 in jours:
        s=B.seance(t0);w.vrai=float(max(s.ouverture,t0-330));w.publications(w.vrai,s.fermeture);b.lu=None
        mt5.compte.balance=mt5.compte.margin_free=100000.0  # solde remis à neuf chaque jour : on compare des trades, pas un défi
        if not b.sym:b.preparer()
        while w.vrai<s.fermeture+60 and (b.etat['positions'] or w.vrai<=s.fin_entrees+130):
            mt5.ecart={'USTEC':cours('USTEC',w.vrai)*.0002,'US500':cours('US500',w.vrai)*.00016}  # mêmes frais que les simulations
            w.dormir(max(1,b.passage()))
        assert not mt5.pos,t0
    assert not [l for l in log if 'ERREUR' in l],log
    json.dump({'trades':b.etat['trades'],'non':[l for l in log if 'NON PRIS' in l],'lectures':w.lectures,'jours':len(jours),'envois':len(mt5.envois)},open(f'{H}/out/mt5_rejeu_{P}.json','w'));print(P,len(jours),'jours',len(b.etat['trades']),'trades')
def bilan():
    P={f"{t['market']}:{t['sid']}:{t['entryT']}":t for t in D['trades']};R=[json.load(open(f)) for f in glob.glob(H+'/out/mt5_rejeu_*.json')];M={t['k']:t for r in R for t in r['trades']};s=lambda k:sum(r[k] for r in R)
    c=[(k,M[k]['pnl']/M[k]['risque'],P[k]['pnl']/P[k]['risk']) for k in M if k in P];a,b=[x[1] for x in c],[x[2] for x in c]
    print(len(P),'trades du bot,',len(M),'pris ;',round(s('lectures')/s('jours')),'lectures par jour de trade,',round(s('envois')/len(M),2),'demandes au courtier par trade')
    print('R par trade : programme %.3f, bot %.3f, écart type %.2f, corrélation %.3f ; retard médian %d s ; risque max %.2f %%'%(st.mean(a),st.mean(b),st.pstdev([x-y for x,y in zip(a,b)]),st.correlation(a,b),st.median(t['retard'] for t in M.values()),max(t['risque'] for t in M.values())/1000))
    for y in sorted({P[k]['exitT']//31556952+1970 for k,_,_ in c}):q=[x for x in c if P[x[0]]['exitT']//31556952+1970==y];print(y,len(q),'trades, R programme %.1f, bot %.1f'%(sum(x[1] for x in q),sum(x[2] for x in q)))
    print('sorties (programme, bot) :',dict(collections.Counter((M[k]['raison'],P[k]['reason']) for k,_,_ in c)));print('\n'.join(l for r in R for l in r['non']))
bilan() if sys.argv[1]=='bilan' else partie(int(sys.argv[1]),int(sys.argv[2]))
