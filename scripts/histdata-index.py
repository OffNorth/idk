#!/usr/bin/env python3
"""Nasdaq 100 / S&P 500 (CFD HistData, gratuit) en 1 min depuis 2010 -> bougies 5 min.
    python3 scripts/histdata-index.py NSXUSD   -> data/research/NSXUSD-5m.json = [[t UTC, o, h, l, c], ...]
Heures HistData = UTC-5 toute l'annee ; l'avance d'1 h en ete deja vue sur l'or est a verifier sur l'ouverture de 9 h 30 (voir newstrats7)."""
import datetime, io, json, os, re, sys, urllib.parse, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'research'); P = sys.argv[1]; UA = {'User-Agent': 'Mozilla/5.0'}
def get(a):
    y, m = a; name = f'{y}{m:02d}' if m else str(y); path = os.path.join(R, 'histdata', f'{P}_M1_{name}.zip')
    if os.path.exists(path) and os.path.getsize(path) > 1000: return path
    page = f'https://www.histdata.com/download-free-forex-historical-data/?/ascii/1-minute-bar-quotes/{P.lower()}/' + (f'{y}/{m}' if m else str(y))
    try:
        h = urllib.request.urlopen(urllib.request.Request(page, headers=UA), timeout=60).read().decode('utf8', 'ignore')
        tk = re.search(r'id="tk" value="([0-9a-f]+)"', h)
        if not tk: return None
        b = urllib.parse.urlencode({'tk': tk[1], 'date': y, 'datemonth': name, 'platform': 'ASCII', 'timeframe': 'M1', 'fxpair': P}).encode()
        d = urllib.request.urlopen(urllib.request.Request('https://www.histdata.com/get.php', data=b, headers={**UA, 'Referer': page}), timeout=180).read()
    except Exception as e: print(name, e, flush=True); return None
    if d[:2] != b'PK': return None
    open(path, 'wb').write(d); return path
t = datetime.date.today(); jobs = [(y, None) for y in range(2010, t.year)] + [(t.year, m) for m in range(1, t.month + 1)]
with ThreadPoolExecutor(2) as ex: files = [(j, f) for j, f in zip(jobs, ex.map(get, jobs))]
print('absents :', [j for j, f in files if not f]); agg = {}
for _, f in files:
    if not f: continue
    z = zipfile.ZipFile(f); n = [x for x in z.namelist() if x.endswith('.csv')][0]
    for line in io.TextIOWrapper(z.open(n)):
        a = line.split(';'); s = a[0]
        if len(a) < 5: continue
        e = int(datetime.datetime(int(s[:4]), int(s[4:6]), int(s[6:8]), int(s[9:11]), int(s[11:13]), tzinfo=datetime.timezone.utc).timestamp()) + 5 * 3600
        k = e - e % 300; o, h, l, c = map(float, a[1:5]); q = agg.get(k)
        if q is None: agg[k] = [o, h, l, c]
        else: q[1] = max(q[1], h); q[2] = min(q[2], l); q[3] = c
json.dump([[k, *agg[k]] for k in sorted(agg)], open(os.path.join(R, f'{P}-5m.json'), 'w')); print(P, len(agg), 'bougies 5 min')
