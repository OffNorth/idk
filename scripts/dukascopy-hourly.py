#!/usr/bin/env python3
"""Bougies 1 h Dukascopy (un fichier par mois, bien plus rapide que les fichiers 1 min par jour).
    python3 scripts/dukascopy-hourly.py INSTRUMENT DIVISEUR AAAA-MM AAAA-MM
Sortie : data/research/<instrument>-1h.json = [[t, o, h, l, c, v], …] (t en secondes UTC, début de la bougie)."""
import datetime, json, lzma, os, struct, sys, time, urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SYM, DIV = sys.argv[1], float(sys.argv[2])
y0, m0 = map(int, sys.argv[3].split('-')); y1, m1 = map(int, sys.argv[4].split('-'))
CACHE = os.path.join(ROOT, 'data', 'research', 'duka', SYM + '-1h'); os.makedirs(CACHE, exist_ok=True)

def fetch(y, m):
    path = os.path.join(CACHE, f'{y}-{m:02d}.bi5')
    if os.path.exists(path): return open(path, 'rb').read()
    url = f'https://datafeed.dukascopy.com/datafeed/{SYM}/{y}/{m - 1:02d}/BID_candles_hour_1.bi5'
    for a in range(20):
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=30).read()
            open(path, 'wb').write(data); return data
        except urllib.error.HTTPError as e:
            if e.code == 404: open(path, 'wb').write(b''); return b''
        except Exception: pass
        time.sleep(min(20, 2 + a))
    return None

rows, miss = [], []
y, m = y0, m0
while (y, m) <= (y1, m1):
    raw = fetch(y, m)
    if not raw: miss.append(f'{y}-{m:02d}')
    else:
        d = lzma.decompress(raw)
        base = int(datetime.datetime(y, m, 1, tzinfo=datetime.timezone.utc).timestamp())
        for k in range(len(d) // 24):
            t, o, c, l, h, v = struct.unpack('>5if', d[k * 24:(k + 1) * 24])
            if v > 0: rows.append([base + t, o / DIV, h / DIV, l / DIV, c / DIV, v])
    m += 1
    if m == 13: y, m = y + 1, 1
rows.sort()
json.dump(rows, open(os.path.join(ROOT, 'data', 'research', SYM.lower() + '-1h.json'), 'w'))
print(f'{SYM} : {len(rows)} bougies 1 h, mois manquants : {miss or "aucun"}')
