import sys,json,numpy as np,pandas as pd
sys.path.insert(0,'../scripts')
from newstrats7_data import load
s,out=sys.argv[1:3]
d=load(s); a=d[['t','o','h','l','c']].to_numpy(dtype=np.float64); o=np.argsort(a[:,0],kind='stable'); a=a[o]; k=np.concatenate([[True],np.diff(a[:,0])>0]); a=a[k]
a.tofile(f'{out}.bin'); print(s,out,a.shape,pd.to_datetime(a[0,0],unit='s'),pd.to_datetime(a[-1,0],unit='s'))
u=pd.DatetimeIndex(pd.to_datetime(a[:,0],unit='s',utc=True)); ny=u.tz_convert('America/New_York'); hm=ny.hour*60+ny.minute; r=np.r_[0,np.abs(np.diff(np.log(a[:,4])))]*1e4
us=np.array(ny.tz_localize(None)-u.tz_localize(None))/np.timedelta64(1,'h')==-4; p=u.tz_convert('Europe/Paris'); eu=np.array(p.tz_localize(None)-u.tz_localize(None))/np.timedelta64(1,'h')==2
for nm,sel in (('hiver',~us&~eu),('été',us&eu),('décalé <2019',(us!=eu)&(u.year<2019)),('décalé ≥2019',(us!=eu)&(u.year>=2019))):
    q=pd.Series(r[sel]).groupby(hm[sel]).mean(); q=q[(q.index>=420)&(q.index<=700)]; print('  ',nm,[(f'{i//60:02d}:{i%60:02d}',round(v,1)) for i,v in q.sort_values(ascending=False).head(5).items()])
