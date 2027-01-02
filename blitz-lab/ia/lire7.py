"""out/lot7.txt : le mieux noté d'abord quand plusieurs signaux tombent ensemble (tri), avec ou sans refus, contre le refus seul (moyennes sur les mêmes entraînements)"""
import re
from lots import lire
A, T, S6 = lire('out/lot3.txt'), lire('out/lot7.txt'), lire('out/lot6_sans.txt'); mo = lambda l, i: sum(x[i] for x in l) / max(1, len(l))
for a in T:
    ref = S6 if a in ('bulenox1', 'topstep1') else A
    for p, d in T[a].items():
        g = [k[4:] for k in d if k.startswith('tri:') and k.endswith(':.3')]; z = [d['tri:' + k] for k in g]; r = [x for k in g for x in [ref[a][p].get('ia:' + k) or d.get('ia:' + k)] if x]; o = [v for k, v in d.items() if k.startswith('tri:') and k.endswith(':0')]
        print(f'{a if p == "tout" else "":14s}{p:8s} sans IA {ref[a][p]["sans"][0]:+6d} ({ref[a][p]["sans"][1]} %) | refus 30 % {mo(r, 0):+7.0f} ({mo(r, 1):.0f} %) n={len(r)} | refus + mieux noté d’abord {mo(z, 0):+7.0f} ({mo(z, 1):.0f} %) n={len(z)}' + (f' | mieux noté d’abord, sans refus {mo(o, 0):+7.0f} ({mo(o, 1):.0f} %) n={len(o)}' if o else ''))
