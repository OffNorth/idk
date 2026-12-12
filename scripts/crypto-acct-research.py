"""Compte crypto 100 € qui trade 24 h/24 (demande du 12/12/2026) : recherche des stratégies.
Données : contrats perpétuels Binance (data/research/bnv, bougies 1 h / 4 h, funding réel), 11 cryptos, sept. 2020 → nov. 2026.
Coûts : 0,045 % de frais (taker Hyperliquid) + 0,02 % de glissement par côté, funding payé / reçu toutes les 8 h.
Protocole : réglages choisis sur 2020 → 2023 SEULEMENT, jugés sur 2024 → nov. 2026 (hors échantillon).
Sortie : liste des trades de chaque variante dans data/research/crypto-trades.pkl (pour le portefeuille et le feu vert)."""
import os, sys, glob, pickle, numpy as np, pandas as pd, datetime as dt
D = 'data/research/bnv'
COINS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LTCUSDT', 'LINKUSDT', 'DOTUSDT', 'BCHUSDT', 'AVAXUSDT']
COST = 0.00065
Y = lambda y: dt.datetime(y, 1, 1, tzinfo=dt.timezone.utc).timestamp()

def load(sym, tf):
    rows = []
    for f in sorted(glob.glob(f'{D}/{sym}-{tf}-*.csv')):
        df = pd.read_csv(f, header=None)
        if not str(df.iloc[0, 0])[0].isdigit(): df = df.iloc[1:]
        rows.append(df.iloc[:, [0, 1, 2, 3, 4, 5, 9]].astype(float))
    df = pd.concat(rows); df.columns = ['t', 'o', 'h', 'l', 'c', 'v', 'bv']
    df['t'] = (df.t // 1000).astype(np.int64); df = df.drop_duplicates('t').sort_values('t').reset_index(drop=True)
    return df

def funding(sym):
    rows = []
    for f in sorted(glob.glob(f'{D}/{sym}-fundingRate-*.csv')):
        df = pd.read_csv(f, header=None)
        if not str(df.iloc[0, 0])[0].isdigit(): df = df.iloc[1:]
        rows.append(pd.DataFrame({'t': df.iloc[:, 0].astype(np.int64) // 1000, 'r': df.iloc[:, -1].astype(float)}))
    return pd.concat(rows).drop_duplicates('t').sort_values('t').reset_index(drop=True)

def atr(df, n=14):
    pc = df.c.shift(1); tr = np.maximum(df.h - df.l, np.maximum((df.h - pc).abs(), (df.l - pc).abs()))
    return tr.ewm(alpha=1 / n, adjust=False).mean().values

def sim(df, fund, sig, stop_k, trail_k, max_bars, target=None, exit_fn=None):
    """sig[i] ∈ {-1, 0, 1} décidé à la clôture de i → entrée à l'ouverture de i+1. Stop stop_k ATR, suiveur trail_k ATR du meilleur
    cours de clôture, sortie au plus tard après max_bars bougies, objectif target R (facultatif), exit_fn(j, dir) à la clôture."""
    o, h, l, c, t = df.o.values, df.h.values, df.l.values, df.c.values, df.t.values; A = df.atr.values
    ft, fr = fund.t.values, fund.r.values
    out = []; i = 60; n = len(df)
    while i < n - 2:
        d = sig[i]
        if d == 0 or not np.isfinite(A[i]): i += 1; continue
        e = o[i + 1]; risk = stop_k * A[i]; sl = e - d * risk; best = e; tp = e + d * target * risk if target else None
        j = i + 1; px = None; why = ''
        while j < n:
            if d > 0 and l[j] <= sl: px = min(o[j], sl); why = 'stop'
            elif d < 0 and h[j] >= sl: px = max(o[j], sl); why = 'stop'
            elif tp is not None and ((d > 0 and h[j] >= tp) or (d < 0 and l[j] <= tp)): px = tp; why = 'target'
            if px is not None: break
            best = max(best, c[j]) if d > 0 else min(best, c[j])
            if trail_k: sl = max(sl, best - trail_k * A[j]) if d > 0 else min(sl, best + trail_k * A[j])
            if j - i >= max_bars or (exit_fn is not None and exit_fn(j, d)):
                if j + 1 < n: px = o[j + 1]; why = 'time' if j - i >= max_bars else 'signal'; j += 1
                else: px = c[j]; why = 'end'
                break
            j += 1
        if px is None: break
        k0, k1 = np.searchsorted(ft, t[i + 1]), np.searchsorted(ft, t[j] + 1)
        fund_pct = -d * fr[k0:k1].sum()  # long paie un funding positif
        pnl = d * (px - e) / e - 2 * COST + fund_pct  # rendement sur la valeur de la position
        out.append((t[i + 1], t[j], d, pnl / (risk / e), risk / e, why))
        i = j  # une position à la fois par crypto et par stratégie
    return out

def daily(df1h):
    g = df1h.assign(d=df1h.t // 86400).groupby('d')
    return pd.DataFrame({'t': g.t.first().values, 'o': g.o.first().values, 'h': g.h.max().values, 'l': g.l.min().values, 'c': g.c.last().values})

def variants():
    V = {}
    for N in (24, 48, 96, 168):
        for tk in (3, 5):
            for side in (1, -1, 0): V[f'don1h N{N} tr{tk} {"+-"[side < 0] if side else "±"}'] = ('don', '1h', dict(N=N, tk=tk, side=side))
    for N in (20, 55):
        for tk in (3, 5):
            for side in (1, -1, 0): V[f'don4h N{N} tr{tk} {"+-"[side < 0] if side else "±"}'] = ('don', '4h', dict(N=N, tk=tk, side=side))
    for L in (10, 20, 50):
        for side in (1, -1, 0): V[f'tsmom1d L{L} {"+-"[side < 0] if side else "±"}'] = ('tsm', '1d', dict(L=L, side=side))
    for f_, s_ in ((12, 48), (24, 96), (24, 168)):
        for side in (1, -1, 0): V[f'ema1h {f_}/{s_} {"+-"[side < 0] if side else "±"}'] = ('ema', '1h', dict(f=f_, s=s_, side=side))
    for k in (2.5, 3.5):
        for tg in (1, 1.5): V[f'rev1h k{k} tg{tg}'] = ('rev', '1h', dict(k=k, tg=tg))
    return V

def run_variant(kind, tf, p, data):
    tr = []
    for s, dd in data.items():
        df = dd[tf]; fu = dd['f']
        if kind == 'don':
            hi = df.h.rolling(p['N']).max().shift(1).values; lo = df.l.rolling(p['N']).min().shift(1).values; c = df.c.values
            sig = np.where(c > hi, 1, np.where(c < lo, -1, 0))
            if p['side']: sig = np.where(sig == p['side'], sig, 0)
            r = sim(df, fu, sig, 2, p['tk'], 24 * 14 if tf == '1h' else 60)
        elif kind == 'tsm':
            c = df.c.values; m = np.sign(c / np.roll(c, p['L']) - 1); m[:p['L']] = 0
            sig = np.where((m != np.roll(m, 1)), m, 0).astype(int)
            if p['side']: sig = np.where(sig == p['side'], sig, 0)
            r = sim(df, fu, sig, 3, 0, 90, exit_fn=lambda j, d, m=m: m[j] == -d)
        elif kind == 'ema':
            c = df.c; ef = c.ewm(span=p['f'], adjust=False).mean().values; es = c.ewm(span=p['s'], adjust=False).mean().values
            x = np.sign(ef - es); sig = np.where(x != np.roll(x, 1), x, 0).astype(int); sig[:p['s']] = 0
            if p['side']: sig = np.where(sig == p['side'], sig, 0)
            r = sim(df, fu, sig, 3, 0, 24 * 30, exit_fn=lambda j, d, x=x: x[j] == -d)
        elif kind == 'rev':
            o, c, A = df.o.values, df.c.values, df.atr.values
            mv = (c - o) / A; sig = np.where(mv > p['k'], -1, np.where(mv < -p['k'], 1, 0))
            r = sim(df, fu, sig, 1.5, 0, 12, target=p['tg'])
        tr += [(s,) + x for x in r]
    return pd.DataFrame(tr, columns=['sym', 'entry', 'exit', 'dir', 'R', 'riskPct', 'why'])

def st(x):
    return f"{x.R.mean():+.3f} R ({len(x)})" if len(x) else '—'

if __name__ == '__main__':
    data = {}
    for s in COINS:
        h1 = load(s, '1h'); h1['atr'] = atr(h1); h4 = load(s, '4h'); h4['atr'] = atr(h4); d1 = daily(h1); d1['atr'] = atr(d1)
        data[s] = {'1h': h1, '4h': h4, '1d': d1, 'f': funding(s)}
        print(s, len(h1), 'bougies 1 h depuis', dt.datetime.utcfromtimestamp(h1.t.iloc[0]).date(), file=sys.stderr)
    res = {}; rows = []
    for name, (kind, tf, p) in variants().items():
        T = run_variant(kind, tf, p, data); res[name] = T
        a, b, c_ = T[T.entry < Y(2022)], T[(T.entry >= Y(2022)) & (T.entry < Y(2024))], T[T.entry >= Y(2024)]
        rows.append((name, T[T.entry < Y(2024)].R.mean(), len(T[T.entry < Y(2024)]), a.R.mean(), b.R.mean(), c_.R.mean(), len(c_), (T[T.entry >= Y(2024)].groupby('sym').R.mean() > 0).sum()))
        print(f'{name:28s} 2020-21 {st(a):18s} 2022-23 {st(b):18s} | hors éch. 2024-26 {st(c_):18s} cryptos + {rows[-1][-1]}/11', flush=True)
    pickle.dump(res, open('data/research/crypto-trades.pkl', 'wb'))
    R = pd.DataFrame(rows, columns=['v', 'is', 'nis', 'a', 'b', 'oos', 'noos', 'pos'])
    sel = R[(R.a > 0) & (R.b > 0) & (R.nis >= 300)].sort_values('is', ascending=False)
    print('\nChoisies sur 2020-2023 (positives sur 2020-21 ET 2022-23, ≥ 300 trades), triées par R moyen 2020-2023 :')
    for _, r in sel.head(15).iterrows(): print(f"  {r.v:28s} 2020-23 {r['is']:+.3f} R ({r.nis}) → 2024-26 {r.oos:+.3f} R ({r.noos}), {r.pos}/11 cryptos positives")
