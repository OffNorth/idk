"""Trades publiés par le bot (état du 02/01/2027) jugés par la nouvelle IA (out/recent2.npz) et par l'IA en service (avis recalculés) : gardés / refusés, en R."""
import json, sys, numpy as np
z = np.load('out/recent2.npz'); rk, ent, sid, R0 = z['rk'], z['ent'], z['sid'], z['R']
d = json.load(open(sys.argv[1])); P = d.get('data', d)['paper']; av = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else None
ix = {}
for j in np.where(ent > 1794700000)[0]: ix.setdefault(sid[j], []).append(j)
rows = []; miss = {}
for n, p in enumerate(P):
    k = f"{p['market']}:{p['sid']}"; r = p['pnlPct'] / max(1e-9, abs(p['entry'] - p['sl']) / p['entry'] * 100); c = [j for j in ix.get(k, []) if -600 <= p['entryT'] - (ent[j] + 300) <= 1500]
    if not c: miss[k] = miss.get(k, 0) + 1; continue
    j = min(c, key=lambda j: abs(p['entryT'] - ent[j] - 300)); rows.append((k, r, rk[j], R0[j], p['entryT'] // 86400, n))
print('trades publiés', len(P), 'retrouvés', len(rows), 'non retrouvés :', dict(sorted(miss.items(), key=lambda x: -x[1])[:14]))
r = np.array([x[1] for x in rows]); q = np.array([x[2] for x in rows]); r0 = np.array([x[3] for x in rows]); D = np.array([x[4] for x in rows]); print('corrélation du résultat publié avec le rejeu : %.2f' % np.corrcoef(np.clip(r, -3, 5), np.clip(r0, -3, 5))[0, 1])
def dm(v, g):
    u, i = np.unique(g, return_inverse=True); s = np.bincount(i, v - v.mean()); return '%+.3f ± %.3f (%d)' % (v.mean(), np.sqrt((s ** 2).sum()) / len(v), len(v)) if len(v) > 2 else f'({len(v)})'
ok = np.isfinite(q); print('jugés par la nouvelle IA', ok.sum(), ': tous', dm(r[ok], D[ok]))
for t in (.2, .3, .4, .5): print(f'  refus {int(t*100)} % : gardés', dm(r[ok & (q >= t)], D[ok & (q >= t)]), '| refusés', dm(r[ok & (q < t)], D[ok & (q < t)]))
g = np.array([x[0].split(':')[0] for x in rows])
for m in ('nas100', 'gold', 'silver', 'spx'): k = ok & (g == m); print('  ', m, 'gardés (30 %)', dm(r[k & (q >= .3)], D[k & (q >= .3)]), '| refusés', dm(r[k & (q < .3)], D[k & (q < .3)]))
json.dump([[x[0], round(x[1], 4), None if not np.isfinite(x[2]) else round(float(x[2]), 4), x[5]] for x in rows], open('out/direct_trades.json', 'w'))
