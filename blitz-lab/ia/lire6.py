"""gold:g_nypdl retirée (out/lot6_sans.txt) contre gardée (out/lot3.txt), vraies années depuis 2015, sans IA et avec l'IA à 30 % (moyenne de 3 entraînements)"""
import re
from lots import lire
A, B = lire('out/lot3.txt'), lire('out/lot6_sans.txt'); mo = lambda l, i: sum(x[i] for x in l) / len(l); K = ('ia:fi:.3', 'ia:fi1:.3', 'ia:fi2:.3'); t = {}
for a in B:
    for p in B[a]:
        if 'sans' not in B[a][p] or len([k for k in K if k in B[a][p]]) < 3: continue
        u = lambda D: [D[a][p][k] for k in K]; x = (A[a][p]['sans'][0], B[a][p]['sans'][0], mo(u(A), 0), mo(u(B), 0)); q = t.setdefault(p, [0] * 4)
        for i in range(4): q[i] += x[i]
        print(f"{a if p == 'tout' else '':10s}{p:8s} sans IA : {x[0]:+.0f} ({A[a][p]['sans'][1]} %) → {x[1]:+.0f} ({B[a][p]['sans'][1]} %) | avec IA : {x[2]:+.0f} ({mo(u(A), 1):.0f} %) → {x[3]:+.0f} ({mo(u(B), 1):.0f} %)")
for p, q in t.items(): print(f'somme {p} : sans IA {q[0]:+.0f} → {q[1]:+.0f} | avec IA {q[2]:+.0f} → {q[3]:+.0f}')
