# Nouvelles stratégies sur TOUS les marchés disponibles, par prop firm (02/12/2026).
# Intraday (séance de New York 9 h 30 → 16 h, bougies 5 min ; 1re moitié des données = choix, 2e = vérification) :
#   gap-and-go (écart d'ouverture ≥ k × amplitude journalière moyenne, 1re bougie de 15 min dans le même sens ; stop à l'autre
#   bout ; objectif 2 R ou clôture), retour sur le VWAP en tendance, cassure du plus haut / bas de la veille.
# Journalier : fin de mois (avant-dernier jour → 3e jour ouvré) et jour de Fed, en EXCÈS sur une détention quelconque de
#   même durée, par périodes (1990–2009 | 2010–19 | 2020–26).
# Usage : python3 scripts/newstrats-markets.py
import json, os, statistics as stt
from datetime import datetime, timezone, date
from zoneinfo import ZoneInfo

R = os.path.join(os.path.dirname(__file__), '..', 'data', 'research')
NY = ZoneInfo('America/New_York')
src = open(os.path.join(os.path.dirname(__file__), '..', 'src', 'econEvents.js')).read()
FOMC = set(src.split("const FOMC = '")[1].split("'")[0].split(','))
F, T, FT = 'futures', 'FTMO', 'futures + FTMO'

