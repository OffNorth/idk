#!/usr/bin/env python3
"""7e serie (24/12/2026) : idees jamais testees, Nasdaq 100 et S&P 500 5 min sur 16 ans (avant : 2 ans).
Sens choisi sur 2011-2016 seulement, verifie sur 2017-2021 PUIS 2022-2026. Tout est ferme avant 16 h (seance futures 18 h -> 16 h).
Les journees comptent en unites de volatilite (ecart-type des 60 seances precedentes de la meme fenetre). Frais : 0,015 % aller-retour.
La derive de la fenetre (tendance haussiere) est retiree du score : un achat doit battre « acheter tous les jours a la meme heure ».
Controle : memes tests, signaux de signe tire au hasard."""
import sys, os, numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from newstrats7_data import load
COST = 0.015; rng = np.random.default_rng(7)
D = {k: load(p) for k, p in (('NQ', 'NSXUSD'), ('ES', 'SPXUSD'))}
C, H, L = {}, {}, {}
for k, d in D.items():
    d = d.drop_duplicates('t').copy(); eve = d.hm >= 1080
    day = d.day.where(~eve, d.day + pd.Timedelta(days=1)); day = day.where(day.dt.weekday != 5, day + pd.Timedelta(days=2)); day = day.where(day.dt.weekday != 6, day + pd.Timedelta(days=1))
    d['sd'] = day; d['m'] = np.where(eve, d.hm - 1440, d.hm) + 5; g = d.drop_duplicates(['sd', 'm'], keep='last')
    col = range(-355, 961, 5)
    C[k] = g.pivot(index='sd', columns='m', values='c').reindex(columns=col).ffill(axis=1, limit=6)
    H[k] = g.pivot(index='sd', columns='m', values='h').reindex(columns=col); L[k] = g.pivot(index='sd', columns='m', values='l').reindex(columns=col)
ok = C['NQ'][[180, 570, 600, 720, 900, 955]].notna().all(axis=1) & (C['NQ'][955] != C['NQ'][900])
idx = C['NQ'].index[ok & (C['NQ'].index >= '2011-01-01')].intersection(C['ES'].index)
for X in (C, H, L):
    for k in X: X[k] = X[k].reindex(idx)
yr = idx.year; PER = [(yr <= 2016), (yr >= 2017) & (yr <= 2021), (yr >= 2022)]
def R(k, a, b): return (C[k][b] / C[k][a] - 1) * 100
def z(s): return s / s.rolling(60, min_periods=30).std().shift(1)
pc = {k: C[k][955].shift(1) for k in C}
T = []
def add(n, k, a, b, sig):  # sig : serie signee (0 / NaN = pas de trade), connue a l'heure a
    T.append((n, k, a, b, np.nan_to_num(np.sign(np.asarray(sig, float)))))
