"""Compte crypto 100 € (suite de crypto-acct-research.py) : portefeuille de stratégies sur 11 cryptos, puis feu vert (boosting)
entraîné sur ses propres trades, jugé année par année hors échantillon (modèles entraînés sur les trades finis avant le 1er janvier).
Portefeuille : risque RISK % du compte (réalisé) par trade, levier total plafonné à LEV ×, positions simultanées autorisées."""
import sys, os, pickle, json, numpy as np, pandas as pd, datetime as dt
sys.path.insert(0, os.path.dirname(__file__))
import importlib; R_ = importlib.import_module('crypto-acct-research')
from sklearn.ensemble import HistGradientBoostingRegressor
Y = R_.Y
T = pickle.load(open('data/research/crypto-trades.pkl', 'rb'))
COMBOS = {
    'A  cassure 4 h N20 ±': ['don4h N20 tr5 ±'],
    'B  A + EMA 1 h 24/168 ±': ['don4h N20 tr5 ±', 'ema1h 24/168 ±'],
    'C  A + cassure 1 h N168 ±': ['don4h N20 tr5 ±', 'don1h N168 tr5 ±'],
    'D  A + tendance 20 j (achats)': ['don4h N20 tr5 ±', 'tsmom1d L20 +'],
    'E  A + C + D': ['don4h N20 tr5 ±', 'don1h N168 tr5 ±', 'tsmom1d L20 +'],
}

def portfolio(tr, risk=0.01, lev=5.0, start=100.0, keep=None):
    tr = tr.sort_values('entry')  # index d'origine gardé (keep aligné sur l'ordre reçu)
    ev = sorted([(r.entry, 1, k) for k, r in tr.iterrows()] + [(r.exit, 2 if r.exit <= r.entry else 0, k) for k, r in tr.iterrows()])  # stop dans la bougie d'entrée : après l'entrée
    eq = start; open_ = {}; curve = []; skipped = 0
    for t, typ, k in ev:
        r = tr.loc[k]
        if typ == 1:
            if keep is not None and not keep[k]: continue
            notional = eq * risk / r.riskPct
            if sum(v[1] for v in open_.values()) + notional > lev * eq: skipped += 1; continue
            open_[k] = (eq * risk, notional)
        elif k in open_:
            rk, _ = open_.pop(k); eq += r.R * rk; curve.append((t, eq))
    return curve, skipped

def stats(curve, a, b, start=100.0):
    c = [(t, e) for t, e in curve if a <= t < b]
    if not c: return None
    e0 = next((e for t, e in reversed(curve) if t < a), start); eqs = np.array([e0] + [e for _, e in c])
    yrs = (min(b, c[-1][0]) - a) / (365.25 * 86400); peak = np.maximum.accumulate(eqs)
    return dict(cagr=(eqs[-1] / e0) ** (1 / max(yrs, 1e-9)) - 1, dd=((eqs - peak) / peak).min(), n=len(c), mult=eqs[-1] / e0)

def rdd(tr, keep=None):
    """Somme des R par année (à la sortie) et pire baisse en R (sans intérêts composés), par ordre de sortie."""
    x = tr if keep is None else tr[keep]
    x = x.sort_values('exit'); cum = np.cumsum(x.R.values); dd = (cum - np.maximum.accumulate(np.maximum(cum, 0))).min()
    yr = pd.to_datetime(x.exit, unit='s').dt.year; by = x.R.groupby(yr.values).sum()
    return dd, by

def show(name, curve, skipped):
    s1, s2 = stats(curve, Y(2020), Y(2024)), stats(curve, Y(2024), 1e12)
    print(f"{name:34s} 2020-23 {s1['cagr']:+7.0%}/an, pire baisse {s1['dd']:5.0%} | 2024-26 {s2['cagr']:+6.0%}/an, pire baisse {s2['dd']:5.0%}, ×{s2['mult']:.2f} ({s2['n']} trades, {skipped} refusés levier)")

