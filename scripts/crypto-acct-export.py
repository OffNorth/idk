"""Compte crypto 100 € : trades des 2 stratégies retenues (cassure 4 h N20 dans les 2 sens + tendance 20 jours en achats) sur
11 cryptos, caractéristiques du feu vert, test glissant hors échantillon, puis modèle final exporté pour le bot (src/cryptoAcct.json)
et cas de contrôle pour test/cryptoAcct.test.js (mêmes caractéristiques et même prédiction en JavaScript).
Usage : python3 scripts/crypto-acct-export.py [src/cryptoAcct.json]"""
import sys, os, json, numpy as np, pandas as pd, datetime as dt
sys.path.insert(0, os.path.dirname(__file__))
import importlib; R_ = importlib.import_module('crypto-acct-research'); P_ = importlib.import_module('crypto-acct-portfolio')
from sklearn.ensemble import HistGradientBoostingRegressor
Y = R_.Y
STRATS = [('don4h N20 tr5 ±', 'cx_brk4h'), ('tsmom1d L20 +', 'cx_trend20')]
REFUSE = 0.25
NAMES = ['sens', 'r24', 'r168', 'r720', 'atrp', 'sma720', 'vz', 'dz', 'funding', 'btc168', 'btc720', 'heure', 'jour', 'crypto', 'stratégie', 'risquePct']
CAT = [False] * 13 + [True, True, False]

def feat_series(h):
    """Caractéristiques sur bougies 1 h (même calcul que src/cryptoAcct.js, fenêtres finies)."""
    c = h.c
    tr = np.maximum(h.h - h.l, np.maximum((h.h - c.shift(1)).abs(), (h.l - c.shift(1)).abs()))
    atr = tr.ewm(alpha=1 / 14, adjust=False).mean()
    return dict(t=h.t.values, r24=(c / c.shift(24) - 1).values, r168=(c / c.shift(168) - 1).values, r720=(c / c.shift(720) - 1).values,
                atrp=(atr / c).values, sma=(c / c.rolling(720).mean() - 1).values,
                vz=((h.v - h.v.rolling(168).mean()) / h.v.rolling(168).std(ddof=0)).values, dz=((2 * h.bv - h.v) / h.v).rolling(24).mean().values)

