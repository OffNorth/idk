"""Comptes à gain plein (FTMO principal, Top 6, Prime, Blitz) : tri de l'IA commune (rang « mix »), gain quotidien par an et par niveau de refus"""
import json
from base import *
mix = np.load('out/rangs.npz')['mix']; L = json.load(open('out/prises.json')); key = np.array([str(s) for s in sid]); ok = np.isfinite(mix) & (intr == 1) & (yr >= 2015); one = np.ones(len(R)); f = lambda k: '%+.3f±%.3f' % dmean(R[k], one[k], day[k])
sh = lambda x: x.mean() / (x.std() + 1e-9) * 252 ** .5
for a in ('blitz', 'prime27', 'prime26', 'ftmo6', 'gold'):
    lst = [x['k'] for x in L[a]]; s = ok & np.isin(key, lst); print(f'\n{a} :', ' '.join(f'{k}({(s & (key == k)).sum()})' for k in lst if (s & (key == k)).sum()))
    for p, q in (('15–19', yr <= 2019), ('20–24', (yr >= 2020) & (yr <= 2024)), ('25–26', yr >= 2025), ('15–26', yr > 0)):
        out = []
        for t in (0, .3, .5, .7):
            k = s & q & (mix >= t); u, ix = np.unique(day[s & q], return_inverse=True); x = np.bincount(ix, (R * (mix >= t))[s & q], len(u)); out.append(f'refus {int(t*100):2d}% {f(k)} n{k.sum():5d} Sharpe {sh(x):+.2f} {x.sum()/max(1,len(np.unique(yr[s&q]))):+.0f}R/an')
        print(f'  {p}', ' | '.join(out))
    print('   par an (tous → refus 30 % → refus 50 %), R/an :', ' '.join(f'{y}: {R[s&(yr==y)].sum():+.0f}→{R[s&(yr==y)&(mix>=.3)].sum():+.0f}→{R[s&(yr==y)&(mix>=.5)].sum():+.0f}' for y in range(2015, 2027)))
