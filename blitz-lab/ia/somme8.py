"""Les 8 comptes futures « 1 trade par jour » ensemble : somme par entraînement de l'IA (5) contre somme par tirage de refus au hasard (10), vraies années depuis 2015, $ par an"""
import re
from lots import lire
A = lire('out/lot3.txt'); C = ('luciddaily1', 'luciddaily150', 'luciddailyu1', 'lucidprou1', 'mffuu1', 'apexu1', 'bulenox1', 'topstep1')
M = ('topstepu', 'luciddailyu', 'bulenoxu', 'topstep', 'alphas')
for nom, L in (('8 comptes 1 trade/jour', C), ('5 comptes plusieurs trades/jour', M)):
    for p in ('tout', '2015–19', '2019–26'):
        s = sum(A[a][p]['sans'][0] for a in L); ia = [sum(A[a][p][f'ia:fi{g}:.3'][0] for a in L) for g in ('', 1, 2, 3, 4)]
        hs = sorted(set.intersection(*[{k for k in A[a][p] if k.startswith('hasard')} for a in L])); h = sorted(sum(A[a][p][k][0] for a in L) for k in hs)
        print(f'{nom} {p:8s} sans IA {s:+7d} | IA {sum(ia)/5:+7.0f} [{min(ia):+d} … {max(ia):+d}] | hasard {sum(h)/len(h):+7.0f} [{h[0]:+d} … {h[-1]:+d}] n={len(h)} | entraînements au-dessus du meilleur hasard : {sum(x > h[-1] for x in ia)}/5, au-dessus de « sans » : {sum(x > s for x in ia)}/5')
