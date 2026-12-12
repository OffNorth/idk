"""Prop firms crypto (12/12/2026, demande de l'utilisateur) : les trades du compte crypto (cassure 4 h N20 ± + tendance 20 j en
achats, 11 cryptos, feu vert jugé année par année hors échantillon comme dans crypto-acct-export.py) rejoués avec les règles
de chaque plan (HyroTrader, Crypto Fund Trader), heure par heure, positions ouvertes comprises (valeur au cours de clôture 1 h).

Une « carrière » = 1 an à partir d'une date de départ (toutes les 2 semaines de 2022 à fin 2025) : on achète l'évaluation, on
la rachète après chaque échec, une fois financé on retire selon les règles du plan, on rachète si le financé est perdu.
Risque fixe en $ par trade (r % du capital de départ). Résultats en $ pour un compte de 50 000 $.

Approximations : cours de clôture horaires (pas les plus bas / plus hauts) ; jours de trading = jours avec une entrée ou une
sortie ; au retrait, toutes les positions sont fermées au cours (règle des deux firmes) puis le compte repart du capital.
Usage : python3 scripts/crypto-prop-sim.py [risques en %, ex. 0.25,0.5,1]
"""
import sys, os, json, numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
import importlib
R_ = importlib.import_module('crypto-acct-research'); P_ = importlib.import_module('crypto-acct-portfolio'); E_ = importlib.import_module('crypto-acct-export')
Y = R_.Y
CAP = 50_000
HOUR, DAY = 3600, 86400

# Règles des plans 50K (sources : hyrotrader.com, cryptofundtrader.com, 12/12/2026 ; prix Hyro : fundedfast / propfirmmap)
# daily / maxl en % du capital ; trail : perte max depuis le plus haut solde (fermé) ; cons : meilleur jour ≤ cons × objectif (éval)
# payCons : meilleur jour ≤ payCons × gain du cycle (au retrait) ; payEvery : jours entre retraits ; refund : prix remboursé si réussi
PLANS = {
    'Hyro 1-Step':      dict(price=499, refund=True, phases=[dict(target=10, minDays=3, cons=0.4)], daily=4, maxl=8, split=0.8, payEvery=7),
    'Hyro 2-Step':      dict(price=379, refund=True, phases=[dict(target=10, minDays=4, cons=0.4), dict(target=5, minDays=4, cons=0.4)], daily=5, maxl=10, split=0.8, payEvery=7),
    'CFT 1-Phase Classic': dict(price=495, phases=[dict(target=10)], daily=3, maxl=6, split=0.8, payEvery=7, payTraded=True),
    'CFT 1-Phase Pro':  dict(price=349, phases=[dict(target=12)], daily=3, maxl=5, split=0.8, payEvery=7, payTraded=True),
    'CFT 1-Phase Turbo': dict(price=249, phases=[dict(target=9)], daily=3, maxl=3, split=0.8, payEvery=7, payTraded=True),
    'CFT 2-Phase':      dict(price=389, phases=[dict(target=8), dict(target=5)], daily=5, maxl=10, split=0.8, payEvery=30),
    'CFT Break':        dict(price=139 + 198, phases=[dict(target=6)], daily=None, maxl=4, trail=True, split=0.8, payEvery=7, payCons=0.4),
}


