"""Semaines jamais vues (14/11 → 31/12/2026) : version « seul le marché » contre l'IA en service, sur les mêmes signaux. JEU=jeu_px python3 recent2.py"""
from modele import *
from essai5 import VAR, arbres, droite
F = VAR['seul_marche']; FIN = 1794700800; p = np.full(len(R), np.nan); rk = np.full(len(R), np.nan)
def app(tr): a, b = arbres(F, tr, True), droite(F, tr, True); return lambda ix: (a(ix) + b(ix)) / 2
for g, m in GM.items():
    for y in (2024, 2025): te = np.where(m & (yr == y))[0]; p[te] = app(np.where(m & (ext < Y(y)))[0])(te)
    a = np.where(m & (ent >= Y(2026)) & (ent < FIN))[0]; p[a] = app(np.where(m & (ext < Y(2026)))[0])(a)
    te = np.where(m & (ent >= FIN))[0]; p[te] = app(np.where(m & (ext < FIN))[0])(te); ref = np.where(m & (N > 0) & (ent >= FIN - 2 * 365.25 * 86400) & (ent < FIN))[0]; rk[te] = rang(p, ref, te, g == 'or')
np.savez('out/recent2.npz', p=p, rk=rk, ent=ent, sid=np.array([str(s) for s in sid]), R=R, N=N)
sv = np.fromfile('out/service_px.bin'); f = lambda k: '%+.3f ± %.3f (%d)' % (*dmean(R[k], N[k], day[k]), k.sum()) if k.sum() > 2 else '–'; b = (ent >= FIN) & (N > 0) & np.isfinite(rk)
for nm, q in (('tout', b), ('indices US + argent', b & GM['us']), ('or', b & GM['or'])):
    print(nm, ': tous', f(q)); k = np.isfinite(sv); print('   IA en service    : gardés', f(q & (~k | (sv >= .4177))), '| refusés', f(q & k & (sv < .4177)))
    for t in (.2, .3, .4, .5): print(f'   nouvelle, refus {int(t*100)} % : gardés', f(q & (rk >= t)), '| refusés', f(q & (rk < t)))
