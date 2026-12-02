# Recherche de nouvelles stratégies (02/12/2026) : 7 idées jamais testées dans le bot, résultat en R par trade, frais compris.
# Intraday : Polygon QQQ / SPY 1 min (nov. 2024 → nov. 2026), séance de New York ; 1re année = choix, 2e = vérification.
# Journalier : ^NDX / ^GSPC depuis 1985, périodes 1990–2009 / 2010–2019 / 2020–2026.
# Usage : python3 scripts/newstrats-screen.py
import json, os, statistics as stt
from datetime import datetime, timedelta, timezone, date
from zoneinfo import ZoneInfo

R = os.path.join(os.path.dirname(__file__), '..', 'data', 'research')
NY = ZoneInfo('America/New_York')
COST_PCT = 0.012  # aller-retour : ≈ frais MNQ / MES + 1 tick de glissement, en % du prix

def load_min(sym):
    bars = json.load(open(os.path.join(R, f'polygon-{sym}-1m-2024-11-18.json')))
    days = {}
    for b in bars:
        t = datetime.fromtimestamp(b['t'], NY)
        hm = t.hour * 60 + t.minute
        if 570 <= hm < 960:  # 9 h 30 → 16 h
            days.setdefault(t.date(), []).append((hm, b['o'], b['h'], b['l'], b['c'], b['v']))
    return {d: v for d, v in sorted(days.items()) if len(v) > 300}

def agg(bars, step):
    out = []
    for b in bars:
        k = (b[0] - 570) // step
        if out and out[-1][0] == k:
            o = out[-1]; out[-1] = (k, o[1], max(o[2], b[2]), min(o[3], b[3]), b[4], o[5] + b[5])
        else: out.append((k, b[1], b[2], b[3], b[4], b[5]))
    return out

def run_trade(bars, i0, side, entry, stop, target=None, exit_hm=959):
    """Suit le trade minute par minute à partir de bars[i0] ; stop d'abord si les deux sont touchés. Retour en R."""
    risk = abs(entry - stop)
    if risk <= 0: return None
    for hm, o, h, l, c, v in bars[i0:]:
        if hm > exit_hm: return ((c - entry) if side > 0 else (entry - c)) / risk - COST_PCT / 100 * entry / risk
        if side > 0:
            if l <= stop: return -1 - COST_PCT / 100 * entry / risk
            if target and h >= target: return (target - entry) / risk - COST_PCT / 100 * entry / risk
        else:
            if h >= stop: return -1 - COST_PCT / 100 * entry / risk
            if target and l <= target: return (entry - target) / risk - COST_PCT / 100 * entry / risk
    c = bars[-1][4]
    return ((c - entry) if side > 0 else (entry - c)) / risk - COST_PCT / 100 * entry / risk

def stats(rs):
    if not rs: return '   —'
    w = sum(1 for r in rs if r > 0) / len(rs)
    return f'{len(rs):4d} tr · {w*100:3.0f} % G · {stt.mean(rs):+.3f} R/tr · total {sum(rs):+6.1f} R'

def split(trades, cut=date(2025, 11, 18)):
    a = [r for d, r in trades if d < cut]; b = [r for d, r in trades if d >= cut]
    return a, b

