# Or, pétrole, argent, S&P : choix aveugle des variantes (passé seulement) par famille, Sharpe hors échantillon année par année, corrélation avec le Nasdaq
import json,numpy as np,sys
def load(m):
    J=json.load(open(f'../out/wf_{m}.json'));N=np.array(J['names']);A=np.fromfile(f'../out/wf_{m}.f32',dtype='f4').reshape(len(N),-1);D=np.array(J['dates']);k=D>='2011-08-15';A=A[:,k];D=D[k]
    F=np.array(['orb' if n.startswith('orb') else n.split(' ')[0] for n in N]);sc=np.array([(int(x[-1]) if ' sc' in x else -9) for x in N]);return N,A,D,F,sc
t=lambda a:a.mean(1)/(a.std(1)+1e-9)*a.shape[1]**.5;ys=[str(y) for y in range(2016,2027)];S=lambda v:v.mean()/(v.std()+1e-9)*252**.5
def oos(m,fams,scs,K,elan=None):
    N,A,D,F,sc=DAT[m];Y=np.array([x[:4] for x in D]);o=np.zeros(len(D))
    for y in ys:
        tr=Y<y;te=Y==y
        for f in fams:
            g=np.where((F==f)&np.isin(sc,scs))[0]
            if not len(g):continue
            q=np.argsort(-t(A[g][:,tr]))[:K];o[te]+=A[g[q]][:,te].mean(0)
    return D,o,Y
DAT={m:load(m) for m in sys.argv[1].split(',')}
FA=('noise','orb','vb','elan','gap','ctx');base=None
if 'nas100' in DAT:Dn,on,_=oos('nas100',('noise','orb','vb','elan'),(-9,0,1,2),3);base=dict(zip(Dn,on))
for m in DAT:
    N,A,D,F,sc=DAT[m];o=[]
    for f in FA+('elan contre',):
        if f=='elan contre':continue
        D,v,Y=oos(m,(f,),(-9,),3);k=Y>='2016';o.append(f"{f} {S(v[k]):+.2f}")
    print(m,'par famille (sans note, 3 variantes) :',' '.join(o))
    for lab,scs in (('sans note',(-9,)),('avec note',(-9,0,1,2))):
        D,v,Y=oos(m,('noise','orb','vb','elan'),scs,3);k=Y>='2016';c=''
        if base and m!='nas100':b=np.array([base.get(x,0.) for x in D]);c=f" corrélation Nasdaq {np.corrcoef(b[k],v[k])[0,1]:+.2f}, ajout au Nasdaq à risque égal : {S((b/b[k].std()+v/v[k].std())[k]):.2f} (Nasdaq seul {S(b[k]):.2f}), à 1/3 : {S((b/b[k].std()+.33*v/v[k].std())[k]):.2f}"
        print(f"   {lab} 4 familles : S {S(v[k]):+.2f} | "+' '.join(f"{S(v[Y==y]):+.1f}" for y in ys)+c)
