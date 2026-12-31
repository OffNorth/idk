# Mêmes comparaisons, version pessimiste : le plus haut du jour arrive toujours avant le plus bas ; journées mélangées et ordre réel ; 150K, 100K et 50K
from intra import *
import re,inspect
src=inspect.getsource(simi.py_func if hasattr(simi,'py_func') else simi)
src=re.sub(r'^@nb[^\n]*\n','',src).replace('def simi(','def simp(').replace('if b+lo<=fl or b+g<=f2:','if b+lo<=(f2 if it else fl) or b+g<=f2:')
exec(src);simp=nb.njit(parallel=True)(simp)
I=lambda q:np.array([ID[c] for c in q])
PX3={'150K':(385.,200.,160.),'100K':(270.,140.,111.),'50K':(165.,85.,66.)}
RG={'150K':((.5,1.,1.,1.5),.35,(.35,1.,3.,3.),.6,3.),'100K':((.35,1.,1.,1.),.5,(.35,.75,1.5,2.),.6,2.),'50K':((.35,.35,.5,.35),.5,(.35,.35,1.,1.),.6,1.)}
for p in sys.argv[1].split(','):
    D,T,_,DL=TA[p];e,xe,f,xf,h2=RG[p];r=(I(e),xe,I(f),xf,ID[h2],D);print('=====',p,RG[p])
    for lab,px,iE,iF in zip(('fin de journée partout','financé intraday','intraday partout'),PX3[p],(0,0,1),(0,1,1)):
        o=[];t=np.zeros(8)
        for nm in L:
            d,W,F,M=jour(nm,0.,DL);_,WE,FE,ME=jour(nm,.38*T,DL)
            for S5 in (seq_shuf(d,YS,504,2500,11),seq_win(d,504)):
                S2=S5[:,:252];A=(WE,FE,ME,W,F,M,D,T,px,*r,iE,iF);a=simp(S2,*A,0,.4);b=simp(S5,*A,0,.4);c=simp(S2,*A,1,.4)
                v=np.array([100*a[:,1].mean(),100*b[:,1].mean(),100*c[:,4].mean(),100*(c[:,5]>0).mean(),c[:,0].mean(),a[:,0].mean(),b[:,0].mean(),100*(b[:,5]>0).mean()]);t+=v/8;o.append(f"{b[:,1].mean()*100:.0f}")
        print(f"{lab:24} {px:.0f} $ | moyenne des 8 cas : éval 12 m {t[0]:.0f} %, 24 m {t[1]:.0f} % (cas par cas {'/'.join(o)}) | financé 12 m : sauté {t[2]:.0f} %, retrait {t[3]:.0f} %, gain {t[4]:.0f} | net fin 2027 {t[5]:.0f}, net 24 m {t[6]:.0f}, retrait en 24 m {t[7]:.0f} %",flush=True)
