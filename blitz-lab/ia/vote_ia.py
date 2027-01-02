"""L'IA validatrice appliquée aux trades du compte Vote (12 variantes du Nasdaq) : indices calculés à l'entrée de chaque variante, prévision année par année.
python3 vote_ia.py <avec3|fitavec3>  (avec3 : variantes choisies à l'aveugle ; fitavec3 : celles du bot) → tri des trades, puis P&L quotidien du vote sans les voix refusées"""
import os; os.environ.setdefault('OMP_NUM_THREADS', '1')
import json, sys, numpy as np, pandas as pd, warnings; warnings.filterwarnings('ignore')
import base
from base import *
import indices as I
from sklearn.ensemble import HistGradientBoostingRegressor as HR
nm = sys.argv[1]; T = json.load(open(f'../lucid/tr_{nm}.json'))
t = pd.DatetimeIndex([pd.Timestamp(x['d']) + pd.Timedelta(minutes=x['em'] - 5) for x in T]).tz_localize('America/New_York').tz_convert('UTC').as_unit('s').asi8.astype(float)
a, loc = I.charge('nas100'); ps = {q: k for k, q in enumerate(a[:, 0])}; ok = np.array([q in ps and len(x['P']) > 0 for q, x in zip(t, T)]); print(nm, len(T), 'trades, avec bougie', ok.sum())
px = np.array([a[ps[q], 4] if g else np.nan for q, g in zip(t, ok)]); sg = np.array([x['side'] for x in T], float); sp = np.array([x['sp'] for x in T], float); last = np.array([x['P'][-1][2] if x['P'] else 0 for x in T]); ex = t + 300 * np.array([len(x['P']) for x in T]); ret = last - .02
K = np.array([str(x['k']) for x in T]); Yv = np.array([int(x['d'][:4]) for x in T]); Dv = np.array([x['d'] for x in T])
# indices : on remplace les tableaux de base par ceux du vote, avec les mêmes fonctions
n0 = len(ent); B = dict(ent=ent, side=side, P=P, SL=SL); I.ent, I.side, I.P, I.SL = t, sg, px, px * (1 - sg * sp / 100); ix = np.where(ok)[0]; E = np.full((len(T), len(I.COL)), np.nan); E[ix], _ = I.marche('nas100', ix)
I.ent = np.array([]); I.side = np.array([]); I.P = np.array([]); I.SL = np.array([]); _, G = I.marche('spx', np.array([], int)); sa, sd_, sm, spos, so, satr, sgrp = G
for j in ix:
    k = spos.get(t[j])
    if k is not None and satr[sgrp[k]] > 0: E[j, 24] = sg[j] * (sa[k, 4] - so[sgrp[k]]) / satr[sgrp[k]]
ZC = list(np.load('out/indices.npz')['col']); Z = np.load('out/indices.npz')['E']; A = np.load('out/accord.npz')['A'][:, :6]; E = np.clip(E, np.nanmin(Z, 0), np.nanmax(Z, 0))
FE = ['gap', 'pos_veille', 'ret_veille', 'ibs_veille', 'corps_veille', 'nr', 'nuit_ampl', 'el5', 'el20', 'el60', 'el200', 'stop_atr', 'min', 'depuis_ouv', 'm30', 'ampl', 'ampl_rel', 'ecart_moy', 'bougie', 'autre_ind']; cx = [ZC.index(c) for c in FE]
us = np.isin(mk, ['nas100', 'spx', 'silver', 'dow']) & (intr == 1); nas = (mk == 'nas100') & (intr == 1); c3 = np.clip(R, -1.5, 3); Rv = np.clip(ret / np.maximum(sp, .05), -1.5, 3)
F = np.column_stack([Z[:, cx], side]); Fv = np.column_stack([E[:, cx], sg]); _, Ki = np.unique(K, return_inverse=True)
out = {n: np.full(len(T), np.nan) for n in ('commun', 'vote_seul')}
for y in range(2014, 2027):
    te = np.where(ok & (Yv == y))[0]; tr = np.where(us & (ext < Y(y)))[0]; tv = np.where(ok & (ex < Y(y)))[0]
    for s in range(3):
        r = np.random.default_rng(s); ud = np.unique(day[tr]); i2 = tr[np.isin(day[tr], r.choice(ud, int(.7 * len(ud)), replace=False))]
        m = HR(max_iter=120, learning_rate=.04, max_leaf_nodes=8, min_samples_leaf=400, l2_regularization=20, max_features=.4, random_state=s).fit(F[i2], c3[i2]); out['commun'][te] = np.nan_to_num(out['commun'][te]) + m.predict(Fv[te]) / 3
        uv = np.unique(Dv[tv]); i3 = tv[np.isin(Dv[tv], r.choice(uv, int(.7 * len(uv)), replace=False))]; X = np.column_stack([Fv, Ki])
        m = HR(max_iter=100, learning_rate=.04, max_leaf_nodes=6, min_samples_leaf=150, l2_regularization=20, max_features=.4, categorical_features=[False] * Fv.shape[1] + [True], random_state=s).fit(X[i3], Rv[i3]); out['vote_seul'][te] = np.nan_to_num(out['vote_seul'][te]) + m.predict(X[te]) / 3
np.savez(f'out/vote_{nm}.npz', ok=ok, Yv=Yv, ret=ret, Rv=Rv, K=K, Dv=Dv, **out)
di = np.unique(Dv, return_inverse=True)[1]; g = lambda k: '%+.3f±%.3f' % dmean(ret[k], np.ones(k.sum()), di[k]) if k.sum() > 20 else '–'
for n, p in out.items():
    r = np.full(len(T), np.nan)
    for y in range(2016, 2027): te = np.where(ok & (Yv == y))[0]; rf = np.where(ok & (Yv < y) & (Yv >= y - 2) & np.isfinite(p))[0]; r[te] = np.searchsorted(np.sort(p[rf]), p[te]) / len(rf)
    out[n] = r; print(f'\n{n} : rendement moyen par trade (%), par cinquième de la prévision')
    for q_, q in (('16–19', (Yv >= 2016) & (Yv <= 2019)), ('20–24', (Yv >= 2020) & (Yv <= 2024)), ('25–26', Yv >= 2025), ('16–26', Yv >= 2016)): print(f'  {q_} tous {g(q & np.isfinite(r))} |', ' '.join(g(q & (r >= x) & (r < x + .2 + 1e-9 * (x > .7))) for x in (0, .2, .4, .6, .8)))
np.savez(f'out/vote_rang_{nm}.npz', **out)
