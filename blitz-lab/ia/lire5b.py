"""out/lot5.txt : mise selon la note (× 0,5 → × 1,5) contre « sans », contre le refus à 30 % et contre des notes au hasard"""
import re
from lots import lire
A, B = lire('out/lot3.txt'), lire('out/lot5.txt'); mo = lambda l, i: sum(x[i] for x in l) / len(l); tot = {}
for a, P in B.items():
    for p, d in P.items():
        v = [x for k, x in d.items() if k.startswith('mise:fi')]; h = [x for k, x in d.items() if k.startswith('mise:h')]; s = A[a][p]['sans']; ref = [x for k, x in A[a][p].items() if re.match(r'ia:fi\d?:\.3', k)]
        if not v or not h: continue
        print(f'{a if p == "tout" else "":14s}{p:8s} sans {s[0]:+6d} ({s[1]} %) | refus 30 % {mo(ref, 0):+7.0f} ({mo(ref, 1):.0f} %) | mise selon la note {mo(v, 0):+7.0f} ({mo(v, 1):.0f} %) [{min(x[0] for x in v):+d} … {max(x[0] for x in v):+d}] n={len(v)} | mise au hasard {mo(h, 0):+7.0f} ({mo(h, 1):.0f} %) [{min(x[0] for x in h):+d} … {max(x[0] for x in h):+d}]')
        t = tot.setdefault(p, [0] * 5); t[0] += s[0]; t[1] += mo(ref, 0); t[2] += mo(v, 0); t[3] += mo(h, 0); t[4] += 1
for p, t in tot.items(): print(f'somme de {t[4]} comptes, {p} : sans {t[0]:+.0f} | refus {t[1]:+.0f} | mise selon la note {t[2]:+.0f} | mise au hasard {t[3]:+.0f}')
