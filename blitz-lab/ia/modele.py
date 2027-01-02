"""IA validatrice « v3 » : gain attendu (en R) = moyenne d'un petit boosting (contexte du marché) et d'un modèle linéaire ; un modèle pour les indices US et l'argent, un pour l'or.
Refus : les 30 % de signaux les plus faibles (rang parmi les prévisions des 2 années d'avant ; sur l'or, rang dans la même stratégie)."""
import os; os.environ.setdefault('OMP_NUM_THREADS', '1'); os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import numpy as np, warnings; warnings.filterwarnings('ignore')
from base import *
from sklearn.ensemble import HistGradientBoostingRegressor as HR
from sklearn.linear_model import Ridge
from sklearn.preprocessing import QuantileTransformer
_Z = np.load(f'out/indices{SUF}.npz'); Z, ZC = _Z['E'], list(_Z['col']); A = np.load(f'out/accord{SUF}.npz')['A']; c3 = np.clip(R, -1.5, 3)
col = lambda *n: Z[:, [ZC.index(x) for x in n]]; VT = ('gap', 'pos_veille', 'ret_veille', 'ibs_veille', 'corps_veille', 'nr', 'nuit_ampl', 'el5', 'el20', 'el60', 'el200', 'stop_atr'); JO = ('min', 'depuis_ouv', 'm30', 'ampl', 'ampl_rel', 'ecart_moy', 'bougie', 'autre_ind')
F0 = np.column_stack([Z, A[:, :6], side, S]); F2 = np.column_stack([col(*VT, *JO), A[:, :6], side, S])
GM = {'us': np.isin(mk, ['nas100', 'spx', 'silver', 'dow']) & (intr == 1), 'or': (mk == 'gold') & (intr == 1)}
def gb(F, tr, T=c3, it=120, lr=.04, leaf=8, ml=400, l2=20., mf=.4, seeds=3):
    cat = [False] * (F.shape[1] - 1) + [True]; ms = []
    for s in range(seeds):
        r = np.random.default_rng(s); ud = np.unique(day[tr]); ix = tr[np.isin(day[tr], r.choice(ud, int(len(ud) * .7), replace=False))]
        ms.append(HR(max_iter=it, learning_rate=lr, max_leaf_nodes=leaf, min_samples_leaf=ml, l2_regularization=l2, max_features=mf, categorical_features=cat, random_state=s).fit(F[ix], T[ix]))
    return lambda ix: np.mean([m.predict(F[ix]) for m in ms], 0)
def lin(F, tr, T=c3, a=300):
    med = np.nan_to_num(np.nanmedian(F[tr], 0)); fl = lambda ix: np.where(np.isfinite(F[ix]), F[ix], med)[:, :-1]; qt = QuantileTransformer(n_quantiles=200).fit(fl(tr)); H = lambda ix: np.column_stack([qt.transform(fl(ix)) - .5, (S[ix][:, None] == np.arange(len(sids))) * .5]); rd = Ridge(alpha=a).fit(H(tr), T[tr]); return lambda ix: rd.predict(H(ix))
def apprend(tr): a, b = gb(F2, tr), lin(F0, tr); return lambda ix: (a(ix) + b(ix)) / 2
def rang(p, ref, te, strat):
    """part des signaux de référence plus faibles ; strat : dans la même stratégie (1 si moins de 60 références)"""
    if not strat: return np.searchsorted(np.sort(p[ref]), p[te]) / len(ref)
    o = np.ones(len(te))
    for s in np.unique(S[te]):
        c = np.sort(p[ref[S[ref] == s]]); k = S[te] == s
        if len(c) >= 60: o[k] = np.searchsorted(c, p[te][k]) / len(c)
    return o
