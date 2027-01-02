"""Modèle mis dans le bot : JEU=jeu_px python3 exporter.py → ../../src/aiMarket.json + out/parite.json (prévisions de Python, relues par parite.js)
Appris sur tous les signaux intraday jusqu'à la fin du jeu ; notes (rangs) : prévisions hors échantillon des 2 dernières années, signaux suivis seulement."""
from final import *
import datetime as dt
FIN = float(ext[intr == 1].max()); D0 = FIN - 2 * 365.25 * 86400; out = dict(date=dt.date.today().isoformat(), donnees=dt.datetime.fromtimestamp(FIN, dt.timezone.utc).date().isoformat(), min=.3, groups={}); par = []
rd_ = lambda v, n=6: float(f'%.{n}g' % v)
def arbre(t, poids):
    N_ = t.nodes; return [[rd_(n['value'] * poids)] if n['is_leaf'] else [int(n['feature_idx']), float(n['num_threshold']), int(n['left']), int(n['right']), int(n['missing_go_to_left'])] for n in N_]
for g, m in GR.items():
    # prévisions hors échantillon des deux dernières années : un modèle par année, appris sur avant
    p = np.full(len(R), np.nan); a = dt.datetime.fromtimestamp(D0, dt.timezone.utc).year
    for y in range(a, 2027): te = np.where(m & (yr == y))[0]; p[te] = apprend(np.where(m & (ext < Y(y)))[0])(te)
    f = apprend(np.where(m)[0]); z = f.pieces; ids = z['ids']; names = [str(sids[i]) for i in ids]; qt = z['qt']; rf = np.where(m & (N > 0) & (ent >= D0) & np.isfinite(p))[0]; q = lambda v: [round(float(x), 4) for x in np.quantile(v, np.linspace(0, 1, 101))]
    w = z['rd'].coef_; n = X.shape[1]; ranks = {str(sids[s]): q(p[rf[S[rf] == s]]) for s in np.unique(S[rf]) if (S[rf] == s).sum() >= 60} if g == 'gold' else {'all': q(p[rf])}
    out['groups'][g] = dict(n=int(m.sum()), clip=[[rd_(z['q'][0, j]), rd_(z['q'][1, j])] for j in range(n)], sids=names, base=rd_(np.mean([float(np.ravel(h._baseline_prediction)[0]) for h in z['ms']])), trees=[arbre(t[0], 1 / 3) for h in z['ms'] for t in h._predictors],
        line=dict(bias=rd_(z['rd'].intercept_), w=[rd_(v) for v in w[:n]], sid=[rd_(v * .5) for v in w[n:]], med=[rd_(v) for v in z['med']], q=[[rd_(v) for v in qt.quantiles_[:, j]] for j in range(n)]), ranks=ranks)
    te = np.random.default_rng(1).choice(np.where(m)[0], 3000, replace=False); v = f(te); par += [[g, int(j), str(sid[j]), [None if not np.isfinite(t) else float(t) for t in X[j]], float(c)] for j, c in zip(te, v)]; print(g, m.sum(), 'signaux,', len(rf), 'notes,', len(out['groups'][g]['trees']), 'arbres, prévision moyenne %+.4f' % v.mean())
json.dump([c for g in GR for c in [q for q in par if q[0] == g][:40]], open('../../test/fixtures/ai-market-cases.json', 'w'), separators=(',', ':'))  # relu par test/aiMarket.test.js
s = json.dumps(out, separators=(',', ':')); open('../../src/aiMarket.json', 'w').write(s); json.dump(par, open('out/parite.json', 'w')); print(len(s) // 1024, 'Ko')
