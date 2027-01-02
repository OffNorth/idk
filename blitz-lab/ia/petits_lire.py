"""Lecture de petits.py : tri des signaux à petit objectif (liste réelle des comptes futures / The5ers / FTMO 1 trade par jour)"""
import json, numpy as np
from base import *
Zp = [np.load(f'out/pt_{k}.npz') for k in range(4)]; NM = ('commun', 'tout_x4', 'dedie', 'dedie_gagne'); P = {n: np.nanmean([z[n] for z in Zp], 0) for n in NM}
L = json.load(open('out/prises.json')); lst = [x['k'] for x in L['the5ers1']]; key = np.array([str(s) for s in sid]); pos = {k: i for i, k in enumerate(lst)}; s = np.isin(key, lst) & (intr == 1)
one = np.ones(len(R)); f = lambda k: '%+.3f±%.3f' % dmean(R[k], one[k], day[k]); PER = (('15–19', (yr >= 2015) & (yr <= 2019)), ('20–24', (yr >= 2020) & (yr <= 2024)), ('25–26', yr >= 2025))
RK = {}
for n in NM:
    p = P[n]; r = np.full(len(R), np.nan); b = s & np.isfinite(p)
    for y in range(2015, 2027): te = np.where(b & (yr == y))[0]; rf = np.where(b & (yr < y) & (yr >= y - 2))[0]; r[te] = np.searchsorted(np.sort(p[rf]), p[te]) / len(rf)
    RK[n] = r
np.savez('out/rangs_petits.npz', **RK)
for n in NM:
    r = RK[n]; print(f'\n== {n} : gain moyen par cinquième (du plus faible au plus fort)')
    for p, q in PER: print(f'  {p} tous {f(s & q & np.isfinite(r))} |', ' '.join(f(s & q & (r >= a) & (r < a + .2 + 1e-9 * (a > .7))) for a in (0, .2, .4, .6, .8)))
    o = np.where(s & np.isfinite(r))[0]; o = o[np.lexsort((np.array([pos[x] for x in key[o]]), ent[o]))]
    for nb in (1, 3):
        for t in (0, .3, .5, .6, .7, .8):
            k = o[r[o] >= t]; d = day[k]; rk = np.arange(len(k)) - np.searchsorted(d, d, 'left'); k = k[rk < nb]; out = []
            for p, q in PER: z = k[q[k]]; out.append(f'{p} {f(z)} {100*W[z].mean():.0f}% {len(z)/len(np.unique(yr[z])):.0f}/an')
            print(f'   {nb} par jour, refus {int(t*100):2d}% :', ' | '.join(out))
