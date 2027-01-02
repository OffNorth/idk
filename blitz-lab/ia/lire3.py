"""out/lot3.txt : nouvelle IA contre « sans » et contre 10 refus au hasard (même part), par compte et par période ; place = nombre de tirages au hasard battus"""
import re, sys
D = {}
for l in open('out/lot3.txt'):
    m = re.match(r'(\S+)\s+(\S+)\s+refusés\s+(\d+)%(.*)', l)
    if not m: continue
    for p, s in re.findall(r'\| ([^|]+?) : (moy.*?)(?= \||$)', m[4]): D.setdefault(m[1], {}).setdefault(p, {})[m[2]] = (int(m[3]), *[int(re.search(k + r' (-?\d+)', s)[1]) for k in ('moy', 'méd', 'p10', 'gagnant', '1re')])
for a, P in D.items():
    print('\n' + a)
    for p, d in P.items():
        h = [v for k, v in d.items() if k.startswith('hasard')]; hm = sorted(v[1] for v in h); o = []
        for k in ('sans', *(sys.argv[1].split() if len(sys.argv) > 1 else ('ia:sm:.2', 'ia:sm:.3', 'ia:sm:.5'))):
            if k in d: v = d[k]; o.append(f'{k} (−{v[0]}%) {v[1]:+d} {v[4]}% vert 1re {v[5]}%' + (f' bat {sum(v[1] > x for x in hm)}/{len(hm)}' if hm else ''))
        if hm: o.append(f'hasard {hm[0]:+d} … méd {hm[len(hm)//2]:+d} … {hm[-1]:+d}')
        print(f'  {p:8s}', ' | '.join(o))
