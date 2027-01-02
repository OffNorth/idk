"""Chaque mois / semestre depuis 2015 : l'écart gardés − refusés (30 %) est-il régulier ? Et les 6 dernières semaines jamais vues (14/11 → 31/12/2026) avec la version finale."""
import numpy as np, os
from base import *
r = np.load('out/rang_fi.npz')['r']; b = (N > 0) & (intr == 1) & (yr >= 2015) & np.isfinite(r)
import pandas as pd
t = pd.to_datetime(ent, unit='s', utc=True); sem = yr * 2 + (t.month.values > 6); d = lambda k: dmean(R[k], N[k], day[k])[0]
g = {s: d(b & (sem == s) & (r >= .3)) - d(b & (sem == s) & (r < .3)) for s in np.unique(sem[b])}
print('écart gardés − refusés par semestre :', ' '.join(f'{s//2}-{1 + s%2}:{v:+.2f}' for s, v in g.items())); print(f'semestres où les gardés font mieux : {sum(v > 0 for v in g.values())}/{len(g)}')
