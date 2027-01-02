"""Où l'IA trie : signaux de la liste de chaque compte, gardés contre refusés (rang « mix » 30 / 40 %), par période et par type d'objectif"""
import json, re
from base import *
z = np.load('out/rangs.npz'); mix = z['mix']; L = json.load(open('out/listes.json')); ok = np.isfinite(mix) & (intr == 1)
f = lambda k: ('%+.3f±%.3f n%5d' % (*dmean(R[k], np.ones(k.sum()), day[k]), k.sum())) if k.sum() > 30 else '–'
key = np.array([str(s) for s in sid])  # déjà « marché:stratégie »
typ = np.array(['0,5 R' if re.search('_t05', s) else '0,75 R' if '_t075' in s else '1 R (be)' if '_t1be' in s else 'plein' for s in sid])
us = np.isin(mk, ['nas100', 'spx', 'silver', 'dow'])
print('par type d’objectif (indices US + argent), refus 30 %, une ligne par stratégie suivie')
for t in ('0,5 R', '0,75 R', '1 R (be)', 'plein'):
    for p, q in (('15–19', (yr >= 2015) & (yr <= 2019)), ('20–26', yr >= 2020)):
        k = ok & us & (N > 0) & (typ == t) & q; print(f'  {t:9s} {p} tous', f(k), '| gardés', f(k & (mix >= .3)), '| refusés', f(k & (mix < .3)))
for a in ('luciddaily150', 'bulenox1', 'luciddailyu', 'topstepu', 'bulenoxu', 'the5ers1', 'topstep', 'alphas', 'ftmo1', 'gold'):
    s = np.isin(key, L[a]['s']); print(a)
    for p, q in (('15–19', (yr >= 2015) & (yr <= 2019)), ('20–26', yr >= 2020)):
        for g, h in (('US', us), ('or', mk == 'gold')):
            k = ok & s & q & h
            if k.sum() > 50: print(f'  {p} {g} tous', f(k), '| gardés', f(k & (mix >= .3)), '| refusés', f(k & (mix < .3)))
