# Vérifications de la 2e série du 09/12/2026 : argent / platine / cuivre → or.
# Est-ce plus que la hausse de l'or 2024-26, plus que l'or qui suit sa propre 1re heure, plus que g_usdlead ?
# Usage : python3 scripts/newstrats4-check.py
import os, sys, math, statistics as stt
sys.argv = [sys.argv[0]]
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'newstrats4-screen.py')).read()
src = src.split('# ---------- 1.')[0]  # seulement les outils et les données
g = {'__file__': os.path.abspath(__file__)}
exec(src, g)
globals().update({k: v for k, v in g.items() if not k.startswith('__')})

def zser(s, a, b):
    return rolling_z([ret(s, ny_ts(d, *a), ny_ts(d, *b)) for d in days2])

A, B, E = (9, 35), (10, 30), (15, 55)
gz = zser(gold, A, B)
ez = rolling_z([ret(FX['EURUSD'], ny_ts(d, 9, 0), ny_ts(d, 10, 0)) for d in days2])
gday = [ret(gold, ny_ts(d, *B), ny_ts(d, *E)) for d in days2]

print('=== Référence : or tous les jours 10 h 30 → 15 h 55 (achat), et l\'or qui suit sa propre 1re heure ===')
print('achat tous les jours         :', two([(d, r - COST['gold']) for d, r in zip(days2, gday) if r is not None]))
for zmin in (1.0, 1.5):
    print(f'or suit sa 1re heure |z|≥{zmin} :', two([(d, math.copysign(1, z) * r - COST['gold']) for d, z, r in zip(days2, gz, gday) if z is not None and r is not None and abs(z) >= zmin]))

for s in ('SLV', 'PPLT', 'CPER'):
    mz = zser(MET[s], A, B)
    print(f'\n=== {s} ===')
    for zmin in (1.0, 1.5):
        base = [(d, z, gz0, e, r) for d, z, gz0, e, r in zip(days2, mz, gz, ez, gday) if z is not None and r is not None and abs(z) >= zmin]
        f = lambda rows: [(d, math.copysign(1, z) * r - COST['gold']) for d, z, gz0, e, r in rows]
        print(f'|z|≥{zmin} achats seuls   :', two(f([x for x in base if x[1] > 0])))
        print(f'|z|≥{zmin} ventes seules  :', two(f([x for x in base if x[1] < 0])))
        print(f'|z|≥{zmin} sans signal $  :', two(f([x for x in base if x[3] is None or abs(x[3]) < 1])))
        print(f'|z|≥{zmin} or |z|<0,5     :', two(f([x for x in base if x[2] is not None and abs(x[2]) < 0.5])))
        # métal contre or : le z du métal moins celui de l'or (écart relatif)
        rel = [(d, z - gz0, r) for d, z, gz0, e, r in zip(days2, mz, gz, ez, gday) if None not in (z, gz0, r)]
        print(f'écart z métal − or ≥{zmin} :', two([(d, math.copysign(1, x) * r - COST['gold']) for d, x, r in rel if abs(x) >= zmin]))

# Avec un stop de 0,6 % et en R (comme g_usdlead) ; stop vérifié sur les bougies 5 min de l'or
print('\n=== En R, stop 0,6 %, entrée 10 h 30, sortie 15 h 55 ===')
def r_trade(d, side):
    import bisect
    t0, t1 = ny_ts(d, *B), ny_ts(d, *E)
    e = gold.close_at(t0)
    if e is None: return None
    sl = e * (1 - side * 0.006)
    i = bisect.bisect_left(gold.t, t0); x = None
    while i < len(gold.t) and gold.t[i] < t1 - 300:
        t, o, h, l, c = gold.b[i]
        if (side > 0 and l <= sl) or (side < 0 and h >= sl): x = sl; break
        i += 1
    if x is None: x = gold.close_at(t1)
    if x is None: return None
    return side * (x / e - 1) / 0.006 - COST['gold'] / 0.6
for s in ('SLV', 'PPLT'):
    mz = zser(MET[s], A, B)
    for zmin in (1.0, 1.5):
        tr = [(d, r_trade(d, 1 if z > 0 else -1)) for d, z in zip(days2, mz) if z is not None and abs(z) >= zmin]
        tr = [(d, r) for d, r in tr if r is not None]
        a = [r for d, r in tr if d < CUT]; b = [r for d, r in tr if d >= CUT]
        print(f'{s} |z|≥{zmin} : an 1 {len(a)} tr {stt.mean(a):+.2f} R · an 2 {len(b)} tr {stt.mean(b):+.2f} R')
