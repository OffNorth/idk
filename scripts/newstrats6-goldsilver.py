# Écart or − argent (4e série, 10/12/2026), vérifié sur 2009–2026 : or et argent au comptant (or 5 min, argent 1 h Dukascopy).
# Signal : écart des mouvements 9 h → 10 h NY (or − argent), z sur 60 jours. « Contre » : l'or a fait mieux → vendre l'or / acheter l'argent
# de 10 h à 16 h (or 15 h 55). Jambe par jambe, pour savoir d'où vient l'effet (l'or rattrape = g_aglead déjà dans le bot ; l'argent rattrape = nouveau).
import os, math, json, statistics as stt
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'newstrats4-screen.py')).read().split('print(\'Chargement')[0]
g = {'__file__': os.path.abspath(__file__)}; exec(src, g); globals().update({k: v for k, v in g.items() if not k.startswith('__')})
from datetime import date, timedelta
gold = Series([tuple(b[:5]) for b in json.load(open(os.path.join(R, 'xauusd-5m.json')))])
xs = {b[0]: b[4] for b in json.load(open(os.path.join(R, 'xagusd-1h.json')))}
xc = lambda t: xs.get(t - 3600)
CA = float(os.environ.get('COST_AG', 0.04))  # argent : frais par trade (%), plus large que l'or
days = []; d = date(2009, 3, 1)
while d < date(2026, 11, 18):
    if d.weekday() < 5: days.append(d)
    d += timedelta(days=1)
rows = []
for d in days:
    a, b, e = ny_ts(d, 9, 0), ny_ts(d, 10, 0), ny_ts(d, 16, 0)
    s0, s1, s2 = xc(a), xc(b), xc(e)
    g0, g1, g2 = gold.close_at(a), gold.close_at(b), gold.close_at(ny_ts(d, 15, 55))
    if None in (s0, s1, s2, g0, g1, g2): rows.append(None); continue
    rows.append((d, (g1 / g0 - 1) * 100, (s1 / s0 - 1) * 100, (g2 / g1 - 1) * 100, (s2 / s1 - 1) * 100))
sp = rolling_z([None if r is None else r[1] - r[2] for r in rows])
gz = rolling_z([None if r is None else r[1] for r in rows]); sz = rolling_z([None if r is None else r[2] for r in rows])
print(f"{sum(r is not None for r in rows)} jours, tranches : {three([(date(2010,1,1),0)])[:0]}")
for zmin in (1.0, 1.5, 2.0):
    sel = [(r, z, zg, zs_) for r, z, zg, zs_ in zip(rows, sp, gz, sz) if r is not None and z is not None and abs(z) >= zmin]
    sg = lambda z: -1 if z > 0 else 1  # contre : l'or a fait mieux → vendre l'or, acheter l'argent
    print(f'\nécart |z| ≥ {zmin}')
    print(f'  jambe or (vendre si or > argent)     : {three([(r[0], sg(z) * r[3] - COST["gold"]) for r, z, *_ in sel])}')
    print(f'  jambe argent (acheter si or > argent): {three([(r[0], -sg(z) * r[4] - CA) for r, z, *_ in sel])}')
    print(f'  écart (moitié / moitié)             : {three([(r[0], (sg(z) * r[3] - sg(z) * r[4]) / 2 - (COST["gold"] + CA) / 2) for r, z, *_ in sel])}')
    q = [x for x in sel if x[3] is not None and abs(x[3]) < 0.5]
    print(f'  argent seul, quand l\'argent n\'a presque pas bougé (|z argent| < 0,5) : {three([(r[0], -sg(z) * r[4] - CA) for r, z, *_ in q])}')
    q = [x for x in sel if x[2] is not None and abs(x[2]) < 0.5]
    print(f'  or seul, quand l\'or n\'a presque pas bougé (|z or| < 0,5)           : {three([(r[0], sg(z) * r[3] - COST["gold"]) for r, z, *_ in q])}')
    print(f'  argent seul, achats : {three([(r[0], -sg(z) * r[4] - CA) for r, z, *_ in sel if z > 0])}')
    print(f'  argent seul, ventes : {three([(r[0], -sg(z) * r[4] - CA) for r, z, *_ in sel if z < 0])}')
# référence : l'argent qui suit / contre sa propre heure
for zmin in (1.0,):
    print(f'\nréférence argent qui suit sa propre heure |z|≥{zmin} : {three([(r[0], math.copysign(1, z) * r[4] - CA) for r, z in zip(rows, sz) if r is not None and z is not None and abs(z) >= zmin])}')
    print(f'référence or qui suit le mouvement de l\'or |z|≥{zmin} (argent acheté) : {three([(r[0], math.copysign(1, z) * r[4] - CA) for r, z in zip(rows, gz) if r is not None and z is not None and abs(z) >= zmin])}')
# Nouveau par rapport à g_aglead ? Jours où l'argent n'a pas donné de signal (|z argent| < 1) : l'or a bougé seul → l'or revient-il ?
print('\nOr seul (l\'argent sans signal, |z argent| < 1) — ce que g_aglead ne prend pas :')
for zmin in (1.0, 1.5):
    sel = [(r, z) for r, z, zs_ in zip(rows, sp, sz) if r is not None and z is not None and zs_ is not None and abs(z) >= zmin and abs(zs_) < 1]
    print(f'  écart |z| ≥ {zmin}, or joué contre son propre mouvement : {three([(r[0], (-1 if z > 0 else 1) * r[3] - COST["gold"]) for r, z in sel])}')
