# 4e série (10/12/2026) : familles jamais testées, Polygon 5 min nov. 2024 → nov. 2026 (an 1 = choix du sens, an 2 = vérification).
# F1 rapports EIA (pétrole mercredi 10 h 30, gaz jeudi 10 h 30) : 1re réaction 10 h 30 → 10 h 40, suite 10 h 40 → 15 h 55 (USO / UNG).
# F2 matin → après-midi : mouvement 9 h 35 → 12 h (z sur 60 séances) → même marché 12 h → 15 h 55.
# F3 écart entre deux marchés (QQQ − IWM…) : écart 9 h 35 → 10 h 30 → écart 10 h 30 → 15 h 55 (suivre ou revenir).
# F4 volume de la 1re demi-heure : 9 h 30 → 10 h avec volume ≥ 1,5 × moyenne 20 j → même sens 10 h → 15 h 55.
# Frais 0,02 % par jambe. Contrôle : mêmes tests avec un signe tiré au hasard (combien passent par hasard).
import json, os, math, bisect, random, statistics as stt
from datetime import datetime, date
from zoneinfo import ZoneInfo
R = os.path.join(os.path.dirname(__file__), '..', 'data', 'research'); NY = ZoneInfo('America/New_York')
CUT = date(2025, 11, 18); COST = 0.02
def load(name):
    d = json.load(open(os.path.join(R, name)))
    return sorted((b['t'] // 1000 if b['t'] > 1e11 else b['t'], b['c'], b.get('v', 0)) for b in d)
def to5(bars):
    agg = {}
    for t, c, v in bars:
        k = t - t % 300; o = agg.get(k); agg[k] = (c, (o[1] if o else 0) + v)
    return sorted((k, c, v) for k, (c, v) in agg.items())
class S:
    def __init__(self, bars): self.t = [b[0] for b in bars]; self.c = [b[1] for b in bars]; self.v = [b[2] for b in bars]
    def at(self, ts):
        i = bisect.bisect_right(self.t, ts - 300) - 1
        if i < 0 or ts - 300 - self.t[i] > 900: return None
        return self.c[i]
    def vol(self, a, b):
        i, j = bisect.bisect_left(self.t, a), bisect.bisect_left(self.t, b)
        return sum(self.v[i:j]) if j > i else None
def ts(d, h, m): return int(datetime(d.year, d.month, d.day, h, m, tzinfo=NY).timestamp())
def ret(s, d, a, b):
    x, y = s.at(ts(d, *a)), s.at(ts(d, *b))
    return None if x is None or y is None else (y / x - 1) * 100
SER = {}
for f in sorted(os.listdir(R)):
    if f.startswith('polygon-') and f.endswith('.json'):
        b = load(f); SER[f.split('-')[1].replace('C:', '').replace('X:', '')] = S(to5(b) if '-1m-' in f else b)
g = json.load(open(os.path.join(R, 'xauusd-5m.json')))
SER['GOLD'] = S(sorted((b[0] // 1000 if b[0] > 1e11 else b[0], b[4], 0) for b in g))
days = sorted({datetime.fromtimestamp(t, NY).date() for t in SER['SPY'].t if datetime.fromtimestamp(t, NY).hour == 10})
print(f'{len(SER)} séries, {len(days)} séances ({days[0]} → {days[-1]}), coupure an 1 / an 2 : {CUT}\n')
def zs(vals, look=60, minn=20):
    out = []
    for i, v in enumerate(vals):
        p = [x for x in vals[max(0, i - look):i] if x is not None]
        out.append(None if v is None or len(p) < minn or not stt.pstdev(p) else v / stt.pstdev(p))
    return out
def tstat(r): return stt.mean(r) / stt.stdev(r) * math.sqrt(len(r)) if len(r) > 2 and stt.stdev(r) else 0
TESTS = []  # (nom, [(date, signe, rendement %, coût)])
def add(name, rows): TESTS.append((name, rows))
# F1 EIA
for mk, wd in (('USO', 2), ('UNG', 3)):
    for sub in ('jour EIA', 'autres jours (contrôle)'):
        idx = [i for i, d in enumerate(days) if (d.weekday() == wd) == (sub == 'jour EIA')]
        sig = [ret(SER[mk], days[i], (10, 30), (10, 40)) for i in idx]
        z = zs(sig, 20, 8)
        for zmin in (0.5, 1):
            add(f'F1 {mk} {sub} |z|≥{zmin}', [(days[i], 1 if z[k] > 0 else -1, ret(SER[mk], days[i], (10, 40), (15, 55)), COST) for k, i in enumerate(idx) if z[k] is not None and abs(z[k]) >= zmin])
# F2 matin → après-midi
for mk in ('QQQ', 'SPY', 'IWM', 'DIA', 'GOLD', 'SLV', 'USO', 'TLT', 'EURUSD', 'BTCUSD', 'NVDA', 'TSLA'):
    for (a, b, c) in (((9, 35), (12, 0), (15, 55)), ((9, 35), (13, 0), (15, 55)), ((9, 35), (14, 0), (15, 55))):
        z = zs([ret(SER[mk], d, a, b) for d in days])
        for zmin in (0.5, 1):
            add(f'F2 {mk} {a[0]}h{a[1]:02d}→{b[0]}h → {c[0]}h{c[1]} |z|≥{zmin}', [(d, 1 if z[i] > 0 else -1, ret(SER[mk], d, b, c), COST) for i, d in enumerate(days) if z[i] is not None and abs(z[i]) >= zmin])
# F3 écarts
for A, B in (('QQQ', 'IWM'), ('SPY', 'IWM'), ('QQQ', 'DIA'), ('QQQ', 'SPY'), ('GOLD', 'SLV'), ('SPY', 'TLT'), ('NVDA', 'QQQ')):
    sp = [None if ret(SER[A], d, (9, 35), (10, 30)) is None or ret(SER[B], d, (9, 35), (10, 30)) is None else ret(SER[A], d, (9, 35), (10, 30)) - ret(SER[B], d, (9, 35), (10, 30)) for d in days]
    z = zs(sp)
    for zmin in (1, 1.5):
        rows = []
        for i, d in enumerate(days):
            if z[i] is None or abs(z[i]) < zmin: continue
            ra, rb = ret(SER[A], d, (10, 30), (15, 55)), ret(SER[B], d, (10, 30), (15, 55))
            if ra is None or rb is None: continue
            rows.append((d, 1 if z[i] > 0 else -1, (ra - rb) / 2, COST))  # moitié du capital sur chaque jambe
        add(f'F3 écart {A}−{B} |z|≥{zmin}', rows)
# F4 volume de la 1re demi-heure
for mk in ('QQQ', 'SPY', 'IWM', 'DIA', 'SLV', 'USO', 'TLT', 'NVDA', 'TSLA'):
    s = SER[mk]
    vol = [s.vol(ts(d, 9, 30), ts(d, 10, 0)) for d in days]
    for k in (1.5, 2):
        rows = []
        for i, d in enumerate(days):
            p = [x for x in vol[max(0, i - 20):i] if x]
            if len(p) < 10 or not vol[i] or vol[i] < k * stt.mean(p): continue
            m, r = ret(s, d, (9, 35), (10, 0)), ret(s, d, (10, 0), (15, 55))
            if m is None or r is None or m == 0: continue
            rows.append((d, 1 if m > 0 else -1, r, COST))
        add(f'F4 {mk} volume ≥ {k}× moyenne', rows)
def score(rows, flip=None):
    a = [sg * r for d, sg, r, c in rows if r is not None and d < CUT]; b = [sg * r for d, sg, r, c in rows if r is not None and d >= CUT]
    if len(a) < 12 or len(b) < 12: return None
    dr = 1 if stt.mean(a) > 0 else -1
    c = rows[0][3]
    a = [dr * x - c for x in a]; b = [dr * x - c for x in b]
    return dr, a, b
print(f"{'test':52s} sens   | an 1 : n   %/trade  t    gagn. | an 2 : n   %/trade  t    gagn. | verdict")
passed = []
for name, rows in TESTS:
    r = score(rows)
    if not r: print(f'{name:52s} (trop peu de trades)'); continue
    dr, a, b = r
    ok = stt.mean(a) > 0 and stt.mean(b) > 0 and tstat(b) >= 1.5
    if ok: passed.append(name)
    w = lambda x: sum(v > 0 for v in x) / len(x) * 100
    print(f"{name:52s} {'suit ' if dr > 0 else 'contre'} | {len(a):4d} {stt.mean(a):+7.3f} {tstat(a):+5.1f} {w(a):4.0f} % | {len(b):4d} {stt.mean(b):+7.3f} {tstat(b):+5.1f} {w(b):4.0f} % | {'✅' if ok else ''}")
# hasard : signes tirés au hasard, combien de tests passent (20 tirages)
rnd = random.Random(7); cnt = []
for _ in range(20):
    n = 0
    for name, rows in TESTS:
        rr = [(d, rnd.choice((-1, 1)), r, c) for d, sg, r, c in rows]
        s = score(rr) if rr else None
        if s and stt.mean(s[1]) > 0 and stt.mean(s[2]) > 0 and tstat(s[2]) >= 1.5: n += 1
    cnt.append(n)
print(f'\n{len(passed)} tests passent sur {len(TESTS)} ; par hasard : moyenne {stt.mean(cnt):.1f}, max {max(cnt)} (20 tirages)')
for p in passed: print('  ✅', p)
