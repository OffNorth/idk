"""out/lot3.txt, version finale : moyenne des 5 entraînements (fi, fi1 … fi4) à 30 %, contre « sans » et contre 10 refus au hasard ; par compte et par période"""
import re, sys
D = {}
for l in open('out/lot3.txt'):
    m = re.match(r'(\S+)\s+(\S+)\s+refusés\s+(\d+)%(.*)', l)
    if m:
        for p, s in re.findall(r'\| ([^|]+?) : (moy.*?)(?= \||$)', m[4]): D.setdefault(m[1], {}).setdefault(p, {})[m[2]] = [int(re.search(k + r' (-?\d+)', s)[1]) for k in ('moy', 'gagnant', '1re', 'p10')]
mo = lambda l, i: sum(x[i] for x in l) / len(l); tot = {}
print('$ par an (part d’années gagnantes) | sans IA → hasard (moyenne de 10, étendue) → IA 30 % (moyenne de 5 entraînements, étendue) ; bat : tirages au hasard battus par la moyenne')
for a, P in D.items():
    for p, d in P.items():
        ia = [v for k, v in d.items() if re.match(r'ia:fi\d?:\.3', k)]; h = [v for k, v in d.items() if k.startswith('hasard')]
        if not ia or not h or 'sans' not in d: continue
        x = mo(ia, 0); print(f'{a if p == "tout" else "":14s}{p:8s} sans {d["sans"][0]:+6d} ({d["sans"][1]:2d} %) | hasard {mo(h, 0):+7.0f} ({mo(h, 1):2.0f} %) [{min(v[0] for v in h):+d} … {max(v[0] for v in h):+d}] | IA {x:+7.0f} ({mo(ia, 1):2.0f} %) [{min(v[0] for v in ia):+d} … {max(v[0] for v in ia):+d}] n={len(ia)} bat {sum(x > v[0] for v in h)}/{len(h)}' + ''.join(f' | {k[6:]} {d[k][0]:+d}' for k in ('ia:fi:.2', 'ia:fi:.5') if k in d))
        t = tot.setdefault(p, [0, 0, 0, 0]); t[0] += d['sans'][0]; t[1] += mo(h, 0); t[2] += x; t[3] += 1
for p, t in tot.items(): print(f'somme de {t[3]} comptes, {p}: sans {t[0]:+.0f} | hasard {t[1]:+.0f} | IA {t[2]:+.0f}')
