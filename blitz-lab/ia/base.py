"""Test glissant de l'IA validatrice sur 16 ans : chaque année jugée par des modèles entraînés seulement sur les trades terminés avant.
Poids = nombre de comptes actifs qui suivent la stratégie (out/suivi.json). Écart type par JOUR (les signaux d'un même jour se ressemblent)."""
import json, numpy as np, datetime as dt, os
JEU = os.environ.get('JEU', 'jeu'); SUF = JEU[3:]  # jeu_bl : avec les stratégies de Blitz et Prime ; JEU=jeu_px : signaux prolongés jusqu'au 31/12/2026
D = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), f'out/{JEU}.json'))); rows = D['rows']; NAMES = D['names']
ent = np.array([r[0] for r in rows], float); ext = np.array([r[1] for r in rows], float); mk = np.array([r[2] for r in rows]); sid = np.array([r[3] for r in rows])
intr = np.array([r[4] for r in rows]); R = np.array([r[6] for r in rows], float); W = np.array([r[7] for r in rows]); side = np.array([r[8] for r in rows]); X = np.array([r[11] for r in rows], np.float32)
P = np.array([r[9] for r in rows], float); SL = np.array([r[10] for r in rows], float)
SUIVI = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out/suivi.json'))); N = np.array([SUIVI.get(s, 0) for s in sid], float)
sids = sorted(set(sid)); mks = sorted(set(mk)); S = np.array([sids.index(s) for s in sid]); M = np.array([mks.index(m) for m in mk])
Y = lambda y: dt.datetime(y, 1, 1, tzinfo=dt.timezone.utc).timestamp(); yr = np.array([dt.datetime.fromtimestamp(t, dt.timezone.utc).year for t in ent]); day = (ent // 86400).astype(int)
YEARS = list(range(2013, 2027))
def dmean(r, w, d):
    """moyenne pondérée et erreur type groupée par jour"""
    if w.sum() == 0: return 0., 9.
    m = (r * w).sum() / w.sum(); u, ix = np.unique(d, return_inverse=True); z = np.bincount(ix, (r - m) * w); return m, np.sqrt((z ** 2).sum()) / w.sum()
