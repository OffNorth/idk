"""Accord entre stratégies : ce que les autres signaux du jour (même marché, actions US ensemble) disent au moment de l'entrée → out/accord.npz
Signaux de la même bougie compris (même clôture, donc connus en même temps). Familles : variantes d'une même stratégie comptées une fois."""
import re, numpy as np, os
from base import *
fam = lambda s: re.sub(r'_(t05|t075|t1be|t1|t2|k\d+).*$', '', s.split(':')[1]); FAM = np.array([fam(s) for s in sid]); GR = np.array(['us' if m in ('nas100', 'spx', 'dow', 'russell') else m for m in mk])
ny = lambda t: ((t - 5 * 3600 + 3600) // 86400).astype(int)  # journée de New York (approchée : bascule vers minuit)
J = ny(ent); COL = ['fam_meme', 'fam_contre', 'ouv_meme', 'ouv_contre', 'res_jour', 'rang_jour', 'dernier', 'dernier_jour', 'res5']
A = np.zeros((len(ent), len(COL))); idx = np.where(intr == 1)[0]; by = {}
for j in idx: by.setdefault((GR[j], J[j]), []).append(j)
last = {}
for s in sids:
    q = np.where(sid == s)[0]; o = q[np.argsort(ent[q], kind='stable')]; ex = np.sort(ext[o]); ro = o[np.argsort(ext[o], kind='stable')]
    for j in o:
        k = np.searchsorted(ex, ent[j], side='right'); A[j, 6] = R[ro[k - 1]] if k else 0; A[j, 8] = R[ro[max(0, k - 5):k]].sum() if k else 0
for L in by.values():
    L = np.array(L)
    for j in L:
        a = L[(ent[L] <= ent[j]) & (L != j)]; sm = a[side[a] == side[j]]; op = a[side[a] != side[j]]; f0 = FAM[j]
        A[j, 0] = len(set(FAM[sm]) - {f0}); A[j, 1] = len(set(FAM[op]) - {f0}); live = a[ext[a] > ent[j]]; A[j, 2] = len(set(FAM[live[side[live] == side[j]]]) - {f0}); A[j, 3] = len(set(FAM[live[side[live] != side[j]]]) - {f0})
        cl = a[ext[a] <= ent[j]]; seen = {}
        for q in cl: seen[FAM[q]] = R[q]
        A[j, 4] = np.clip(sum(np.clip(v, -1, 2) for v in seen.values()), -4, 4); mine = a[sid[a] == sid[j]]; A[j, 5] = len(mine); cm = mine[ext[mine] <= ent[j]]; A[j, 7] = R[cm[np.argmax(ext[cm])]] if len(cm) else 0
A[:, 6:9] = np.clip(A[:, 6:9], -5, 5)
np.savez_compressed(f'out/accord{SUF}.npz', A=A, col=np.array(COL)); print({c: round(float(A[idx, i].mean()), 3) for i, c in enumerate(COL)})
