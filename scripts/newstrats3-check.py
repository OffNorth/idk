# Vérification des 2 pistes de newstrats3-screen.py (09/12/2026) :
#  A. dollar du début de séance → or jusqu'à la clôture (achats et ventes séparés, base « tous les jours », 6 ans avec EUR/USDT 1 h)
#  B. cassure de la semaine précédente sur l'or (achats et ventes séparés, base « acheter toutes les semaines »)
# Usage : python3 scripts/newstrats3-check.py
import json, os, math, bisect, glob, statistics as stt
from datetime import datetime, timezone, date, timedelta
from zoneinfo import ZoneInfo

R = os.path.join(os.path.dirname(__file__), '..', 'data', 'research')
NY = ZoneInfo('America/New_York')
CG = 0.010  # frais aller-retour or, % du prix

def st(rs):
    if len(rs) < 2: return f'{len(rs):4d} tr          —'
    m = stt.mean(rs); s = stt.stdev(rs); t = m / s * math.sqrt(len(rs)) if s else 0
    return f'{len(rs):4d} tr · {sum(1 for r in rs if r > 0)/len(rs)*100:3.0f} % G · {m:+.3f} %/tr · t {t:+.1f}'

def cut(trades, cuts):
    parts = [[r for d, r in trades if lo <= d < hi] for lo, hi in cuts]
    ok = all(len(p) > 5 and stt.mean(p) > 0 for p in parts)
    return '  |  '.join(st(p) for p in parts) + ('   ✅' if ok else '')

class S:
    def __init__(self, bars, step):
        bars = sorted(bars); self.t = [b[0] for b in bars]; self.b = bars; self.step = step
    def close_at(self, ts, max_age=900):
        i = bisect.bisect_right(self.t, ts - self.step) - 1
        if i < 0 or ts - self.step - self.t[i] > max_age: return None
        return self.b[i][4]

def ny(d, h, m): return int(datetime(d.year, d.month, d.day, h, m, tzinfo=NY).timestamp())

gold = S([tuple(b[:5]) for b in json.load(open(os.path.join(R, 'xauusd-5m.json')))], 300)
eur5 = S([(b['t'], b['o'], b['h'], b['l'], b['c']) for b in json.load(open(os.path.join(R, 'polygon-C:EURUSD-5m-2024-11-18.json')))], 300)
eurh = []
for f in sorted(glob.glob(os.path.join(R, 'EURUSDT-1h-*.json'))):
    eurh += [(b['t'], b['o'], b['h'], b['l'], b['c']) for b in json.load(open(f))]
eurh = S(eurh, 3600)

def zser(v, n=60):
    out = []
    for i, x in enumerate(v):
        p = [y for y in v[max(0, i - n):i] if y is not None]
        out.append(None if x is None or len(p) < 20 or not stt.pstdev(p) else x / stt.pstdev(p))
    return out

def run(lead, days, t_lead0, t_lead1, t_exit, cuts, label):
    rows = []
    for d in days:
        a, b = lead.close_at(ny(d, *t_lead0), 7200), lead.close_at(ny(d, *t_lead1), 7200)
        g0, g1 = gold.close_at(ny(d, *t_lead1)), gold.close_at(ny(d, *t_exit))
        gl0 = gold.close_at(ny(d, *t_lead0))
        rows.append((d, None if None in (a, b) else (b / a - 1) * 100,
                     None if None in (g0, g1) else (g1 / g0 - 1) * 100,
                     None if None in (gl0, g0) else (g0 / gl0 - 1) * 100))
    z = zser([r[1] for r in rows])
    print(f'\n--- {label} ---')
    base = [(d, g - CG) for d, l, g, gl in rows if g is not None]
    print(f'{"base : achat or tous les jours":38s}: {cut(base, cuts)}')
    print(f'{"base : vente or tous les jours":38s}: {cut([(d, -g - CG) for d, l, g, gl in rows if g is not None], cuts)}')
    for zmin in (1.0, 1.5):
        for mode in ('suit', 'écart'):
            for side in (1, -1, 0):
                tr = []
                for (d, l, g, gl), zz in zip(rows, z):
                    if zz is None or g is None or abs(zz) < zmin: continue
                    sg = 1 if zz > 0 else -1
                    if side and sg != side: continue
                    if mode == 'écart' and (gl is None or gl * sg > 0): continue
                    tr.append((d, sg * g - CG))
                nm = {1: 'achats', -1: 'ventes', 0: 'tout'}[side]
                print(f'|z|≥{zmin} {mode:5s} {nm:6s}{"":19s}: {cut(tr, cuts)}')