# Marchés intraday : fichier, qui le propose (prop firms futures CME = Lucid, Bulenox, Topstep, Apex, Tradeify, MFFU)
INTRA = [
    ('Nasdaq 100 (QQQ · MNQ / US100)', 'polygon-QQQ-1m-2024-11-18', FT), ('S&P 500 (SPY · MES / US500)', 'polygon-SPY-1m-2024-11-18', FT),
    ('Dow Jones (DIA · MYM / US30)', 'polygon-DIA-5m-2024-11-18', FT), ('Russell 2000 (IWM · M2K / US2000)', 'polygon-IWM-5m-2024-11-18', FT),
    ('Or (XAUUSD · MGC)', 'xauusd-5m', FT), ('Argent (SLV · SIL / XAGUSD)', 'polygon-SLV-5m-2024-11-18', FT),
    ('Platine (PPLT · PL / XPTUSD)', 'polygon-PPLT-5m-2024-11-18', FT), ('Cuivre (CPER · MHG)', 'polygon-CPER-5m-2024-11-18', F),
    ('Pétrole (USO · MCL / USOIL)', 'polygon-USO-5m-2024-11-18', FT), ('Gaz naturel (UNG · NG / NATGAS)', 'polygon-UNG-5m-2024-11-18', FT),
    ('Obligations US (TLT · ZB)', 'polygon-TLT-5m-2024-11-18', FT),
    ('EUR/USD (6E / EURUSD)', 'polygon-C:EURUSD-5m-2024-11-18', FT), ('GBP/USD (6B)', 'polygon-C:GBPUSD-5m-2024-11-18', FT),
    ('USD/JPY (6J)', 'polygon-C:USDJPY-5m-2024-11-18', FT), ('AUD/USD (6A)', 'polygon-C:AUDUSD-5m-2024-11-18', FT),
    ('NZD/USD (6N)', 'polygon-C:NZDUSD-5m-2024-11-18', FT), ('USD/CAD (6C)', 'polygon-C:USDCAD-5m-2024-11-18', FT),
    ('USD/CHF (6S)', 'polygon-C:USDCHF-5m-2024-11-18', FT), ('Bitcoin (BTCUSD)', 'polygon-X:BTCUSD-5m-2024-11-18', T),
] + [(f'Action {s}', f'polygon-{s}-5m-2024-11-18', T) for s in
     ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO', 'AMD', 'NFLX', 'PLTR', 'COIN', 'MSTR', 'JPM', 'XOM', 'UNH', 'LLY', 'BA']]

DAILY = [
    ('Nasdaq 100', '_NDX', FT), ('S&P 500', '_GSPC', FT), ('Dow Jones', '_DJI', FT), ('Russell 2000', '_RUT', FT),
    ('DAX (GER40)', '_GDAXI', T), ('Nikkei 225 (NKD / JP225)', '_N225', FT), ('Or', 'GC_F', FT), ('Argent', 'SI_F', FT),
    ('Cuivre', 'HG_F', F), ('Platine', 'PL_F', FT), ('Pétrole', 'CL_F', FT), ('Gaz naturel', 'NG_F', FT),
    ('Euro (6E)', '6E_F', FT), ('Livre (6B)', '6B_F', FT), ('Yen (6J)', '6J_F', FT), ('Dollar australien (6A)', '6A_F', FT),
    ('Dollar canadien (6C)', '6C_F', FT), ('Franc suisse (6S)', '6S_F', FT), ('Dollar néo-zélandais (6N)', '6N_F', FT),
    ('Maïs (ZC)', 'ZC_F', F), ('Soja (ZS)', 'ZS_F', F), ('Blé (ZW)', 'ZW_F', F), ('Huile de soja (ZL)', 'ZL_F', F), ('Tourteau de soja (ZM)', 'ZM_F', F),
    ('Bovins (LE)', 'LE_F', F), ('Porcs (HE)', 'HE_F', F), ('Bitcoin', 'BTC_USD', T),
] + [(f'Action {s}', s, T) for s in ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO', 'AMD', 'NFLX', 'JPM', 'XOM', 'UNH', 'LLY', 'BA']]

COST_R = 0.04  # frais + glissement : ≈ 0,04 R par trade (stops de 0,3 à 1 % ; prudent)

def load_intra(name):
    path = os.path.join(R, name + '.json')
    raw = json.load(open(path))
    days = {}
    for b in raw:
        if isinstance(b, list): t, o, h, l, c = b[0], b[1], b[2], b[3], b[4]
        else: t, o, h, l, c = b['t'], b['o'], b['h'], b['l'], b['c']
        dt = datetime.fromtimestamp(t, NY); hm = dt.hour * 60 + dt.minute
        if 570 <= hm < 960:
            k = (hm - 570) // 5
            day = days.setdefault(dt.date(), {})
            if k in day: x = day[k]; day[k] = [x[0], x[1], max(x[2], h), min(x[3], l), c]
            else: day[k] = [570 + 5 * k, o, h, l, c]
    return {d: [v[k] for k in sorted(v)] for d, v in sorted(days.items()) if len(v) >= 60}

def run_trade(bars, i0, side, entry, stop, target=None):
    risk = abs(entry - stop)
    if risk <= 0: return None
    for hm, o, h, l, c in bars[i0:]:
        if side > 0:
            if l <= stop: return -1 - COST_R
            if target and h >= target: return (target - entry) / risk - COST_R
        else:
            if h >= stop: return -1 - COST_R
            if target and l <= target: return (entry - target) / risk - COST_R
    c = bars[-1][4]
    return ((c - entry) if side > 0 else (entry - c)) / risk - COST_R

def intraday(days):
    keys = list(days); res = {}
    def add(n, d, r):
        if r is not None: res.setdefault(n, []).append((d, r))
    rng = []  # amplitude journalière en % (moyenne sur 20 jours)
    for i, d in enumerate(keys):
        b = days[d]
        if i >= 21:
            atr = stt.mean(rng[-20:])
            p = days[keys[i - 1]]; pc = p[-1][4]; ph = max(x[2] for x in p); pl = min(x[3] for x in p)
            o = b[0][1]; gap = (o / pc - 1) * 100
            f15 = b[:3]; hi15 = max(x[2] for x in f15); lo15 = min(x[3] for x in f15); c15 = f15[-1][4]
            for k, tgt in ((0.3, None), (0.5, 2)):
                if abs(gap) >= k * atr and (c15 - o) * gap > 0:
                    side = 1 if gap > 0 else -1; stop = lo15 if side > 0 else hi15; risk = abs(c15 - stop)
                    add(f'gap-and-go {k}×amp → {"clôture" if not tgt else "2 R"}', d, run_trade(b, 3, side, c15, stop, (c15 + side * tgt * risk) if tgt else None))
            # retour sur le VWAP en tendance (sans volume fiable sur les devises : moyenne des prix types)
            f30 = b[:6]; hi30 = max(x[2] for x in f30); lo30 = min(x[3] for x in f30)
            s = n = 0; trend = 0
            for j, x in enumerate(b):
                hm, oo, h, l, c = x; s += (h + l + c) / 3; n += 1; vw = s / n
                if hm >= 600 and not trend: trend = 1 if c > hi30 else -1 if c < lo30 else 0
                if hm < 630 or hm > 900 or not trend: continue
                if trend > 0 and l <= vw < c: add('retour VWAP en tendance → 1,5 R', d, run_trade(b, j + 1, 1, c, min(lo30, c * (1 - 0.25 * atr / 100)), c + 1.5 * (c - min(lo30, c * (1 - 0.25 * atr / 100))))); break
                if trend < 0 and h >= vw > c: add('retour VWAP en tendance → 1,5 R', d, run_trade(b, j + 1, -1, c, max(hi30, c * (1 + 0.25 * atr / 100)), c - 1.5 * (max(hi30, c * (1 + 0.25 * atr / 100)) - c))); break
            # cassure du plus haut / bas de la veille après 10 h (stop 0,25 × amplitude)
            if pl < o < ph:
                for j, x in enumerate(b):
                    if x[0] < 600 or x[0] > 900: continue
                    st_ = 0.25 * atr / 100
                    if x[4] > ph: add('cassure plus haut / bas de la veille', d, run_trade(b, j + 1, 1, x[4], x[4] * (1 - st_))); break
                    if x[4] < pl: add('cassure plus haut / bas de la veille', d, run_trade(b, j + 1, -1, x[4], x[4] * (1 + st_))); break
        rng.append((max(x[2] for x in b) / min(x[3] for x in b) - 1) * 100)
    return res, keys

def cell(rs):
    return f'{len(rs):3d} tr {stt.mean(rs):+.2f} R' if len(rs) >= 8 else '  (trop peu)'

print('=== INTRADAY, séance de New York · R par trade, frais ≈ 0,04 R · 1re moitié | 2e moitié des données ===')
print('    ✅ = positif sur les deux moitiés avec au moins 8 trades de chaque côté\n')
summary = []
for name, f, who in INTRA:
    try: days = load_intra(f)
    except Exception as e: print(f'{name}: données illisibles ({e})'); continue
    res, keys = intraday(days)
    cut = keys[len(keys) // 2]
    span = f'{keys[0].year}–{keys[-1].year}'
    print(f'── {name} [{who}] ({span}, {len(keys)} jours)')
    for n in sorted(res):
        a = [r for d, r in res[n] if d < cut]; b = [r for d, r in res[n] if d >= cut]
        ok = len(a) >= 8 and len(b) >= 8 and stt.mean(a) > 0 and stt.mean(b) > 0
        if ok: summary.append((name, who, n, stt.mean(a), stt.mean(b), len(a) + len(b)))
        print(f'   {"✅" if ok else "  "} {n:34s} | {cell(a)} | {cell(b)}')

def load_day(sym):
    p = os.path.join(R, f'yahoo-{sym}-1d-all.json')
    d = json.load(open(p))
    return [(datetime.fromtimestamp(x['t'], timezone.utc).date(), x['c']) for x in d if x.get('c')]

PER = [(date(1990, 1, 1), date(2010, 1, 1)), (date(2010, 1, 1), date(2020, 1, 1)), (date(2020, 1, 1), date(2027, 1, 1))]
print('\n=== JOURNALIER · excès de gain par trade sur une détention quelconque de même durée (1990–2009 | 2010–19 | 2020–26) ===')
print('    ✅ = excès positif sur toutes les périodes disponibles (≥ 20 trades par période)\n')
for name, sym, who in DAILY:
    try: D = load_day(sym)
    except Exception: continue
    rets = [(D[i][0], D[i][1] / D[i - 1][1] - 1) for i in range(1, len(D))]
    months = {}
    for i, x in enumerate(D): months.setdefault((x[0].year, x[0].month), []).append(i)
    ks = sorted(months); tom = []
    for k1, k2 in zip(ks, ks[1:]):
        a, b = months[k1], months[k2]
        if len(a) >= 3 and len(b) >= 3: tom.append((D[b[2]][0], D[b[2]][1] / D[a[-2]][1] - 1))
    fed = [(D[i][0], D[i][1] / D[i - 1][1] - 1) for i in range(1, len(D)) if D[i][0].isoformat() in FOMC]
    out = []
    for lab, tr, hold in (('fin de mois', tom, 5), ('jour de Fed', fed, 1)):
        cells = []; oks = []
        for a, b in PER:
            base = [r for d, r in rets if a <= d < b]; x = [r for d, r in tr if a <= d < b]
            if len(x) < 20 or not base: cells.append('     —     '); continue
            ex = (stt.mean(x) - stt.mean(base) * hold) * 100
            cells.append(f'{len(x):3d} {ex:+.2f} %'); oks.append(ex > 0)
        ok = len(oks) >= 2 and all(oks)
        if ok: summary.append((name, who, lab, None, None, None))
        out.append(f'{"✅" if ok else "  "} {lab:11s} ' + ' | '.join(cells))
    print(f'── {name} [{who}]'); [print('   ' + o) for o in out]

print('\n=== RÉSUMÉ : ce qui tient (✅) ===')
for s in summary:
    print(f'   {s[0]:34s} [{s[1]:14s}] {s[2]}' + (f'  ({s[5]} trades : {s[3]:+.2f} | {s[4]:+.2f} R)' if s[3] is not None else ''))
