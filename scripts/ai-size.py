import json, numpy as np, datetime as dt, warnings; warnings.filterwarnings('ignore')
from sklearn.ensemble import HistGradientBoostingClassifier as H
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler
D = json.load(open('data/research/ai-trades.json')); rows = D['rows']
ent = np.array([r[0] for r in rows]); ext = np.array([r[1] for r in rows]); sid = [r[3] for r in rows]; mk = [r[2] for r in rows]
R = np.array([r[6] for r in rows]); W = np.array([r[7] for r in rows]); X = np.array([r[8] for r in rows], float)
sids = sorted(set(sid)); mks = sorted(set(mk))
XC = np.column_stack([X, [sids.index(s) for s in sid], [mks.index(m) for m in mk]]); cat = [False]*X.shape[1]+[True, True]
oh = np.column_stack([X[:, 1:]] + [(np.array(sid) == s).astype(float) for s in sids])
Y = lambda y: dt.datetime(y, 1, 1, tzinfo=dt.timezone.utc).timestamp(); t0 = Y(2009) + 60*86400; wt = np.clip(np.abs(R), .25, 3)
def gb(it, leaves, minleaf, lr=.05):
    def f(tr):
        m = H(max_iter=it, learning_rate=lr, max_leaf_nodes=leaves, min_samples_leaf=minleaf, l2_regularization=1., categorical_features=cat, random_state=0).fit(XC[tr], W[tr], sample_weight=wt[tr])
        return lambda ix: m.predict_proba(XC[ix])[:, 1], sum(p[0].nodes.shape[0] for p in m._predictors)
    return f
def mlp(h):
    def f(tr):
        sc = StandardScaler().fit(oh[tr]); m = MLPClassifier(hidden_layer_sizes=h, max_iter=200, early_stopping=True, random_state=0).fit(sc.transform(oh[tr]), W[tr])
        return lambda ix: m.predict_proba(sc.transform(oh[ix]))[:, 1], sum(c.size for c in m.coefs_) + sum(b.size for b in m.intercepts_)
    return f
V = [('boosting actuel (200 arbres × 15 feuilles)', gb(200, 15, 200)), ('boosting ×5 (1000 arbres × 63 feuilles)', gb(1000, 63, 50)),
     ('boosting énorme (3000 arbres × 255 feuilles)', gb(3000, 255, 10, .03)), ('réseau de neurones 256×256', mlp((256, 256))), ('réseau de neurones 512×512×256', mlp((512, 512, 256)))]
print('Test glissant 2013–2026, 20 % refusés (R moyen sans IA +0,063)')
for name, f in V:
    kept, g, npar = [], [], 0
    for yr in range(2013, 2027):
        te = np.where((ent >= Y(yr)) & (ent < Y(yr+1)))[0]; tr = np.where((ent >= t0) & (ext < Y(yr)))[0]; ref = np.where((ent >= Y(yr-2)) & (ext < Y(yr)))[0]
        p, npar = f(tr); thr = np.quantile(p(ref), .2); k = te[p(te) >= thr]; kept.append(R[k]); g.append(R[k].mean() - R[te].mean())
    K = np.concatenate(kept); print(f'  {name:45s} ≈ {npar:>9,} paramètres · gardés {K.mean():+.4f} R · mieux que sans IA {sum(x > 0 for x in g)}/14 années', flush=True)
