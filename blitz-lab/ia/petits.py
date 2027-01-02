"""Stratégies à petit objectif (celles des comptes futures et 1 trade / jour) : IA dédiée, apprise seulement sur elles (marche année par année).
python3 petits.py <part 0-3>  → out/pt_<part>.npz ; python3 petits.py lire"""
import sys, re, json
from modele import *
sm = np.array([bool(re.search('_t05|_t075|_t1be', s)) for s in sid]) & (intr == 1) & np.isin(mk, ['nas100', 'spx', 'silver', 'dow'])
win = W.astype(float); YT = list(range(2013, 2027))
def parts(y):
    te = np.where(sm & (yr == y))[0]; tr = np.where(sm & (ext < Y(y)))[0]; big = np.where(GM['us'] & (ext < Y(y)))[0]; o = {}
    a, b = gb(F2, tr, ml=300), lin(F0, tr); o['dedie'] = (a(te) + b(te)) / 2
    a = gb(F2, tr, T=win, ml=300); b = lin(F0, tr, T=win); o['dedie_gagne'] = (a(te) + b(te)) / 2
    w = np.r_[big, tr, tr, tr]; a, b = gb(F2, w, ml=1000), lin(F0, w); o['tout_x4'] = (a(te) + b(te)) / 2     # tout, avec 4 fois plus de poids aux petits objectifs
    a, b = gb(F2, big), lin(F0, big); o['commun'] = (a(te) + b(te)) / 2
    return te, o
if sys.argv[1] != 'lire':
    k = int(sys.argv[1]); R_ = {n: np.full(len(R), np.nan) for n in ('dedie', 'dedie_gagne', 'tout_x4', 'commun')}
    for y in YT[k::4]:
        te, o = parts(y)
        for n in o: R_[n][te] = o[n]
    np.savez(f'out/pt_{k}.npz', **R_)
