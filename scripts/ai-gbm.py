"""IA validatrice : régression logistique actuelle vs gradient boosting, test glissant année par année (hors échantillon).
Données : scripts/ai-export.js → data/research/ai-trades.json. Chaque année est jugée par des modèles entraînés sur les trades
terminés avant le 1er janvier ; seuil = 20 % des signaux refusés, fixé sur les 2 années d'avant."""
import json, sys, numpy as np, datetime as dt
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
D = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/research/ai-trades.json'))
rows = D['rows']
ent = np.array([r[0] for r in rows]); ext = np.array([r[1] for r in rows]); mk = [r[2] for r in rows]; sid = [r[3] for r in rows]
R = np.array([r[6] for r in rows]); W = np.array([r[7] for r in rows]); X = np.array([r[8] for r in rows], float)
sids = sorted(set(sid)); mks = sorted(set(mk))
S = np.array([sids.index(s) for s in sid]); M = np.array([mks.index(m) for m in mk])
XC = np.column_stack([X, S, M])  # + stratégie et marché (catégories)
cat = [False] * X.shape[1] + [True, True]
Y = lambda y: dt.datetime(y, 1, 1, tzinfo=dt.timezone.utc).timestamp()
t0 = Y(2009) + 60 * 86400
wt = np.clip(np.abs(R), .25, 3)
def m_log(tr):
    sc = StandardScaler().fit(X[tr][:, 1:]); m = LogisticRegression(C=1.0, max_iter=500).fit(sc.transform(X[tr][:, 1:]), W[tr], sample_weight=wt[tr])
    return lambda ix: m.predict_proba(sc.transform(X[ix][:, 1:]))[:, 1]
def m_gbc(tr):
    m = HistGradientBoostingClassifier(max_iter=200, learning_rate=.05, max_leaf_nodes=15, min_samples_leaf=200, l2_regularization=1., categorical_features=cat, random_state=0).fit(XC[tr], W[tr], sample_weight=wt[tr])
    return lambda ix: m.predict_proba(XC[ix])[:, 1]
def m_gbr(tr):
    m = HistGradientBoostingRegressor(max_iter=200, learning_rate=.05, max_leaf_nodes=15, min_samples_leaf=200, l2_regularization=1., categorical_features=cat, random_state=0).fit(XC[tr], np.clip(R[tr], -1.5, 3))
    return lambda ix: m.predict(XC[ix])
def m_rnd(tr):
    rng = np.random.default_rng(1); return lambda ix: rng.random(len(ix))
MODELS = [('hasard', m_rnd), ('actuelle (logistique)', m_log), ('boosting gagnant', m_gbc), ('boosting R attendu', m_gbr)]
REF = float(sys.argv[2]) if len(sys.argv) > 2 else .2
import os
OUT = os.environ.get('OUT'); refused = {n: [] for n, _ in MODELS}
res = {n: [] for n, _ in MODELS}; kept = {n: [] for n, _ in MODELS}; allR = []
print(f'{len(R)} trades · {len(sids)} stratégies · refus {REF:.0%}\n')
print('année  trades  R moyen | ' + ' | '.join(f'{n} : gardés − tous' for n, _ in MODELS[1:]))
for yr in range(2013, 2027):
    te = np.where((ent >= Y(yr)) & (ent < Y(yr + 1)))[0]
    if len(te) < 150: continue
    tr = np.where((ent >= t0) & (ext < Y(yr)))[0]; ref = np.where((ent >= Y(yr - 2)) & (ext < Y(yr)))[0]
    line = f'{yr}  {len(te):6d}  {R[te].mean():+.3f} |'; allR.append(R[te])
    for n, f in MODELS:
        p = f(tr); thr = np.quantile(p(ref), REF); pt = p(te); k = te[pt >= thr]
        res[n].append(R[k].mean() - R[te].mean()); kept[n].append(R[k])
        if yr >= 2024: refused[n] += [f'{sid[i]}:{int(ent[i])}' for i in te[pt < thr]]
        if n != 'hasard': line += f' {R[k].mean() - R[te].mean():+.3f} ({len(k) / len(te):.0%})'.ljust(22) + '|'
    print(line)
A = np.concatenate(allR)
print(f'\nTotal 2013–2026 : R moyen sans IA {A.mean():+.4f} ({len(A)} trades, somme {A.sum():+.0f} R)')
for n, _ in MODELS:
    K = np.concatenate(kept[n]); g = np.array(res[n])
    print(f'  {n:22s} gardés {K.mean():+.4f} R ({len(K)} trades, somme {K.sum():+.0f} R) · mieux que sans IA {np.sum(g > 0)}/{len(g)} années · gain moyen/an {g.mean():+.4f}')
rec = [i for i, y in enumerate(range(2013, 2027)) if y >= 2020]
print('\n2020–2026 seulement :')
for n, _ in MODELS:
    K = np.concatenate([kept[n][i] for i in rec]); A2 = np.concatenate([allR[i] for i in rec])
    print(f'  {n:22s} gardés {K.mean():+.4f} R vs sans IA {A2.mean():+.4f} · somme {K.sum():+.0f} vs {A2.sum():+.0f} R')

if OUT: json.dump(refused, open(OUT, 'w')); print(f'refus écrits → {OUT}')
