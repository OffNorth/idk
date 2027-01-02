"""Tableaux de essai5.py : gardés / refusés à 30 %, par groupe et par période, une ligne par version (arbres, droite, moyenne des deux)"""
from base import *
Zs = [np.load(f'out/e5_{k}.npz') for k in range(4)]; NM = sorted({n[:-2] for n in Zs[0].files}); P = {n: np.nanmean([z[n] for z in Zs], 0) for n in Zs[0].files}
d = lambda k: dmean(R[k], N[k], day[k]); E1, E2 = (yr >= 2015) & (yr < 2020), yr >= 2020
for g, m, dans in (('US', np.isin(mk, ['nas100', 'spx', 'silver', 'dow']) & (intr == 1), False), ('or', (mk == 'gold') & (intr == 1), True)):
    b = m & (N > 0) & (yr >= 2015); print(f'== {g} tous %+.4f ± %.4f' % d(b))
    for n in NM:
        for v, p in (('arbres', P[n + '_a']), ('droite', P[n + '_d']), ('moyenne', (P[n + '_a'] + P[n + '_d']) / 2)):
            r = np.full(len(R), np.nan)
            for y in range(2015, 2027):
                te = np.where(b & (yr == y))[0]; rf = np.where(m & (N > 0) & (yr < y) & (yr >= y - 2) & np.isfinite(p))[0]
                if not dans: r[te] = np.searchsorted(np.sort(p[rf]), p[te]) / len(rf); continue
                for s in np.unique(S[te]): a, c = te[S[te] == s], rf[S[rf] == s]; r[a] = np.searchsorted(np.sort(p[c]), p[a]) / len(c) if len(c) >= 60 else 1.
            f, k = b & (r < .3), b & (r >= .3); gg = [d(k & (yr == y))[0] - d(b & (yr == y))[0] for y in range(2015, 2027)]; q = d(f)
            print(f'  {n:13s}{v:8s} refusés {100*N[f].sum()/N[b].sum():3.0f}% {q[0]:+.4f}±{q[1]:.4f} | gardés {d(k)[0]:+.4f} | écart 15–19 {d(k & E1)[0]-d(f & E1)[0]:+.3f} · 20–26 {d(k & E2)[0]-d(f & E2)[0]:+.3f} | mieux {sum(x > 0 for x in gg)}/12')
