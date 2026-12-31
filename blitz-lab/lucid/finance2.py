from final2 import *;import itertools,time
t0=time.time();p='150K';ev=((.5,1.,1.,1.5),.35);res=[]
for a,b,c,v,x,h2,kp in itertools.product((.35,.5),(.75,1.,1.5),(1.,1.5,2.,3.),(1.,1.5,2.,3.,4.),(.4,.6),(1.5,2.,3.,4.,6.),(0,.25,.5,1.)):
    if h2<v or c<b:continue
    r=(*ev,(a,b,c,v),x,h2,kp);m=[];s=[];q=[];z=[]
    for nm in('avec3','sans3'):
        for w in(False,True):
            R=run(p,nm,r,n=900,win=w,fin=21);m.append(R[:,0].mean());s.append(100*R[:,4].sum()/R[:,1].sum());q.append(100*(R[:,5]>0).mean())
        R=run(p,nm,r,n=900,debut=1);z.append((R[:,0].mean(),100*R[:,4].mean(),100*(R[:,5]>0).mean()))
    z=np.array(z);res.append((np.mean(m),z[:,1].mean(),z[:,0].mean(),np.mean(q),np.mean(s),z[:,2].mean(),(a,b,c,v),x,h2,kp))
print(len(res),'règles financées',round(time.time()-t0),'s')
for nom,k in (('argent dans l\'année 2027 (éval comprise)',0),('argent sur 12 mois de compte financé',2)):
    print(nom)
    for sl in (2,4,6,10,20,60):
        y=max([y for y in res if y[1]<=sl] or [None],key=lambda y:y[k] if y else 0)
        if y:print(f"  sautés en 12 mois financés ≤{sl} % : 2027 {y[0]:.0f} $ (retrait {y[3]:.0f} %, sautés {y[4]:.0f} %) ; financé 12 mois {y[2]:.0f} $, sauté {y[1]:.1f} %, retrait {y[5]:.0f} % | {y[6]} seuil {y[7]} haut {y[8]} coussin {y[9]}×4500")
