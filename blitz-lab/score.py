import json,numpy as np
C={'nas100':0.02,'spx':0.016}
def sc(r):
    s=r['side']; ib=r['pibs'] if s>0 else 1-r['pibs']; g=r['gap']*s; r1=r['r1']*s; v=0
    v+= 1 if g>=0.1 else (-1 if g<-0.1 else 0)
    v+= -1 if r1>0.8 else 0
    v+= 1 if ib<0.4 else (-1 if ib>0.8 else 0)
    v+= 1 if r['ptr']<0.5 else (-1 if r['ptr']>0.75 else 0)
    v+= 1 if s>0 else 0
    return v
def st(x):
    x=np.array(x,float); return f"n{len(x):4d} {x.mean():+.3f} t{x.mean()/x.std()*np.sqrt(len(x)):4.1f}" if len(x)>8 else f'n{len(x):4d}   -'
for m in C:
    A=json.load(open(f'out/feat_{m}.json'))
    for mult in (1,1.25,1.5):
        for key in ('atr25','vwap'):
            B=[r for r in A if r['mult']==mult]; R=lambda r:(r['t'][key][0]-C[m])/r['t'][key][1]
            print(m,mult,key)
            for lo,hi in ((-9,-1),(0,0),(1,1),(2,2),(3,3),(4,4),(1,9),(2,9),(3,9)):
                b=[r for r in B if lo<=sc(r)<=hi]; ys=[np.mean([R(r) for r in b if r['d'][:4]==str(y)] or [0]) for y in range(2011,2027)]
                print(f"   score {lo:>2}..{hi}: {st([R(r) for r in b])} | 11-18 {st([R(r) for r in b if r['d']<'2019'])} | 19-26 {st([R(r) for r in b if r['d']>='2019'])} | ans + {sum(y>0 for y in ys)}/16 | ventes {st([R(r) for r in b if r['side']<0])}")
