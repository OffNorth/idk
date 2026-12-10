"""Autres types de réseaux pour l'IA validatrice (PyTorch, processeur) : tous reçoivent les indices de l'IA actuelle + la stratégie
et le marché ; les réseaux de séquence lisent en plus les 60 dernières journées du marché (rendement et amplitude, sens du trade).
Même test glissant que scripts/ai-gbm.py (2013–2026, 20 % refusés). Données : scripts/ai-export.js avec SEQ=data/research/ai-seq.json."""
import json, numpy as np, datetime as dt, torch, torch.nn as nn, sys
torch.set_num_threads(4); torch.manual_seed(0)
D = json.load(open('data/research/ai-trades.json')); rows = D['rows']; SEQ = np.array(json.load(open('data/research/ai-seq.json')), np.float32)
ent = np.array([r[0] for r in rows]); ext = np.array([r[1] for r in rows]); sid = [r[3] for r in rows]; mk = [r[2] for r in rows]
R = np.array([r[6] for r in rows]); W = np.array([r[7] for r in rows], np.float32); X = np.array([r[8] for r in rows], np.float32)[:, 1:]
sids = sorted(set(sid)); mks = sorted(set(mk)); S = np.array([sids.index(s) for s in sid]); M = np.array([mks.index(m) for m in mk])
wt = np.clip(np.abs(R), .25, 3).astype(np.float32)
Y = lambda y: dt.datetime(y, 1, 1, tzinfo=dt.timezone.utc).timestamp(); t0 = Y(2009) + 60 * 86400

class Net(nn.Module):
    def __init__(self, kind, nx, h=64):
        super().__init__(); self.kind = kind
        self.es, self.em = nn.Embedding(len(sids), 8), nn.Embedding(len(mks), 4)
        seq_out = 0
        if kind == 'cnn': self.seq = nn.Sequential(nn.Conv1d(2, 32, 5, padding=2), nn.ReLU(), nn.Conv1d(32, 32, 5, padding=2), nn.ReLU(), nn.AdaptiveAvgPool1d(1)); seq_out = 32
        if kind == 'gru': self.seq = nn.GRU(2, 32, batch_first=True); seq_out = 32
        if kind == 'transformer':
            self.inp = nn.Linear(2, 32); self.pos = nn.Parameter(torch.zeros(1, 60, 32))
            self.seq = nn.TransformerEncoder(nn.TransformerEncoderLayer(32, 4, 64, dropout=.1, batch_first=True), 2); seq_out = 32
        self.head = nn.Sequential(nn.Linear(nx + 12 + seq_out, h), nn.ReLU(), nn.Dropout(.2), nn.Linear(h, h), nn.ReLU(), nn.Dropout(.2), nn.Linear(h, 1))
    def forward(self, x, s, m, q):
        z = [x, self.es(s), self.em(m)]
        if self.kind == 'cnn': z.append(self.seq(q.transpose(1, 2)).squeeze(-1))
        if self.kind == 'gru': z.append(self.seq(q)[1][0])
        if self.kind == 'transformer': z.append(self.seq(self.inp(q) + self.pos).mean(1))
        return self.head(torch.cat(z, 1)).squeeze(-1)

def fit(kind, tr):
    mu, sd = X[tr].mean(0), X[tr].std(0) + 1e-6; qs = SEQ[tr].reshape(-1, 2).std(0) + 1e-6
    T = lambda ix: (torch.tensor((X[ix] - mu) / sd), torch.tensor(S[ix]), torch.tensor(M[ix]), torch.tensor(SEQ[ix] / qs))
    order = tr[np.argsort(ent[tr])]; cut = int(len(order) * .9); a, v = order[:cut], order[cut:]  # 10 % les plus récents = validation (arrêt)
    net = Net(kind, X.shape[1]); opt = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=1e-3)
    lossf = nn.BCEWithLogitsLoss(reduction='none'); best, state, bad = 1e9, None, 0
    tv, yv, wv = T(v), torch.tensor(W[v]), torch.tensor(wt[v])
    for ep in range(30):
        net.train(); perm = np.random.default_rng(ep).permutation(a)
        for k in range(0, len(perm), 256):
            b = perm[k:k + 256]; xb = T(b); opt.zero_grad()
            l = (lossf(net(*xb), torch.tensor(W[b])) * torch.tensor(wt[b])).mean(); l.backward(); opt.step()
        net.eval()
        with torch.no_grad(): lv = (lossf(net(*tv), yv) * wv).mean().item()
        if lv < best - 1e-4: best, state, bad = lv, {k: x.clone() for k, x in net.state_dict().items()}, 0
        else:
            bad += 1
            if bad >= 4: break
    net.load_state_dict(state); net.eval()
    npar = sum(p.numel() for p in net.parameters())
    def pred(ix):
        with torch.no_grad(): return torch.sigmoid(net(*T(ix))).numpy()
    return pred, npar

KINDS = sys.argv[1:] or ['mlp', 'cnn', 'gru', 'transformer']
NAME = {'mlp': 'réseau simple (indices seuls)', 'cnn': 'convolution (CNN) + 60 jours', 'gru': 'récurrent (GRU) + 60 jours', 'transformer': 'Transformer + 60 jours'}
print('Test glissant 2013–2026, 20 % refusés (R moyen sans IA +0,063 ; boosting actuel +0,073, 9/14)', flush=True)
for kind in KINDS:
    kept, g = [], []
    for yr in range(2013, 2027):
        te = np.where((ent >= Y(yr)) & (ent < Y(yr + 1)))[0]; tr = np.where((ent >= t0) & (ext < Y(yr)))[0]; ref = np.where((ent >= Y(yr - 2)) & (ext < Y(yr)))[0]
        p, npar = fit(kind, tr); thr = np.quantile(p(ref), .2); k = te[p(te) >= thr]; kept.append(R[k]); g.append(R[k].mean() - R[te].mean())
    K = np.concatenate(kept)
    print(f'  {NAME[kind]:32s} {npar:>8,} paramètres · gardés {K.mean():+.4f} R · mieux que sans IA {sum(x > 0 for x in g)}/14 années', flush=True)
