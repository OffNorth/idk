"""Note d'un essai : lien entre gain prévu et gain réel (t groupé par jour), et gardés − tous à 30 % et 50 % de refus par année. note.py <fichier> <marchés>"""
import sys
from note_f import *
Z = np.load(sys.argv[1]); b0 = (N > 0) & np.isin(yr, YEARS) & (intr == 1) & np.isin(mk, sys.argv[2].split(','))
for k in [x[2:] for x in Z.files if x.startswith('o_')]: print(ligne(k, Z['o_' + k], b0))
