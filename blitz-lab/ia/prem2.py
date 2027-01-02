"""Pourquoi l'IA aide les LucidDaily 1 trade/jour et pas bulenox1 / topstep1 : 1er signal du jour, par compte, avec et sans gold:g_nypdl (5 entraînements)"""
import json, sys
from base import *
Q = [np.load(f'out/rang_fi{g or ""}.npz')['r'] for g in range(5)]; L = json.load(open('out/prises.json')); key = np.array([str(s) for s in sid]); PER = (('15–19', 2015, 2019), ('20–24', 2020, 2024), ('25–26', 2025, 2026), ('tout', 2015, 2026))
for a, off in (('luciddaily150', ''), ('bulenox1', ''), ('bulenox1', 'gold:g_nypdl'), ('topstep1', ''), ('topstep1', 'gold:g_nypdl')):
    lst = {x['k']: i for i, x in enumerate(L[a]) if x['e'] > 0 and x['k'] != off}; rq = {x['k']: x['e'] for x in L[a]}; s = np.where((intr == 1) & np.isin(key, list(lst)) & np.isfinite(Q[0]) & (yr >= 2015))[0]; o = s[np.lexsort((np.array([lst[x] for x in key[s]]), ent[s]))]
    print(f'\n{a}{" sans " + off if off else ""} : {len(lst)} stratégies, risques {sorted(set(round(rq[k], 2) for k in lst))} ; or : {[k for k in lst if k.startswith("gold")]}')
    for t in (0, .3):
        c = []
        for p, y0, y1 in PER:
            v, g = [], []
            for r in Q: k = o[r[o] >= t]; k = k[np.r_[True, day[k][1:] != day[k][:-1]]]; k = k[(yr[k] >= y0) & (yr[k] <= y1)]; w = np.array([rq[x] for x in key[k]]); v.append((w * R[k]).sum() / (y1 - y0 + 1)); g.append(np.mean([x.startswith('gold') for x in key[k]]))
            c.append(f'{p} {np.mean(v):+6.1f} ({100*np.mean(g):.0f} % or)')
        print(f'  {"sans IA" if not t else "refus 30 %":11s} gain par an en % du compte : ' + ' | '.join(c))
