"""Essai 2 : modèles par groupe de marchés, avec les indices en plus. Usage : essai2.py <us|or> <partie 0-3> (4 parties en parallèle, puis joindre.py)"""
import os, sys; os.environ['OMP_NUM_THREADS'] = os.environ['OPENBLAS_NUM_THREADS'] = '1'
import numpy as np, warnings; warnings.filterwarnings('ignore')
from base import *
from sklearn.ensemble import HistGradientBoostingRegressor as HR, HistGradientBoostingClassifier as HC
from sklearn.linear_model import Ridge
from sklearn.preprocessing import QuantileTransformer
g, part = sys.argv[1], int(sys.argv[2]); Z = np.load('out/indices.npz')['E']; A = np.load('out/accord.npz')['A']; B = (intr == 1) & (np.isin(mk, ['nas100', 'spx', 'silver', 'dow']) if g == 'us' else mk == 'gold')
Rc = np.clip(R, -1.5, 3); base21 = np.column_stack([X[:, 2:], S]); plus = np.column_stack([X[:, 2:], Z, A, S]); marcheE = np.column_stack([Z, A[:, :6], side, S])
def q_of(a, b, w): o = np.argsort(b); return np.interp(a, b[o], np.cumsum(w[o]) / w.sum())
names = ['actuelle+16ans', 'gain21', 'gain_plus', 'gain_marche', 'lineaire', 'gagne_plus', 'moyenne3']; out = {k: np.full(len(R), np.nan) for k in names}; qq = {k: np.full(len(R), np.nan) for k in names}
def hr(F, tr, seeds=4, it=120, leaf=8, ml=400, lr=.04):
    cat = [False] * (F.shape[1] - 1) + [True]; ms = []
    for s in range(seeds):
        rng = np.random.default_rng(s); ud = np.unique(day[tr]); ix = tr[np.isin(day[tr], rng.choice(ud, int(len(ud) * .7), replace=False))]
        ms.append(HR(max_iter=it, learning_rate=lr, max_leaf_nodes=leaf, min_samples_leaf=ml, l2_regularization=20., max_features=.4, categorical_features=cat, random_state=s).fit(F[ix], Rc[ix]))
    return lambda ix: np.mean([m.predict(F[ix]) for m in ms], 0)
for y in YEARS[part::4]:
    te = np.where(B & (yr == y))[0]; tr = np.where(B & (ext < Y(y)) & (ent >= Y(2010)))[0]; ref = np.where(B & (ent >= Y(y - 2)) & (ext < Y(y)) & (N > 0))[0]
    cat = [False] * (base21.shape[1] - 1) + [True]; wt = np.clip(np.abs(R), .25, 3); mc = HC(max_iter=200, learning_rate=.05, max_leaf_nodes=15, min_samples_leaf=200, l2_regularization=1., categorical_features=cat, random_state=0).fit(base21[tr], W[tr], sample_weight=wt[tr])
    fs = {'actuelle+16ans': lambda ix: mc.predict_proba(base21[ix])[:, 1], 'gain21': hr(base21, tr), 'gain_plus': hr(plus, tr), 'gain_marche': hr(marcheE, tr)}
    med = np.nan_to_num(np.nanmedian(marcheE[tr], 0)); fill = lambda ix: np.where(np.isfinite(marcheE[ix]), marcheE[ix], med)[:, :-1]; qt = QuantileTransformer(n_quantiles=200).fit(fill(tr)); H = lambda ix: np.column_stack([qt.transform(fill(ix)) - .5, (S[ix][:, None] == np.arange(len(sids))) * .5]); rd = Ridge(alpha=300).fit(H(tr), Rc[tr]); fs['lineaire'] = lambda ix: rd.predict(H(ix))
    cp = [False] * (plus.shape[1] - 1) + [True]; mp = HC(max_iter=120, learning_rate=.04, max_leaf_nodes=8, min_samples_leaf=400, l2_regularization=20., max_features=.4, categorical_features=cp, random_state=0).fit(plus[tr], W[tr], sample_weight=wt[tr])
    n = np.bincount(S[tr], W[tr], minlength=len(sids)); gw = np.bincount(S[tr], np.where(W[tr] == 1, Rc[tr], 0), minlength=len(sids)) / np.maximum(1, n); gl = -np.bincount(S[tr], np.where(W[tr] == 0, Rc[tr], 0), minlength=len(sids)) / np.maximum(1, np.bincount(S[tr], 1 - W[tr], minlength=len(sids)))
    fs['gagne_plus'] = lambda ix: (lambda p: p * gw[S[ix]] - (1 - p) * gl[S[ix]])(mp.predict_proba(plus[ix])[:, 1])
    pa = {k: f(te) for k, f in fs.items()}; pb = {k: f(ref) for k, f in fs.items()}; tri = ('gain_plus', 'gain_marche', 'lineaire'); pa['moyenne3'] = sum(pa[k] for k in tri) / 3; pb['moyenne3'] = sum(pb[k] for k in tri) / 3
    for k in names: out[k][te] = pa[k]; qq[k][te] = q_of(pa[k], pb[k], N[ref])
np.savez_compressed(f'out/e2_{g}_{part}.npz', **{f'o_{k}': v for k, v in out.items()}, **{f'q_{k}': v for k, v in qq.items()})
