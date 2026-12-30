import json,numpy as np,pandas as pd,sys
s,out,tz=sys.argv[1:4]
d=json.load(open(f'../data/research/{s}-5m.json'));a=np.array([[b[0],b[1],b[2],b[3],b[4]] for b in d],dtype=np.float64);o=np.argsort(a[:,0],kind='stable');a=a[o];a=a[np.r_[True,np.diff(a[:,0])>0]];a.tofile(f'{out}.bin')
u=pd.DatetimeIndex(pd.to_datetime(a[:,0],unit='s',utc=True));L=u.tz_convert(tz);hm=L.hour*60+L.minute;r=np.r_[0,np.abs(np.diff(np.log(a[:,4])))]*1e4
ny=u.tz_convert('America/New_York');us=(np.array(ny.tz_localize(None)-u.tz_localize(None))/np.timedelta64(1,'h')==-4)
for y0,y1 in ((2011,2014),(2015,2018),(2019,2022),(2023,2026)):
    for nm,sel in (('été US',us),('hiver US',~us)):
        k=sel&(u.year>=y0)&(u.year<=y1)&(hm>=480)&(hm<=1000);q=pd.Series(r[k]).groupby(hm[k]).agg(['mean','size']);q=q[q['size']>100]['mean'];print(s,y0,y1,nm,[(f'{i//60:02d}:{i%60:02d}',round(v,1)) for i,v in q.sort_values(ascending=False).head(4).items()])
