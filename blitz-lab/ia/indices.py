"""Indices supplémentaires pour l'IA validatrice, calculés bougie par bougie, connus à l'entrée (clôture de la bougie du signal) → out/indices.npz
Séance : Nasdaq, S&P, argent, Dow = 9 h 30–16 h New York ; or = 18 h (veille) → 17 h. Tout est orienté dans le sens du trade et mesuré en amplitude moyenne d'une journée (14 j)."""
import json, numpy as np, pandas as pd, os, sys
from base import *
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '../..'); CACHE = os.path.join(ROOT, 'data/research')
SES = {'nas100': (570, 960), 'spx': (570, 960), 'silver': (570, 960), 'gold': (-360, 1020)}
def charge(m):
    a = np.fromfile(os.path.join(HERE, f'out/px_{m}.bin' if SUF == '_px' else f'../{m}.bin')).reshape(-1, 5); ny = pd.DatetimeIndex(pd.to_datetime(a[:, 0], unit='s', utc=True)).tz_convert('America/New_York')
    loc = a[:, 0] + np.array((ny.tz_localize(None) - ny.tz_convert('UTC').tz_localize(None)) / np.timedelta64(1, 's')); return a, loc
def seances(m):
    a, loc = charge(m); lo, hi = SES[m]; d = (loc // 86400).astype(int); mi = ((loc % 86400) // 60).astype(int)
    if lo < 0: late = mi >= 1440 + lo; d = d + late; mi = np.where(late, mi - 1440, mi)
    wd = (d + 4) % 7; full = (a, d, mi, wd); k = (mi >= lo) & (mi < hi) & (wd >= 1) & (wd <= 5); return a[k], d[k], mi[k], full
ydaily = lambda s: np.array([[b['t'], b['c']] for b in json.load(open(os.path.join(CACHE, f'yahoo-{s}-1d-all.json'))) if b['c'] and b['c'] > 0], float)
VIX, DXY, TNX = ydaily('_VIX'), ydaily('DX_Y_NYB'), ydaily('_TNX')
def avant(s, t, k=0):  # k-ième clôture journalière connue avant l'instant t
    i = np.searchsorted(s[:, 0] + 86400, t, side='right') - 1 - k; return np.where(i >= 0, s[np.maximum(i, 0), 1], np.nan)
COL = ['min', 'gap', 'depuis_ouv', 'm30', 'ampl', 'ampl_rel', 'pos_veille', 'ret_veille', 'ibs_veille', 'corps_veille', 'el5', 'el20', 'el60', 'el200', 'vol', 'vol_rel', 'nuit_ampl', 'stop_atr', 'ecart_moy', 'bougie', 'vix', 'dvix5', 'dxy5', 'tnx5', 'autre_ind', 'nr']
def marche(m, ix):
    a, d, mi, full = seances(m); ud, st = np.unique(d, return_index=True); en = np.r_[st[1:], len(d)]; n = len(ud)
    o = a[st, 1]; c = a[en - 1, 4]; h = np.maximum.reduceat(a[:, 2], st); l = np.minimum.reduceat(a[:, 3], st); pc = np.r_[np.nan, c[:-1]]
    tr = np.maximum(h, np.nan_to_num(pc, nan=-1)) - np.minimum(l, np.where(np.isnan(pc), 1e18, pc)); s = pd.Series(tr / c); atr = s.rolling(14, min_periods=10).mean().shift(1).to_numpy() * pc; a5 = s.rolling(5).mean().shift(1).to_numpy(); a50 = s.rolling(50, min_periods=30).mean().shift(1).to_numpy()
    # amplitude depuis l'ouverture à chaque bougie, et sa moyenne des 14 séances précédentes à la même heure
    grp = np.repeat(np.arange(n), en - st); hh = pd.Series(a[:, 2]).groupby(grp).cummax().to_numpy(); ll = pd.Series(a[:, 3]).groupby(grp).cummin().to_numpy(); rg = (hh - ll) / a[:, 4]
    lo, hi = SES[m]; slot = (mi - lo) // 5; T = np.full((n, (hi - lo) // 5), np.nan); T[grp, slot] = rg; T = pd.DataFrame(T).ffill(axis=1); TM = T.rolling(14, min_periods=8).mean().shift(1).to_numpy()
    cm = pd.Series(a[:, 4]).groupby(grp).cumsum().to_numpy() / (np.arange(len(d)) - np.repeat(st, en - st) + 1)
    # nuit (Nasdaq, S&P, argent : 18 h → 9 h 30 ; or : 18 h → 3 h)
    fa, fd, fm, fw = full; nd = np.where(fm >= 1080, fd + 1, fd) if lo > 0 else fd; nk = ((fm >= 1080) | (fm < 570)) if lo > 0 else (fm < 180); df = pd.DataFrame({'d': nd[nk], 'h': fa[nk, 2], 'l': fa[nk, 3]}).groupby('d').agg(h=('h', 'max'), l=('l', 'min')); df = df.reindex(ud); nuit = (df.h - df.l).to_numpy()
    rngd = h - l; nr = np.array([np.nan if k < 7 else (rngd[k - 1] <= rngd[k - 7:k - 1].min()) * 1. for k in range(n)])
    pos = {t: k for k, t in enumerate(a[:, 0])}; F = np.full((len(ix), len(COL)), np.nan)
    for q, j in enumerate(ix):
        k = pos.get(ent[j])
        if k is None: continue
        g = grp[k]; A = atr[g]; nu = nuit[g] if lo > 0 or mi[k] + 5 >= 180 else np.nan
        if not A > 0: continue
        sg = side[j]; e = P[j]; m30 = np.nan; i30 = st[g] + 5
        if k >= i30 and i30 < en[g]: m30 = sg * (a[i30, 4] - o[g]) / A
        pr = (e - l[g - 1]) / max(1e-9, h[g - 1] - l[g - 1]); ib = (c[g - 1] - l[g - 1]) / max(1e-9, h[g - 1] - l[g - 1])
        el = [sg * (c[g - 1] - c[g - 1 - z]) / (A * np.sqrt(z)) if g - 1 - z >= 0 else np.nan for z in (5, 20, 60, 200)]
        F[q, :20] = [mi[k] + 5 - lo, sg * (o[g] - c[g - 1]) / A, sg * (e - o[g]) / A, m30, (hh[k] - ll[k]) / A, rg[k] / max(1e-9, TM[g, slot[k]]), pr if sg > 0 else 1 - pr, sg * (c[g - 1] - c[g - 2]) / A if g > 1 else np.nan, ib if sg > 0 else 1 - ib, sg * (c[g - 1] - o[g - 1]) / A, *el, np.log(A / e), a5[g] / a50[g], nu / A, abs(e - SL[j]) / A, sg * (e - cm[k]) / A, sg * (a[k, 4] - a[k, 1]) / A]
        F[q, 25] = nr[g]
    t = ent[ix]; sg = side[ix]; F[:, 20] = avant(VIX, t); F[:, 21] = avant(VIX, t) / avant(VIX, t, 5) - 1; F[:, 22] = sg * (avant(DXY, t) / avant(DXY, t, 5) - 1) * 100; F[:, 23] = sg * (avant(TNX, t) - avant(TNX, t, 5))
    return F, (a, d, mi, pos, o, atr, grp)
if __name__ == '__main__':
    E = np.full((len(ent), len(COL)), np.nan); G = {}
    for m in SES:
        ix = np.where((mk == m) & (intr == 1))[0]; E[ix], G[m] = marche(m, ix); print(m, len(ix), 'sans bougie', int(np.isnan(E[ix, 0]).sum()))
    # l'autre indice (S&P pour le Nasdaq et inversement) : chemin fait depuis l'ouverture, dans le sens du trade
    for m, n2 in (('nas100', 'spx'), ('spx', 'nas100'), ('silver', 'gold')):
        a, d, mi, pos, o, atr, grp = G[n2]
        for j in np.where((mk == m) & (intr == 1))[0]:
            k = pos.get(ent[j])
            if k is not None and atr[grp[k]] > 0: E[j, 24] = side[j] * (a[k, 4] - o[grp[k]]) / atr[grp[k]]
    E = np.clip(E, *np.nanquantile(E, [.001, .999], axis=0)); np.savez_compressed(os.path.join(HERE, f'out/indices{SUF}.npz'), E=E, col=np.array(COL)); print(E.shape, {c: round(float(np.nanmean(E[:, i])), 3) for i, c in enumerate(COL)}); print('manquants %', {c: round(100 * float(np.isnan(E[intr == 1, i]).mean()), 1) for i, c in enumerate(COL)})
