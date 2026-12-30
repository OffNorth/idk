# Résultats des rythmes de mise à jour : par trade (out/freq.json, freq.py) et par compte Blitz sur 1 an (out/fs_*.json, freqsim.js). Repère : « an|tout », la méthode actuelle
import json,glob,numpy as np
J=json.load(open('out/freq.json'))['stats'];b=J['an|tout']['per'];Y=sorted(b)
for k in J:
    d=np.array([J[k]['per'][y]-b[y] for y in Y]);t=d.mean()/(d.std(ddof=1)/np.sqrt(len(d))) if d.std()>0 else 0
    print(f"{k:18s} {J[k]['Ran']:6.1f} R/an, écart {d.mean():+6.1f} R/an, t {t:+.1f}, années meilleures {(d>0).sum()}/{len(d)}, change de réglage {100*J[k]['chg']:.0f} %")
base=None
for k in ['an|tout']+[k for k in J if k!='an|tout']:
    fs=sorted(glob.glob(f"out/fs_{k.replace('|','_').replace(' ','_')}_[0-9]*.json"))
    if not fs: continue
    q=[]
    for f in fs: j=json.load(open(f));q+=j['q']
    q.sort();x=np.array([a[1] for a in q],float);y=np.array([a[0][:4] for a in q]);base=x if base is None else base;d=x-base if len(x)==len(base) else x*0
    print(f"{k:15s} n={len(x)} moyenne {x.mean()/1000:5.1f}K médiane {np.median(x)/1000:5.1f}K pire10 {np.quantile(x,.1)/1000:6.1f}K gagnant {100*(x>0).mean():3.0f} % | {j['n']} trades {j['r']/j['n']:+.3f} R | écart {d.mean()/1000:+.1f}K, mieux {100*(d>0).mean():.0f} % | "+' '.join(f"{Z[2:]}:{np.median(x[y==Z])/1000:.0f}" for Z in sorted(set(y))))
