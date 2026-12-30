from final2 import *;import itertools,time
t0=time.time();FU0=(.35,1.,2.,3.)
for p in ('50K','100K','150K'):
    D=TA[p][0];EV=[];X=[]
    gr=itertools.product((.35,.5),(.35,.5,.75,1.),(.5,.75,1.,1.5,2.),(.35,.5,.75,1.,1.5),(.35,.5,.65)) if p!='150K' else itertools.product((.35,.5),(.5,.75,1.,1.5),(.75,1.,1.5,2.,3.),(.75,1.,1.5,2.),(.35,.5,.65))
    for a,b,c,v,x in gr:
        if b<a or c<b:continue
        r=((a,b,c,v),x,(.35,.5,1.,1.),.6,1.,1.);o=[]
        for nm in('avec3','sans3'):
            for w in (False,True):
                R=run(p,nm,r,H=504,n=1000,win=w);ok=R[:,1]>0;o.append((100*(ok&(R[:,2]<=252)).mean(),100*ok.mean()))
        o=np.array(o);EV.append((o[:,1].mean(),o[:,0].mean(),(a,b,c,v),x,o.round()))
    print('==',p,len(EV),'règles',round(time.time()-t0),'s ; ordre : aveugle mélangé, aveugle réel, sans note mélangé, sans note réel')
    for lab,k in (('meilleures à 24 mois',lambda z:-z[0]),('meilleures à 12 mois',lambda z:-z[1]),('compromis',lambda z:-z[0]-z[1])):
        for z in sorted(EV,key=k)[:3]:print(f"  {lab}: {z[2]} seuil {z[3]} | 12 m {z[4][:,0]} moy {z[1]:.0f} | 24 m {z[4][:,1]} moy {z[0]:.0f}")
