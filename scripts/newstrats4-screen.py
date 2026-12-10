# Recherche de nouvelles stratégies, 2e série du 09/12/2026 : 6 familles jamais testées dans le bot.
# Plusieurs suivent la piste de g_usdlead (un marché qui annonce un autre).
# Intraday Polygon 5 min (nov. 2024 → nov. 2026) : 1re année = choix, 2e = vérification.
# Or au comptant 5 min 2009–2026 : tranches 2009–14 / 2015–20 / 2021–26.
# Résultats en % par trade frais compris (et t de Student) ; un réglage n'est « solide » que s'il est positif partout.
# Usage : python3 scripts/newstrats4-screen.py
import json, os, math, bisect, statistics as stt
from datetime import datetime, timezone, date, timedelta
from zoneinfo import ZoneInfo

R = os.path.join(os.path.dirname(__file__), '..', 'data', 'research')
NY = ZoneInfo('America/New_York')
LDN = ZoneInfo('Europe/London')
COST = {'gold': 0.010, 'qqq': 0.012}


def load_poly(name):
    d = json.load(open(os.path.join(R, name)))
    return [(b['t'], b['o'], b['h'], b['l'], b['c']) for b in d]


class Series:
    def __init__(self, bars):
        bars = sorted(bars); self.t = [b[0] for b in bars]; self.b = bars
    def close_at(self, ts, max_age=900):
        i = bisect.bisect_right(self.t, ts - 300) - 1  # bougie 5 min terminée à ts
        if i < 0 or ts - 300 - self.t[i] > max_age: return None
        return self.b[i][4]


def ny_ts(d, h, m, tz=NY):
    return int(datetime(d.year, d.month, d.day, h, m, tzinfo=tz).timestamp())


def st(rs):
    if len(rs) < 2: return f'{len(rs):4d} tr          —'
    m = stt.mean(rs); s = stt.stdev(rs); t = m / s * math.sqrt(len(rs)) if s else 0
    w = sum(1 for r in rs if r > 0) / len(rs)
    return f'{len(rs):4d} tr · {w*100:3.0f} % G · {m:+.3f} %/tr · t {t:+.1f}'


CUT = date(2025, 11, 18)
def two(trades):
    a = [r for d, r in trades if d < CUT]; b = [r for d, r in trades if d >= CUT]
    ok = len(a) > 5 and len(b) > 5 and stt.mean(a) > 0 and stt.mean(b) > 0
    return f'an 1 {st(a)}  |  an 2 {st(b)}' + ('   ✅' if ok else '')


GOLD_CUTS = [(date(2009, 1, 1), date(2015, 1, 1)), (date(2015, 1, 1), date(2021, 1, 1)), (date(2021, 1, 1), date(2027, 1, 1))]
def three(trades, cuts=GOLD_CUTS):
    parts = [[r for d, r in trades if lo <= d < hi] for lo, hi in cuts]
    ok = all(len(p) > 5 and stt.mean(p) > 0 for p in parts)
    return '  |  '.join(st(p) for p in parts) + ('   ✅' if ok else '')


def rolling_z(vals, n=60):
    out = []
    for i, v in enumerate(vals):
        prev = [x for x in vals[max(0, i - n):i] if x is not None]
        if v is None or len(prev) < 20: out.append(None); continue
        s = stt.pstdev(prev); out.append(v / s if s else None)
    return out


def ret(s, a, b):
    x, y = s.close_at(a), s.close_at(b)
    return None if x is None or y is None else (y / x - 1) * 100


print('Chargement…', flush=True)
gold = Series([tuple(b[:5]) for b in json.load(open(os.path.join(R, os.environ.get('GOLD5', 'xauusd-5m.json'))))])
qqq1 = load_poly('polygon-QQQ-1m-2024-11-18.json')
agg = {}
for t, o, h, l, c in sorted(qqq1):
    k = t - t % 300
    if k in agg: a = agg[k]; agg[k] = (k, a[1], max(a[2], h), min(a[3], l), c)
    else: agg[k] = (k, o, h, l, c)
qqq = Series(list(agg.values()))
FX = {p: Series(load_poly(f'polygon-C:{p}-5m-2024-11-18.json')) for p in ('EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD', 'USDJPY', 'USDCHF', 'USDCAD')}
USD_SIGN = {'EURUSD': -1, 'GBPUSD': -1, 'AUDUSD': -1, 'NZDUSD': -1, 'USDJPY': 1, 'USDCHF': 1, 'USDCAD': 1}  # + = dollar en hausse
MEGA = {s: Series(load_poly(f'polygon-{s}-5m-2024-11-18.json')) for s in ('AAPL', 'MSFT', 'NVDA', 'AMZN', 'META', 'GOOGL', 'AVGO', 'TSLA')}
MET = {s: Series(load_poly(f'polygon-{s}-5m-2024-11-18.json')) for s in ('SLV', 'CPER', 'PPLT')}

