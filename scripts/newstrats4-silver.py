# L'argent mène l'or, sur 2009–2026 (argent au comptant 1 h Dukascopy : scripts/dukascopy-hourly.py XAGUSD 1000 2009-01 2026-11).
# Signal : argent de 9 h à 10 h NY, |z| sur les 60 jours précédents ; or acheté / vendu à 10 h dans le même sens, sortie 15 h 55.
# Variante « écart » : z argent − z or (l'or n'a pas encore suivi). Tranches 2009–14 / 2015–20 / 2021–26.
# Usage : python3 scripts/newstrats4-silver.py
import os, sys, math, bisect, json, statistics as stt
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'newstrats4-screen.py')).read().split('print(\'Chargement')[0]
g = {'__file__': os.path.abspath(__file__)}; exec(src, g); globals().update({k: v for k, v in g.items() if not k.startswith('__')})
from datetime import date, timedelta

gold = Series([tuple(b[:5]) for b in json.load(open(os.path.join(R, os.environ.get('GOLD5', 'xauusd-5m.json'))))])
xag = json.load(open(os.path.join(R, 'xagusd-1h.json')))
xs = {b[0]: b[4] for b in xag}  # clôture de la bougie 1 h qui commence à t
def xag_close(ts):  # clôture de la bougie 1 h terminée à ts
    return xs.get(ts - 3600)

days = []
d = date(2009, 3, 1)
while d < date(2026, 11, 18):
    if d.weekday() < 5: days.append(d)
    d += timedelta(days=1)
rows = []
for d in days:
    a, b = ny_ts(d, 9, 0), ny_ts(d, 10, 0)
    s0, s1 = xag_close(a), xag_close(b)
    g0, g1, g2 = gold.close_at(a), gold.close_at(b), gold.close_at(ny_ts(d, 15, 55))
    if None in (s0, s1, g0, g1, g2): rows.append((d, None, None, None)); continue
    rows.append((d, (s1 / s0 - 1) * 100, (g1 / g0 - 1) * 100, (g2 / g1 - 1) * 100))
sz = rolling_z([r[1] for r in rows]); gz = rolling_z([r[2] for r in rows])
print(f'{sum(1 for r in rows if r[1] is not None)} jours avec argent et or\n')
print('référence, or qui suit sa propre heure 9 h → 10 h :')
for zmin in (1.0, 1.5):
    print(f'  |z|≥{zmin} : {three([(r[0], math.copysign(1, z) * r[3] - COST["gold"]) for r, z in zip(rows, gz) if z is not None and r[3] is not None and abs(z) >= zmin])}')
for zmin in (1.0, 1.5, 2.0):
    base = [(r, z, zg) for r, z, zg in zip(rows, sz, gz) if z is not None and r[3] is not None and abs(z) >= zmin]
    f = lambda xs: [(r[0], math.copysign(1, z) * r[3] - COST['gold']) for r, z, zg in xs]
    print(f'\nargent |z|≥{zmin}')
    print(f'  tous      : {three(f(base))}')
    print(f'  achats    : {three(f([x for x in base if x[1] > 0]))}')
    print(f'  ventes    : {three(f([x for x in base if x[1] < 0]))}')
    print(f'  or |z|<0,5: {three(f([x for x in base if x[2] is not None and abs(x[2]) < 0.5]))}')
    rel = [(r, z - zg) for r, z, zg in zip(rows, sz, gz) if None not in (z, zg, r[3])]
    print(f'  écart z argent − or ≥{zmin} : {three([(r[0], math.copysign(1, x) * r[3] - COST["gold"]) for r, x in rel if abs(x) >= zmin])}')