days2 = sorted({datetime.fromtimestamp(t, NY).date() for t in eur5.t if datetime.fromtimestamp(t, NY).weekday() < 5})
days2 = [d for d in days2 if d >= date(2024, 11, 26)]
C2 = [(date(2024, 11, 1), date(2025, 11, 18)), (date(2025, 11, 18), date(2027, 1, 1))]
run(eur5, days2, (9, 30), (10, 30), (15, 55), C2, 'A. EUR/USD 9 h 30 → 10 h 30, or 10 h 30 → 15 h 55 (Polygon, an 1 | an 2)')

days6 = sorted({datetime.fromtimestamp(t, NY).date() for t in eurh.t if datetime.fromtimestamp(t, NY).weekday() < 5})
C6 = [(date(2020, 9, 1), date(2023, 1, 1)), (date(2023, 1, 1), date(2025, 1, 1)), (date(2025, 1, 1), date(2027, 1, 1))]
run(eurh, days6, (9, 0), (10, 0), (15, 55), C6, 'A bis. EUR/USDT 1 h 9 h → 10 h, or 10 h → 15 h 55 (sept. 2020–22 | 2023–24 | 2025–26)')

# ---------- B ----------
print('\n--- B. Or : cassure de la semaine précédente (stop 0,25 × range, objectif 2 R), achats et ventes séparés ---')
GC3 = [(date(2009, 1, 1), date(2015, 1, 1)), (date(2015, 1, 1), date(2021, 1, 1)), (date(2021, 1, 1), date(2027, 1, 1))]
weeks = {}
for b in gold.b:
    dt = datetime.fromtimestamp(b[0], NY)
    if dt.weekday() == 6 and dt.hour < 18: continue
    weeks.setdefault((dt + timedelta(hours=6)).isocalendar()[:2], []).append((*b, dt))
keys = sorted(weeks)
res = {1: [], -1: []}; base = []; basesh = []
for k0, k1 in zip(keys, keys[1:]):
    pw, cw = weeks[k0], weeks[k1]
    if len(pw) < 500 or len(cw) < 500: continue
    H = max(b[2] for b in pw); L = min(b[3] for b in pw); rng = H - L
    fri = [b for b in cw if b[5].weekday() == 4 and b[5].hour >= 16]
    last = fri[0][4] if fri else cw[-1][4]
    base.append((cw[0][5].date(), (last / cw[0][1] - 1) * 100 - CG))
    basesh.append((cw[0][5].date(), -(last / cw[0][1] - 1) * 100 - CG))
    for side in (1, -1):
        lvl = H if side > 0 else L; entry = None; r = None
        for t, o, h, l, c, dt in cw:
            if entry is None:
                if (side > 0 and h > lvl) or (side < 0 and l < lvl):
                    entry = max(o, lvl) if side > 0 else min(o, lvl)
                    risk = 0.25 * rng; stop = entry - side * risk; tp = entry + side * 2 * risk
                continue
            if (side > 0 and l <= stop) or (side < 0 and h >= stop): r = -risk; break
            if (side > 0 and h >= tp) or (side < 0 and l <= tp): r = 2 * risk; break
            if dt.weekday() == 4 and dt.hour >= 16: r = side * (c - entry); break
        if entry is None: continue
        if r is None: r = side * (cw[-1][4] - entry)
        res[side].append((cw[0][5].date(), r / entry * 100 - CG))
print(f'{"base : achat lundi → vendredi":30s}: {cut(base, GC3)}')
print(f'{"base : vente lundi → vendredi":30s}: {cut(basesh, GC3)}')
print(f'{"cassure du plus haut (achat)":30s}: {cut(res[1], GC3)}')
print(f'{"cassure du plus bas (vente)":30s}: {cut(res[-1], GC3)}')