def build(use_keep=True):
    """Trades gardés (feu vert hors échantillon) et leur valeur heure par heure (en R)."""
    T = P_.T; tr = pd.concat([T[v].assign(sid=s) for v, s in E_.STRATS], ignore_index=True)
    data, fund, raw = {}, {}, {}
    for s in R_.COINS:
        h = R_.load(s, '1h'); raw[s] = h; data[s] = E_.feat_series(h); fund[s] = R_.funding(s)
    X = np.array([E_.feats(r, data, fund) for r in tr.itertuples()], float); y = np.clip(tr.R.values, -1.5, 4)
    keep = np.zeros(len(tr), bool)
    for yr in (2022, 2023, 2024, 2025, 2026):
        te = np.where((tr.entry >= Y(yr)) & (tr.entry < Y(yr + 1)))[0]; trn = np.where(tr.exit < Y(yr))[0]
        m = E_.gbm().fit(X[trn], y[trn]); ref = np.where((tr.entry >= Y(yr - 2)) & (tr.exit < Y(yr)))[0]
        thr = np.quantile(m.predict(X[ref]), E_.REFUSE); keep[te] = m.predict(X[te]) >= thr
    tr = tr[(tr.entry >= Y(2022))].copy(); keep = keep[tr.index.values]
    if use_keep: tr = tr[keep]
    t0 = int(Y(2022)) // HOUR * HOUR; t1 = int(tr.exit.max()) // HOUR * HOUR + HOUR
    NH = (t1 - t0) // HOUR + 1
    out = []
    for r in tr.itertuples():
        h = raw[r.sym]; tt = h.t.values; c = h.c.values; o = h.o.values
        i0 = np.searchsorted(tt, r.entry); i1 = np.searchsorted(tt, r.exit)
        if i0 >= len(tt): continue
        px = o[i0]; e0 = (int(r.entry) - t0) // HOUR; e1 = max(e0, (int(r.exit) - t0) // HOUR)
        path = r.dir * (c[i0:i1] / px - 1) / r.riskPct if i1 > i0 else np.zeros(0)
        path = np.clip(path[: e1 - e0], -3, None)
        out.append((e0, e1, path, float(r.R)))
    out.sort(key=lambda x: x[0])
    return t0, NH, out


