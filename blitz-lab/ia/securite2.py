"""Sécurité de l'IA avec TOUS les signaux jugés (suivis ou non, comme en direct avec AI_LEARN_ALL) et avec les suivis seulement ; règles « refusés − gardés > marge »"""
import numpy as np
from base import *
r = np.load('out/rang_fi.npz')['r']; rng = np.random.default_rng(3)
def prepare(tous):
    k = np.where(((N > 0) | tous) & (intr == 1) & (yr >= 2015) & np.isfinite(r))[0]; k = k[np.argsort(ext[k])]; return k, ((ext[k] - 1.42e9) // (7 * 86400)).astype(int)
def essai(k, w, rk, suivi, n, marge, mini):
    ok = rk >= .3; rr = R[k]; mode, out, obs = 'block', 0., 0; W_ = np.unique(w); pos = np.searchsorted(w, W_)
    for i, a in enumerate(pos):
        b = pos[i + 1] if i + 1 < len(pos) else len(k); ix = np.arange(a, b)[suivi[a:b]]; out += rr[ix].sum() if mode == 'observe' else rr[ix][ok[ix]].sum(); obs += mode == 'observe'
        h = np.arange(max(0, b - 20 * n), b); no, ye = rr[h][~ok[h]][-n:], rr[h][ok[h]][-n:]
        if len(no) >= mini and len(ye) >= mini: g = no.mean() - ye.mean(); mode = 'observe' if g > marge else 'block' if g < 0 or mode == 'block' else mode
    return out / 12, obs / len(W_)
for tous in (False, True):
    k, w = prepare(tous); suivi = N[k] > 0; fx = [np.random.default_rng(s).permutation(r[k]) for s in range(5)]; nb = len(k) / 12
    print(f'\n{"tous les signaux jugés" if tous else "signaux suivis"} : {nb:.0f} par an ; suivis, R/an : tout {R[k][suivi].sum()/12:.0f} | toujours bloquer {R[k][suivi & (r[k] >= .3)].sum()/12:.0f} | sans talent {np.mean([R[k][suivi & (f >= .3)].sum()/12 for f in fx]):.0f}')
    for n, marge, mini in ((60, 0, 20), (60, .1, 40), (60, .2, 40), (100, .1, 60), (150, .1, 100), (150, .2, 100), (300, .05, 200), (300, .1, 200), (500, .05, 300), (500, 0., 300)):
        a, o = essai(k, w, r[k], suivi, n, marge, mini); z = [essai(k, w, f, suivi, n, marge, mini) for f in fx]; print(f'  {n:3d} derniers, marge {marge:.2f}, min {mini:3d} : vraie IA {a:4.0f} R/an (observation {100*o:3.0f} %) | sans talent {np.mean([x[0] for x in z]):4.0f} R/an ({100*np.mean([x[1] for x in z]):3.0f} %)')
