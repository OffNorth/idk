"""Comptes « 1 trade par jour » : plusieurs signaux à la même bougie, prendre le mieux noté par l'IA au lieu du premier de la liste ? (moyenne de 5 entraînements)"""
import json, sys
from base import *
Q = [np.load(f'out/rang_fi{g or ""}.npz')['r'] for g in range(5)]; L = json.load(open('out/prises.json')); key = np.array([str(s) for s in sid]); PER = (('15–19', 2015, 2019), ('20–24', 2020, 2024), ('25–26', 2025, 2026), ('tout', 2015, 2026))
for a in sys.argv[1].split():
    lst = {x['k']: i for i, x in enumerate(L[a]) if x['e'] > 0}; s = np.where((intr == 1) & np.isin(key, list(lst)) & np.isfinite(Q[0]) & (yr >= 2015))[0]; rk = np.array([lst[x] for x in key[s]]); print('\n' + a)
    prem = lambda k: k[np.r_[True, day[k][1:] != day[k][:-1]]]
    def res(f): return ' | '.join(f'{p} {np.mean([f(r, y0, y1) for r in Q]):+.3f}' for p, y0, y1 in PER)
    def simple(t, mieux):
        def f(r, y0, y1): o = s[np.lexsort(((-r[s] if mieux else rk), ent[s]))]; k = prem(o[r[o] >= t]); k = k[(yr[k] >= y0) & (yr[k] <= y1)]; return R[k].mean()
        return f
    o = s[np.lexsort((rk, ent[s]))]; pr = prem(o); nb = np.array([((ent[s] == ent[j])).sum() for j in pr[:1500]]); print(f'  plusieurs signaux à la première bougie : {100*np.mean(nb > 1):.0f} % des jours')
    print('  premier de la liste          ', res(simple(0, False))); print('  le mieux noté                ', res(simple(0, True))); print('  refus 30 %, premier de la liste', res(simple(.3, False))); print('  refus 30 %, le mieux noté     ', res(simple(.3, True)))
