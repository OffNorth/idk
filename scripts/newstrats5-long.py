# Vérification longue d'une paire « meneur → suiveur » en bougies 1 h Dukascopy (scripts/dukascopy-hourly.py).
# Usage : python3 scripts/newstrats5-long.py MENEUR SUIVEUR [H0 H1 H2]   (heures NY : meneur H0 → H1, suiveur H1 → H2)
# ex. python3 scripts/newstrats5-long.py coppercmdusd usa500idxusd 9 10 16 ; « xauusd5m » = or au comptant 5 min.
import os, sys, math, json, statistics as stt
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'research'); NY = ZoneInfo('America/New_York')
L, T = sys.argv[1], sys.argv[2]; H = list(map(int, sys.argv[3:6])) if len(sys.argv) > 5 else [9, 10, 16]
COST = float(os.environ.get('COST', 0.02)); INV = os.environ.get('INV') == '1'
def closes(name):
    if name == 'xauusd5m':
        return {b[0] // 1000 if b[0] > 1e11 else b[0]: b[4] for b in json.load(open(os.path.join(R, os.environ.get('GOLD5', 'xauusd-5m.json'))))}, 300
    return {b[0]: b[4] for b in json.load(open(os.path.join(R, name + '-1h.json')))}, 3600
LC, ls = closes(L); TC, tsz = closes(T)
def at(C, size, d, h):  # clôture de la bougie qui finit à h:00 NY
    t = int(datetime(d.year, d.month, d.day, h, 0, tzinfo=NY).timestamp())
    return C.get(t - size)
rows = []; d = date(2009, 1, 1)
while d < date(2026, 11, 20):
    if d.weekday() < 5:
        a, b = at(LC, ls, d, H[0]), at(LC, ls, d, H[1]); x, y = at(TC, tsz, d, H[1]), at(TC, tsz, d, H[2]); x0 = at(TC, tsz, d, H[0])
        rows.append((d, None if None in (a, b) else (b / a - 1) * 100, None if None in (x, y) else (y / x - 1) * 100,
                     None if None in (x0, x) else (x / x0 - 1) * 100))
    d += timedelta(days=1)
def rz(vals, n=60):
    out = []
    for i, v in enumerate(vals):
        p = [q for q in vals[max(0, i - n):i] if q is not None]
        s = stt.pstdev(p) if len(p) >= 20 else 0
        out.append(v / s if v is not None and s else None)
    return out
zl = rz([r[1] for r in rows]); zt = rz([r[3] for r in rows])
yrs = sorted({r[0].year for r, z in zip(rows, zl) if z is not None and r[2] is not None})
print(f'{L} {H[0]} h → {H[1]} h  ⇒  {T} {H[1]} h → {H[2]} h NY ; {yrs[0]}–{yrs[-1]}, frais {COST} %')
cuts = [(y0, y0 + 5) for y0 in range(yrs[0], yrs[-1] + 1, 5)]
def st(r):
    if len(r) < 3: return f'{len(r):4d} tr —'
    m = stt.mean(r); s = stt.stdev(r); return f'{len(r):4d} tr {m:+.3f} % t {m / s * math.sqrt(len(r)):+.1f} {sum(x > 0 for x in r) / len(r) * 100:3.0f} %G'
def show(lbl, tr):
    parts = [[r for d, r in tr if lo <= d.year < hi] for lo, hi in cuts]
    ok = all(len(p) > 5 and stt.mean(p) > 0 for p in parts)
    print(f'  {lbl:26s} ' + ' | '.join(f'{lo}–{min(hi - 1, yrs[-1])} {st(p)}' for (lo, hi), p in zip(cuts, parts)) + ('  ✅' if ok else ''))
sg = -1 if INV else 1
for zmin in (0.5, 1.0, 1.5, 2.0):
    base = [(r[0], sg * math.copysign(1, z) * r[2] - COST, z, zz) for r, z, zz in zip(rows, zl, zt) if z is not None and r[2] is not None and abs(z) >= zmin]
    print(f'|z| ≥ {zmin}')
    show('tous', [(d, x) for d, x, z, zz in base])
    show('achats', [(d, x) for d, x, z, zz in base if z * sg > 0]); show('ventes', [(d, x) for d, x, z, zz in base if z * sg < 0])
    show('suiveur immobile |z|<0,5', [(d, x) for d, x, z, zz in base if zz is not None and abs(zz) < 0.5])
print('référence : suiveur qui suit sa propre heure')
for zmin in (1.0,):
    show('propre |z|≥1', [(r[0], math.copysign(1, z) * r[2] - COST) for r, z in zip(rows, zt) if z is not None and r[2] is not None and abs(z) >= zmin])
show('suiveur acheté tous les jours', [(r[0], r[2] - COST) for r in rows if r[2] is not None])
