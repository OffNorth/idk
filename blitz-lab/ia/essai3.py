"""Essai 3 : d'où vient le gain ? Mêmes modèles (gain attendu), indices retirés un groupe à la fois, et un faux test (résultats mélangés). Usage : essai3.py <us|or> <partie 0-3>"""
import os, sys; os.environ['OMP_NUM_THREADS'] = os.environ['OPENBLAS_NUM_THREADS'] = '1'
import numpy as np, warnings; warnings.filterwarnings('ignore')
from base import *
from sklearn.ensemble import HistGradientBoostingRegressor as HR
g, part = sys.argv[1], int(sys.argv[2]); Zf = np.load('out/indices.npz'); Z, ZC = Zf['E'], list(Zf['col']); A = np.load('out/accord.npz')['A']; B = (intr == 1) & (np.isin(mk, ['nas100', 'spx', 'silver', 'dow']) if g == 'us' else mk == 'gold')
Rc = np.clip(R, -1.5, 3)
def q_of(a, b, w): o = np.argsort(b); return np.interp(a, b[o], np.cumsum(w[o]) / w.sum())
col = lambda *n: Z[:, [ZC.index(x) for x in n]]; jour = ('min', 'depuis_ouv', 'm30', 'ampl', 'ampl_rel', 'ecart_moy', 'bougie', 'autre_ind'); veille = ('gap', 'pos_veille', 'ret_veille', 'ibs_veille', 'corps_veille', 'nr', 'nuit_ampl'); tend = ('el5', 'el20', 'el60', 'el200'); climat = ('vol', 'vol_rel', 'vix', 'dvix5', 'dxy5', 'tnx5')
s1 = side[:, None]; S1 = S[:, None]
FE = {'marche+accord': np.column_stack([Z, A[:, :6], s1, S1]), 'marche': np.column_stack([Z, s1, S1]), 'jour': np.column_stack([col(*jour, 'stop_atr'), s1, S1]), 'veille+tend': np.column_stack([col(*veille, *tend, 'stop_atr'), s1, S1]), 'climat': np.column_stack([col(*climat), s1, S1]), 'accord': np.column_stack([A[:, :6], s1, S1]), 'strategie': np.column_stack([s1, S1]), 'sans_strat': np.column_stack([Z, s1])}
names = list(FE) + ['melange']; out = {k: np.full(len(R), np.nan) for k in names}; qq = {k: np.full(len(R), np.nan) for k in names}
# résultats mélangés : chaque journée reçoit les résultats d'une autre journée de la même année, pour la même stratégie (sinon au hasard)
rng = np.random.default_rng(7); Rm = Rc.copy()
for s in np.unique(S[B]):
    for y in np.unique(yr): ix = np.where(B & (S == s) & (yr == y))[0]; Rm[ix] = Rc[rng.permutation(ix)]
def hr(F, tr, T, seeds=3):
    cat = ([False] * (F.shape[1] - 1) + [True]) if F is not FE['sans_strat'] else None; ms = []
    for s in range(seeds):
        r = np.random.default_rng(s); ud = np.unique(day[tr]); ix = tr[np.isin(day[tr], r.choice(ud, int(len(ud) * .7), replace=False))]
        ms.append(HR(max_iter=120, learning_rate=.04, max_leaf_nodes=8, min_samples_leaf=400, l2_regularization=20., max_features=.4 if F.shape[1] > 6 else 1., categorical_features=cat, random_state=s).fit(F[ix], T[ix]))
    return lambda ix: np.mean([m.predict(F[ix]) for m in ms], 0)
for y in YEARS[part::4]:
    te = np.where(B & (yr == y))[0]; tr = np.where(B & (ext < Y(y)))[0]; ref = np.where(B & (ent >= Y(y - 2)) & (ext < Y(y)) & (N > 0))[0]
    for k in names:
        f = hr(FE.get(k, FE['marche']), tr, Rm if k == 'melange' else Rc); a = f(te); out[k][te] = a; qq[k][te] = q_of(a, f(ref), N[ref])
np.savez_compressed(f'out/e3_{g}_{part}.npz', **{f'o_{k}': v for k, v in out.items()}, **{f'q_{k}': v for k, v in qq.items()})
