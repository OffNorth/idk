"""Plus sévère = mieux ? Gain moyen par trade quand un compte ne prend que le 1er signal accepté (1 trade / jour) ou les 3 premiers, selon le seuil de l'IA ; part des jours avec un trade."""
import json, sys
from base import *
mix = np.load('out/rangs.npz')['mix']; L = json.load(open('out/listes.json')); key = np.array([str(s) for s in sid]); ok = np.isfinite(mix) & (intr == 1) & (yr >= 2015)
rng = np.random.default_rng(0); ho = rng.random(len(R))
for a in sys.argv[1].split():
    pos = {k: i for i, k in enumerate(L[a]['s'])}; s = np.where(ok & np.isin(key, L[a]['s']))[0]; o = s[np.lexsort((np.array([pos[x] for x in key[s]]), ent[s]))]
    for nb in (1, 3):
        print(f'\n{a}, {nb} trade(s) par jour au plus (premiers signaux acceptés)')
        for nm, r, ts in (('IA', mix, (0, .3, .4, .5, .6, .7, .8, .9)), ('hasard', ho, (.5, .8))):
            for t in ts:
                k = o[r[o] >= t]; d = day[k]; rk = np.arange(len(k)) - np.searchsorted(d, d, 'left'); k = k[rk < nb]; out = []
                for p, q in (('15–19', yr[k] <= 2019), ('20–24', (yr[k] >= 2020) & (yr[k] <= 2024)), ('25–26', yr[k] >= 2025)):
                    z = k[q]; m, e = dmean(R[z], np.ones(len(z)), day[z]); ys = np.unique(yr[z]); out.append(f'{p} {m:+.3f}±{e:.3f} gagn {100*W[z].mean():.0f}% {len(z)/len(ys):.0f}/an → {R[z].sum()/len(ys):+.0f} R/an')
                print(f'  {nm} refus {int(t*100):2d}% :', ' | '.join(out))
