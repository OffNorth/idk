# Matrices jour CME (18 h → 17 h New York) × 276 bougies de 5 min : o,h,l,c + prix 1 min après chaque bougie
import numpy as np,pandas as pd,sys
L='../'
for m in sys.argv[1:]:
    a=np.fromfile(L+m+'.bin').reshape(-1,5);t=a[:,0].astype('int64')
    try:f=np.fromfile(L+m+'_fwd.bin').reshape(-1,5)[:,1]
    except Exception:f=a[:,4]*np.nan
    ny=pd.to_datetime(t,unit='s',utc=True).tz_convert('America/New_York');loc=ny.tz_localize(None)
    s=(loc+pd.Timedelta(hours=6));day=s.normalize();slot=((s-day).total_seconds().values/300).astype(int)
    wd=day.dayofweek.values;ok=(wd<5)&(slot<276)
    days=np.unique(day.values[ok]);ix={d:i for i,d in enumerate(days)}
    di=np.searchsorted(days,day.values)
    M=np.full((len(days),276,5),np.nan)
    M[di[ok],slot[ok],0:4]=a[ok,1:5];M[di[ok],slot[ok],4]=np.where(np.isfinite(f[ok]),f[ok],a[ok,4])
    n=np.isfinite(M[:,:,3]).sum(1);k=n>=120
    np.savez_compressed(m+'24.npz',M=M[k].astype('float64'),d=days[k].astype('datetime64[D]').astype(str))
    print(m,M[k].shape,days[k][0],days[k][-1],'bougies médianes',np.median(n[k]))
