"""Comptes à gain plein avec l'IA commune apprise sur le jeu de JEU (jeu_bl : avec Blitz et Prime). Rang : global pour les indices US, dans la stratégie pour l'or ; référence = les 2 années d'avant."""
import json, sys
from base import *
p = np.nanmean([np.load(f'out/cm{SUF}_{k}.npz')['p'] for k in range(4)], 0) if True else 0
L = json.load(open('out/prises.json')); key = np.array([str(s) for s in sid]); one = np.ones(len(R)); f = lambda k: '%+.3f±%.3f' % dmean(R[k], one[k], day[k]) if k.sum() > 20 else '–'
sh = lambda x: x.mean() / (x.std() + 1e-9) * 252 ** .5
def rangs(s, dans):
    r = np.full(len(R), np.nan)
    for y in range(2015, 2027):
        te = np.where(s & (yr == y))[0]; rf = np.where(s & (yr < y) & (yr >= y - 2))[0]
        if not dans: r[te] = np.searchsorted(np.sort(p[rf]), p[te]) / max(1, len(rf)); continue
        for k in np.unique(S[te]): a, c = te[S[te] == k], rf[S[rf] == k]; r[a] = np.searchsorted(np.sort(p[c]), p[a]) / len(c) if len(c) >= 40 else 1.
    return r
for a in sys.argv[1].split():
    lst = [x['k'] for x in L[a]]; s = (intr == 1) & np.isin(key, lst) & np.isfinite(p); rk = {'rang dans le compte': rangs(s, 0), 'rang dans la stratégie': rangs(s, 1)}
    print(f'\n{a} :', ' '.join(f'{k}({(s & (key == k) & (yr >= 2015)).sum()})' for k in lst if (s & (key == k)).sum()))
    for nm, r in rk.items():
        print(' ', nm)
        for q_, q in (('15–19', (yr >= 2015) & (yr <= 2019)), ('20–24', (yr >= 2020) & (yr <= 2024)), ('25–26', yr >= 2025), ('15–26', yr >= 2015)):
            out = []; b = s & q; u, ix = np.unique(day[b], return_inverse=True)
            for t in (0, .2, .3, .5): w = (r >= t)[b]; x = np.bincount(ix, R[b] * w, len(u)); out.append(f'refus {int(t*100):2d}% {f(b & (r >= t))} Sharpe {sh(x):+.2f} {x.sum()/len(np.unique(yr[b])):+.0f}R/an' + (f' refusés {f(b & (r < t))}' if t else ''))
            print(f'    {q_}', ' | '.join(out))
