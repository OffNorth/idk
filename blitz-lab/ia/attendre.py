"""Comptes « 1 trade par jour » : prendre le 1er signal assez bon (seuil fixe), ou attendre mieux (seuil qui baisse dans la journée, calculé sur les 3 années d'avant : accepter si la prévision dépasse ce qu'on peut espérer en attendant)"""
import json, sys
from base import *
z = np.load('out/rang_fi.npz'); p, r = z['p'], z['r']; L = json.load(open('out/prises.json')); key = np.array([str(s) for s in sid]); one = np.ones(len(R))
loc = pd_min = None
import pandas as pd
ny = pd.DatetimeIndex(pd.to_datetime(ent + 300, unit='s', utc=True)).tz_convert('America/New_York'); mn = np.array(ny.hour * 60 + ny.minute); slot = np.clip(((mn - 570) // 15), -8, 25)
f = lambda k: '%+.3f±%.3f' % dmean(R[k], one[k], day[k]) if len(k) > 20 else '–'; PER = (('15–19', 2015, 2019), ('20–24', 2020, 2024), ('25–26', 2025, 2026), ('tout', 2015, 2026))
def table(nm, k): print(f'  {nm:34s}', ' | '.join(f'{a} {f(k[(yr[k] >= b) & (yr[k] <= c)])} {100*W[k[(yr[k] >= b) & (yr[k] <= c)]].mean():.0f}% {((yr[k] >= b) & (yr[k] <= c)).sum()/(c-b+1):.0f}/an' for a, b, c in PER))
for a in sys.argv[1].split():
    lst = {x['k']: i for i, x in enumerate(L[a]) if x['e'] > 0}; s = np.where((intr == 1) & np.isin(key, list(lst)) & np.isfinite(r) & (yr >= 2014))[0]; o = s[np.lexsort((np.array([lst[x] for x in key[s]]), ent[s]))]; print('\n' + a, len(lst), 'stratégies', len(o), 'signaux')
    prem = lambda k: k[np.r_[True, day[k][1:] != day[k][:-1]]]; q15 = lambda k: k[yr[k] >= 2015]
    for t in (0, .2, .3, .5, .7): table(f'seuil fixe, refus {int(t*100)} %', q15(prem(o[r[o] >= t])))
    for plancher in (-9, 0., .02):
        out = []
        for y in range(2016, 2027):
            tr = o[(yr[o] >= y - 3) & (yr[o] < y)]; d = day[tr]; V = np.zeros(40)  # V[j] : valeur moyenne si on attend après le créneau j
            days = np.unique(d); best = np.zeros(len(days)); di = np.searchsorted(days, d)
            for j in range(33, -1, -1):
                V[j] = best.mean(); q = tr[slot[tr] + 8 == j]; dq = np.searchsorted(days, day[q])
                for w, e in zip(q[::-1], dq[::-1]):
                    if p[w] >= max(V[j], plancher): best[e] = p[w]
            te = o[yr[o] == y]; k = te[p[te] >= np.maximum(V[slot[te] + 8], plancher)]; out.append(prem(k))
        table(f'attendre mieux (plancher {plancher if plancher > -9 else "aucun"})', np.concatenate(out))
