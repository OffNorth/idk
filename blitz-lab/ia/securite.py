"""Sécurité de l'IA (revue du dimanche) : quand faut-il la repasser en observation ? Rejeu semaine par semaine 2015 → 2026 sur les signaux suivis, chaque signal compté une fois.
Règle : n derniers refusés et n derniers gardés ; observation si refusés − gardés > marge. Comparé à toujours bloquer, avec la vraie IA et avec une IA sans aucun talent (notes mélangées)."""
import numpy as np
from base import *
r = np.load('out/rang_fi.npz')['r']; k = np.where((N > 0) & (intr == 1) & (yr >= 2015) & np.isfinite(r))[0]; k = k[np.argsort(ext[k])]; w = ((ext[k] - 1.42e9) // (7 * 86400)).astype(int)
def essai(rk, n, marge, mini):
    ok = rk >= .3; rr = R[k]; mode, out, obs = 'block', [], 0; W_ = np.unique(w); pos = np.searchsorted(w, W_)
    for i, a in enumerate(pos):
        b = pos[i + 1] if i + 1 < len(pos) else len(k); ix = np.arange(a, b); out.append(rr[ix].sum() if mode == 'observe' else rr[ix][ok[ix]].sum()); obs += mode == 'observe'
        h = np.arange(max(0, b - 20 * n), b); no, ye = rr[h][~ok[h]][-n:], rr[h][ok[h]][-n:]
        if len(no) >= mini and len(ye) >= mini:
            g = no.mean() - ye.mean(); mode = 'observe' if g > marge else 'block' if g < 0 or mode == 'block' else mode
    return np.array(out), obs / len(W_)
rng = np.random.default_rng(3); faux = rng.permutation(r[k]); tot = R[k].sum() / 12; n1 = (r[k] >= .3)
print('R par an, tous les signaux %.0f | toujours bloquer : vraie IA %.0f, IA sans talent %.0f' % (tot, R[k][n1].sum() / 12, R[k][faux >= .3].sum() / 12))
for n, marge, mini in ((60, 0, 20), (60, .1, 40), (120, .1, 60), (200, .1, 100), (200, .05, 100), (300, .1, 150), (300, .05, 150)):
    a, o = essai(r[k], n, marge, mini); b, q = essai(faux, n, marge, mini); print(f'  {n} derniers, marge {marge} : vraie IA {a.sum()/12:.0f} R/an, en observation {100*o:.0f} % des semaines | sans talent {b.sum()/12:.0f} R/an, {100*q:.0f} %')
