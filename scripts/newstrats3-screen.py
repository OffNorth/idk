# Recherche de nouvelles stratégies (09/12/2026) : 7 familles jamais testées dans le bot.
# Intraday (Polygon 5 min / 1 min, nov. 2024 → nov. 2026) : 1re année = choix, 2e = vérification.
# Or au comptant 5 min 2009–2026 : tranches 2009–14 / 2015–20 / 2021–26. Journalier Yahoo : 2000–09 / 2010–19 / 2020–26.
# Résultats en % par trade frais compris (et t de Student) ; un réglage n'est « solide » que s'il est positif partout.
# Usage : python3 scripts/newstrats3-screen.py
import json, os, math, bisect, statistics as stt
from datetime import datetime, timezone, date, timedelta
from zoneinfo import ZoneInfo

R = os.path.join(os.path.dirname(__file__), '..', 'data', 'research')
NY = ZoneInfo('America/New_York')
COST = {'gold': 0.010, 'qqq': 0.012, 'spread': 0.05}  # aller-retour en % du prix

def load_poly(name):
    d = json.load(open(os.path.join(R, name)))
    return [(b['t'], b['o'], b['h'], b['l'], b['c']) for b in d]

def load_gold():
    d = json.load(open(os.path.join(R, 'xauusd-5m.json')))
    return [(b[0], b[1], b[2], b[3], b[4]) for b in d]

def load_daily(name):
    d = json.load(open(os.path.join(R, name)))
    out = {}
    for b in d:
        if b.get('c') is None: continue
        out[datetime.fromtimestamp(b['t'], timezone.utc).date()] = b['c']
    return out

class Series:
    """Prix au plus tard à un instant donné (dernière clôture connue)."""
    def __init__(self, bars):
        bars = sorted(bars); self.t = [b[0] for b in bars]; self.b = bars
    def close_at(self, ts, max_age=900):
        i = bisect.bisect_right(self.t, ts - 300) - 1  # bougie 5 min terminée à ts
        if i < 0 or ts - 300 - self.t[i] > max_age: return None
        return self.b[i][4]
    def open_at(self, ts, max_age=900):
        i = bisect.bisect_left(self.t, ts)
        if i >= len(self.t) or self.t[i] - ts > max_age: return None
        return self.b[i][1]
    def window(self, t0, t1):
        i = bisect.bisect_left(self.t, t0); j = bisect.bisect_left(self.t, t1)
        return self.b[i:j]

def ny_ts(d, h, m):
    return int(datetime(d.year, d.month, d.day, h, m, tzinfo=NY).timestamp())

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

def three(trades, cuts):
    parts = [[r for d, r in trades if lo <= d < hi] for lo, hi in cuts]
    ok = all(len(p) > 5 and stt.mean(p) > 0 for p in parts)
    return '  |  '.join(st(p) for p in parts) + ('   ✅' if ok else '')

GOLD_CUTS = [(date(2009, 1, 1), date(2015, 1, 1)), (date(2015, 1, 1), date(2021, 1, 1)), (date(2021, 1, 1), date(2027, 1, 1))]
DAY_CUTS = [(date(2000, 1, 1), date(2010, 1, 1)), (date(2010, 1, 1), date(2020, 1, 1)), (date(2020, 1, 1), date(2027, 1, 1))]

print('Chargement…', flush=True)
gold = Series(load_gold())
qqq1 = load_poly('polygon-QQQ-1m-2024-11-18.json')
# 1 min → bougies 5 min
agg = {}
for t, o, h, l, c in sorted(qqq1):
    k = t - t % 300
    if k in agg: a = agg[k]; agg[k] = (k, a[1], max(a[2], h), min(a[3], l), c)
    else: agg[k] = (k, o, h, l, c)
qqq = Series(list(agg.values()))
tlt = Series(load_poly('polygon-TLT-5m-2024-11-18.json'))
eur = Series(load_poly('polygon-C:EURUSD-5m-2024-11-18.json'))
btc = Series(load_poly('polygon-X:BTCUSD-5m-2024-11-18.json'))

days = sorted({datetime.fromtimestamp(t, NY).date() for t in qqq.t
               if datetime.fromtimestamp(t, NY).hour == 10})

