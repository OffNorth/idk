"""Lecture des lignes écrites par rejeu.js (out/lot*.txt) : { compte : { période : { mode : [moyenne, % d’années gagnantes, % 1re éval, 10 % pires] } } }"""
import re, os
def lire(f):
    D = {}
    for l in open(f) if os.path.exists(f) else []:
        m = re.match(r'(\S+)\s+(\S+)\s+refusés\s+(\d+)%(.*)', l)
        if m:
            for p, s in re.findall(r'\| ([^|]+?) : (moy.*?)(?= \||$)', m[4]): D.setdefault(m[1], {}).setdefault(p, {})[m[2]] = [int(re.search(k + r' (-?\d+)', s)[1]) for k in ('moy', 'gagnant', '1re', 'p10')]
    return D
