"""Modèle final avec les mesures de src/aiMarket.js (out/mesures.bin) : python3 final.py <part 0-3> → out/fi_<part>.npz (marche année par année)"""
import os; os.environ.setdefault('OMP_NUM_THREADS', '1'); os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import sys, warnings; warnings.filterwarnings('ignore')
from base import *
from sklearn.ensemble import HistGradientBoostingRegressor as HR
from sklearn.linear_model import Ridge
from sklearn.preprocessing import QuantileTransformer
X = np.fromfile(f'out/mesures{SUF}.bin').reshape(len(R), -1); c3 = np.clip(R, -1.5, 3)
GR = {'us': np.isin(mk, ['nas100', 'spx', 'silver', 'dow']) & (intr == 1), 'gold': (mk == 'gold') & (intr == 1)}
def bornes(tr): q = np.nanquantile(X[tr], [.001, .999], axis=0); q[:, -1] = (-1, 1); return q
GRAINE = int(os.environ.get('GRAINE', '0'))  # autres tirages (arbres, journées) : sert à mesurer ce qui vient du hasard de l'apprentissage
def apprend(tr, a=300):
    """arbres (sans la stratégie : 3 × 120) + droite (mesures en rang + stratégie) ; les bornes et les médianes viennent de l'apprentissage seulement"""
    q = bornes(tr); C = lambda ix: np.clip(X[ix], q[0], q[1]); ms = []
    for s in range(3):
        r = np.random.default_rng(s + 100 * GRAINE); ud = np.unique(day[tr]); ix = tr[np.isin(day[tr], r.choice(ud, int(len(ud) * .7), replace=False))]
        ms.append(HR(max_iter=120, learning_rate=.04, max_leaf_nodes=8, min_samples_leaf=400, l2_regularization=20., max_features=.4, random_state=s + 100 * GRAINE).fit(C(ix), c3[ix]))
    med = np.nanmedian(C(tr), 0); fl = lambda ix: np.where(np.isfinite(C(ix)), C(ix), med); qt = QuantileTransformer(n_quantiles=200, subsample=None).fit(fl(tr)); ids = np.unique(S[tr]); H = lambda ix: np.column_stack([qt.transform(fl(ix)) - .5, (S[ix][:, None] == ids) * .5]); rd = Ridge(alpha=a).fit(H(tr), c3[tr])
    f = lambda ix: (np.mean([m.predict(C(ix)) for m in ms], 0) + rd.predict(H(ix))) / 2; f.pieces = dict(q=q, ms=ms, med=med, qt=qt, ids=ids, rd=rd); return f
if __name__ == '__main__':
    k = int(sys.argv[1]); p = np.full(len(R), np.nan)
    for y in range(2013, 2027)[k::4]:
        for m in GR.values(): te = np.where(m & (yr == y))[0]; p[te] = apprend(np.where(m & (ext < Y(y)))[0])(te)
    np.savez(f'out/fi{GRAINE or ""}{SUF}_{k}.npz', p=p)
