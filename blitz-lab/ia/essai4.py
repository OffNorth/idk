"""Essai 4 : réglages du modèle (choisis sur 2013–2019, confirmés sur 2020–2026). Usage : essai4.py <us|or> <partie 0-3>"""
import os, sys; os.environ['OMP_NUM_THREADS'] = os.environ['OPENBLAS_NUM_THREADS'] = '1'
import numpy as np, warnings; warnings.filterwarnings('ignore')
from base import *
from sklearn.ensemble import HistGradientBoostingRegressor as HR
from sklearn.linear_model import Ridge
from sklearn.preprocessing import QuantileTransformer
g, part = sys.argv[1], int(sys.argv[2]); Zf = np.load('out/indices.npz'); Z, ZC = Zf['E'], list(Zf['col']); A = np.load('out/accord.npz')['A']; B = (intr == 1) & (np.isin(mk, ['nas100', 'spx', 'silver', 'dow']) if g == 'us' else mk == 'gold')
col = lambda *n: Z[:, [ZC.index(x) for x in n]]; s1, S1 = side[:, None], S[:, None]; VT = ('gap', 'pos_veille', 'ret_veille', 'ibs_veille', 'corps_veille', 'nr', 'nuit_ampl', 'el5', 'el20', 'el60', 'el200', 'stop_atr')
F0 = np.column_stack([Z, A[:, :6], s1, S1]); F1 = np.column_stack([col(*VT), s1, S1]); F2 = np.column_stack([col(*VT, 'min', 'depuis_ouv', 'm30', 'ampl', 'ampl_rel', 'ecart_moy', 'bougie', 'autre_ind'), A[:, :6], s1, S1])
mean_s = lambda tr, T: (np.bincount(S[tr], T[tr], minlength=len(sids)) / np.maximum(1, np.bincount(S[tr], minlength=len(sids))))
def gb(F, tr, T, it=120, lr=.04, leaf=8, ml=400, l2=20., mf=.4, seeds=3):
    cat = [False] * (F.shape[1] - 1) + [True]; ms = []
    for s in range(seeds):
        r = np.random.default_rng(s); ud = np.unique(day[tr]); ix = tr[np.isin(day[tr], r.choice(ud, int(len(ud) * .7), replace=False))]
        ms.append(HR(max_iter=it, learning_rate=lr, max_leaf_nodes=leaf, min_samples_leaf=ml, l2_regularization=l2, max_features=mf, categorical_features=cat, random_state=s).fit(F[ix], T[ix]))
    return lambda ix: np.mean([m.predict(F[ix]) for m in ms], 0)
def lin(F, tr, T, a=300):
    med = np.nan_to_num(np.nanmedian(F[tr], 0)); fl = lambda ix: np.where(np.isfinite(F[ix]), F[ix], med)[:, :-1]; qt = QuantileTransformer(n_quantiles=200).fit(fl(tr)); H = lambda ix: np.column_stack([qt.transform(fl(ix)) - .5, (S[ix][:, None] == np.arange(len(sids))) * .5]); rd = Ridge(alpha=a).fit(H(tr), T[tr]); return lambda ix: rd.predict(H(ix))
c3 = np.clip(R, -1.5, 3); c2 = np.clip(R, -1.2, 1.5); c6 = np.clip(R, -1.5, 6)
V = {'ref': lambda tr: gb(F0, tr, c3), 'sans_climat': lambda tr: gb(F2, tr, c3), 'veille_tend': lambda tr: gb(F1, tr, c3), 'plafond1.5': lambda tr: gb(F0, tr, c2), 'plafond6': lambda tr: gb(F0, tr, c6), 'petit': lambda tr: gb(F0, tr, c3, it=80, leaf=4, ml=800), 'grand': lambda tr: gb(F0, tr, c3, it=200, leaf=15, ml=200), 'long': lambda tr: gb(F0, tr, c3, it=300, lr=.04), 'lineaire': lambda tr: lin(F0, tr, c3), 'lin_veille': lambda tr: lin(F1, tr, c3)}
V['8ans'] = lambda tr: gb(F0, tr[ent[tr] >= ent[tr].max() - 8 * 365.25 * 86400], c3)
def ecart(tr):  # gain au-dessus de la moyenne de la stratégie, puis moyenne de la stratégie ajoutée (ramenée vers 0)
    m = mean_s(tr, c3); n = np.bincount(S[tr], minlength=len(sids)); f = gb(F0, tr, c3 - m[S]); return lambda ix: f(ix) + (m * n / (n + 500))[S[ix]]
V['ecart_strat'] = ecart
out = {k: np.full(len(R), np.nan) for k in V}
for y in YEARS[part::4]:
    te = np.where(B & (yr == y))[0]; tr = np.where(B & (ext < Y(y)))[0]
    for k, f in V.items(): out[k][te] = f(tr)(te)
np.savez_compressed(f'out/e4_{g}_{part}.npz', **{f'o_{k}': v for k, v in out.items()})
