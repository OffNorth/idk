# <marché>_lim.bin : pour chaque bougie 5 min, cours 1, 3 et 5 min après sa fin, puis plus bas / plus haut des 15, 30 et 60 min qui suivent (ordre limité)
# python3 limites.py NSXUSD nas100 ; python3 limites.py SPXUSD spx ; puis node limites.js nas100
import sys,os,zipfile,glob,numpy as np,pandas as pd
B=os.path.dirname(os.path.abspath(__file__)); sym,out=sys.argv[1:3]; T=[];D=[]
for f in sorted(glob.glob(f'{B}/../data/research/histdata/{sym}_M1_*.zip')):
    z=zipfile.ZipFile(f); n=[x for x in z.namelist() if x.lower().endswith('.csv')][0]
    d=pd.read_csv(z.open(n),sep=';',header=None,usecols=[0,1,2,3,4],names=['d','o','h','l','c','v'])
    t=pd.to_datetime(d.d,format='%Y%m%d %H%M%S'); T.append((t.astype('datetime64[s]').astype('int64')+5*3600).to_numpy()); D.append(d[['h','l','c']].to_numpy())
t=np.concatenate(T); d=np.concatenate(D); o=np.argsort(t,kind='stable'); t=t[o]; d=d[o]; u=pd.DatetimeIndex(pd.to_datetime(t,unit='s',utc=True))
def dst(z): x=u.tz_convert(z); return np.array(x.tz_localize(None)-u.tz_localize(None))/np.timedelta64(1,'h')
us=dst('America/New_York')==-4; eu=dst('Europe/Paris')==2; t=t-np.where(u.year<2019,us,eu).astype(int)*3600
k=np.concatenate([[True],np.diff(t)>0]); t=t[k]; d=d[k]
a=np.fromfile(f'{B}/{out}.bin',dtype=np.float64).reshape(-1,5); end=a[:,0].astype('int64')+300
# grille 1 min dense (trous = NaN) par jour : index = minute absolue
m0=int(t[0]//60); N=int(t[-1]//60)-m0+200; H=np.full(N,-np.inf); L=np.full(N,np.inf); C=np.full(N,np.nan); i=(t//60-m0).astype(int); H[i]=d[:,0]; L[i]=d[:,1]; C[i]=d[:,2]
def roll(x,V,f):  # f sur [k, k+V)
    r=x.copy(); w=1
    while w*2<=V: r=f(r,np.concatenate([r[w:],np.full(w,r[-1])])); w*=2
    s=V-w; return f(r,np.concatenate([r[s:],np.full(s,r[-1])])) if s else r
e=(end//60-m0).astype(int); cols=[a[:,0]]
for dl in (1,3,5): cols.append(C[np.clip(e+dl-1,0,N-1)])          # cours dl minutes après la fin
for dl in (1,3,5):
    for V in (15,30,60):
        cols+= [roll(L,V,np.minimum)[np.clip(e+dl,0,N-1)], roll(H,V,np.maximum)[np.clip(e+dl,0,N-1)]]
M=np.column_stack(cols); M.tofile(f'{B}/{out}_lim.bin'); print(out,M.shape,np.isfinite(M).mean(0).round(3))
