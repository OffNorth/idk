#!/usr/bin/env python3
"""Verification des 2 idees de newstrats7-screen.py avec stop / objectif reels (barres 5 min, stop avant objectif dans la meme barre), en R."""
import importlib.util, os, sys, numpy as np, pandas as pd
sp = importlib.util.spec_from_file_location('s7', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'newstrats7-screen.py')); m = importlib.util.module_from_spec(sp); sp.loader.exec_module(m)
C, H, L, z, R, idx, pc, PER = m.C, m.H, m.L, m.z, m.R, m.idx, m.pc, m.PER; K = 'NQ'
rng = (R(K, 570, 955)).abs().rolling(20, min_periods=15).mean().shift(1).values  # mouvement moyen d'une seance, %
cols = {c: i for i, c in enumerate(C[K].columns)}; cv, hv, lv = C[K].values, H[K].values, L[K].values
def sim(sig, a, b, ks, tp, cost=.015):
    ia, ib = cols[a], cols[b]; out = np.full(len(idx), np.nan)
    for i in np.flatnonzero(np.nan_to_num(sig)):
        e, s = cv[i, ia], sig[i]
        if not np.isfinite(e) or not np.isfinite(rng[i]): continue
        r = e * rng[i] / 100 * ks; res = None
        for j in range(ia + 1, ib + 1):
            hi, lo = hv[i, j], lv[i, j]
            if not np.isfinite(hi): continue
            if (s > 0 and lo <= e - r) or (s < 0 and hi >= e + r): res = -1; break
            if tp and ((s > 0 and hi >= e + tp * r) or (s < 0 and lo <= e - tp * r)): res = tp; break
        if res is None: res = s * (cv[i, ib] - e) / r
        out[i] = res - e * cost / 100 / r
    return out
def line(n, x):
    p = [x[q][np.isfinite(x[q])] for q in PER]; a = x[np.isfinite(x)]
    print(f'{n:50}' + ' | '.join(f'{len(y):4d} {y.mean():+.2f}R {100*(y>0).mean():.0f}% t{y.mean()/y.std()*len(y)**.5:+.1f}' for y in p)); return a
gap = z(C[K][570] / pc[K] - 1); f = z(R(K, 570, 600))
def g1(x, y, fm=600): ff = z(R(K, 570, fm)); return np.where((gap.abs() >= x) & (ff.abs() >= y) & (gap * ff > 0), np.sign(ff), 0)
def g2(a, x, b=565): return np.where((q := z(R('NQ', a, b)) - z(R('ES', a, b))).abs() >= x, np.sign(q), 0)
if __name__ == '__main__':
    print('nom, puis 2011-16 | 2017-21 | 2022-26 : trades, R moyen, gagnants, t')
    print('\n1) ecart + 1re demi-heure dans le meme sens : seuils'); [line(f'gap {x} / 1re {y}, 10h->{b//60}h{b%60:02d}, stop 0.5', sim(g1(x, y), 600, b, .5, 0)) for x in (.3, .5, .7, 1) for y in (.5, .7, 1) for b in (720, 955)]
    print('\n   stop / objectif (0.7/0.7)'); [line(f'-> {b//60}h{b%60:02d} stop {k} obj {t or "-"}', sim(g1(.7, .7), 600, b, k, t)) for b in (720, 955) for k in (.35, .5, .75) for t in (0, 1, 1.5, 2)]
    print('\n   sens'); s = g1(.7, .7); line('achats ->12h', sim(np.where(s > 0, s, 0), 600, 720, .5, 0)); line('ventes ->12h', sim(np.where(s < 0, s, 0), 600, 720, .5, 0))
    line('entree 5 min plus tard', sim(s, 605, 720, .5, 0)); line('entree 15 min plus tard', sim(s, 615, 720, .5, 0)); line('frais x2', sim(s, 600, 720, .5, 0, .03))
    print('\n2) force relative NQ - ES avant l\'ouverture : seuils'); [line(f'{a//60}h->9h25 >={x} stop .75', sim(g2(a, x), 570, 955, .75, 0)) for a in (60, 120, 180, 240, 360, 480) for x in (.2, .4, .6, .8)]
    print('\n   stop / objectif'); [line(f'stop {k} obj {t or "-"}', sim(g2(180, .4), 570, 955, k, t)) for k in (.5, .75, 1) for t in (0, 1, 1.5, 2)]
    s = g2(180, .4); line('achats', sim(np.where(s > 0, s, 0), 570, 955, .75, 0)); line('ventes', sim(np.where(s < 0, s, 0), 570, 955, .75, 0)); line('entree 9h35', sim(s, 575, 955, .75, 0)); line('entree 10h', sim(s, 600, 955, .75, 0))
    print('\nR total par an'); y = pd.DataFrame({'gap': sim(g1(.7, .7), 600, 720, .5, 0), 'rel': sim(g2(180, .4), 570, 955, .75, 0)}, index=idx); print(y.groupby(idx.year).agg(['count', 'sum']).round(1).T.to_string())
    print('correlation des jours communs', y.dropna().corr().iloc[0, 1].round(2), len(y.dropna()))
