# Depuis les bougies 1 min HistData (../data/research/histdata/<SYMBOLE>_M1_*.zip), sur la même grille que <marché>.bin (prep.py) :
#   <marché>_m1.bin, _m2.bin : bougies 5 min dont la clôture est le cours vu 1 ou 2 minutes AVANT leur fin (bougie jugée trop tôt)
#   <marché>_fwd.bin         : pour chaque bougie, cours 1, 2, 3 et 5 minutes APRÈS sa fin (entrée en retard ; replay.js LATE=60)
# python3 bougies-1min.py NSXUSD nas100 ; python3 bougies-1min.py SPXUSD spx
import sys,zipfile,glob,os,numpy as np,pandas as pd
H=os.path.dirname(os.path.abspath(__file__)); sym,out=sys.argv[1:3]; T=[];C=[]
for f in sorted(glob.glob(f'{H}/../data/research/histdata/{sym}_M1_*.zip')):
    z=zipfile.ZipFile(f); n=[x for x in z.namelist() if x.lower().endswith('.csv')][0]
    d=pd.read_csv(z.open(n),sep=';',header=None,usecols=[0,4],names=['d','o','h','l','c','v'])
    t=pd.to_datetime(d.d,format='%Y%m%d %H%M%S'); T.append((t.astype('datetime64[s]').astype('int64')+5*3600).to_numpy()); C.append(d.c.to_numpy())
t=np.concatenate(T); c=np.concatenate(C); o=np.argsort(t,kind='stable'); t=t[o]; c=c[o]; u=pd.DatetimeIndex(pd.to_datetime(t,unit='s',utc=True))
def dst(z): x=u.tz_convert(z); return np.array(x.tz_localize(None)-u.tz_localize(None))/np.timedelta64(1,'h')
us=dst('America/New_York')==-4; eu=dst('Europe/Paris')==2; t=t-np.where(u.year<2019,us,eu).astype(int)*3600  # heure d'été, comme prep.py
a=np.fromfile(f'{H}/{out}.bin',dtype=np.float64).reshape(-1,5); g=a[:,0].astype('int64')
full=pd.Series(c).groupby((t//300)*300).last().reindex(g).to_numpy(); print(out,'clôtures identiques à prep.py :',round(float((np.abs(full/a[:,4]-1)<1e-6).mean()),4))
for back in (1,2):
    k=(t%300)<=(240-60*back); m=pd.Series(c[k]).groupby((t[k]//300)*300).last().reindex(g).to_numpy(); x=a.copy(); w=np.isfinite(m); x[w,4]=m[w]; x.tofile(f'{H}/{out}_m{back}.bin')
s=pd.Series(c,index=t); s=s[~s.index.duplicated()]; np.column_stack([a[:,0]]+[s.reindex(g+300+60*(k-1)).to_numpy() for k in (1,2,3,5)]).tofile(f'{H}/{out}_fwd.bin')
