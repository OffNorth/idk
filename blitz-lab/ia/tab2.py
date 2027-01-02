"""Tableau de out/lot2.txt : gain moyen / médian sur 1 an, années gagnantes, 1re évaluation, par compte et par mode"""
import re, sys
L = {}
for l in open(sys.argv[1] if len(sys.argv) > 1 else 'out/lot2.txt'):
    m = re.match(r'(\S+)\s+(\S+)\s+refusés\s+(\d+)%(.*)', l)
    if not m: continue
    for p, s in re.findall(r'\| (\S+) : (.*?)(?= \||$)', m[4]): L.setdefault((m[1], p), {})[m[2]] = (int(m[3]), *[int(re.search(k + r' (-?\d+)', s)[1]) for k in ('moy', 'méd', 'p10', 'gagnant', '1re')], float(re.search(r'évals ([\d.]+)', s)[1]), float(re.search(r'retraits ([\d.]+)', s)[1]))
for (a, p), d in sorted(L.items()):
    print(f'\n{a} {p}'); 
    for m, v in sorted(d.items()): print(f'   {m:16s} refusés {v[0]:3d}% | moyenne {v[1]:+8d} | médiane {v[2]:+8d} | pire 10% {v[3]:+8d} | gagnantes {v[4]:3d}% | 1re éval {v[5]:3d}% | évals {v[6]:5.1f} | retraits {v[7]:4.1f}')
