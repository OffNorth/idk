# Dollar (EUR/USD) et argent (XAG/USD) 9 h → 10 h NY : d'accord, en désaccord, un seul signal ; or 10 h → 16 h. 2009–2026, bougies 1 h Dukascopy.
import os, json, math, statistics as stt
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'research'); NY = ZoneInfo('America/New_York')
E = {b[0]: b[4] for b in json.load(open(os.path.join(R, 'eurusd-1h.json')))}
A = {b[0]: b[4] for b in json.load(open(os.path.join(R, 'xagusd-1h.json')))}
G = {(b[0] // 1000 if b[0] > 1e11 else b[0]): b[4] for b in json.load(open(os.path.join(R, os.environ.get('GOLD5', 'xauusd-5m.json'))))}
def at(C, size, d, h): return C.get(int(datetime(d.year, d.month, d.day, h, 0, tzinfo=NY).timestamp()) - size)
def mv(C, size, d, a, b):
    x, y = at(C, size, d, a), at(C, size, d, b); return None if None in (x, y) else (y / x - 1) * 100
rows = []; d = date(2009, 3, 1)
while d < date(2026, 11, 20):
    if d.weekday() < 5: rows.append((d, mv(E, 3600, d, 9, 10), mv(A, 3600, d, 9, 10), mv(G, 300, d, 10, 16)))
    d += timedelta(days=1)
def rz(v, n=60):
    o = []
    for i, x in enumerate(v):
        p = [q for q in v[max(0, i - n):i] if q is not None]; s = stt.pstdev(p) if len(p) >= 20 else 0
        o.append(x / s if x is not None and s else None)
    return o
ze = rz([r[1] for r in rows]); za = rz([r[2] for r in rows])
cuts = [(2009, 2014), (2014, 2019), (2019, 2024), (2024, 2027)]
def st(r):
    if len(r) < 3: return f'{len(r):4d} tr —'
    m = stt.mean(r); return f'{len(r):4d} tr {m:+.3f} % t {m / stt.stdev(r) * math.sqrt(len(r)):+.1f}'
def show(lbl, tr): print(f'  {lbl:44s} ' + ' | '.join(st([x for dd, x in tr if lo <= dd.year < hi]) for lo, hi in cuts))
C = 0.01; cat = {k: [] for k in ('accord', 'désaccord (dollar)', 'désaccord (argent)', 'dollar seul', 'argent seul')}
for r, e, a in zip(rows, ze, za):
    if r[3] is None or e is None or a is None: continue
    se = abs(e) >= 1; sa = abs(a) >= 1
    if se and sa:
        if (e > 0) == (a > 0): cat['accord'].append((r[0], math.copysign(1, e) * r[3] - C))
        else: cat['désaccord (dollar)'].append((r[0], math.copysign(1, e) * r[3] - C)); cat['désaccord (argent)'].append((r[0], math.copysign(1, a) * r[3] - C))
    elif se: cat['dollar seul'].append((r[0], math.copysign(1, e) * r[3] - C))
    elif sa: cat['argent seul'].append((r[0], math.copysign(1, a) * r[3] - C))
print('Or 10 h → 16 h selon les signaux 9 h → 10 h (|z| ≥ 1), % par trade frais compris ; tranches 2009–13 | 2014–18 | 2019–23 | 2024–26')
for k, v in cat.items(): show(k, v)
