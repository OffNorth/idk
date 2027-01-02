"""Réunit les 4 parties d'un essai : joindre.py <préfixe> → out/<préfixe>.npz"""
import numpy as np, sys
p = sys.argv[1]; Z = [np.load(f'out/{p}_{i}.npz') for i in range(4)]; np.savez_compressed(f'out/{p}.npz', **{k: np.nanmax(np.stack([np.where(np.isfinite(z[k]), z[k], -np.inf) for z in Z]), 0) for k in Z[0].files})
