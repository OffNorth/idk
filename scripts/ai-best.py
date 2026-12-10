"""Recherche de la meilleure IA validatrice, sans tricher : prédictions hors échantillon (chaque année jugée par des modèles
entraînés sur les trades terminés avant) pour chaque candidat, sauvegardées ; CHOIX sur 2013–2019 seulement, CONFIRMATION sur 2020–2026.
  python3 scripts/ai-best.py trees   → boosting / logistique (rapide)
  python3 scripts/ai-best.py gru     → réseaux récurrents (lent)
  python3 scripts/ai-best.py report  → combinaisons, choix sur 2013–2019, résultat 2020–2026
Données : scripts/ai-export.js avec SEQ=data/research/ai-seq.json EXTRA=data/research/ai-extra.json."""
import json, numpy as np, datetime as dt, sys, os, pickle, warnings; warnings.filterwarnings('ignore')
RES = 'data/research/ai-best'; os.makedirs(RES, exist_ok=True)
D = json.load(open('data/research/ai-trades.json')); rows = D['rows']
ent = np.array([r[0] for r in rows]); ext = np.array([r[1] for r in rows]); sid = [r[3] for r in rows]; mk = [r[2] for r in rows]
R = np.array([r[6] for r in rows]); W = np.array([r[7] for r in rows]); X = np.array([r[8] for r in rows], np.float32)
E = np.array(json.load(open('data/research/ai-extra.json'))['rows'], np.float32)
sids = sorted(set(sid)); mks = sorted(set(mk)); S = np.array([sids.index(s) for s in sid]); M = np.array([mks.index(m) for m in mk])
wt = np.clip(np.abs(R), .25, 3)
Y = lambda y: dt.datetime(y, 1, 1, tzinfo=dt.timezone.utc).timestamp(); t0 = Y(2009) + 60 * 86400
YEARS = list(range(2013, 2027))
def split(yr):
    te = np.where((ent >= Y(yr)) & (ent < Y(yr + 1)))[0]; tr = np.where((ent >= t0) & (ext < Y(yr)))[0]; ref = np.where((ent >= Y(yr - 2)) & (ext < Y(yr)))[0]
    return tr, ref, te
def run(name, fitter):
    f = f'{RES}/{name}.pkl'
    if os.path.exists(f): return
    out = {}
    for yr in YEARS:
        tr, ref, te = split(yr); p = fitter(tr); out[yr] = (p(ref), p(te))
    pickle.dump(out, open(f, 'wb')); print('écrit', name, flush=True)

mode = sys.argv[1]
if mode == 'trees':
    from sklearn.ensemble import HistGradientBoostingClassifier as H
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler
    base = np.column_stack([X, S, M]); plus = np.column_stack([X, E, S, M])
    def gb(F, it, leaves, minleaf):
        cat = [False] * (F.shape[1] - 2) + [True, True]
        def fit(tr):
            m = H(max_iter=it, learning_rate=.05, max_leaf_nodes=leaves, min_samples_leaf=minleaf, l2_regularization=1., categorical_features=cat, random_state=0).fit(F[tr], W[tr], sample_weight=wt[tr])
            return lambda ix: m.predict_proba(F[ix])[:, 1]
        return fit
    def logi(tr):
        sc = StandardScaler().fit(X[tr][:, 1:]); m = LogisticRegression(max_iter=500).fit(sc.transform(X[tr][:, 1:]), W[tr], sample_weight=wt[tr])
        return lambda ix: m.predict_proba(sc.transform(X[ix][:, 1:]))[:, 1]
    run('logistique', logi)
    for it, lv, ml in [(200, 15, 200), (100, 7, 400), (400, 7, 200), (200, 31, 100), (400, 15, 400), (100, 15, 100)]:
        run(f'boost_{it}x{lv}_{ml}', gb(base, it, lv, ml)); run(f'boost+_{it}x{lv}_{ml}', gb(plus, it, lv, ml))
