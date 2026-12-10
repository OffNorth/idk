# Sorties alternatives sur les VRAIES entrées des IA (crypto + bourse) : stop minimum (% du prix) × objectif (R), bougies Hyperliquid 1 min / 5 min.
import json, bisect, statistics as stt, math, sys
D='/tmp/claude-0/-home-user/ecb37e41-4842-528a-ba42-de64a25cbe08/scratchpad/'
st=json.load(open(D+'state.json'))['data']; ar=json.load(open(D+'archive.json'))['data']['accounts']
MAP={'btc':'BTC','eth':'ETH','sol':'SOL','gold':'xyz_GOLD','nas100':'xyz_XYZ100','spx':'xyz_SP500','nvda':'xyz_NVDA','tsla':'xyz_TSLA','aapl':'xyz_AAPL'}
def bars(c):
    a=json.load(open(D+f'hl/{c}.json')); b=json.load(open(D+f'hl/{c}-5m.json'))
    s1=a[0][0] if a else 1e18
    m=[x+[300] for x in b if x[0]<s1]+[x+[60] for x in a]
    return [x[0] for x in m], m
B={c:bars(c) for c in set(MAP.values())}
SLIP=0.0002
trades=[]
for acc,fee in (('llm',0.00045),('llmstocks',0.0009)):
    a=[x for x in st['accounts'] if x['id']==acc][0]
    for t in a['closed']+ar.get(acc,[]):
        if t['reason'] not in ('stop','target') or t['market'] not in MAP: continue
        t=dict(t); t['sl0']=t['entry']-(1 if t['side']=='long' else -1)*abs(t['exit']-t['entry'])
        trades.append(dict(t,acc=acc,fee=fee))
seen=set(); T=[]
for t in sorted(trades,key=lambda x:x['entryT']):
    k=(t['acc'],t['entryT'],t['market'])
    if k not in seen: seen.add(k); T.append(t)
def sim(t, floor, R, hold=None):
    ts,m=B[MAP[t['market']]]; e=t['entry']; sg=1 if t['side']=='long' else -1
    dist=max(abs(e-t['sl0']), floor/100*e); sl=e-sg*dist; tp=e+sg*dist*R
    i=bisect.bisect_left(ts,t['entryT'])
    if i>=len(m): return None
    x=None
    for b in m[i:]:
        if hold and b[0]-t['entryT']>hold*3600: x=b[1]; why='time'; break
        hs = b[3]<=sl if sg>0 else b[2]>=sl; ht = b[2]>=tp if sg>0 else b[3]<=tp
        if hs: x=sl; why='stop'; break
        if ht: x=tp; why='target'; break
    else: x=m[-1][4]; why='open'
    x=x*(1-sg*SLIP)
    g=sg*(x/e-1) - t['fee']*2
    return g/(dist/e), why
# validation : réglage actuel (pas de plancher, 1 R)
ok=0; n=0
for t in T:
    r=sim(t,0,1)
    if r and t['reason'] in ('stop','target'): n+=1; ok+= (r[1]==t['reason'])
print(f'{len(T)} trades (crypto {sum(t["acc"]=="llm" for t in T)}, bourse {sum(t["acc"]=="llmstocks" for t in T)}) ; validation : même sortie (stop/objectif) que le réel pour {ok}/{n}')
act=lambda s: [t['pnl']/t['risk'] for t in s if t.get('risk')]
for acc,lab in (('llm','IA crypto'),('llmstocks','IA bourse')):
    S=[t for t in T if t['acc']==acc]; h=len(S)//2
    print(f'\n{lab} : {len(S)} trades · réel {stt.mean(act(S)):+.2f} R/trade (somme {sum(act(S)):+.1f} R)')
    print('  stop min ·  obj  |  R/trade tout | 1re moitié | 2e moitié | gagnants | coût frais en R (moyen)')
    for floor in (0,0.3,0.5,0.7,1.0):
        for R in (1,1.5,2,3):
            rs=[sim(t,floor,R) for t in S]; v=[r[0] for r in rs if r]
            a=[r[0] for r in rs[:h] if r]; b=[r[0] for r in rs[h:] if r]
            cost=stt.mean([(t['fee']*2+SLIP*2)/(max(abs(t['entry']-t['sl0']),floor/100*t['entry'])/t['entry']) for t in S])
            print(f'  {floor:4.1f} %  · {R:3.1f} R | {stt.mean(v):+.2f} (Σ {sum(v):+5.1f}) | {stt.mean(a):+.2f} | {stt.mean(b):+.2f} | {sum(x>0 for x in v)/len(v)*100:3.0f} % | {cost:.2f}')