days2 = sorted({datetime.fromtimestamp(t, NY).date() for t in qqq.t if datetime.fromtimestamp(t, NY).hour == 10})


# ---------- 1. Panier de 7 devises contre EUR/USD seul (dollar → or) ----------
print('\n=== 1. Dollar → or : panier de 7 devises contre EUR/USD seul (fenêtre g_usdlead 9 h → 10 h, or 10 h → 15 h 55) ===')
def usd_move(d, h0, m0, h1, m1, pairs):
    rs = []
    for p in pairs:
        r = ret(FX[p], ny_ts(d, h0, m0), ny_ts(d, h1, m1))
        if r is None: return None
        rs.append(USD_SIGN[p] * r)
    return stt.mean(rs)

for label, (h0, m0, h1, m1, e0, e1) in {'9 h → 10 h, or jusqu\'à 15 h 55': (9, 0, 10, 0, (10, 0), (15, 55)),
                                         '2e heure 10 h → 11 h, or 11 h → 15 h 55': (10, 0, 11, 0, (11, 0), (15, 55)),
                                         'Londres 3 h → 4 h, or 4 h → 9 h 25': (3, 0, 4, 0, (4, 0), (9, 25))}.items():
    for name, pairs in (('EUR seul', ['EURUSD']), ('panier 7', list(FX)), ('sans EUR (6)', [p for p in FX if p != 'EURUSD'])):
        mv = [usd_move(d, h0, m0, h1, m1, pairs) for d in days2]
        zs = rolling_z(mv)
        for zmin in (1.0, 1.5):
            tr = []
            for d, z in zip(days2, zs):
                if z is None or abs(z) < zmin: continue
                g = ret(gold, ny_ts(d, *e0), ny_ts(d, *e1))
                if g is None: continue
                tr.append((d, -math.copysign(1, z) * g - COST['gold']))  # dollar en hausse → vente d'or
            print(f'{label:42s} {name:13s} |z|≥{zmin} : {two(tr)}')

# 2e heure seulement les jours sans signal à 10 h (trades en plus de g_usdlead)
mv1 = rolling_z([usd_move(d, 9, 0, 10, 0, ['EURUSD']) for d in days2])
mv2 = rolling_z([usd_move(d, 10, 0, 11, 0, ['EURUSD']) for d in days2])
tr = []
for d, z1, z2 in zip(days2, mv1, mv2):
    if z2 is None or abs(z2) < 1 or (z1 is not None and abs(z1) >= 1): continue
    g = ret(gold, ny_ts(d, 11, 0), ny_ts(d, 15, 55))
    if g is not None: tr.append((d, -math.copysign(1, z2) * g - COST['gold']))
print(f'{"2e heure EUR, jours sans signal g_usdlead":42s} {"":13s} |z|≥1.0 : {two(tr)}')


# ---------- 2. Yen et dollar australien (humeur du marché) → Nasdaq ----------
print('\n=== 2. Yen / dollar australien de 9 h 30 à 10 h 30 → QQQ de 10 h 30 à 15 h 55 ===')
for p, risk_on in (('USDJPY', 1), ('AUDUSD', 1), ('USDCHF', 1)):  # USD/JPY en hausse = yen faible = humeur « risque »
    mv = [ret(FX[p], ny_ts(d, 9, 30), ny_ts(d, 10, 30)) for d in days2]
    zs = rolling_z(mv)
    for zmin in (1.0, 1.5):
        for mode, sgn in (('suit', 1), ('contre', -1)):
            tr = []
            for d, z in zip(days2, zs):
                if z is None or abs(z) < zmin: continue
                q = ret(qqq, ny_ts(d, 10, 30), ny_ts(d, 15, 55))
                if q is None: continue
                tr.append((d, sgn * risk_on * math.copysign(1, z) * q - COST['qqq']))
            print(f'{p} |z|≥{zmin} {mode:6s} : {two(tr)}')


# ---------- 3. Or : la bougie des chiffres américains de 8 h 30 ----------
print('\n=== 3. Or : mouvement de 8 h 30 à 8 h 45 NY (chiffres US), |z| sur 60 j → suivi ou retour jusqu\'à 11 h / 15 h 55 ===')
gdays = []
d = date(2009, 3, 1)
while d < date(2026, 11, 20):
    if d.weekday() < 5: gdays.append(d)
    d += timedelta(days=1)