# ---------- intraday ----------
def intraday(sym):
    days = load_min(sym); keys = list(days)
    prev_close = {}; prev_hi = {}; prev_lo = {}
    for i, d in enumerate(keys[1:], 1):
        p = days[keys[i - 1]]; prev_close[d] = p[-1][4]; prev_hi[d] = max(b[2] for b in p); prev_lo[d] = min(b[3] for b in p)
    res = {}
    def add(name, d, r):
        if r is not None: res.setdefault(name, []).append((d, r))
    for d in keys[1:]:
        b = days[d]; pc = prev_close[d]
        o = b[0][1]; gap = (o / pc - 1) * 100
        f15 = [x for x in b if x[0] < 585]; hi15 = max(x[2] for x in f15); lo15 = min(x[3] for x in f15); c15 = f15[-1][4]
        i15 = len(f15)
        # 1. Gap-and-go : écart d'ouverture ≥ 0,5 % et 1re bougie de 15 min dans le même sens → entrée à 9 h 45, stop à l'autre bout
        for g in (0.3, 0.5, 0.8):
            if abs(gap) >= g and (c15 - o) * gap > 0:
                side = 1 if gap > 0 else -1
                for tgt in (None, 2):
                    stop = lo15 if side > 0 else hi15; risk = abs(c15 - stop)
                    add(f'1 gap-and-go ≥{g}% → {"clôture" if not tgt else f"{tgt} R"}', d, run_trade(b, i15, side, c15, stop, (c15 + side * tgt * risk) if tgt else None))
        # 2. Retour sur le VWAP en journée de tendance : cassure du range 30 min, puis après 10 h 30 un retour sur le VWAP qui tient
        f30 = [x for x in b if x[0] < 600]; hi30 = max(x[2] for x in f30); lo30 = min(x[3] for x in f30)
        pv = vv = 0; trend = 0; done = False
        for j, x in enumerate(b):
            hm, oo, h, l, c, v = x; tp = (h + l + c) / 3; pv += tp * v; vv += v; vw = pv / vv if vv else c
            if hm >= 600 and not trend:
                trend = 1 if c > hi30 else -1 if c < lo30 else 0
            if done or hm < 630 or hm > 900 or not trend: continue
            if trend > 0 and l <= vw < c and c > hi30 * 0.998:
                stop = min(lo30, vw * 0.997); add('2 retour VWAP en tendance → clôture', d, run_trade(b, j + 1, 1, c, stop)); add('2 retour VWAP en tendance → 1,5 R', d, run_trade(b, j + 1, 1, c, stop, c + 1.5 * (c - stop))); done = True
            elif trend < 0 and h >= vw > c and c < lo30 * 1.002:
                stop = max(hi30, vw * 1.003); add('2 retour VWAP en tendance → clôture', d, run_trade(b, j + 1, -1, c, stop)); add('2 retour VWAP en tendance → 1,5 R', d, run_trade(b, j + 1, -1, c, stop, c - 1.5 * (stop - c))); done = True
        # 3. Cassure du plus haut / plus bas de la veille (après 10 h), stop 0,4 %
        ph, pl = prev_hi[d], prev_lo[d]
        if pl < o < ph:
            for j, x in enumerate(b):
                if x[0] < 600 or x[0] > 900: continue
                if x[4] > ph: add('3 cassure plus haut / bas de la veille → clôture', d, run_trade(b, j + 1, 1, x[4], x[4] * 0.996)); break
                if x[4] < pl: add('3 cassure plus haut / bas de la veille → clôture', d, run_trade(b, j + 1, -1, x[4], x[4] * 1.004)); break
        # 4. Momentum de fin de journée (Gao et al.) : sens du jour (veille → 15 h 30) joué de 15 h 30 à la clôture
        j30 = next((j for j, x in enumerate(b) if x[0] >= 930), None)
        if j30:
            c30 = b[j30 - 1][4]; ret = c30 / pc - 1
            for th in (0.0, 0.005):
                if abs(ret) > th:
                    side = 1 if ret > 0 else -1
                    add(f'4 momentum dernière demi-heure (jour > {th*100:.1f} %)', d, run_trade(b, j30, side, c30, c30 * (1 - side * 0.004)))
        # 5. Dérive avant la Fed : achat à l'ouverture d'un jour de FOMC, vente à 13 h 55 (avant l'annonce)
        if d.isoformat() in FOMC:
            add('5 dérive avant la Fed (achat 9 h 35 → 13 h 55)', d, run_trade(b, 5, 1, b[5][1], b[5][1] * 0.992, None, 835))
    return res

