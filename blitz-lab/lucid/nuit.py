# Achat de nuit d'1 MNQ (20 h → 8 h 10, heure de New York) : seul, puis ajouté au vote
from net import *
import voted
b=lambda h,m:((h*60+m+360)%1440)//5
def nuit(a,z,cond=None):
    N=np.zeros((len(d),276));N[:,a:z]=1.
    if cond is not None:N[~cond]=0.
    return N
# séance de la veille : clôture vs ouverture 9 h 30, et vs clôture d'avant
op=np.array([next((M[i,q,0] for q in range(186,192) if np.isfinite(M[i,q,0])),np.nan) for i in range(len(d))]);cl=np.array([next((M[i,q,3] for q in range(263,250,-1) if np.isfinite(M[i,q,3])),np.nan) for i in range(len(d))])
sess=np.r_[np.nan,(cl/op-1)[:-1]];prev=np.r_[np.nan,cl[:-1]];ret=np.r_[np.nan,(cl[1:]/cl[:-1]-1)];ret=np.r_[np.nan,ret[:-1]]
ma=np.array([np.nanmean(cl[max(0,i-200):i]) if i>=200 else np.nan for i in range(len(d))])
CO={'tous':None,'séance de la veille en baisse':sess<0,'veille en baisse (clôt. à clôt.)':ret<0,'au-dessus de la moyenne 200 j':prev>ma,'séance en baisse et > m200':(sess<0)&(prev>ma)}
if __name__=='__main__':
    print('par an 2012-2026')
    for (h1,m1,h2,m2) in ((20,0,8,10),(20,0,9,25),(19,0,8,10),(0,0,8,10),(3,0,8,10)):
        for lab,c in CO.items():
            N=nuit(b(h1,m1),b(h2,m2),c);w,f,nt=pnl(N,PX,HI,LO,U,.006,0.);y0=d>='2012';x=f[y0];act=np.abs(N).max(1)[y0]>0
            print(f"{h1}h{m1:02d}→{h2}h{m2:02d} {lab:34} S {S(x):.2f} moyenne/an {x.mean()*252:.0f} $ sd {x[act].std():.0f} $ pire {x.min():.0f} | "+' '.join(f"{f[Y==q].sum()/1000:+.1f}" for q in [str(v) for v in range(2012,2027)]),flush=True)
