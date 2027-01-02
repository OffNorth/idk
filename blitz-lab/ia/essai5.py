"""Versions simplifiées de l'IA retenue (ce que le bot peut calculer en direct) : python3 essai5.py <part 0-3> → out/e5_<part>.npz ; lire5.py pour les tableaux"""
import sys
from modele import *
B1 = ('gap', 'pos_veille', 'ret_veille', 'ibs_veille', 'corps_veille', 'nr', 'el5', 'el20', 'el60', 'el200', 'stop_atr', 'min', 'depuis_ouv', 'm30', 'ampl', 'ampl_rel', 'ecart_moy', 'bougie')
VAR = {'complet': F2, 'sans_accord': np.column_stack([col(*VT, *JO), side, S]), 'seul_marche': np.column_stack([col(*B1), side, S]), 'sans_strat': np.column_stack([col(*B1), side]),
       'court': np.column_stack([col('gap', 'pos_veille', 'ret_veille', 'ibs_veille', 'el5', 'el20', 'stop_atr', 'min', 'depuis_ouv', 'm30', 'ampl_rel', 'ecart_moy'), side, S])}
def arbres(F, tr, avec_s):
    ms = []
    for s in range(3):
        r = np.random.default_rng(s); ud = np.unique(day[tr]); ix = tr[np.isin(day[tr], r.choice(ud, int(len(ud) * .7), replace=False))]; cat = [False] * (F.shape[1] - 1) + [avec_s]
        ms.append(HR(max_iter=120, learning_rate=.04, max_leaf_nodes=8, min_samples_leaf=400, l2_regularization=20., max_features=.4, categorical_features=cat if avec_s else None, random_state=s).fit(F[ix], c3[ix]))
    return lambda ix: np.mean([m.predict(F[ix]) for m in ms], 0)
def droite(F, tr, avec_s, a=300):
    X = F[:, :-1] if avec_s else F; med = np.nan_to_num(np.nanmedian(X[tr], 0)); fl = lambda ix: np.where(np.isfinite(X[ix]), X[ix], med); qt = QuantileTransformer(n_quantiles=200).fit(fl(tr))
    H = lambda ix: np.column_stack([qt.transform(fl(ix)) - .5] + ([(S[ix][:, None] == np.arange(len(sids))) * .5] if avec_s else [])); rd = Ridge(alpha=a).fit(H(tr), c3[tr]); return lambda ix: rd.predict(H(ix))
if __name__ == '__main__':
    k = int(sys.argv[1]); O = {n + s: np.full(len(R), np.nan) for n in VAR for s in ('_a', '_d')}
    for y in range(2013, 2027)[k::4]:
        for g, m in GM.items():
            te = np.where(m & (yr == y))[0]; tr = np.where(m & (ext < Y(y)))[0]
            for n, F in VAR.items(): av = n != 'sans_strat'; O[n + '_a'][te] = arbres(F, tr, av)(te); O[n + '_d'][te] = droite(F, tr, av)(te)
    np.savez(f'out/e5_{k}.npz', **O)
