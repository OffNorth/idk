"""Modèle final de l'IA « boosting » (scripts/ai-gbm.py, version « gagnant », 20 % refusés) entraîné sur tous les trades,
exporté en JSON pour le bot (src/aiGbm.js) : arbres, catégories (stratégie, marché), seuil. Vérifie que src/aiGbm.js
redonne les mêmes probabilités. Usage : python3 scripts/ai-gbm-export.py data/research/ai-trades.json src/aiGbm.json"""
import json, sys, os, subprocess, numpy as np, datetime as dt
from sklearn.ensemble import HistGradientBoostingClassifier
D = json.load(open(sys.argv[1])); rows = D['rows']; OUT = sys.argv[2]
ent = np.array([r[0] for r in rows]); sid = [r[3] for r in rows]; mk = [r[2] for r in rows]
R = np.array([r[6] for r in rows]); W = np.array([r[7] for r in rows]); X = np.array([r[8] for r in rows], float)
sids = sorted(set(sid)); mks = sorted(set(mk))
# EXTRA=data/research/ai-extra.json : indices en plus (annonces, signaux du jour) ; IT / LEAVES / MINLEAF / REFUSE : réglages
EX = np.array(json.load(open(os.environ['EXTRA']))['rows'], float) if os.environ.get('EXTRA') else np.zeros((len(rows), 0))
EXN = json.load(open(os.environ['EXTRA']))['names'] if os.environ.get('EXTRA') else []
X = np.column_stack([X, EX])
IT, LEAVES, MINLEAF, REF = int(os.environ.get('IT', 200)), int(os.environ.get('LEAVES', 15)), int(os.environ.get('MINLEAF', 200)), float(os.environ.get('REFUSE', .2))
XC = np.column_stack([X, [sids.index(s) for s in sid], [mks.index(m) for m in mk]])
t0 = dt.datetime(2009, 1, 1, tzinfo=dt.timezone.utc).timestamp() + 60 * 86400
tr = ent >= t0
cat = [False] * X.shape[1] + [True, True]
m = HistGradientBoostingClassifier(max_iter=IT, learning_rate=.05, max_leaf_nodes=LEAVES, min_samples_leaf=MINLEAF, l2_regularization=1., categorical_features=cat, random_state=0)
m.fit(XC[tr], W[tr], sample_weight=np.clip(np.abs(R[tr]), .25, 3))
recent = ent >= ent.max() - 2 * 365 * 86400
pr = m.predict_proba(XC)[:, 1]
trees = []
for (p,) in m._predictors:
    n = p.nodes
    trees.append({k: [x.item() for x in n[k]] for k in ('value', 'feature_idx', 'num_threshold', 'missing_go_to_left', 'left', 'right', 'is_leaf', 'is_categorical', 'bitset_idx')})
    trees[-1]['bits'] = p.raw_left_cat_bitsets.tolist()
model = {'kind': 'gbm', 'base': float(m._baseline_prediction.ravel()[0]), 'trees': trees, 'sids': sids, 'markets': mks, 'names': D['names'] + EXN + ['stratégie', 'marché'], 'extra': len(EXN), 'params': [IT, LEAVES, MINLEAF],
         'min': float(np.quantile(pr[recent], REF)), 'refuse': REF, 'trainedOn': int(tr.sum()), 'date': dt.date.today().isoformat(),
         'check': 'scripts/ai-gbm.py : test glissant 2013–2026 et Monte Carlo des comptes, docs/ai-gbm-2026-12-10.txt'}
json.dump(model, open(OUT, 'w'), separators=(',', ':'))
# vérification : mêmes probabilités côté JavaScript
idx = np.random.default_rng(0).choice(len(rows), 300, replace=False)
sample = [{'x': X[i].tolist(), 'sid': sid[i], 'market': mk[i]} for i in idx]
js = subprocess.run(['node', '-e', "const g=require('./src/aiGbm');const s=JSON.parse(require('fs').readFileSync(0,'utf8'));const m=g.load(process.argv[1]);console.log(JSON.stringify(s.map(r=>g.predict(m,r.x,r.sid,r.market))))", OUT], input=json.dumps(sample), capture_output=True, text=True)
pj = np.array(json.loads(js.stdout)); diff = np.abs(pj - pr[idx]).max()
print(f'{len(trees)} arbres · seuil {model["min"]:.4f} ({REF:.0%} des 2 dernières années refusés) · écart JS / Python max {diff:.2e}')
assert diff < 1e-9, js.stderr