elif mode == 'gru':
    import torch, torch.nn as nn; torch.set_num_threads(4)
    SEQ = np.array(json.load(open('data/research/ai-seq.json')), np.float32)
    class Net(nn.Module):
        def __init__(self, nx):
            super().__init__(); self.es, self.em = nn.Embedding(len(sids), 8), nn.Embedding(len(mks), 4); self.seq = nn.GRU(2, 32, batch_first=True)
            self.head = nn.Sequential(nn.Linear(nx + 12 + 32, 64), nn.ReLU(), nn.Dropout(.2), nn.Linear(64, 64), nn.ReLU(), nn.Dropout(.2), nn.Linear(64, 1))
        def forward(self, x, s, m, q): return self.head(torch.cat([x, self.es(s), self.em(m), self.seq(q)[1][0]], 1)).squeeze(-1)
    def gru(F, seed):
        def fit(tr):
            torch.manual_seed(seed); mu, sd = F[tr].mean(0), F[tr].std(0) + 1e-6; qs = SEQ[tr].reshape(-1, 2).std(0) + 1e-6
            T = lambda ix: (torch.tensor((F[ix] - mu) / sd), torch.tensor(S[ix]), torch.tensor(M[ix]), torch.tensor(SEQ[ix] / qs))
            order = tr[np.argsort(ent[tr])]; cut = int(len(order) * .9); a, v = order[:cut], order[cut:]
            net = Net(F.shape[1]); opt = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=1e-3); lossf = nn.BCEWithLogitsLoss(reduction='none')
            tv, yv, wv = T(v), torch.tensor(W[v], dtype=torch.float32), torch.tensor(wt[v], dtype=torch.float32); best, state, bad = 1e9, None, 0
            for ep in range(30):
                net.train(); perm = np.random.default_rng(seed * 100 + ep).permutation(a)
                for k in range(0, len(perm), 256):
                    b = perm[k:k + 256]; opt.zero_grad()
                    l = (lossf(net(*T(b)), torch.tensor(W[b], dtype=torch.float32)) * torch.tensor(wt[b], dtype=torch.float32)).mean(); l.backward(); opt.step()
                net.eval()
                with torch.no_grad(): lv = (lossf(net(*tv), yv) * wv).mean().item()
                if lv < best - 1e-4: best, state, bad = lv, {k: x.clone() for k, x in net.state_dict().items()}, 0
                else:
                    bad += 1
                    if bad >= 4: break
            net.load_state_dict(state); net.eval()
            def pred(ix):
                with torch.no_grad(): return torch.sigmoid(net(*T(ix))).numpy()
            return pred
        return fit
    Xp = np.column_stack([X[:, 1:], E])
    for seed in (1, 2):
        run(f'gru_s{seed}', gru(X[:, 1:], seed)); run(f'gru+_s{seed}', gru(Xp, seed))
else:
    P = {f[:-4]: pickle.load(open(f'{RES}/{f}', 'rb')) for f in sorted(os.listdir(RES)) if f.endswith('.pkl')}
    def pct(ref, x): s = np.sort(ref); return np.searchsorted(s, x) / len(s)  # rang par rapport aux 2 années d'avant
    def combo(names):
        out = {}
        for yr in YEARS:
            out[yr] = (np.mean([pct(P[n][yr][0], P[n][yr][0]) for n in names], 0), np.mean([pct(P[n][yr][0], P[n][yr][1]) for n in names], 0))
        return out
    C = dict(P)
    for g in ('gru', 'gru+'):
        if f'{g}_s1' in P and f'{g}_s2' in P: C[f'{g} (2 tirages)'] = combo([f'{g}_s1', f'{g}_s2'])
    trees = [n for n in P if n.startswith('boost')]
    # combinaisons boosting + GRU (moyenne des rangs ; GRU = moyenne des 2 tirages)
    for b in trees:
        for g in ('gru', 'gru+'):
            if f'{g}_s1' in P: C[f'{b} & {g}'] = combo([b, b, f'{g}_s1', f'{g}_s2'])
    def score(c, q, yrs):
        kept, allr, g = [], [], []
        for yr in yrs:
            _, _, te = split(yr); pr, pt = C[c][yr]; thr = np.quantile(pr, q); k = te[pt >= thr]
            kept.append(R[k]); allr.append(R[te]); g.append(R[k].mean() - R[te].mean())
        K, A = np.concatenate(kept), np.concatenate(allr)
        return K.mean() - A.mean(), sum(x > 0 for x in g), len(yrs), K.mean(), A.mean()
    A1, A2 = [y for y in YEARS if y < 2020], [y for y in YEARS if y >= 2020]
    res = []
    for c in C:
        for q in (.1, .2, .3):
            res.append((c, q, score(c, q, A1), score(c, q, A2)))
    res.sort(key=lambda r: (r[2][0] * (r[2][1] / r[2][2])), reverse=True)  # gain × régularité, sur 2013–2019 seulement
    print(f'{len(res)} candidats (IA × taux de refus). Classés sur 2013–2019 ; 2020–2026 = confirmation (non utilisé pour choisir).')
    print(f'{"IA":42s} refus | 2013–19 : gain/trade, années + | 2020–26 : gain/trade, années +, R gardés vs tous')
    for c, q, a, b in res[:25]:
        print(f'{c[:42]:42s} {q:.0%}  | {a[0]:+.4f} {a[1]}/{a[2]}           | {b[0]:+.4f} {b[1]}/{b[2]}  {b[3]:+.4f} vs {b[4]:+.4f}')
    print('...\nRéférences :')
    for c, q, a, b in res:
        if c in ('logistique', 'boost_200x15_200') and q == .2: print(f'{c[:42]:42s} {q:.0%}  | {a[0]:+.4f} {a[1]}/{a[2]}           | {b[0]:+.4f} {b[1]}/{b[2]}  {b[3]:+.4f} vs {b[4]:+.4f}')
    json.dump([[c, q, a, b] for c, q, a, b in res], open(f'{RES}/classement.json', 'w'), default=float)