def th(s, x): return s.where(s.abs() >= x, 0)
h = lambda m: f'{(m % 1440) // 60}h{m % 60:02d}'
for k in ('NQ', 'ES'):
    o = 'ES' if k == 'NQ' else 'NQ'; full = z(R(k, 570, 955)).shift(1)
    # A nuit : la seance de Londres / d'Asie annonce la suite
    for (a, b) in ((-355, 180), (180, 480), (180, 565), (-355, 565)):
        for (c, e) in ((570, 720), (570, 955), (600, 955), (900, 955)):
            for x in (.5, 1): add(f'A {h(a)}->{h(b)} |z|>={x}', k, c, e, th(z(R(k, a, b)), x))
    for (c, e) in ((180, 300), (180, 565)):
        for x in (.5, 1): add(f'A Asie |z|>={x}', k, c, e, th(z(R(k, -355, 180)), x))
    # B achat de nuit apres une baisse de la veille (pression de fin de seance, « overnight drift »)
    late = z(R(k, 840, 955)).shift(1)
    for (c, e) in ((-355, 180), (120, 180), (120, 240), (-355, 565), (180, 565)):
        for x in (.5, 1):
            add(f'B veille |z|>={x}', k, c, e, th(full, x)); add(f'B fin de veille |z|>={x}', k, c, e, th(late, x))
    # C derniere demi-heure / heure selon la journee (couverture gamma)
    day = lambda m: z(C[k][m] / pc[k] - 1)
    for (c, e) in ((840, 955), (900, 955), (930, 955)):
        for x in (.5, 1, 1.5): add(f'C jour |z|>={x}', k, c, e, th(day(c), x)); add(f'C 1re 1/2 h |z|>={x}', k, c, e, th(z(R(k, 570, 600)), x))
    # D exces a l'ouverture : 1ers 15 / 30 / 60 min
    for m in (585, 600, 630):
        for e in (720, 955):
            for x in (1, 1.5, 2): add(f'D 9h30->{h(m)} |z|>={x}', k, m, e, th(z(R(k, 570, m)), x))
    # E ecart d'ouverture + 1re demi-heure (d'accord / pas d'accord)
    gap = z(C[k][570] / pc[k] - 1); f = z(R(k, 570, 600))
    for e in (720, 955):
        for x in (.3, .7):
            add(f'E gap=1re 1/2h |z|>={x}', k, 600, e, np.where((gap.abs() >= x) & (f.abs() >= x) & (gap * f > 0), f, 0))
            add(f'E gap contre 1re 1/2h |z|>={x}', k, 600, e, np.where((gap.abs() >= x) & (f.abs() >= x) & (gap * f < 0), f, 0))
    # F avance d'un indice sur l'autre (NQ - ES)
    for (a, b) in ((570, 600), (570, 660), (570, 780), (180, 565)):
        rs = z(R(k, a, b)) - z(R(o, a, b)); c = max(b, 570)
        for x in (.4, .8): add(f'F force relative {h(a)}->{h(b)} >={x}', k, c, 955, th(rs, x))
    # G retour du midi : exces du matin repris l'apres-midi
    for x in (1, 1.5, 2): add(f'G 9h30->13h |z|>={x}', k, 780, 955, th(z(R(k, 570, 780)), x)); add(f'G creux de 12h->14h |z|>={x}', k, 840, 955, th(z(R(k, 720, 840)), x))
    # H cloture dans le haut / bas du range de nuit et de la 1re heure
    hi = H[k].loc[:, 575:630].max(axis=1); lo = L[k].loc[:, 575:630].min(axis=1); p = (C[k][630] - lo) / (hi - lo)
    add('H place dans la 1re heure (>.8 / <.2)', k, 630, 955, np.where(p > .8, 1, np.where(p < .2, -1, 0)))
    nh = H[k].loc[:, -355:565].max(axis=1); nl = L[k].loc[:, -355:565].min(axis=1)
    for m in (600, 630):
        q = np.where(C[k][m] > nh, 1, np.where(C[k][m] < nl, -1, 0)); add(f'H sorti du range de nuit a {h(m)}', k, m, 955, q)
    wasup = H[k].loc[:, 575:630].max(axis=1) > nh; wasdn = L[k].loc[:, 575:630].min(axis=1) < nl
    add('H fausse sortie du range de nuit (10h30)', k, 630, 955, np.where(wasup & ~wasdn & (C[k][630] < nh), -1, np.where(wasdn & ~wasup & (C[k][630] > nl), 1, 0)))
    # I jour de la semaine x fenetre (achat ; sens libre)
    for wd, nm in enumerate(('lun', 'mar', 'mer', 'jeu', 'ven')):
        for (c, e) in ((-355, 565), (570, 720), (720, 955)): add(f'I {nm}', k, c, e, np.where(idx.weekday == wd, 1, 0))
def score(k, a, b, s, sign=None):
    r = R(k, a, b); v = (r.rolling(60, min_periods=30).std().shift(1)).values; r = r.values; out = []; pct = []
    good = np.isfinite(r) & np.isfinite(v) & (v > 0)
    for i, p in enumerate(PER):
        m = good & p; base = np.mean(r[m] / v[m]); q = m & (s != 0)
        if q.sum() < 40: return None
        g = s[q] * (r[q] / v[q] - base)
        if i == 0 and sign is None: sign = 1 if g.mean() > 0 else -1
        x = sign * g - COST / v[q]; out.append((q.sum(), x.mean() / x.std() * np.sqrt(len(x)))); y = sign * s[q] * r[q] - COST; pct.append((y.mean(), (y > 0).mean() * 100))
    return sign, out, pct
passes = lambda o: o[0][1] >= 1.5 and o[1][1] >= 1 and o[2][1] >= 1
if __name__ == '__main__':
    print(f'{len(idx)} seances {idx[0].date()} -> {idx[-1].date()}, {len(T)} tests\n'); res = []
    for n, k, a, b, s in T:
        x = score(k, a, b, s)
        if x: res.append((min(t for _, t in x[1]), n, k, a, b, x))
    res.sort(key=lambda r: -r[0]); print(f'{"test":44} {"fenetre":13} sens   | 2011-16 n t %gagn. | 2017-21 | 2022-26 (n, t, %/trade, gagnants)')
    for w, n, k, a, b, (sg, o, p) in res[:45]:
        print(f'{k} {n:41} {h(a)}->{h(b):6} {"suit  " if sg > 0 else "contre"} | ' + ' | '.join(f'{o[i][0]:4d} {o[i][1]:+.1f} {p[i][0]:+.3f} {p[i][1]:.0f}%' for i in range(3)) + ('  PASSE' if passes(o) else ''))
    print('\npassent :', sum(passes(r[5][1]) for r in res), '/', len(res))
    nul = []
    for _ in range(40):
        fl = rng.choice([-1, 1], len(idx)); nul.append(sum(1 for n, k, a, b, s in T if (x := score(k, a, b, np.abs(s) * fl)) and passes(x[1])))
    print('au hasard : moyenne', np.mean(nul), 'max', max(nul))
