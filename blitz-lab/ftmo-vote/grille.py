from fv import *
t=time.time();S={q:seqs(q,n=900) for q in ('mel','reel')};g=[]
for ce in (4,6,8,10,13,16):
    for cf in (3,4,6,8,10,13):
        for dll in (.02,.03,.04):
            L=[go(nm,q,ce,cf,dll,s=S[q]) for nm in ('avec3','sans3') for q in S];g.append((np.mean([R[:,0].mean() for R in L]),ce,cf,dll,lig(L)))
g.sort(reverse=True);print(f'{len(g)} réglages, {time.time()-t:.0f} s\n12 meilleurs (test aveugle : avec3 + sans3, journées mélangées + vraies périodes)')
for m,ce,cf,dll,l in g[:12]:print(f'éval {ce:2} financé {cf:2} stop du jour {dll:.0%} |',l)
print('plus calmes :')
for m,ce,cf,dll,l in g:
    if ce in (4,6,8) and cf in (4,6) and dll==.03:print(f'éval {ce:2} financé {cf:2} stop du jour {dll:.0%} |',l)
