"""Rangs de la version « seul le marché » (arbres + droite) pour tous les signaux intraday → out/avis_sm.json, out/rang_sm.npz. Rang : global (indices US, argent) ou dans la stratégie (or), référence = les 2 années d'avant."""
from base import *
Zs = [np.load(f'out/e5_{k}.npz') for k in range(4)]; p = np.nanmean([(z['seul_marche_a'] + z['seul_marche_d']) / 2 for z in Zs], 0); r = np.full(len(R), np.nan)
for m, dans in ((np.isin(mk, ['nas100', 'spx', 'silver', 'dow']) & (intr == 1), 0), ((mk == 'gold') & (intr == 1), 1)):
    for y in range(2014, 2027):
        te = np.where(m & (yr == y) & np.isfinite(p))[0]; rf = np.where(m & (N > 0) & (yr < y) & (yr >= y - 2) & np.isfinite(p))[0]
        if not dans: r[te] = np.searchsorted(np.sort(p[rf]), p[te]) / len(rf); continue
        for s in np.unique(S[te]): a, c = te[S[te] == s], rf[S[rf] == s]; r[a] = np.searchsorted(np.sort(p[c]), p[a]) / len(c) if len(c) >= 60 else 1.
np.savez('out/rang_sm.npz', r=r, p=p); json.dump({f'{sid[j]}:{int(ent[j])}': round(float(r[j]), 4) for j in np.where(np.isfinite(r))[0]}, open('out/avis_sm.json', 'w')); print(np.isfinite(r).sum())
