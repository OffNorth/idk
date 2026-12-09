import re, glob, os, sys
D = sys.argv[1]; data = {}
for f in glob.glob(D + '/*.txt'):
    n, h = os.path.basename(f)[:-4].rsplit('.h', 1)
    lab = None
    for line in open(f):
        m = re.match(r'^(\S.{0,27}?)\s+gain net médian\s+([^$]+?) \$ · moyen\s+([^$]+?) \$ · 10 % pires\s+([^$]+?) \$', line)
        if m:
            v = lambda s: float(s.replace(' ', '').replace(' ', '').replace('−', '-').replace('−', '-'))
            lab = m.group(1).strip(); data.setdefault(lab, {}).setdefault(n, {})[h] = (v(m.group(2)), v(m.group(4)))
order = ['base'] + [c for c in ['em0.75', 'em1.25', 'em1.5', 'em2', 'fx0.75', 'fx1.25', 'fx1.5', 'fx2', 'fx2.5', 'fx3', 'e15f15', 'e2f2', 'ps0.25', 'ps0.35', 'skipdis']]
print('Gain net médian sur 1 an (tout / 1re moitié / 2e moitié), écart à la base ; ✅ = mieux sur les 2 moitiés ; [10 % pires]')
for lab, d in data.items():
    b = d['base']
    print(f'\n{lab}   base {b["0"][0]:7.0f} / {b["1"][0]:7.0f} / {b["2"][0]:7.0f} $ [{b["0"][1]:6.0f}]')
    for c in order[1:]:
        if c not in d: continue
        x = d[c]; dl = [x[h][0] - b[h][0] for h in '012']
        ok = dl[1] > 0 and dl[2] > 0
        print(f'   {c:8s} {x["0"][0]:7.0f} ({dl[0]:+6.0f}) / {dl[1]:+6.0f} / {dl[2]:+6.0f}  [{x["0"][1]:6.0f}] {"✅" if ok else ""}')
