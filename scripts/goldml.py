# Notre propre IA pour l'or (10/12/2026) : modèle d'arbres (gradient boosting) entraîné sur 2009–2026, testé année par année
# sur des données jamais vues (entraînement sur toutes les années d'avant, choix du seuil sur les 2 dernières années d'entraînement).
#
# Moments de décision : toutes les 15 min de 9 h 45 à 15 h NY. Trade possible : achat ou vente au cours de clôture de la bougie 5 min,
# stop à 1 × la volatilité d'une heure (20 derniers jours), objectif 1 R (OBJ_R), sinon sortie à 15 h 55. Frais 0,02 % aller-retour.
# Indices (connus au moment de la décision) : mouvements de l'or sur 5 min → 2 h, depuis l'ouverture, la nuit, la veille ; volatilité ;
# place dans le range du jour et de la veille ; heure, jour ; argent, dollar (EUR/USD), Nasdaq, S&P en 1 h (dernière heure, 2 h, depuis 9 h,
# veille) ; écart argent − or ; tendance 20 jours.
# Usage : python3 scripts/goldml.py   (OBJ_R=2, STOP_K=1.5, COST=0.03 pour les variantes)
import os, sys, json, math, time
import numpy as np
from datetime import datetime, date, timedelta
from zoneinfo import ZoneInfo
from sklearn.ensemble import HistGradientBoostingRegressor

R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'research'); NY = ZoneInfo('America/New_York')
OBJ = float(os.environ.get('OBJ_R', 1)); K = float(os.environ.get('STOP_K', 1)); COST = float(os.environ.get('COST', 0.02))
CACHE = os.environ['CACHE']  # fichier de cache du jeu de données (dossier de travail)
T0 = time.time(); log = lambda *a: print(f'[{time.time() - T0:5.0f}s]', *a, flush=True)

def ts(d, h, m): return int(datetime(d.year, d.month, d.day, h, m, tzinfo=NY).timestamp())

def fix_gold_time(t):
    """data/research/xauusd-5m.json est en avance d'une heure pendant l'heure d'été (vérifié contre l'argent et le dollar 1 h
    Dukascopy, l'argent Polygon et l'or PAXG de Binance, tous en UTC) : heure d'été américaine jusqu'en 2018, européenne depuis 2019.
    Retourne les heures UTC réelles (heure − 1 h pendant ces périodes)."""
    US, EU = ZoneInfo('America/New_York'), ZoneInfo('Europe/London')
    out = t.copy(); day = t // 86400; memo = {}
    for k in np.unique(day):
        dt = datetime.utcfromtimestamp(int(k) * 86400 + 43200)
        z = US if dt.year <= 2018 else EU
        memo[k] = 3600 if datetime.fromtimestamp(int(k) * 86400 + 43200, z).dst().total_seconds() else 0
    out -= np.array([memo[k] for k in day])
    return out

if os.path.exists(CACHE):
    z = np.load(CACHE, allow_pickle=True); X, YL, YS, META, NAMES = z['X'], z['YL'], z['YS'], z['META'], list(z['NAMES'])
    log('cache', CACHE, X.shape)
