# 3e série (09/12/2026) : « un marché en annonce un autre », toutes les paires.
# Meneur : mouvement 9 h 35 → 10 h 30 NY, z sur 60 séances. Suiveur : 10 h 30 → 15 h 55, même sens (ou sens opposé).
# Polygon 5 min nov. 2024 → nov. 2026 : an 1 = choix du sens, an 2 = vérification. Frais 0,02 % par trade.
# Contrôle : combien de paires passent par hasard (signe du meneur tiré au hasard, 20 tirages).
import json, os, math, bisect, random, statistics as stt
from datetime import datetime, date
from zoneinfo import ZoneInfo
R = os.path.join(os.path.dirname(__file__), '..', 'data', 'research'); NY = ZoneInfo('America/New_York')
W = [tuple(map(int, x.split(':'))) for x in os.environ.get('WIN', '9:35,10:30,15:55').split(',')]
CUT = date(2025, 11, 18); COST = 0.02; ZMIN = float(os.environ.get('ZMIN', 1))

def load(name):
    d = json.load(open(os.path.join(R, name)))
    return sorted((b['t'] // 1000 if b['t'] > 1e11 else b['t'], b['c']) for b in d)
def to5(bars):
    agg = {}
    for t, c in bars: agg[t - t % 300] = c
    return sorted(agg.items())
class S:
    def __init__(self, bars): self.t = [b[0] for b in bars]; self.c = [b[1] for b in bars]
    def at(self, ts):
        i = bisect.bisect_right(self.t, ts - 300) - 1
        if i < 0 or ts - 300 - self.t[i] > 900: return None
        return self.c[i]
def ts(d, h, m): return int(datetime(d.year, d.month, d.day, h, m, tzinfo=NY).timestamp())
def ret(s, d, a, b):
    x, y = s.at(ts(d, *a)), s.at(ts(d, *b))
    return None if x is None or y is None else (y / x - 1) * 100

SER = {}
for f in sorted(os.listdir(R)):
    if f.startswith('polygon-') and f.endswith('.json'):
        name = f.split('-')[1].replace('C:', '').replace('X:', '')
        b = load(f); SER[name] = S(to5(b) if '-1m-' in f else b)
gold = json.load(open(os.path.join(R, 'xauusd-5m.json')))
SER['GOLD'] = S(sorted((b[0] // 1000 if b[0] > 1e11 else b[0], b[4]) for b in gold))
TARGETS = ['QQQ', 'SPY', 'IWM', 'DIA', 'GOLD', 'SLV', 'USO', 'UNG', 'CPER', 'TLT', 'EURUSD', 'BTCUSD']
days = sorted({datetime.fromtimestamp(t, NY).date() for t in SER['SPY'].t if datetime.fromtimestamp(t, NY).hour == 10})
print(f'Fenêtres {W}'); print(f'{len(SER)} séries, {len(days)} séances ({days[0]} → {days[-1]})')

lead = {}; tgt = {}
for n, s in SER.items():
    mv = [ret(s, d, W[0], W[1]) for d in days]
    z = []
    for i, v in enumerate(mv):
        prev = [x for x in mv[max(0, i - 60):i] if x is not None]
        z.append(None if v is None or len(prev) < 20 or not stt.pstdev(prev) else v / stt.pstdev(prev))
    lead[n] = z
for n in TARGETS: tgt[n] = [ret(SER[n], d, W[1], W[2]) for d in days]

def tstat(r): return stt.mean(r) / stt.stdev(r) * math.sqrt(len(r)) if len(r) > 2 and stt.stdev(r) else 0
def evalpair(z, y, signs=None):
    a, b = [], []
    for i, d in enumerate(days):
        if z[i] is None or y[i] is None or abs(z[i]) < ZMIN: continue
        sg = (1 if z[i] > 0 else -1) if signs is None else signs[i]
        (a if d < CUT else b).append(sg * y[i])
    if len(a) < 15 or len(b) < 15: return None
    dr = 1 if stt.mean(a) > 0 else -1
    a = [dr * r - COST for r in a]; b = [dr * r - COST for r in b]
    return dr, a, b

res = []
for L in SER:
    for T in TARGETS:
        if L == T: continue
        e = evalpair(lead[L], tgt[T])
        if e: res.append((L, T) + e)
ok = [r for r in res if tstat(r[3]) >= 2 and stt.mean(r[4]) > 0]
print(f'\n{len(res)} paires ; an 1 t ≥ 2 et an 2 > 0 : {len(ok)}')
random.seed(1); nul = []
for k in range(20):
    sg = [random.choice((1, -1)) for _ in days]; c = 0
    for L in SER:
        for T in TARGETS:
            if L == T: continue
            e = evalpair(lead[L], tgt[T], sg)
            if e and tstat(e[1]) >= 2 and stt.mean(e[2]) > 0: c += 1
    nul.append(c)
print(f'Par hasard (signe tiré au sort, 20 tirages) : {stt.mean(nul):.1f} en moyenne, max {max(nul)}')
def fmt(r): return f'{len(r):3d} tr {stt.mean(r):+.3f} %/tr t {tstat(r):+.1f} {sum(x>0 for x in r)/len(r)*100:3.0f} % G'
print('\nPaires retenues (triées par t de l\'an 2) :')
for L, T, dr, a, b in sorted(ok, key=lambda r: -tstat(r[4])):
    print(f'  {L:7s} → {T:6s} {"même sens" if dr > 0 else "sens inverse":12s} an 1 {fmt(a)} | an 2 {fmt(b)}')
print('\nRéférence (suiveur qui suit sa propre 1re heure) :')
for T in TARGETS:
    e = evalpair(lead[T], tgt[T])
    if e: print(f'  {T:6s} {"même" if e[0] > 0 else "inv."} an 1 {fmt(e[1])} | an 2 {fmt(e[2])}')
