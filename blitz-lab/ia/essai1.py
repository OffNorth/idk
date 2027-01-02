import numpy as np, sys, time, warnings; warnings.filterwarnings('ignore')
from base import *
from sklearn.ensemble import HistGradientBoostingClassifier as HC, HistGradientBoostingRegressor as HR
XX = np.column_stack([X, S, M]); cat = [False] * X.shape[1] + [True, True]; wt = np.clip(np.abs(R), .25, 3); Rc = np.clip(R, -1.5, 4)
t00 = Y(2009); out = {k: np.full(len(R), np.nan) for k in ('gagne', 'seuil_strat', 'gain', 'moy_strat', 'forme')}; qs = {k: np.full(len(R), np.nan) for k in out}; qstrat = np.full(len(R), np.nan)
for y in YEARS:
    te = np.where((yr == y))[0]; tr = np.where((ent >= t00) & (ext < Y(y)))[0]
    mc = HC(max_iter=200, learning_rate=.05, max_leaf_nodes=15, min_samples_leaf=200, l2_regularization=1., categorical_features=cat, random_state=0).fit(XX[tr], W[tr], sample_weight=wt[tr])
    mr = HR(max_iter=150, learning_rate=.05, max_leaf_nodes=15, min_samples_leaf=300, l2_regularization=5., categorical_features=cat, random_state=0).fit(XX[tr], Rc[tr])
    n = np.bincount(S[tr], minlength=len(sids)); ms = np.bincount(S[tr], R[tr], minlength=len(sids)) / (n + 200)  # moyenne par stratégie, ramenée vers 0 (200 trades fictifs)
    gw = np.bincount(S[tr], np.where(W[tr] == 1, R[tr], 0), minlength=len(sids)) / np.maximum(1, np.bincount(S[tr], W[tr], minlength=len(sids))); gl = -np.bincount(S[tr], np.where(W[tr] == 0, R[tr], 0), minlength=len(sids)) / np.maximum(1, np.bincount(S[tr], 1 - W[tr], minlength=len(sids)))
    ref = np.where((ent >= Y(y - 2)) & (ext < Y(y)))[0]
    def f(ix):
        p = mc.predict_proba(XX[ix])[:, 1]; return {'gagne': p, 'seuil_strat': p * gw[S[ix]] - (1 - p) * gl[S[ix]], 'gain': mr.predict(XX[ix]), 'moy_strat': ms[S[ix]], 'forme': X[ix][:, NAMES.index('R moyen 50')]}
    a, b = f(te), f(ref)
    for k in out:
        out[k][te] = a[k]; wr = N[ref]; o = np.argsort(b[k]); cw = np.cumsum(wr[o]) / wr.sum(); qs[k][te] = np.interp(np.interp(a[k], b[k][o], cw), [0, 1], [0, 1])  # rang parmi les 2 années d'avant
np.savez('out/essai1.npz', **{f'o_{k}': v for k, v in out.items()}, **{f'q_{k}': v for k, v in qs.items()})
