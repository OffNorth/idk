"""Refuser ou réduire la taille ? Gain quotidien de tous les signaux d'un compte (même risque par trade), par mode : Sharpe annuel (gain moyen / variations), par période.
Modes : tous ; refus 30/40/50 % ; taille selon le rang (0,5 à 1,5) ; taille + refus 20 %. Écart de Sharpe contre « tous » par tirage de journées."""
import json, sys
from base import *
mix = np.load('out/rangs.npz')['mix']; L = json.load(open('out/listes.json')); ok = np.isfinite(mix) & (intr == 1) & (yr >= 2015); key = np.array([str(s) for s in sid]); mr = np.maximum(mix, 0)
MODES = {'tous': np.ones(len(R)), 'refus 30': (mix >= .3) * 1., 'refus 40': (mix >= .4) * 1., 'refus 50': (mix >= .5) * 1., 'taille': .5 + mr, 'taille forte': np.clip(2 * mr, .2, 2), 'taille+refus 20': (mix >= .2) * (.5 + mr), 'réduit 1/2 sous 40': np.where(mix >= .4, 1., .5)}
sh = lambda x: x.mean() / (x.std() + 1e-9) * 252 ** .5
rng = np.random.default_rng(1)
for a in sys.argv[1].split():
    s = np.isin(key, L[a]['s']) & ok; print(f'\n{a} : {s.sum()} signaux')
    for p, q in (('15–19', yr <= 2019), ('20–26', yr >= 2020), ('15–26', yr > 0)):
        k = np.where(s & q)[0]; u, ix = np.unique(day[k], return_inverse=True); X = {m: np.bincount(ix, R[k] * w[k], len(u)) for m, w in MODES.items()}; b = rng.integers(0, len(u), (400, len(u)))
        o = []
        for m, x in X.items():
            if m == 'tous': o.append(f'tous {sh(x):+.2f}'); continue
            d = np.array([sh(x[i]) - sh(X['tous'][i]) for i in b]); o.append(f'{m} {sh(x):+.2f} ({100*(d>0).mean():.0f}%)')
        print(f'  {p} Sharpe :', ' | '.join(o))