def feats(r, data, fund):
    d = data[r.sym]; btc = data['BTCUSDT']; i = np.searchsorted(d['t'], r.entry - 3600, side='right') - 1; j = np.searchsorted(btc['t'], r.entry - 3600, side='right') - 1
    f = fund[r.sym]; k = np.searchsorted(f.t.values, r.entry, side='right') - 1; dd = r.dir
    return [dd, d['r24'][i] * dd, d['r168'][i] * dd, d['r720'][i] * dd, d['atrp'][i], d['sma'][i] * dd, d['vz'][i], d['dz'][i] * dd,
            f.r.values[k] * dd if k >= 0 else np.nan, btc['r168'][j] * dd, btc['r720'][j] * dd, (r.entry // 3600) % 24, (r.entry // 86400 + 4) % 7,
            R_.COINS.index(r.sym), [s for _, s in STRATS].index(r.sid), r.riskPct]

def gbm():
    return HistGradientBoostingRegressor(max_iter=200, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=100, l2_regularization=1.0, categorical_features=CAT, random_state=0)

if __name__ == '__main__':
    OUT = sys.argv[1] if len(sys.argv) > 1 else 'src/cryptoAcct.json'
    T = P_.T; tr = pd.concat([T[v].assign(sid=s) for v, s in STRATS], ignore_index=True)
    data, fund, raw = {}, {}, {}
    for s in R_.COINS:
        h = R_.load(s, '1h'); raw[s] = h; data[s] = feat_series(h); fund[s] = R_.funding(s)
    X = np.array([feats(r, data, fund) for r in tr.itertuples()], float); y = np.clip(tr.R.values, -1.5, 4)
    keep = np.ones(len(tr), bool)
    print(f'{len(tr)} trades ({", ".join(f"{s} {(tr.sid == s).sum()}" for _, s in STRATS)})\nFeu vert, test glissant (modèle entraîné sur les trades finis avant le 1er janvier, refus des {REFUSE:.0%} les plus faibles, seuil des 2 ans d\'avant) :')
    for yr in (2022, 2023, 2024, 2025, 2026):
        te = np.where((tr.entry >= Y(yr)) & (tr.entry < Y(yr + 1)))[0]; trn = np.where(tr.exit < Y(yr))[0]
        m = gbm().fit(X[trn], y[trn]); ref = np.where((tr.entry >= Y(yr - 2)) & (tr.exit < Y(yr)))[0]
        thr = np.quantile(m.predict(X[ref]), REFUSE); p = m.predict(X[te]); k_ = p >= thr; keep[te] = k_
        print(f'  {yr} : {len(te)} trades, tous {tr.R.values[te].mean():+.3f} R → gardés {tr.R.values[te][k_].mean():+.3f} R ({k_.mean():.0%}), refusés {tr.R.values[te][~k_].mean():+.3f} R')
    keep_all = keep | (tr.entry.values < Y(2022))
    for nm, kk in (('sans feu vert', None), ('avec feu vert', keep_all)):
        dd, by = P_.rdd(tr, kk); print(f"  {nm:14s} " + ' '.join(f'{y_} {v:+5.0f}' for y_, v in by.items()) + f' | pire baisse {dd:.0f} R')
    for rk in (0.0025,):
        for nm, kk in (('sans feu vert', None), ('avec feu vert', keep_all)):
            c, _ = P_.portfolio(tr, risk=rk, keep=kk)
            for a, b, lab in ((Y(2022), Y(2024), '2022-23'), (Y(2024), 1e12, '2024-26')):
                s_ = P_.stats(c, a, b); print(f"  risque {rk:.2%} {nm:14s} {lab} {s_['cagr']:+6.0%}/an, pire baisse {s_['dd']:.0%}, ×{s_['mult']:.2f}")
    # Modèle final : tous les trades
    m = gbm().fit(X, y); pr = m.predict(X); recent = tr.entry.values >= tr.entry.values.max() - 2 * 365 * 86400
    trees = []
    for (p,) in m._predictors:
        n = p.nodes
        trees.append({k: [x.item() for x in n[k]] for k in ('value', 'feature_idx', 'num_threshold', 'missing_go_to_left', 'left', 'right', 'is_leaf', 'is_categorical', 'bitset_idx')})
        trees[-1]['bits'] = p.raw_left_cat_bitsets.tolist()
    # scikit-learn met les colonnes catégorielles en premier dans l'arbre : ordre des colonnes vu par les arbres
    order = [i for i, c in enumerate(CAT) if c] + [i for i, c in enumerate(CAT) if not c]
    model = {'kind': 'gbm-reg', 'base': float(m._baseline_prediction.ravel()[0]), 'trees': trees, 'names': NAMES, 'order': order,
             'coins': [c.replace('USDT', '') for c in R_.COINS], 'sids': [s for _, s in STRATS], 'min': float(np.quantile(pr[recent], REFUSE)), 'refuse': REFUSE,
             'trainedOn': int(len(tr)), 'date': dt.date.today().isoformat(), 'check': 'scripts/crypto-acct-export.py (test glissant 2022–2026)'}
    json.dump(model, open(OUT, 'w'))
    print(f'\nModèle : {len(trees)} arbres, seuil {model["min"]:+.3f} R attendu → {OUT}')
    # Cas de contrôle : 2 trades récents, bougies 1 h brutes (crypto + BTC) et funding, caractéristiques et prédiction attendues
    cases = []
    for idx in tr.index[tr.entry > Y(2026)][[5, 40]]:
        r = tr.loc[idx]; e = r.entry
        win = lambda s: raw[s][(raw[s].t < e) & (raw[s].t >= e - 1000 * 3600)][['t', 'o', 'h', 'l', 'c', 'v', 'bv']].values.tolist()
        f = fund[r.sym]; fr = f.r.values[np.searchsorted(f.t.values, e, side='right') - 1]
        cases.append({'sym': r.sym.replace('USDT', ''), 'sid': r.sid, 'dir': int(r.dir), 'entry': int(e), 'riskPct': float(r.riskPct), 'funding': float(fr),
                      'bars': win(r.sym), 'btc': win('BTCUSDT'), 'x': [None if not np.isfinite(v) else float(v) for v in X[idx]], 'pred': float(m.predict(X[idx:idx + 1])[0])})
    json.dump(cases, open('test/fixtures/crypto-acct-cases.json', 'w'))