class Engine:
    def __init__(self, t0, NH, trades):
        self.t0, self.NH, self.tr = t0, NH, trades
        self.starts = np.array([x[0] for x in trades])
        act = np.zeros(NH // 24 + 2, bool)
        for e0, e1, _, _ in trades: act[e0 // 24] = True; act[min(e1 // 24, len(act) - 1)] = True
        self.active = act  # jours avec une entrée ou une sortie

    def curve(self, a, b):
        """Valeur (en R) des trades entrés dans [a, b) heure par heure sur [a, b) : réalisé + latent ; et réalisé seul."""
        n = b - a; E = np.zeros(n + 1); tail = np.zeros(n + 2); rz = np.zeros(n + 2)
        k0 = np.searchsorted(self.starts, a); k1 = np.searchsorted(self.starts, b)
        for e0, e1, path, R in self.tr[k0:k1]:
            s = e0 - a; e = e1 - a
            if e > n: e = n + 1
            p = path[: max(0, e - s)]
            E[s:s + len(p)] += p
            if e1 - a <= n: tail[e1 - a] += R; rz[e1 - a] += R
        return E[:n] + np.cumsum(tail)[:n], np.cumsum(rz)[:n]

    def segment(self, a, b, r, P, phase=None):
        """Phase d'évaluation (phase = dict) ou segment financé (phase None) à partir de l'heure a, au plus jusqu'à b.
        Retour : (issue, heure de fin, gain en % du capital, jours actifs)."""
        if a >= b: return 'open', b, 0.0, 0
        E, Rz = self.curve(a, b); E = E * r; Rz = Rz * r  # en % du capital
        n = len(E); hours = np.arange(a, a + n)
        day = hours // 24; first = np.r_[True, day[1:] != day[:-1]]
        sod = pd.Series(np.where(first, np.r_[0.0, E[:-1]], np.nan)).ffill().values  # équité au début du jour (00:00 UTC)
        bad = E <= -P['maxl'] if not P.get('trail') else E <= np.maximum.accumulate(np.maximum(Rz, 0)) - P['maxl']
        if P.get('daily'): bad = bad | (E <= sod - P['daily'])
        ib = np.argmax(bad) if bad.any() else n
        dact = np.cumsum(first & self.active[day])
        if phase is not None:
            # objectif atteint (équité, positions fermées à ce moment) + jours minimum + régularité (meilleur jour ≤ cons × objectif → objectif effectif)
            dE = E - sod; best = np.maximum.accumulate(np.maximum(dE, 0))
            tgt = np.full(n, float(phase['target']))
            if phase.get('cons'): tgt = np.maximum(tgt, best / phase['cons'])
            ok = (E >= tgt) & (dact >= phase.get('minDays', 0))
            it = np.argmax(ok) if ok.any() else n
            if it < ib: return 'pass', a + it + 1, E[it], dact[it]
            if ib < n: return 'fail', a + ib + 1, E[ib], dact[ib]
            return 'open', b, E[-1], dact[-1]
        # financé : retrait tous les payEvery jours (calendaires, ou jours actifs si payTraded), tout le gain, positions fermées
        need = P['payEvery']
        dd = dact if P.get('payTraded') else (hours - a) // 24
        can = (dd >= need) & (E > 0)
        if P.get('payCons'):
            dE = E - sod; best = np.maximum.accumulate(np.maximum(dE, 0)); can &= best <= P['payCons'] * E
        ip = np.argmax(can) if can.any() else n
        if ip < ib: return 'payout', a + ip + 1, E[ip], dact[ip]
        if ib < n: return 'fail', a + ib + 1, E[ib], dact[ib]
        return 'open', b, E[-1], dact[-1]

    def career(self, a, r, P):
        b = min(a + 365 * 24, self.NH - 1); t = a; cost = 0.0; paid = 0.0; first = None; funded = 0; lost = 0; npay = 0
        while t < b:
            cost += P['price']; okAll = True; t_buy = t
            for ph in P['phases']:
                res, t, g, _ = self.segment(t, b, r, P, ph)
                if res != 'pass': okAll = False; break
            if first is None: first = (res == 'pass' and okAll, (t - t_buy) / 24)
            if not okAll:
                if res == 'open': break
                continue
            if P.get('refund'): cost -= P['price']
            funded += 1
            while t < b:
                res, t, g, _ = self.segment(t, b, r, P)
                if res == 'payout': paid += g / 100 * CAP * P['split']; npay += 1; continue
                if res == 'fail': lost += 1
                break
            if res == 'open': break
        return dict(net=paid - cost, paid=paid, cost=cost, first=first, funded=funded, lost=lost, npay=npay)


def summary(rows):
    net = np.array([x['net'] for x in rows]); fp = [x['first'] for x in rows if x['first']]
    passed = [d for ok, d in fp if ok]
    return dict(med=np.median(net), p10=np.percentile(net, 10), win=(net > 0).mean(), first=len(passed) / max(1, len(fp)),
                days=np.median(passed) if passed else float('nan'), pay=np.mean([x['paid'] for x in rows]), npay=np.mean([x['npay'] for x in rows]),
                bought=np.mean([x['cost'] for x in rows]), lost=np.mean([x['lost'] for x in rows]))


if __name__ == '__main__':
    risks = [float(x) for x in (sys.argv[1] if len(sys.argv) > 1 else '0.25,0.5,0.75,1,1.5').split(',')]
    for use_keep in (True, False):
        t0, NH, trades = build(use_keep)
        eng = Engine(t0, NH, trades)
        starts = list(range(0, NH - 365 * 24, 14 * 24))
        half = (int(Y(2024)) - t0) // HOUR
        print(f"\n=== {'AVEC' if use_keep else 'SANS'} feu vert · {len(trades)} trades depuis 2022 · {len(starts)} départs (toutes les 2 semaines) · compte 50 000 $ ===")
        for name, P in PLANS.items():
            for r in risks:
                rows = [eng.career(a, r, P) for a in starts]
                s = summary(rows); s1 = summary([x for a, x in zip(starts, rows) if a < half]); s2 = summary([x for a, x in zip(starts, rows) if a >= half])
                print(f"{name:20s} risque {r:4.2f} % | net médian {s['med']:8,.0f} $ (10 % pires {s['p10']:8,.0f}, gagnant {s['win']:4.0%}) · 1re éval réussie {s['first']:4.0%} en {s['days']:5.0f} j"
                      f" · retraits {s['pay']:8,.0f} $ ({s['npay']:.1f}) · évals {s['bought']:5,.0f} $ · financés perdus {s['lost']:.1f}"
                      f" | 2022-23 {s1['med']:8,.0f} $ · 2024-25 {s2['med']:8,.0f} $".replace(',', ' '))
