"""IA qui trade elle-même (pas un filtre) : chaque soir, pour 8 marchés (Nasdaq 100, S&P 500, Russell 2000, Dow, or, argent, pétrole,
euro), un modèle de gradient boosting prédit le rendement du lendemain (en écarts types) ; achat si la prévision dépasse +seuil,
vente si elle passe sous −seuil, rien sinon. Entrée à la clôture, sortie à la clôture suivante, frais 0,02 % par sens.
Indices : rendements 1/2/5/10/20 j, écart aux moyennes 20/50/200 j, RSI 2 et 14, volatilité 5/20 j, jour de semaine,
VIX, taux 10 ans, dollar, et les rendements des 7 autres marchés LA VEILLE (pas le jour même : clôtures à des heures différentes).
Test glissant 2013–2026 : chaque année jugée par un modèle entraîné sur les années d'avant ; seuil choisi sur les 2 années d'avant."""
import json, numpy as np, pandas as pd, warnings; warnings.filterwarnings('ignore')
from sklearn.ensemble import HistGradientBoostingRegressor
R = 'data/research/yahoo-{}-1d-all.json'
TR = {'nas100': '_NDX', 'spx': '_GSPC', 'russell': '_RUT', 'dow': '_DJI', 'gold': 'GC_F', 'silver': 'SI_F', 'oil': 'CL_F', 'eurusd': 'EURUSD_X'}
AUX = {'vix': '_VIX', 'tnx': '_TNX', 'dxy': 'DX_Y_NYB'}
def load(sym):
    d = pd.DataFrame(json.load(open(R.format(sym))))
    d['date'] = pd.to_datetime(d.t, unit='s').dt.normalize(); return d.drop_duplicates('date').set_index('date')[['o', 'h', 'l', 'c']].dropna()
P = {k: load(v) for k, v in {**TR, **AUX}.items()}
idx = P['spx'].index[P['spx'].index >= '2005-01-01']
C = pd.DataFrame({k: P[k].c for k in P}).reindex(idx).ffill(limit=3)
rets = np.log(C[list(TR)]).diff()
rows = []
for m in TR:
    c = C[m]; r = rets[m]; vol = r.rolling(20).std()
    f = pd.DataFrame(index=idx)
    for n in (1, 2, 5, 10, 20): f[f'r{n}'] = (np.log(c) - np.log(c.shift(n))) / (vol * np.sqrt(n))
    for n in (20, 50, 200): f[f'sma{n}'] = (c / c.rolling(n).mean() - 1) / vol
    for n in (2, 14):
        up = r.clip(lower=0).ewm(alpha=1 / n).mean(); dn = (-r.clip(upper=0)).ewm(alpha=1 / n).mean(); f[f'rsi{n}'] = up / (up + dn + 1e-12)
    f['vol5_20'] = r.rolling(5).std() / vol; f['vol20'] = np.log(vol); f['dow'] = idx.dayofweek
    f['vix'] = np.log(C.vix); f['vix5'] = np.log(C.vix).diff(5); f['tnx5'] = C.tnx.diff(5); f['dxy5'] = np.log(C.dxy).diff(5)
    for o in TR:
        if o != m: f[f'x_{o}'] = (rets[o] / rets[o].rolling(20).std()).shift(1)  # la veille seulement
    f['y'] = r.shift(-1) / vol  # rendement du lendemain en écarts types
    f['ret'] = r.shift(-1); f['m'] = list(TR).index(m); f['mk'] = m
    rows.append(f)
F = pd.concat(rows).dropna(subset=['y', 'r20', 'sma200', 'vix'])
F = F[F.index >= '2008-01-01']
feats = [c for c in F.columns if c not in ('y', 'ret', 'mk')]; cat = [c == 'm' for c in feats]
COST = 0.0002 * 2
def model(tr):
    return HistGradientBoostingRegressor(max_iter=300, learning_rate=.03, max_leaf_nodes=15, min_samples_leaf=300, l2_regularization=1., categorical_features=cat, random_state=0).fit(F.loc[tr, feats], F.loc[tr, 'y'].clip(-4, 4))
def pnl(pred, ret, thr): pos = np.sign(pred) * (np.abs(pred) > thr); return pos * ret - np.abs(pos) * COST, pos
yrs = range(2013, 2027); out = []
print('année · trades · gain moyen par trade (après frais) · gagnants · somme (% cumulés, tous marchés)')
for yr in yrs:
    te = (F.index.year == yr); tr = (F.index.year < yr) & (F.index < pd.Timestamp(f'{yr}-01-01') - pd.Timedelta(days=2))
    va = (F.index.year >= yr - 2) & (F.index.year < yr)
    m_va = model(tr & (F.index.year < yr - 2)); pv = m_va.predict(F.loc[va, feats])
    best = max((.0, .05, .1, .15, .2, .3), key=lambda th: pnl(pv, F.loc[va, 'ret'].values, th)[0].sum())  # seuil choisi sur les 2 années d'avant
    m = model(tr); p = m.predict(F.loc[te, feats]); g, pos = pnl(p, F.loc[te, 'ret'].values, best)
    t = g[pos != 0]; out.append((yr, t, best, F.loc[te, 'mk'].values[pos != 0], F.loc[te, 'ret'].values))
    print(f'{yr} · seuil {best:.2f} · {len(t):5d} trades · {t.mean() * 100:+.3f} % · {np.mean(t > 0):.0%} · somme {t.sum() * 100:+.1f} %', flush=True)
A = np.concatenate([o[1] for o in out]); pos_years = sum(o[1].sum() > 0 for o in out)
print(f'\nTOTAL 2013–2026 : {len(A)} trades · {A.mean() * 100:+.4f} % par trade · t {A.mean() / A.std() * np.sqrt(len(A)):+.1f} · années positives {pos_years}/{len(out)}')
mk = np.concatenate([o[3] for o in out])
for k in TR: s = A[mk == k]; print(f'  {k:8s} {len(s):5d} trades · {s.mean() * 100:+.4f} % · t {s.mean() / (s.std() + 1e-12) * np.sqrt(len(s)):+.1f}')
rng = np.random.default_rng(0); R0 = np.concatenate([o[4] for o in out]); R0 = R0[~np.isnan(R0)]
rand = [(np.sign(rng.standard_normal(len(R0))) * R0 - COST).mean() for _ in range(200)]
print(f'Repère : sens au hasard tous les jours {np.mean(rand) * 100:+.4f} % par trade (95 % entre {np.percentile(rand, 2.5) * 100:+.4f} et {np.percentile(rand, 97.5) * 100:+.4f}) ; toujours acheteur {(R0 - COST).mean() * 100:+.4f} %')
