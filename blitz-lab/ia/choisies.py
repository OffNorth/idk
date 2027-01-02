"""L'IA trie-t-elle moins bien en 2025–26, ou est-ce l'effet du choix des stratégies (les comptes ont été réglés sur 2024–26) ? Stratégies suivies par un compte contre stratégies jamais suivies."""
import numpy as np, json
from base import *
r = np.load('out/rang_fi.npz')['r']; ok = np.isfinite(r) & (intr == 1); us = np.isin(mk, ['nas100', 'spx', 'silver', 'dow']); one = np.ones(len(R))
L = json.load(open('out/prises.json')); suiv = set(x['k'] for l in L.values() for x in l if x['e'] > 0); key = np.array([str(s) for s in sid]); S1 = np.isin(key, list(suiv))
petit = np.array([any(t in k for t in ('_t05', '_t075', '_t1be')) or 'x_vp1x' in k for k in key])
PER = (('15–19', 2015, 2019), ('20–24', 2020, 2024), ('25–26', 2025, 2026))
def f(k): return '   –        ' if k.sum() < 50 else '%+.3f ± %.3f (%d)' % (*dmean(R[k], one[k], day[k]), k.sum())
for nm, m in (('indices + argent, petits objectifs, suivies par un compte', us & petit & S1), ('indices + argent, petits objectifs, jamais suivies', us & petit & ~S1), ('indices + argent, objectifs pleins, suivies', us & ~petit & S1), ('indices + argent, objectifs pleins, jamais suivies', us & ~petit & ~S1), ('or, suivies', (mk == 'gold') & S1), ('or, jamais suivies', (mk == 'gold') & ~S1)):
    print(f'\n{nm} : {len(np.unique(key[m & ok]))} stratégies')
    for p, a, b in PER: q = m & ok & (yr >= a) & (yr <= b); print(f'  {p}  toutes {f(q)} | gardées (≥ 30) {f(q & (r >= .3))} | refusées {f(q & (r < .3))}')
