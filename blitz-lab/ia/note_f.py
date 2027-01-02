"""Note d'un essai : lien entre gain prévu et gain réel (t groupé par jour), et gardés − tous à 30 % et 50 % de refus par année. note.py <fichier> <marchés>"""
import sys, numpy as np
from base import *
def pente(p, k):
    x = p[k].copy(); w = N[k]; r = np.clip(R[k], -2, 5); yy = yr[k]
    for y in np.unique(yy): q = yy == y; x[q] = (x[q] - np.average(x[q], weights=w[q])) / max(1e-9, np.sqrt(np.average((x[q] - np.average(x[q], weights=w[q])) ** 2, weights=w[q]))); r[q] -= np.average(r[q], weights=w[q])
    bb = (w * x * r).sum() / (w * x * x).sum(); u, ix = np.unique(day[k], return_inverse=True); e = np.bincount(ix, w * x * (r - bb * x)); return bb, bb / (np.sqrt((e ** 2).sum()) / (w * x * x).sum())
def garde(p, k, q):
    g = []
    for y in np.unique(yr[k]):
        j = np.where(k & (yr == y))[0]; o = j[np.argsort(p[j])]; c = np.cumsum(N[o]) / N[o].sum(); a = o[c > q]; g.append(np.average(R[a], weights=N[a]) - np.average(R[j], weights=N[j]))
    return np.mean(g), sum(x > 0 for x in g), len(g)

def ligne(nom, p, b0):
    s = f'{nom:28s}'
    for nm, kk in (('2013–19', b0 & (yr < 2020)), ('2020–26', b0 & (yr >= 2020))): b, t = pente(p, kk); s += f' | {nm} t {t:+.1f}' + ''.join(' · %d%% : %+.3f %d/%d' % (100 * q, *garde(p, kk, q)) for q in (.3, .5))
    return s
