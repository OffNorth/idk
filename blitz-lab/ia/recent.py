"""Semaines jamais vues (14/11 → 31/12/2026) : JEU=jeu_px python3 recent.py"""
from modele import *
import json
FIN = 1794700800; p = np.full(len(R), np.nan); rk = np.full(len(R), np.nan)
for g, m in GM.items():
    for y in (2024, 2025): te = np.where(m & (yr == y))[0]; p[te] = apprend(np.where(m & (ext < Y(y)))[0])(te)   # référence des rangs, hors échantillon
    a = np.where(m & (ent >= Y(2026)) & (ent < FIN))[0]; p[a] = apprend(np.where(m & (ext < Y(2026)))[0])(a)
    te = np.where(m & (ent >= FIN))[0]; p[te] = apprend(np.where(m & (ext < FIN))[0])(te); ref = np.where(m & (N > 0) & (ent >= FIN - 2 * 365.25 * 86400) & (ent < FIN))[0]; rk[te] = rang(p, ref, te, g == 'or')
np.savez('out/recent.npz', p=p, rk=rk); f = lambda k: '%+.3f ± %.3f (%d signaux)' % (*dmean(R[k], N[k], day[k]), k.sum()) if k.sum() else '–'; b = (ent >= FIN) & (N > 0) & np.isfinite(rk)
for nm, q in (('tout', b), ('indices US + argent', b & GM['us']), ('Nasdaq', b & (mk == 'nas100')), ('argent', b & (mk == 'silver')), ('or', b & GM['or'])):
    print(nm, ': tous', f(q)); 
    for t in (.3, .4, .5): print(f'   refus {int(t*100)}% : gardés', f(q & (rk >= t)), '| refusés', f(q & (rk < t)))
