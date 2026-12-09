# « Le dollar mène l'or » en trade réel (09/12/2026) : signal EUR/USD de la 1re heure de New York (|z| ≥ seuil sur 60 j),
# or acheté (dollar en baisse) ou vendu (dollar en hausse) à la fin de l'heure, stop fixe en %, objectif en R ou clôture 15 h 55.
# Résultat en R frais compris, gagnants, pire série de pertes, trades par an.
# Usage : python3 scripts/newstrats3-r.py
import json, os, math, bisect, glob, statistics as stt
from datetime import datetime, date
from zoneinfo import ZoneInfo

R = os.path.join(os.path.dirname(__file__), '..', 'data', 'research')
NY = ZoneInfo('America/New_York')
CG = 0.010

gb = sorted(tuple(b[:5]) for b in json.load(open(os.path.join(R, 'xauusd-5m.json'))))
gt = [b[0] for b in gb]
def ny(d, h, m): return int(datetime(d.year, d.month, d.day, h, m, tzinfo=NY).timestamp())

def lead_series(kind):
    if kind == 'poly':
        bars = [(b['t'], b['c']) for b in json.load(open(os.path.join(R, 'polygon-C:EURUSD-5m-2024-11-18.json')))]; step = 300
    else:
        bars = []
        for f in sorted(glob.glob(os.path.join(R, 'EURUSDT-1h-*.json'))): bars += [(b['t'], b['c']) for b in json.load(open(f))]
        step = 3600
    bars.sort(); ts = [b[0] for b in bars]
    def at(t):
        i = bisect.bisect_right(ts, t - step) - 1
        return bars[i][1] if i >= 0 and t - step - ts[i] <= 7200 else None
    return at, sorted({datetime.fromtimestamp(t, NY).date() for t in ts if datetime.fromtimestamp(t, NY).weekday() < 5})

def trade(d, side, t_in, stop_pct, tgt):
    i = bisect.bisect_left(gt, ny(d, *t_in))
    if i >= len(gb) or gb[i][0] - ny(d, *t_in) > 600: return None
    entry = gb[i - 1][4]; risk = entry * stop_pct / 100; cost = entry * CG / 100 / risk
    stop = entry - side * risk; tp = entry + side * tgt * risk if tgt else None; end = ny(d, 15, 55)
    for t, o, h, l, c in gb[i:]:
        if t >= end: return side * (o - entry) / risk - cost
        if (side > 0 and l <= stop) or (side < 0 and h >= stop): return -1 - cost
        if tp and ((side > 0 and h >= tp) or (side < 0 and l <= tp)): return tgt - cost
    return None

def show(tr, cuts):
    out = []
    for lo, hi in cuts:
        rs = [r for d, r in tr if lo <= d < hi]
        if len(rs) < 5: out.append('—'); continue
        yrs = (hi - lo).days / 365.25
        streak = cur = 0
        for r in rs:
            cur = cur + 1 if r < 0 else 0; streak = max(streak, cur)
        out.append(f'{len(rs)/yrs:4.0f}/an · {sum(1 for r in rs if r > 0)/len(rs)*100:3.0f} % G · {stt.mean(rs):+.3f} R · série {streak:2d}')
    ok = all(o != '—' and float(o.split(' R')[0].split('· ')[-1]) > 0 for o in out)
    return '  |  '.join(out) + ('   ✅' if ok else '')

for kind, w0, w1, cuts, label in (
        ('hour', (9, 0), (10, 0), [(date(2020, 9, 1), date(2023, 1, 1)), (date(2023, 1, 1), date(2025, 1, 1)), (date(2025, 1, 1), date(2026, 11, 1))],
         'EUR/USDT 1 h, signal 9 h → 10 h, entrée 10 h (sept. 2020–22 | 2023–24 | 2025–26)'),
        ('poly', (9, 30), (10, 30), [(date(2024, 11, 26), date(2025, 11, 18)), (date(2025, 11, 18), date(2026, 11, 20))],
         'EUR/USD 5 min, signal 9 h 30 → 10 h 30, entrée 10 h 30 (an 1 | an 2)')):
    at, days = lead_series(kind)
    sig = []
    for d in days:
        a, b = at(ny(d, *w0)), at(ny(d, *w1))
        sig.append((d, None if None in (a, b) else (b / a - 1) * 100))
    print(f'\n=== {label} ===')
    for zmin in (1.0, 1.5):
        for stop in (0.4, 0.6, 1.0):
            for tgt in (None, 1, 2):
                tr = []
                for i, (d, r) in enumerate(sig):
                    past = [x for _, x in sig[max(0, i - 60):i] if x is not None]
                    if r is None or len(past) < 20: continue
                    sd = stt.pstdev(past)
                    if not sd or abs(r / sd) < zmin: continue
                    x = trade(d, 1 if r > 0 else -1, w1, stop, tgt)
                    if x is not None: tr.append((d, x))
                print(f'|z|≥{zmin} stop {stop} % {("obj " + str(tgt) + " R") if tgt else "clôture":8s}: {show(tr, cuts)}')
