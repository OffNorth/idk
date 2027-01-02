"""Le mélange retenu (arbres sans climat + linéaire) : quel seuil ? Refus par rang global, par rang dans la stratégie, ou gain prévu sous un niveau."""
import numpy as np
from note_f import *
import json
OUT = {}
for g, ms in (('us', ['nas100', 'spx', 'silver', 'dow']), ('or', ['gold'])):
    Z = np.load(f'out/e4_{g}.npz'); b = (N > 0) & np.isin(yr, YEARS) & (intr == 1) & np.isin(mk, ms); p = (Z['o_sans_climat'] + Z['o_lineaire']) / 2; d = lambda k: dmean(R[k], N[k], day[k]); OUT[g] = p
    print('==', g, 'tous %+.4f ± %.4f' % d(b))
    ed = np.quantile(p[b], [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1]); ed[-1] += 1
    for i in range(10): k = b & (p >= ed[i]) & (p < ed[i + 1]); print(f'  tranche {i+1:2d} (prévu {ed[i]:+.3f} à {ed[i+1]:+.3f}) réel %+.4f ± %.4f' % d(k), '| 13–19 %+.4f ± %.4f' % d(k & (yr < 2020)), '| 20–26 %+.4f ± %.4f' % d(k & (yr >= 2020)))
    # rang causal : parmi les prévisions des 2 années d'avant (ici : hors échantillon aussi), globalement ou dans la même stratégie
    rg, rs = np.full(len(R), np.nan), np.full(len(R), np.nan)
    for y in YEARS[2:]:
        te = np.where(b & (yr == y))[0]; rf = np.where(b & (yr < y) & (yr >= y - 2))[0]; rg[te] = np.searchsorted(np.sort(p[rf]), p[te]) / len(rf)
        for s in np.unique(S[te]): a, c = te[S[te] == s], rf[S[rf] == s]; rs[a] = np.searchsorted(np.sort(p[c]), p[a]) / max(1, len(c)) if len(c) >= 60 else 1.
    b2 = b & (yr >= 2015)
    for q in (.2, .3, .4, .5):
        for nm, r in (('rang global', rg), ('rang dans la stratégie', rs)):
            k, f = b2 & (r >= q), b2 & (r < q); gg = [d(k & (yr == y))[0] - d(b2 & (yr == y))[0] for y in YEARS[2:]]; rr = d(f); e1, e2 = yr < 2020, yr >= 2020
            print(f'  refus {int(q*100)}% {nm:24s} gardés {d(k)[0]:+.4f} | refusés ({100*N[f].sum()/N[b2].sum():.0f}%) {rr[0]:+.4f} ± {rr[1]:.4f} | mieux {sum(x>0 for x in gg)}/{len(gg)} | gardés−tous 15–19 {d(k & e1)[0] - d(b2 & e1)[0]:+.4f} · 20–26 {d(k & e2)[0] - d(b2 & e2)[0]:+.4f}')
P = np.where(np.isin(mk, ['gold']), OUT['or'], OUT['us']); np.savez_compressed('out/final_oos.npz', p=P)
json.dump({f'{sid[j]}:{int(ent[j])}': round(float(P[j]), 4) for j in np.where(np.isfinite(P) & (intr == 1))[0]}, open('out/avis_m.json', 'w'))
