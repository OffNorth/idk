"""Gain prévu contre gain réel, puis par stratégie et par année : calib.py <fichier> <modèle> <marchés>"""
import numpy as np, sys
from base import *
Z=np.load(sys.argv[1]); p=Z['o_'+sys.argv[2]]; b=(N>0)&(intr==1)&np.isin(mk,sys.argv[3].split(','))&np.isin(yr,YEARS); d=lambda k: dmean(R[k],N[k],day[k])
f=lambda k: '%+.4f ± %.4f'%d(k) if k.sum() else '–'
print('gain prévu → gain réel'); ed=[-9,-.06,-.03,0,.03,.06,.1,9]
for lo,hi in zip(ed,ed[1:]):
    k=b&(p>=lo)&(p<hi); print(f'  {lo:+.2f} à {hi:+.2f} : {k.sum():6d} signaux ({100*N[k].sum()/N[b].sum():.0f} %) réel',f(k),'| 2013–19',f(k&(yr<2020)),'| 2020–26',f(k&(yr>=2020)))
T=float(sys.argv[4]) if len(sys.argv)>4 else 0.
print(f'par année, refus si gain prévu < {T}')
for y in YEARS:
    k=b&(yr==y); r=k&(p<T); g=k&(p>=T); print(f'  {y}',k.sum(),'tous',f(k),f'| gardés ({100*N[g].sum()/N[k].sum():.0f} %)',f(g),'| refusés',f(r))
print('par stratégie : refusés / gardés')
for s in sorted(set(sid[b])):
    k=b&(sid==s); r=k&(p<T); g=k&(p>=T); print(f'  {s:32s} comptes {int(N[k][0]):2d} | refusés {r.sum():5d} ({100*r.sum()/k.sum():3.0f} %)',f(r),f'| gardés {g.sum():5d}',f(g))