def rolling_z(vals, n=60):
    """z du jour par rapport à l'écart-type des n jours précédents (sans regarder le futur)."""
    out = []
    for i, v in enumerate(vals):
        prev = [x for x in vals[max(0, i - n):i] if x is not None]
        if v is None or len(prev) < 20: out.append(None); continue
        s = stt.pstdev(prev); out.append(v / s if s else None)
    return out

# ---------- 1. Le dollar et les taux mènent-ils l'or et le Nasdaq ? ----------
print('\n=== 1. Dollar (EUR/USD) et taux (TLT) de 9 h 30 à 10 h 30 → or / Nasdaq de 10 h 30 à 15 h 55 ===')
rows = []
for d in days:
    t0, t1, t2 = ny_ts(d, 9, 30), ny_ts(d, 10, 30), ny_ts(d, 15, 55)
    p = {}
    for nm, s in (('eur', eur), ('tlt', tlt), ('gold', gold), ('qqq', qqq)):
        a, b, c = s.close_at(t0), s.close_at(t1), s.close_at(t2)
        p[nm] = None if None in (a, b, c) else ((b / a - 1) * 100, (c / b - 1) * 100)
    rows.append((d, p))
for lead in ('eur', 'tlt'):
    zs = rolling_z([p[lead][0] if p[lead] else None for d, p in rows])
    for tgt in ('gold', 'qqq'):
        for zmin in (1.0, 1.5):
            for mode in ('suit', 'écart'):
                tr = []
                for (d, p), z in zip(rows, zs):
                    if z is None or p[tgt] is None or abs(z) < zmin: continue
                    sgn = 1 if z > 0 else -1  # EUR/USD en hausse = dollar en baisse ; TLT en hausse = taux en baisse
                    if mode == 'écart':
                        # l'or / le Nasdaq n'a pas encore suivi (même sens que le meneur mais moins de la moitié du z)
                        if p[tgt][0] * sgn > 0: continue
                    tr.append((d, sgn * p[tgt][1] - COST['gold' if tgt == 'gold' else 'qqq']))
                print(f'{lead}→{tgt} |z|≥{zmin} {mode:5s} : {two(tr)}')

# ---------- 2. Bitcoin de la nuit → Nasdaq ----------
print('\n=== 2. Bitcoin de 16 h (veille) à 9 h 30 → QQQ de 9 h 30 à 15 h 55 (même sens) ===')
prev = None
b2q = []
for d in days:
    if prev is None: prev = d; continue
    a = btc.close_at(ny_ts(prev, 16, 0)); b = btc.close_at(ny_ts(d, 9, 30))
    q0 = qqq.open_at(ny_ts(d, 9, 30)); q1 = qqq.close_at(ny_ts(d, 15, 55))
    qn0 = qqq.close_at(ny_ts(prev, 16, 0))
    if None not in (a, b, q0, q1):
        b2q.append((d, (b / a - 1) * 100, (q1 / q0 - 1) * 100, d.weekday() == 0, (q0 / qn0 - 1) * 100 if qn0 else 0))
    prev = d
for th in (1, 2, 3):
    for mon in (False, True):
        for side in (1, -1):
            tr = [(d, side * math.copysign(1, br) * qr - COST['qqq']) for d, br, qr, m, g in b2q if abs(br) >= th and (m or not mon)]
            print(f'BTC |nuit|≥{th}%{" lundi" if mon else "      "} {"suit " if side > 0 else "contre"} : {two(tr)}')
# Bitcoin et écart d'ouverture en désaccord
for th in (1, 2):
    tr = [(d, math.copysign(1, br) * qr - COST['qqq']) for d, br, qr, m, g in b2q if abs(br) >= th and br * g < 0]
    print(f'BTC |nuit|≥{th}% contre l\'écart QQQ → sens BTC : {two(tr)}')

