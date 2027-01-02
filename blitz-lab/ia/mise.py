"""Mise selon la note de l'IA au lieu d'un refus, comptes « 1 trade par jour » : 1er signal du jour (ordre du compte). Gain moyen par R risqué (Σ mise × R / Σ mise), 5 entraînements."""
import json, sys
from base import *
Q = [np.load(f'out/rang_fi{g or ""}.npz')['r'] for g in range(5)]; L = json.load(open('out/prises.json')); key = np.array([str(s) for s in sid]); PER = (('15–19', 2015, 2019), ('20–24', 2020, 2024), ('25–26', 2025, 2026), ('tout', 2015, 2026))
MISES = {'toujours 1': (0, lambda q: np.ones(len(q))), 'refus 30 %': (.3, lambda q: np.ones(len(q))), 'mise 0,5 → 1,5': (0, lambda q: .5 + q), 'mise 0,25 → 1,75': (0, lambda q: .25 + 1.5 * q), 'mise 0 → 2': (0, lambda q: 2 * q),
         '0,5 / 1 / 1,5 (tiers)': (0, lambda q: np.where(q < .33, .5, np.where(q < .67, 1., 1.5))), '0,5 sous 30, 1,2 au-dessus': (0, lambda q: np.where(q < .3, .5, 1.2)), 'refus 15 %, mise 0,5 → 1,5': (.15, lambda q: .5 + q)}
def boot(x, w, d, n=400):
    u, i = np.unique(d, return_inverse=True); a = np.bincount(i, x * w); b = np.bincount(i, w); g = np.random.default_rng(0); z = [(lambda j: a[j].sum() / b[j].sum())(g.integers(0, len(u), len(u))) for _ in range(n)]; return np.std(z)
for a in sys.argv[1].split():
    lst = {x['k']: i for i, x in enumerate(L[a]) if x['e'] > 0}; s = np.where((intr == 1) & np.isin(key, list(lst)) & np.isfinite(Q[0]) & (yr >= 2015))[0]; o = s[np.lexsort((np.array([lst[x] for x in key[s]]), ent[s]))]; print(f'\n{a} ({len(lst)} stratégies jugées)')
    for nm, (t, f) in MISES.items():
        c = []
        for p, y0, y1 in PER:
            v = []
            for r in Q: k = o[r[o] >= t]; k = k[np.r_[True, day[k][1:] != day[k][:-1]]]; k = k[(yr[k] >= y0) & (yr[k] <= y1)]; w = f(r[k]); v.append((w * R[k]).sum() / w.sum())
            c.append(f'{p} {np.mean(v):+.3f}')
        print(f'  {nm:28s} ' + ' | '.join(c) + f' | ± {boot(R[k], w, day[k]):.3f}')