else:
    g = np.array(json.load(open(os.path.join(R, 'xauusd-5m.json'))), dtype=float)[:, :5]
    g[:, 0] = np.where(g[:, 0] > 1e11, g[:, 0] / 1000, g[:, 0])
    gt = fix_gold_time(g[:, 0].astype(np.int64)); go, gh, gl, gc = g[:, 1], g[:, 2], g[:, 3], g[:, 4]
    idx = {int(t): i for i, t in enumerate(gt)}
    lr = np.diff(np.log(gc), prepend=np.log(gc[0]))
    # volatilité 5 min sur les ~20 derniers jours de cotation (≈ 5 500 bougies)
    W = 5500; cs = np.cumsum(lr); cs2 = np.cumsum(lr * lr)
    def vol5(i):
        a = max(0, i - W); n = i - a
        if n < 1000: return None
        m = (cs[i] - cs[a]) / n; v = (cs2[i] - cs2[a]) / n - m * m
        return math.sqrt(max(v, 1e-12))
    def gat(t):  # clôture de la bougie 5 min terminée à t (qui commence à t − 300), tolérance 15 min
        for k in range(0, 4):
            i = idx.get(t - 300 - 300 * k)
            if i is not None: return i
        return None
    log('or', len(gt), 'bougies')
    H = {}
    for name, f in (('ag', 'xagusd-1h.json'), ('eu', 'eurusd-1h.json'), ('nq', 'usatechidxusd-1h.json'), ('sp', 'usa500idxusd-1h.json')):
        a = json.load(open(os.path.join(R, f))); d = {int(b[0] // 1000 if b[0] > 1e11 else b[0]): b[4] for b in a}
        keys = np.array(sorted(d)); vals = np.array([d[k] for k in keys])
        r1 = np.diff(np.log(vals), prepend=np.log(vals[0]))
        sd = np.array([np.std(r1[max(0, i - 1500):i]) if i > 300 else np.nan for i in range(len(r1))])
        H[name] = (keys, vals, sd)
    def hclose(name, t):  # clôture de la bougie 1 h terminée au plus tard à t, et l'écart-type 1 h à ce moment
        keys, vals, sd = H[name]
        j = np.searchsorted(keys, t - 3600, side='right') - 1
        if j < 0 or t - 3600 - keys[j] > 3 * 3600: return None, None
        return vals[j], sd[j]
    def hret(name, a, b):
        x, _ = hclose(name, a); y, s = hclose(name, b)
        if x is None or y is None or not s or np.isnan(s): return np.nan
        return math.log(y / x) / s  # en écarts-types d'une heure
    days = []; d = date(2009, 4, 15)
    while d <= date(2026, 11, 13):
        if d.weekday() < 5: days.append(d)
        d += timedelta(days=1)
    rows, yl, ys, meta = [], [], [], []
    prev = None  # (open 9 h 30, close 16 h, haut, bas) de la veille
    daily_close = []
    for d in days:
        io, ic = gat(ts(d, 9, 35)), gat(ts(d, 16, 0))
        i_end = gat(ts(d, 15, 55))
        if io is None or ic is None or i_end is None: continue
        o930 = go[io]
        sess = slice(io, ic + 1)
        if prev is not None:
            for hh, mm in [(h, m) for h in range(9, 16) for m in (0, 15, 30, 45) if (h, m) >= (9, 45) and (h, m) <= (15, 0)]:
                T = ts(d, hh, mm); i = gat(T)
                if i is None or i <= io or i >= i_end: continue
                s5 = vol5(i)
                if s5 is None: continue
                E = gc[i]; D = K * s5 * math.sqrt(12) * E  # stop = K × volatilité d'une heure
                if D <= 0: continue
                # trajet après l'entrée jusqu'à 15 h 55
                hi, lo, cl = gh[i + 1:i_end + 1], gl[i + 1:i_end + 1], gc[i_end]
                def path(side):
                    if side > 0: st, tg = lo <= E - D, hi >= E + OBJ * D
                    else: st, tg = hi >= E + D, lo <= E - OBJ * D
                    a = np.argmax(st) if st.any() else 10**9; b = np.argmax(tg) if tg.any() else 10**9
                    if a == 10**9 and b == 10**9: r = side * (cl - E) / D; k = len(hi) - 1
                    elif a <= b: r = -1.0; k = a  # stop d'abord si les deux dans la même bougie
                    else: r = OBJ; k = b
                    return r - COST / 100 * E / D, k
                rL, kL = path(1); rS, kS = path(-1)
                c = lambda j: gc[max(0, i - j)]
                dh, dl = gh[io:i + 1].max(), gl[io:i + 1].min()
                f = [
                    math.log(E / c(1)) / s5, math.log(E / c(3)) / s5, math.log(E / c(6)) / s5, math.log(E / c(12)) / s5, math.log(E / c(24)) / s5,
                    math.log(E / o930) / s5, math.log(o930 / prev[1]) / s5, math.log(prev[1] / prev[0]) / s5,
                    np.std(lr[i - 11:i + 1]) / s5, (dh - dl) / D, (E - dl) / (dh - dl) if dh > dl else 0.5,
                    (E - prev[2]) / D, (E - prev[3]) / D,
                    hh * 60 + mm, d.weekday(), s5 * 1e4,
                    hret('ag', T - 3600, T), hret('ag', T - 7200, T), hret('ag', ts(d, 9, 0), T), hret('ag', ts(d, 9, 0) - 86400, ts(d, 9, 0)),
                    hret('eu', T - 3600, T), hret('eu', T - 7200, T), hret('eu', ts(d, 9, 0), T), hret('eu', ts(d, 9, 0) - 86400, ts(d, 9, 0)),
                    hret('nq', T - 3600, T), hret('nq', ts(d, 9, 0), T), hret('nq', ts(d, 9, 0) - 86400, ts(d, 9, 0)),
                    hret('sp', T - 3600, T), hret('sp', ts(d, 9, 0), T),
                    (math.log(E / daily_close[-20]) / (s5 * math.sqrt(12 * 23 * 20))) if len(daily_close) >= 20 else np.nan,
                ]
                f.append(f[18] - (math.log(E / gc[gat(ts(d, 9, 0))]) / (s5 * math.sqrt(12)) if gat(ts(d, 9, 0)) is not None else np.nan))  # argent − or depuis 9 h
                rows.append(f); yl.append(rL); ys.append(rS); meta.append((d.toordinal(), T, int(gt[i + 1 + kL]) + 300, int(gt[i + 1 + kS]) + 300))
        prev = (o930, gc[ic], gh[sess].max(), gl[sess].min()); daily_close.append(gc[ic])
        if d.day == 1 and d.month == 1: log(d.year, len(rows), 'moments')
    NAMES = ['or 5m', 'or 15m', 'or 30m', 'or 1h', 'or 2h', 'or depuis 9h30', 'or nuit', 'or veille', 'vol 1h / vol 20j', 'range jour / stop',
             'place dans le range du jour', 'vs plus haut veille', 'vs plus bas veille', 'heure', 'jour', 'vol 5m', 'argent 1h', 'argent 2h',
             'argent depuis 9h', 'argent veille', 'dollar 1h', 'dollar 2h', 'dollar depuis 9h', 'dollar veille', 'nasdaq 1h', 'nasdaq depuis 9h',
             'nasdaq veille', 's&p 1h', 's&p depuis 9h', 'or 20 jours', 'argent − or depuis 9h']
    X = np.array(rows, dtype=float); YL = np.array(yl); YS = np.array(ys); META = np.array(meta, dtype=np.int64)
    np.savez(CACHE, X=X, YL=YL, YS=YS, META=META, NAMES=np.array(NAMES))
    log('jeu de données', X.shape)

years = np.array([date.fromordinal(int(o)).year for o in META[:, 0]])
def model():
    return HistGradientBoostingRegressor(max_iter=250, learning_rate=0.04, max_leaf_nodes=15, min_samples_leaf=400, l2_regularization=1.0, random_state=1)
def trade(sel, pL, pS, thr):
    """Une position à la fois : au 1er moment libre où la meilleure prévision dépasse le seuil, achat ou vente, jusqu'à sa sortie."""
    out = []; busy = 0
    for k in sel:
        T = META[k, 1]
        if T < busy: continue
        if max(pL[k], pS[k]) <= thr: continue
        if pL[k] >= pS[k]: out.append((k, 1, YL[k])); busy = META[k, 2]
        else: out.append((k, -1, YS[k])); busy = META[k, 3]
    return out
def stats(rs):
    rs = np.array(rs)
    if len(rs) < 2: return f'{len(rs):4d} tr'
    return f'{len(rs):4d} tr · {np.mean(rs > 0) * 100:3.0f} % G · {rs.mean():+.3f} R/tr · Σ {rs.sum():+6.1f} R · t {rs.mean() / rs.std() * math.sqrt(len(rs)):+4.1f}'
log(f'{len(X)} moments, objectif {OBJ} R, stop {K} × vol 1 h, frais {COST} %')
print(f'référence (tous les moments, sans modèle) : achat {YL.mean():+.3f} R, vente {YS.mean():+.3f} R par trade\n')
allp = np.full(len(X), np.nan); allq = np.full(len(X), np.nan); summary = []; imp = None
THR = [0.0, 0.03, 0.06, 0.1, 0.15, 0.2, 0.3]
for Y in range(2015, 2027):
    tr = np.where((years < Y) & (years >= 2010))[0]; te = np.where(years == Y)[0]
    if not len(te): continue
    # seuil choisi sur les 2 dernières années d'entraînement (modèle entraîné sur les années d'avant)
    fit = np.where(years[tr] < Y - 2)[0]; val = np.where(years[tr] >= Y - 2)[0]
    mL, mS = model().fit(X[tr[fit]], YL[tr[fit]]), model().fit(X[tr[fit]], YS[tr[fit]])
    vL = np.full(len(X), np.nan); vS = np.full(len(X), np.nan); vL[tr[val]] = mL.predict(X[tr[val]]); vS[tr[val]] = mS.predict(X[tr[val]])
    best = max(THR, key=lambda th: sum(r for _, _, r in trade(tr[val], vL, vS, th)))
    mL, mS = model().fit(X[tr], YL[tr]), model().fit(X[tr], YS[tr])
    allp[te] = mL.predict(X[te]); allq[te] = mS.predict(X[te])
    t = trade(te, allp, allq, best); rs = [r for *_, r in t]
    summary.append((Y, best, t))
    print(f'{Y} · seuil {best:.2f} · {stats(rs)} · achats {sum(1 for _, s, _ in t if s > 0)} / ventes {sum(1 for _, s, _ in t if s < 0)}', flush=True)
allt = [x for *_, t in summary for x in t]; rs = np.array([r for *_, r in allt])
print(f'\nTOTAL 2015–2026 (jamais vu à l\'entraînement) : {stats(rs)}')
ys_ = {Y: [r for *_, r in t] for Y, _, t in summary}
print('années positives :', sum(1 for v in ys_.values() if v and np.mean(v) > 0), '/', len(ys_))
for a, b in ((2015, 2018), (2019, 2022), (2023, 2026)):
    print(f'  {a}–{b} : {stats([r for Y, v in ys_.items() if a <= Y <= b for r in v])}')
# hasard : mêmes moments d'entrée, sens tiré au hasard
rng = np.random.default_rng(3); rr = []
for _ in range(200):
    rr.append(np.mean([YL[k] if rng.random() < 0.5 else YS[k] for k, _, _ in allt]))
print(f'mêmes moments, sens au hasard (200 tirages) : {np.mean(rr):+.3f} R/tr (95 % entre {np.percentile(rr, 2.5):+.3f} et {np.percentile(rr, 97.5):+.3f})')
# seuils fixes (pour voir si le résultat tient sans le choix du seuil)
te = np.where(years >= 2015)[0]
for th in THR:
    print(f'  seuil fixe {th:.2f} : {stats([r for *_, r in trade(te, allp, allq, th)])}')
# heures des trades
hrs = {}
for k, s, r in allt: hrs.setdefault(META[k, 1] // 3600 % 24, []).append(r)
print('par heure UTC :', ' '.join(f'{h}h {np.mean(v):+.2f}({len(v)})' for h, v in sorted(hrs.items())))
# importance des indices (permutation sur 2023–2026, prévision achat)
from sklearn.inspection import permutation_importance
tr = np.where((years < 2023) & (years >= 2010))[0]; te = np.where(years >= 2023)[0]
m = model().fit(X[tr], YL[tr])
pi = permutation_importance(m, X[te], YL[te], n_repeats=3, random_state=0, scoring='r2')
order = np.argsort(-pi.importances_mean)[:10]
print('indices les plus utiles (achat, test 2023–2026) :', ', '.join(f'{NAMES[i]} {pi.importances_mean[i] * 1000:+.1f}' for i in order))
