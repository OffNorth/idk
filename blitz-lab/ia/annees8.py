"""Les 8 comptes futures « 1 trade par jour » année par année (année d'ouverture du compte, 12 mois chacun) : sans IA → avec l'IA (moyenne de 5 entraînements).
Lit out/rj/<compte>_<mode>.json (écrits par rejeu.js ; bulenox1 et topstep1 : sans gold:g_nypdl)."""
import json, os
import numpy as np
C = ('luciddaily1', 'luciddaily150', 'luciddailyu1', 'lucidprou1', 'mffuu1', 'apexu1', 'bulenox1', 'topstep1'); M = [f'ia-fi{g}--3' for g in ('', 1, 2, 3, 4)]
L = lambda a, m: json.load(open(f'out/rj/{a}_{m}.json')); D = {a: {m: L(a, m) for m in ['sans'] + M} for a in C}
for a in C: print(f"{a:14s} sans IA {np.mean([z['net'] for z in D[a]['sans']]):+7.0f} | avec {np.mean([z['net'] for m in M for z in D[a][m]]):+7.0f} | départs {len(D[a]['sans'])}")
ys = sorted({z['from'][:4] for z in D[C[0]]['sans']}); tot = np.zeros(2); print('\nannée | somme des 8 comptes : sans IA → avec | années-comptes gagnantes : sans → avec | comptes où l’IA fait mieux')
for y in ys:
    f = lambda a, m: [z['net'] for z in D[a][m] if z['from'][:4] == y]; s = [np.mean(f(a, 'sans')) for a in C]; i = [np.mean([x for m in M for x in f(a, m)]) for a in C]
    gs = np.mean([x > 0 for a in C for x in f(a, 'sans')]); gi = np.mean([x > 0 for a in C for m in M for x in f(a, m)]); print(f'{y} ({len(f(C[0], "sans"))} départs) {sum(s):+8.0f} → {sum(i):+8.0f} | {100*gs:3.0f} % → {100*gi:3.0f} % | {sum(x > v for x, v in zip(i, s))}/8')
g = lambda ms: np.mean([z['net'] > 0 for a in C for m in ms for z in D[a][m]]); p = lambda ms: np.mean([np.quantile([z['net'] for z in D[a][m]], .1) for a in C for m in ms])
print(f'gagnant en tout : {100*g(["sans"]):.0f} % → {100*g(M):.0f} % | 10 % pires, moyenne par compte : {p(["sans"]):+.0f} → {p(M):+.0f} | pire année d’un compte : {min(z["net"] for a in C for z in D[a]["sans"]):+.0f} → {min(z["net"] for a in C for m in M for z in D[a][m]):+.0f}')
# Même calcul contre 10 tirages de refus au hasard (6 comptes : bulenox1 et topstep1 n'ont de tirages qu'avec g_nypdl), années où les stratégies n'ont pas été choisies / années où elles l'ont été
C6 = C[:6]; H = [f'hasard-{k}--25' for k in range(1, 11)]
for nom, a, b in (('départs 2015–2023', '2015', '2023'), ('départs 2024–2025', '2024', '2025')):
    f = lambda ac, m: np.mean([z['net'] for z in L(ac, m) if a <= z['from'][:4] <= b]); s = sum(f(x, 'sans') for x in C6); i = [sum(f(x, m) for x in C6) for m in M]; h = sorted(sum(f(x, m) for x in C6) for m in H)
    s8 = sum(f(x, 'sans') for x in C); i8 = np.mean([sum(f(x, m) for x in C) for m in M])
    print(f'{nom} : 6 comptes sans IA {s:+.0f} | IA {np.mean(i):+.0f} [{min(i):+.0f} … {max(i):+.0f}] | hasard {np.mean(h):+.0f} [{h[0]:+.0f} … {h[-1]:+.0f}] | entraînements au-dessus de tous les hasards {sum(x > h[-1] for x in i)}/5 || 8 comptes : sans {s8:+.0f} → IA {i8:+.0f} par an')
