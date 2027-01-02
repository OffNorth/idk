"""IA commune (un modèle indices US + argent, un modèle or), marche année par année sur le jeu de JEU. python3 commun.py <part 0-3> → out/cm<suffixe>_<part>.npz"""
import sys
from modele import *
k = int(sys.argv[1]); p = np.full(len(R), np.nan)
for y in range(2013, 2027)[k::4]:
    for g, m in GM.items():
        te = np.where(m & (yr == y))[0]
        if len(te): p[te] = apprend(np.where(m & (ext < Y(y)))[0])(te)
np.savez(f'out/cm{SUF}_{k}.npz', p=p)
