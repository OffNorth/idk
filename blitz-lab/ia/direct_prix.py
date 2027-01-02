"""Bougies 5 min prolongées après la fin d'HistData (13/11/2026) avec Yahoo, pour juger les trades en direct → out/px_<marché>.bin
Séance de New York : indices ^NDX, ^GSPC ; nuit, or et argent : futures (NQ, ES, GC, SI) ramenés au niveau de l'indice."""
import json, numpy as np, pandas as pd, sys, os
D = sys.argv[1]
def lit(n):
    r = json.load(open(f'{D}/{n}.json'))['chart']['result'][0]; q = r['indicators']['quote'][0]; a = np.column_stack([r['timestamp'], *[np.array(q[k], dtype=float) for k in ('open', 'high', 'low', 'close')]]); a = a[np.isfinite(a).all(1)]; a = a[a[:, 0] % 300 == 0]; _, i = np.unique(a[:, 0], return_index=True); return a[i]
def hm(t): x = pd.DatetimeIndex(pd.to_datetime(t, unit='s', utc=True)).tz_convert('America/New_York'); return x.hour * 60 + x.minute
for m, idx, fut in (('nas100', 'ndx', 'nq'), ('spx', 'spx', 'es'), ('silver', None, 'silver'), ('gold', None, 'gold')):
    b = np.fromfile(f'../{m}.bin').reshape(-1, 5); end = b[-1, 0]; f = lit(fut); com = np.intersect1d(f[:, 0], b[b[:, 0] > end - 5 * 86400][:, 0]); k = np.median(b[np.isin(b[:, 0], com), 4] / f[np.isin(f[:, 0], com), 4]); f[:, 1:] *= k; f = f[f[:, 0] > end]
    if idx:
        x = lit(idx); x = x[(hm(x[:, 0]) >= 570) & (hm(x[:, 0]) < 960)]; cx = np.intersect1d(x[:, 0], b[b[:, 0] > end - 5 * 86400][:, 0]); kx = np.median(b[np.isin(b[:, 0], cx), 4] / x[np.isin(x[:, 0], cx), 4]); x[:, 1:] *= kx; x = x[x[:, 0] > end]; h = hm(f[:, 0]); f = np.vstack([f[(h < 570) | (h >= 960)], x]); f = f[np.argsort(f[:, 0])]; print(m, 'indice ×', round(kx, 5), end=' ')
    a = np.vstack([b, f]); a = a[np.r_[True, np.diff(a[:, 0]) > 0]]; a.tofile(f'out/px_{m}.bin'); print(m, 'future ×', round(k, 5), len(f), 'bougies ajoutées jusqu’au', pd.to_datetime(a[-1, 0], unit='s'))
