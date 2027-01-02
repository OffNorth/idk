import numpy as np, sys
from base import *
Z = np.load(sys.argv[1]); ks = [k[2:] for k in Z.files if k.startswith('q_')]; base = (N > 0) & np.isin(yr, YEARS)
def tab(mask, name, qq=(.1, .2, .3, .4)):
    m, e = dmean(R[mask], N[mask], day[mask]); print(f'\n== {name} : {mask.sum()} signaux, sans IA {m:+.4f} ± {e:.4f}')
    for q in qq:
        for k in ks:
            z = Z['q_' + k]; keep = mask & (z >= q); ref = mask & (z < q); g = []
            for y in YEARS:
                a, b = keep & (yr == y), mask & (yr == y)
                if N[b].sum() and N[a].sum(): g.append((R[a] * N[a]).sum() / N[a].sum() - (R[b] * N[b]).sum() / N[b].sum())
            m1, m2 = mask & (yr < 2020), mask & (yr >= 2020); d = lambda s: dmean(R[s], N[s], day[s]); r = d(ref)
            print(f'refus {int(q*100)}% {k:12s} gardés {d(keep)[0]:+.4f} | refusés {r[0]:+.4f} ± {r[1]:.4f} ({100 * N[ref].sum() / N[mask].sum():.0f}%) | mieux {sum(x > 0 for x in g)}/{len(g)} | gardés−tous 2013–19 {d(keep & m1)[0] - d(m1)[0]:+.4f} · 2020–26 {d(keep & m2)[0] - d(m2)[0]:+.4f}')
if __name__ == '__main__': tab(base, 'tout'); tab(base & (intr == 1) & (mk == 'nas100'), 'Nasdaq intraday', (.2, .4)); tab(base & (intr == 1) & (mk == 'gold'), 'or intraday', (.2, .4)); tab(base & (intr == 0), 'journalières', (.2, .4))
