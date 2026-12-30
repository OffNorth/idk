# Contre-vérification : le calcul d'une journée refait à la main (Python simple, à partir des trades et des bougies), comparé au moteur
import json,numpy as np,math,random
import voted;from vote import SC
z=np.load('nas10024.npz');M=z['M'];d=list(z['d']);print('dernier jour',d[-1],'dernier prix Nasdaq',np.nanmax([x for x in M[-1,:,3] if np.isfinite(x)][-1:]),'→ 1 MNQ = %.0f $ par 1 %%'%(2*[x for x in M[-1,:,3] if np.isfinite(x)][-1]/100))
random.seed(5);tot=0;pire=0
for nm in('avec3','fitavec3','znq'):
    T={}
    for t in json.load(open(f'tr_{nm}.json')):T.setdefault(t['d'],[]).append(t)
    K=voted.KN[nm];msk=voted.masque('reel');jours=random.sample([x for x in d if x>='2016' and x in T],60)
    for c in (1.,3.):
        dd,W,F=voted.data2(nm,1500.,0.,2700.,'reel');ix={x:i for i,x in enumerate(dd)}
        for j in jours:
            i=d.index(j);m=M[i];eq=0.;mn=0.;pos=0;last=None;px=[None]*277
            cl=None
            for b in range(276):
                cl=m[b,3] if np.isfinite(m[b,3]) else cl
                px[b+1]=m[b,4] if np.isfinite(m[b,4]) else cl
            for b in range(1,276):
                if px[b] is None:continue
                net=0
                for t in T[j]:
                    a=((t['em']+360)%1440)//5
                    if a<=b<min(276,a+len(t['P'])):net+=t['side']
                if msk[i,b]:net=0
                x=net/K*c;q=int(math.copysign(math.floor(abs(x)+.5),x)) if x else 0
                if q!=pos:eq-=abs(q-pos)*.003*557;pos=q
                if pos==0:continue
                bas=m[b,2] if pos>0 else m[b,1];bas=px[b+1] if not np.isfinite(bas) else bas
                lo=eq+pos*(bas/px[b]-1)*55700
                if lo<=-2700:eq=-2700-abs(pos)*.006*557;mn=min(mn,eq);pos=0;break
                mn=min(mn,lo);eq+=pos*(px[b+1]/px[b]-1)*55700
                if eq>=1500*c:eq-=abs(pos)*.003*557;pos=0;break
            if pos:eq-=abs(pos)*.003*557
            e=max(abs(eq-F[SC.index(c),ix[j]]),abs(min(mn,eq)-W[SC.index(c),ix[j]]));pire=max(pire,e);tot+=1
print(tot,'journées comparées, plus gros écart : %.4f $'%pire)