# ---------- 3. Régularité par demi-heure (même créneau les 20 jours précédents) ----------
print('\n=== 3. Même demi-heure que les jours précédents (Heston-Korajczyk-Sadka) ===')
def slot_returns(series, keep):
    by = {}
    for t, o, h, l, c in series.b:
        dt = datetime.fromtimestamp(t, NY)
        if dt.weekday() >= 5 or not keep(dt): continue
        k = (dt.date(), dt.hour * 2 + dt.minute // 30)
        if k not in by: by[k] = [o, c]
        else: by[k][1] = c
    out = {}
    for (d, s), (o, c) in by.items(): out.setdefault(s, []).append((d, (c / o - 1) * 100))
    return {s: sorted(v) for s, v in out.items()}

def periodicity(slots, cost, n, tmin, scorer):
    tr = []
    for s, v in slots.items():
        for i in range(n, len(v)):
            past = [r for _, r in v[i - n:i]]
            m = stt.mean(past); sd = stt.pstdev(past)
            if not sd: continue
            t = m / sd * math.sqrt(n)
            if abs(t) >= tmin: tr.append((v[i][0], math.copysign(1, m) * v[i][1] - cost))
    return scorer(tr)

gs = slot_returns(gold, lambda dt: True)
for n in (20, 60):
    for tmin in (1.5, 2.0, 2.5):
        print(f'or 30 min, {n} j, |t|≥{tmin} : {periodicity(gs, COST["gold"], n, tmin, lambda tr: three(tr, GOLD_CUTS))}')
qs = slot_returns(qqq, lambda dt: (dt.hour, dt.minute) >= (9, 30) and dt.hour < 16)
for n in (20, 60):
    for tmin in (1.5, 2.0):
        print(f'QQQ 30 min, {n} j, |t|≥{tmin} : {periodicity(qs, COST["qqq"], n, tmin, two)}')
# brut (sans frais) pour voir s'il y a un signal que les frais mangent
print(f'or 30 min, 20 j, |t|≥2 SANS frais : {periodicity(gs, 0, 20, 2.0, lambda tr: three(tr, GOLD_CUTS))}')

# ---------- 4. Écart or / argent (retour à la moyenne) ----------
print('\n=== 4. Ratio or / argent : z sur 60 j, achat du métal en retard, vente de l\'autre (même montant) ===')
gc = load_daily('yahoo-GC_F-1d-all.json'); si = load_daily('yahoo-SI_F-1d-all.json')
ds = sorted(set(gc) & set(si))
lr = [math.log(gc[d] / si[d]) for d in ds]
for n, zin, zout in ((60, 2.0, 0.5), (60, 1.5, 0.0), (120, 2.0, 0.5), (20, 2.0, 0.0)):
    pos = 0; tr = []; cur = None
    for i in range(n, len(ds) - 1):
        w = lr[i - n:i]; m = stt.mean(w); sd = stt.pstdev(w)
        z = (lr[i] - m) / sd if sd else 0
        if pos == 0 and abs(z) >= zin:
            pos = 1 if z > 0 else -1  # ratio haut : argent bon marché → achat argent, vente or
            cur = [ds[i], 0.0, 0]
        elif pos and (z * pos <= zout or cur[2] >= 60):
            tr.append((cur[0], cur[1] - 2 * COST['spread'])); pos = 0
        if pos:
            d0, d1 = ds[i], ds[i + 1]
            rs = si[d1] / si[d0] - 1; rg = gc[d1] / gc[d0] - 1
            cur[1] += pos * (rs - rg) / 2 * 100; cur[2] += 1
    print(f'n={n} entrée |z|≥{zin} sortie {zout} : {three(tr, DAY_CUTS)}')

# ---------- 5. Cassure du plus haut / plus bas de la semaine précédente (or) ----------
print('\n=== 5. Or : cassure du plus haut / bas de la semaine précédente, sortie vendredi 16 h NY ===')
weeks = {}
for t, o, h, l, c in gold.b:
    dt = datetime.fromtimestamp(t, NY)
    if dt.weekday() == 6 and dt.hour < 18: continue
    wk = (dt + timedelta(hours=6)).isocalendar()[:2]  # la semaine commence dimanche 18 h NY
    weeks.setdefault(wk, []).append((t, o, h, l, c, dt))
keys = sorted(weeks)
for stopf, tgt, fade in ((0.5, None, False), (0.25, None, False), (0.25, 2, False), (0.5, 1, False), (0.25, 1, True), (0.5, 1, True)):
    tr = []
    for k0, k1 in zip(keys, keys[1:]):
        pw = weeks[k0]; cw = weeks[k1]
        if len(pw) < 500 or len(cw) < 500: continue
        H = max(b[2] for b in pw); L = min(b[3] for b in pw); rng = H - L
        for side in (1, -1):
            lvl = H if side > 0 else L
            dirn = -side if fade else side
            entry = None
            for j, (t, o, h, l, c, dt) in enumerate(cw):
                if entry is None:
                    if (side > 0 and h > lvl) or (side < 0 and l < lvl):
                        if fade:  # fausse cassure : la bougie 5 min clôture de nouveau à l'intérieur
                            if (side > 0 and c < lvl) or (side < 0 and c > lvl): entry = c
                            else: continue
                        else: entry = max(o, lvl) if side > 0 else min(o, lvl)
                        stop = entry - dirn * stopf * rng; risk = abs(entry - stop)
                        tp = entry + dirn * tgt * risk if tgt else None
                        continue
                    continue
                if dirn > 0 and l <= stop: r = -risk; break
                if dirn < 0 and h >= stop: r = -risk; break
                if tp and ((dirn > 0 and h >= tp) or (dirn < 0 and l <= tp)): r = tgt * risk; break
                if dt.weekday() == 4 and dt.hour >= 16: r = dirn * (c - entry); break
            else:
                if entry is None: continue
                r = dirn * (cw[-1][4] - entry)
            if entry is None: continue
            tr.append((cw[0][5].date(), r / entry * 100 - COST['gold']))
    lab = f'{"fausse cassure" if fade else "cassure"} stop {stopf}×range{f" objectif {tgt} R" if tgt else ""}'
    print(f'{lab:34s}: {three(tr, GOLD_CUTS)}')

# ---------- 6. Or le lendemain d'une grosse journée du Nasdaq ----------
print('\n=== 6. Or (clôture → clôture) le lendemain d\'un Nasdaq ≤ −2 % ou ≥ +2 % ===')
ndx = load_daily('yahoo-_NDX-1d-all.json')
dd = sorted(set(ndx) & set(gc))
allg = [(dd[i + 1], (gc[dd[i + 1]] / gc[dd[i]] - 1) * 100) for i in range(1, len(dd) - 1)]
print(f'or n\'importe quel jour       : {three(allg, DAY_CUTS)}')
for th in (-3, -2, 2, 3):
    tr = []
    for i in range(1, len(dd) - 1):
        r = (ndx[dd[i]] / ndx[dd[i - 1]] - 1) * 100
        if (th < 0 and r <= th) or (th > 0 and r >= th):
            tr.append((dd[i + 1], (gc[dd[i + 1]] / gc[dd[i]] - 1) * 100 - COST['gold']))
    print(f'achat or après Nasdaq {th:+d} %  : {three(tr, DAY_CUTS)}')

# ---------- 7. Exposition selon la volatilité (Moreira-Muir) ----------
print('\n=== 7. Taille selon la volatilité 20 j (cible 15 %/an, levier ≤ 2) contre achat simple ===')
def perf(rets):
    if len(rets) < 50: return '—'
    m = stt.mean(rets) * 252; s = stt.pstdev(rets) * math.sqrt(252)
    eq = 1; pk = 1; mdd = 0
    for r in rets:
        eq *= 1 + r; pk = max(pk, eq); mdd = min(mdd, eq / pk - 1)
    return f'{m*100:+5.1f} %/an · Sharpe {m/s if s else 0:4.2f} · pire baisse {mdd*100:5.1f} %'
for nm, px in (('Nasdaq 100', ndx), ('Or (GC)', gc)):
    ds2 = sorted(px); r = [px[ds2[i]] / px[ds2[i - 1]] - 1 for i in range(1, len(ds2))]
    for lo, hi in DAY_CUTS:
        bh = []; vm = []
        for i in range(21, len(r)):
            d = ds2[i + 1]
            if not (lo <= d < hi): continue
            vol = stt.pstdev(r[i - 20:i]) * math.sqrt(252)
            w = min(2.0, 0.15 / vol) if vol else 1
            bh.append(r[i]); vm.append(w * r[i] - abs(w - (min(2.0, 0.15 / (stt.pstdev(r[i - 21:i - 1]) * math.sqrt(252))) if i > 21 else w)) * 0.0002)
        print(f'{nm:10s} {lo.year}–{hi.year - 1} achat simple {perf(bh)}  |  selon volatilité {perf(vm)}')
