"""Semaines jamais vues (14/11 → 31/12/2026), version finale : appris jusqu'au 13/11, notes sur les 2 années d'avant. JEU=jeu_px python3 recent3.py → out/recent3.npz"""
from final import *
FIN = 1794700800; p = np.full(len(R), np.nan); rk = np.full(len(R), np.nan)
for g, m in GR.items():
    for y in (2024, 2025): te = np.where(m & (yr == y))[0]; p[te] = apprend(np.where(m & (ext < Y(y)))[0])(te)
    a = np.where(m & (ent >= Y(2026)) & (ent < FIN))[0]; p[a] = apprend(np.where(m & (ext < Y(2026)))[0])(a)
    te = np.where(m & (ent >= FIN))[0]; p[te] = apprend(np.where(m & (ext < FIN))[0])(te); rf = np.where(m & (N > 0) & (ent >= FIN - 2 * 365.25 * 86400) & (ent < FIN))[0]
    if g == 'us': rk[te] = np.searchsorted(np.sort(p[rf]), p[te]) / len(rf)
    else:
        for s in np.unique(S[te]): q, c = te[S[te] == s], rf[S[rf] == s]; rk[q] = np.searchsorted(np.sort(p[c]), p[q]) / len(c) if len(c) >= 60 else 1.
np.savez('out/recent3.npz', rk=rk, ent=ent, sid=np.array([str(s) for s in sid]))
f = lambda k: '%+.3f ± %.3f (%d)' % (*dmean(R[k], N[k], day[k]), k.sum()) if k.sum() > 2 else '–'; b = (ent >= FIN) & (N > 0) & np.isfinite(rk)
for t in (.2, .3, .4): print(f'14/11 → 31/12 : tous {f(b)} | refus {int(t*100)} % : gardés {f(b & (rk >= t))} | refusés {f(b & (rk < t))}')
