# Tous les tableaux de docs/lucid-2027-2026-12-30.txt : python3 rapport.py
from lucid2027 import *
p='150K';r=REGLE;D,T,px,DL=TA[p]
def m8(fn):
    o=np.array([[fn(nm,w) for w in (False,True)] for nm in L]);return o[:2].reshape(4,-1).mean(0),o[2:].reshape(4,-1).mean(0),o
def ligne(nm,w,K=1):
    a=st(run(p,nm,r,win=w,fin=21,K=K));z=st(run(p,nm,r,H=504,win=w,K=K));c=run(p,nm,r,debut=1,win=w);t=c[:,6]
    return [a['ok'],a['rate'],a['ret'],a['moy'],a['q90'],z['ok'],z['rate'],z['mois'],z['ret'],z['moy'],z['saute'],100*c[:,4].mean(),100*(c[:,5]>0).mean(),c[:,0].mean(),np.median(c[:,0]),np.median(t[t>0])/21]
H1="éval réussie | ratée | retrait | gain moyen | 1 sur 10 fait plus de || 24 mois : réussie | ratée | mois pour réussir | retrait | gain moyen | financés sautés || financé 12 mois : sauté | retrait | gain moyen | médian | 1er retrait (mois)"
f=lambda v:' '.join(f"{x:7.1f}" if i in(7,15) else f"{x:7.0f}" for i,x in enumerate(v))
if __name__=='__main__':
    print('1. Résultats (fin 2027 = 12 mois)\n   ',H1)
    A,B,o=m8(ligne)
    for i,nm in enumerate(L):
        for w in (0,1):print(f"   {L[nm]:18} {'ordre réel' if w else 'mélangé   '} {f(o[i,w])}")
    print(f"   {'MOYENNE TEST AVEUGLE':29} {f(A)}\n   {'MOYENNE OPTIMISTE':29} {f(B)}")
    A,B,o=m8(lambda nm,w:[100*run(p,nm,r,K=2,win=w)[:,1].mean(),100*(q:=run(p,nm,r,K=2,H=504,win=w))[:,1].mean(),q[:,3].mean(),q[:,0].mean()]);print(f"\n2. Avec une 2e éval permise si la 1re rate : 12 mois {A[0]:.0f} % / {B[0]:.0f} %, 24 mois {A[1]:.0f} % / {B[1]:.0f} % ; {A[2]:.2f} / {B[2]:.2f} évals achetées en moyenne ; gain moyen 24 mois {A[3]:.0f} / {B[3]:.0f} $ (aveugle / optimiste)")
    print('\n3. Solidité (moyenne aveugle / optimiste) : réussie 12 mois, 24 mois, gain 2027, gain 24 mois, financés sautés en 24 mois')
    for lab,kw in (('normal',{}),('gains −30 %',dict(edge=.3)),('gains −50 %',dict(edge=.5)),('frais ×2',dict(cost=.012)),('pause annonces tous les jours',dict(news='max'))):
        A,B,_=m8(lambda nm,w:[100*(a:=run(p,nm,r,win=w,fin=21,n=2000,**kw))[:,1].mean(),100*(z:=run(p,nm,r,H=504,win=w,n=2000,**kw))[:,1].mean(),a[:,0].mean(),z[:,0].mean(),100*z[:,4].sum()/z[:,1].sum()]);print(f"   {lab:30} {A[0]:.0f}/{B[0]:.0f} %  {A[1]:.0f}/{B[1]:.0f} %  {A[2]:+.0f}/{B[2]:+.0f} $  {A[3]:+.0f}/{B[3]:+.0f} $  {A[4]:.0f}/{B[4]:.0f} %")
    print('\n4. Si 2027 ressemble à… (journées de cette année, mélangées) : éval réussie en 12 mois / gain moyen dans l\'année / gain d\'un compte déjà financé')
    for y in range(2012,2027):
        o=[]
        for nm in L:
            if y<2016 and nm in('avec3','sans3'):o.append(f"{'—':>22}");continue
            a=run(p,nm,r,ys=[str(y)],n=2000,fin=21);c=run(p,nm,r,ys=[str(y)],n=2000,debut=1);o.append(f"{100*a[:,1].mean():3.0f} % {a[:,0].mean():+7.0f} {c[:,0].mean():+8.0f}")
        print(f"   {y} | "+' | '.join(o))
    print('          (colonnes : '+', '.join(L.values())+')')
    print('\n5. Un compte acheté le 1er janvier, vraies journées dans l\'ordre')
    for nm in L:
        d,W,F=voted.data2(nm,1500.,0.,DL,'reel');_,WE,FE=voted.data2(nm,1500.,.38*T,DL,'reel');Y=np.array([x[:4] for x in d]);ii=lambda q:np.array([ID[c] for c in q]);o=[];n12=n24=c24=v12=v24=0
        for y in range(2012 if nm in('fitavec3','znq') else 2016,2027):
            i0=np.where(Y==str(y))[0][0];n1=(Y==str(y)).sum();a,b=[sim(np.arange(i0,i0+H)[None,:],WE,FE,W,F,D,T,px,ii(r[0]),r[1],ii(r[2]),r[3],ID[r[4]],r[5]*D,r[6],1,0,0,.4)[0] for H in (n1,min(504,len(d)-i0))]
            n12+=a[1];v12+=a[5]>0;c24+=y<2026;n24+=b[1]*(y<2026);v24+=(b[5]>0)*(y<2026);e=lambda x:'réussie'+(' puis sautée' if x[4] else '') if x[1] else 'ratée' if x[9] else 'en cours';o.append(f"{y} {e(a)}"+(f" en {a[2]/21:.1f} m" if a[1] else '')+f", reçu {a[0]+px:.0f} $"+(f" → 24 mois {e(b)}, reçu {b[0]+px:.0f} $" if y<2026 else ''))
        print(f"   {L[nm]} : dans l'année {n12:.0f} réussies sur {len(o)}, {v12} avec retrait ; en 24 mois {n24:.0f} réussies sur {c24}, {v24} avec retrait");print('\n'.join('      '+x for x in o))