src = open(os.path.join(os.path.dirname(__file__), '..', 'src', 'econEvents.js')).read()
FOMC = set(src.split("const FOMC = '")[1].split("'")[0].split(','))

for sym in ('QQQ', 'SPY'):
    print(f'\n=== {sym} intraday (choix nov. 24 → nov. 25 | vérification nov. 25 → nov. 26), R par trade frais compris ===')
    res = intraday(sym)
    for name in sorted(res):
        a, b2 = split(res[name])
        ok = a and b2 and stt.mean(a) > 0 and stt.mean(b2) > 0
        print(f'{"✅" if ok else "  "} {name:48s} | {stats(a)} | {stats(b2)}')

# ---------- journalier ----------
def load_day(name):
    d = json.load(open(os.path.join(R, f'yahoo-{name}-1d-all.json')))
    return [(datetime.fromtimestamp(x['t'], timezone.utc).date(), x['o'], x['h'], x['l'], x['c']) for x in d if x.get('c')]

PER = [(date(1990, 1, 1), date(2010, 1, 1)), (date(2010, 1, 1), date(2020, 1, 1)), (date(2020, 1, 1), date(2027, 1, 1))]
def daily_stats(name, trades):
    out = []
    for a, b2 in PER:
        rs = [r for d, r in trades if a <= d < b2]
        out.append(f'{len(rs):4d} tr {stt.mean(rs)*100 if rs else 0:+.3f} %/tr' if rs else '   —')
    ok = all(stt.mean([r for d, r in trades if a <= d < b2] or [0]) > 0.0002 for a, b2 in PER)
    print(f'{"✅" if ok else "  "} {name:52s} | ' + ' | '.join(out))

for sym in ('_NDX', '_GSPC'):
    D = load_day(sym)
    print(f'\n=== {sym.replace("_", "^")} journalier (1990–2009 | 2010–2019 | 2020–2026), gain moyen en % par trade, frais 0,012 % ===')
    base = [(D[i][0], D[i][4] / D[i - 1][4] - 1 - COST_PCT / 100) for i in range(1, len(D))]
    daily_stats('référence : tous les jours (clôture → clôture)', base)
    # 6. Fin de mois : achat à la clôture de l'avant-dernier jour ouvré du mois, vente à la clôture du 3e jour ouvré
    tom = []
    months = {}
    for i, x in enumerate(D): months.setdefault((x[0].year, x[0].month), []).append(i)
    keys = sorted(months)
    for k1, k2 in zip(keys, keys[1:]):
        a, b2 = months[k1], months[k2]
        if len(a) < 3 or len(b2) < 3: continue
        i0, i1 = a[-2], b2[2]
        tom.append((D[i1][0], D[i1][4] / D[i0][4] - 1 - COST_PCT / 100))
    daily_stats('6 fin de mois (avant-dernier jour → 3e jour ouvré)', tom)
    # 7. Veille de jour férié : achat à la clôture de l'avant-veille, vente à la clôture de la veille d'un jour férié en semaine
    pre = []
    for i in range(2, len(D) - 1):
        d0, d1 = D[i][0], D[i + 1][0]
        gap = (d1 - d0).days
        if (gap > 1 and d0.weekday() < 4) or (gap > 3 and d0.weekday() == 4):  # jour ouvré manquant après d0
            pre.append((d0, D[i][4] / D[i - 1][4] - 1 - COST_PCT / 100))
    daily_stats('7 veille de jour férié (1 jour)', pre)
    # 5 bis. Jours de Fed (depuis 2009) : clôture de la veille → clôture du jour
    fed = [(D[i][0], D[i][4] / D[i - 1][4] - 1 - COST_PCT / 100) for i in range(1, len(D)) if D[i][0].isoformat() in FOMC]
    daily_stats('5 bis jour de Fed (clôture veille → clôture)', fed)
