"""Lecture d'un essai : lire.py <fichier> <marchés séparés par des virgules> [refus]"""
import sys, numpy as np
from base import *
Z = np.load(sys.argv[1]); ks = [k[2:] for k in Z.files if k.startswith('q_')]; ms = sys.argv[2].split(','); qq = [float(x) for x in (sys.argv[3] if len(sys.argv) > 3 else '.2,.3,.4,.5').split(',')]
mask = (N > 0) & np.isin(yr, YEARS) & (intr == 1) & np.isin(mk, ms); d = lambda s: dmean(R[s], N[s], day[s]); m, e = d(mask); m1, m2 = mask & (yr < 2020), mask & (yr >= 2020)
print(f'== {sys.argv[2]} : {mask.sum()} signaux, sans IA {m:+.4f} ± {e:.4f} (2013–19 {d(m1)[0]:+.4f}, 2020–26 {d(m2)[0]:+.4f})')
for q in qq:
    for k in ks:
        z = Z['q_' + k]; keep = mask & (z >= q); ref = mask & (z < q); g = []
        for y in YEARS:
            a, b = keep & (yr == y), mask & (yr == y)
            if N[b].sum() and N[a].sum(): g.append((R[a] * N[a]).sum() / N[a].sum() - (R[b] * N[b]).sum() / N[b].sum())
        r = d(ref); print(f'refus {int(round(q*100))}% {k:15s} gardés {d(keep)[0]:+.4f} | refusés {r[0]:+.4f} ± {r[1]:.4f} ({100 * N[ref].sum() / N[mask].sum():.0f}%) | mieux {sum(x > 0 for x in g)}/{len(g)} | gardés−tous 2013–19 {d(keep & m1)[0] - d(m1)[0]:+.4f} · 2020–26 {d(keep & m2)[0] - d(m2)[0]:+.4f}')
