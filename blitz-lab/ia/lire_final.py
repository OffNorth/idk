"""Version finale : rangs (2 années d'avant), tableau par année et par niveau de refus → out/rang_fi.npz, out/avis_fi.json"""
from final import *
p = np.nanmean([np.load(f'out/fi{GRAINE or ""}{SUF}_{k}.npz')['p'] for k in range(4)], 0); r = np.full(len(R), np.nan); d = lambda k: dmean(R[k], N[k], day[k]) if N[k].sum() > 0 else (float('nan'), 0)
for g, m in GR.items():
    for y in range(2014, 2027):
        te = np.where(m & (yr == y) & np.isfinite(p))[0]; rf = np.where(m & (N > 0) & (yr < y) & (yr >= y - 2) & np.isfinite(p))[0]
        if g == 'us': r[te] = np.searchsorted(np.sort(p[rf]), p[te]) / len(rf); continue
        for s in np.unique(S[te]): a, c = te[S[te] == s], rf[S[rf] == s]; r[a] = np.searchsorted(np.sort(p[c]), p[a]) / len(c) if len(c) >= 60 else 1.
np.savez(f'out/rang_fi{GRAINE or ""}{SUF}.npz', r=r, p=p); json.dump({f'{sid[j]}:{int(ent[j])}': round(float(r[j]), 4) for j in np.where(np.isfinite(r))[0]}, open(f'out/avis_fi{GRAINE or ""}{SUF}.json', 'w'))
E1, E2 = (yr >= 2015) & (yr < 2020), yr >= 2020
for nm, m in (('indices US + argent', GR['us']), ('or', GR['gold']), ('ensemble', GR['us'] | GR['gold'])):
    b = m & (N > 0) & (yr >= 2015) & np.isfinite(r); print(f'== {nm} : tous %+.4f ± %.4f' % d(b))
    for t in (.2, .3, .4, .5): k, f = b & (r >= t), b & (r < t); gg = [d(k & (yr == y))[0] - d(b & (yr == y))[0] for y in range(2015, 2027)]; print(f'  refus {int(t*100)} pour cent ({100*N[f].sum()/N[b].sum():.0f}) gardés {d(k)[0]:+.4f} ± {d(k)[1]:.4f} | refusés {d(f)[0]:+.4f} ± {d(f)[1]:.4f}', f'| écart 15–19 {d(k & E1)[0]-d(f & E1)[0]:+.3f} · 20–26 {d(k & E2)[0]-d(f & E2)[0]:+.3f} | mieux {sum(x > 0 for x in gg)}/12')
    print('  par an, tous → gardés (refus 30 %) :', ' '.join(f'{y}: {d(b & (yr == y))[0]:+.3f}→{d(b & (yr == y) & (r >= .3))[0]:+.3f}' for y in range(2015, 2027)))