mv = [ret(gold, ny_ts(d, 8, 30), ny_ts(d, 8, 45)) for d in gdays]
zs = rolling_z(mv)
for zmin in (2.0, 3.0):
    for end in ((11, 0), (15, 55)):
        for mode, sgn in (('suit', 1), ('retour', -1)):
            tr = []
            for d, z in zip(gdays, zs):
                if z is None or abs(z) < zmin: continue
                g = ret(gold, ny_ts(d, 8, 45), ny_ts(d, *end))
                if g is not None: tr.append((d, sgn * math.copysign(1, z) * g - COST['gold']))
            print(f'|z|≥{zmin} sortie {end[0]:2d} h {end[1]:02d} {mode:6s} : {three(tr)}')


# ---------- 4. Or : autour du fixing de Londres (10 h 30 et 15 h, heure de Londres) ----------
print('\n=== 4. Or : heure avant / après le fixing de Londres ; sens = moyenne des 250 jours précédents (rien du futur) ===')
for fx_h, fx_m in ((10, 30), (15, 0)):
    for win in ('avant', 'après'):
        rs = []
        for d in gdays:
            f = ny_ts(d, fx_h, fx_m, LDN)
            r = ret(gold, f - 3600, f) if win == 'avant' else ret(gold, f, f + 3600)
            if r is not None: rs.append((d, r))
        raw = three([(d, r) for d, r in rs]).replace('   ✅', '')
        print(f'fixing {fx_h} h {fx_m:02d} {win:5s} brut (achat) : {raw}')
        tr = []
        for i in range(250, len(rs)):
            m = stt.mean(r for _, r in rs[i - 250:i])
            tr.append((rs[i][0], math.copysign(1, m) * rs[i][1] - COST['gold']))
        print(f'fixing {fx_h} h {fx_m:02d} {win:5s} adaptatif     : {three(tr)}')


# ---------- 5. Nasdaq : les 8 grandes valeurs à 10 h ----------
print('\n=== 5. Nasdaq : combien des 8 grandes valeurs vont dans le sens de QQQ de 9 h 30 à 10 h → QQQ de 10 h à 15 h 55 ===')
rows = []
for d in days2:
    q = ret(qqq, ny_ts(d, 9, 35), ny_ts(d, 10, 0))
    ms = [ret(s, ny_ts(d, 9, 35), ny_ts(d, 10, 0)) for s in MEGA.values()]
    q2 = ret(qqq, ny_ts(d, 10, 0), ny_ts(d, 15, 55))
    if q is None or q2 is None or None in ms: continue
    rows.append((d, q, sum(1 for m in ms if m * q > 0), q2))
for lo, hi, mode, sgn in ((8, 8, 'suit', 1), (7, 8, 'suit', 1), (0, 3, 'contre QQQ', -1), (0, 4, 'contre QQQ', -1)):
    tr = [(d, sgn * math.copysign(1, q) * q2 - COST['qqq']) for d, q, n, q2 in rows if lo <= n <= hi and abs(q) > 0.1]
    print(f'{lo}–{hi} sur 8 dans le sens de QQQ (|QQQ| > 0,1 %) → {mode:10s} : {two(tr)}')
tr = [(d, math.copysign(1, q) * q2 - COST['qqq']) for d, q, n, q2 in rows if abs(q) > 0.1]
print(f'{"référence : tous les jours |QQQ| > 0,1 % → suit":52s} : {two(tr)}')


# ---------- 6. Argent, cuivre, platine → or ----------
print('\n=== 6. Argent (SLV), cuivre (CPER), platine (PPLT) de 9 h 30 à 10 h 30, l\'or pas encore suivi → or 10 h 30 → 15 h 55 ===')
for s in MET:
    mv = [ret(MET[s], ny_ts(d, 9, 35), ny_ts(d, 10, 30)) for d in days2]
    gm = [ret(gold, ny_ts(d, 9, 35), ny_ts(d, 10, 30)) for d in days2]
    zs = rolling_z(mv)
    for zmin in (1.0, 1.5):
        for lag in (False, True):
            tr = []
            for d, z, g0 in zip(days2, zs, gm):
                if z is None or g0 is None or abs(z) < zmin: continue
                if lag and g0 * z > 0: continue  # l'or a déjà suivi
                g = ret(gold, ny_ts(d, 10, 30), ny_ts(d, 15, 55))
                if g is not None: tr.append((d, math.copysign(1, z) * g - COST['gold']))
            print(f'{s:4s} |z|≥{zmin} {"or en retard" if lag else "tous       "} : {two(tr)}')