if __name__ == '__main__':
    print('=== Portefeuille 100 €, risque 1 % par trade, levier total ≤ 5 × ===')
    for nm, vs in COMBOS.items():
        tr = pd.concat([T[v].assign(v=v) for v in vs], ignore_index=True)
        show(nm, *portfolio(tr))
    print('\n=== En R (1 R = le risque d\'un trade), sans intérêts composés : somme par année et pire baisse ===')
    for nm, vs in COMBOS.items():
        tr = pd.concat([T[v].assign(v=v) for v in vs], ignore_index=True); dd, by = rdd(tr)
        print(f"{nm:34s} " + ' '.join(f'{y} {v:+5.0f}' for y, v in by.items()) + f' | pire baisse {dd:.0f} R')
    best = os.environ.get('COMBO', 'A  cassure 4 h N20 ±')
    tr = pd.concat([T[v].assign(v=v) for v in COMBOS[best]], ignore_index=True)
    print(f'\n=== {best} : risque par trade ===')
    for rk in (0.0015, 0.0025, 0.004, 0.005):
        show(f'risque {rk:.1%}', *portfolio(tr, risk=rk))

    # --- Feu vert : caractéristiques au moment du signal (dernière bougie 1 h close avant l'entrée)
    data = {}
    for s in R_.COINS:
        h = R_.load(s, '1h'); h['atr'] = R_.atr(h); c = h.c
        f = R_.funding(s)
        data[s] = dict(t=h.t.values, r24=(c / c.shift(24) - 1).values, r168=(c / c.shift(168) - 1).values, r720=(c / c.shift(720) - 1).values,
                       atrp=(h.atr / c).values, ema=(c / c.ewm(span=800, adjust=False).mean() - 1).values,
                       vz=((h.v - h.v.rolling(168).mean()) / h.v.rolling(168).std()).values,
                       dz=(((2 * h.bv - h.v) / h.v).rolling(24).mean()).values, ft=f.t.values, fr=f.r.values)
    btc = data['BTCUSDT']
    def feats(r):
        d = data[r.sym]; i = np.searchsorted(d['t'], r.entry - 3600, side='right') - 1; j = np.searchsorted(btc['t'], r.entry - 3600, side='right') - 1
        k = np.searchsorted(d['ft'], r.entry, side='right') - 1
        dd = r.dir
        return [dd, d['r24'][i] * dd, d['r168'][i] * dd, d['r720'][i] * dd, d['atrp'][i], d['ema'][i] * dd, d['vz'][i], d['dz'][i] * dd,
                d['fr'][k] * dd if k >= 0 else 0, btc['r168'][j] * dd, btc['r720'][j] * dd, (r.entry // 3600) % 24, (r.entry // 86400 + 4) % 7,
                R_.COINS.index(r.sym), list(COMBOS[best]).index(r.v), r.riskPct]
    X = np.array([feats(r) for r in tr.itertuples()], float); y = np.clip(tr.R.values, -1.5, 4)
    cat = [False] * 13 + [True, True, False]
    pred = np.full(len(tr), np.nan)
    print('\n=== Feu vert (boosting, R attendu), jugé année par année hors échantillon ; refus des 25 % les plus faibles (seuil des 2 ans d\'avant) ===')
    keep = np.ones(len(tr), bool)
    for yr in (2022, 2023, 2024, 2025, 2026):
        te = np.where((tr.entry >= Y(yr)) & (tr.entry < Y(yr + 1)))[0]; trn = np.where(tr.exit < Y(yr))[0]
        m = HistGradientBoostingRegressor(max_iter=200, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=100, l2_regularization=1.0, categorical_features=cat, random_state=0).fit(X[trn], y[trn])
        ref = np.where((tr.entry >= Y(yr - 2)) & (tr.exit < Y(yr)))[0]
        thr = np.quantile(m.predict(X[ref]), 0.25); p = m.predict(X[te]); pred[te] = p; k_ = p >= thr; keep[te] = k_
        print(f'  {yr} : {len(te)} trades, tous {tr.R.values[te].mean():+.3f} R → gardés {tr.R.values[te][k_].mean():+.3f} R ({k_.mean():.0%}), refusés {tr.R.values[te][~k_].mean():+.3f} R')
    oos = tr.entry.values >= Y(2024)
    print(f'  2024-26 : tous {tr.R.values[oos].mean():+.3f} R ({oos.sum()}) → gardés {tr.R.values[oos & keep].mean():+.3f} R ({(oos & keep).sum()})')
    keep_all = keep | (tr.entry.values < Y(2022))
    for nm, kk in (('sans feu vert', None), ('avec feu vert', keep_all)):
        dd, by = rdd(tr, kk); print(f"  {nm:14s} " + ' '.join(f'{y} {v:+5.0f}' for y, v in by.items()) + f' | pire baisse {dd:.0f} R')
    RK = float(os.environ.get('RK', '0.0025'))
    c0, s0 = portfolio(tr, risk=RK); c1, s1 = portfolio(tr, risk=RK, keep=keep_all)
    for nm, c, s in (('sans feu vert', c0, s0), ('avec feu vert', c1, s1)):
        a, b = stats(c, Y(2022), Y(2024)), stats(c, Y(2024), 1e12)
        print(f"  risque {RK:.2%} {nm:14s} 2022-23 {a['cagr']:+6.0%}/an (pire {a['dd']:.0%}) · 2024-26 {b['cagr']:+6.0%}/an (pire {b['dd']:.0%}, ×{b['mult']:.2f})")
    pickle.dump(dict(tr=tr, X=X, keep=keep), open('data/research/crypto-acct-feats.pkl', 'wb'))
