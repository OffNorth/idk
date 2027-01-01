from fv import *
t=time.time();AV=('avec3','sans3');S={q:seqs(q,n=1200) for q in ('mel','reel')};i=d>='2016'
c=lambda L:f"{np.mean([R[:,0].mean() for R in L]):+7.0f} $ ({np.mean([100*(R[:,0]>0).mean() for R in L]):3.0f} % vert, {np.mean([R[:,1].mean() for R in L]):.1f} évals)"
sv={nm:P[nm] for nm in AV}
print('changements de position par jour (depuis 2016)')
def pas(A,u):return np.sign(A)*np.floor(np.abs(A)/u+.5)*u
for u,lab in ((1/3,'chaque voix'),(2/3,'par 2 voix'),(1.,'par 3 voix'),(4/3,'par 4 voix'),(2.,'par 6 voix')):
    o=[];n=[]
    for r in (0,1):
        for nm in AV:
            B=pas(sv[nm][1],u);C=B[i][:,185:266];C[:,-1]=0;n.append((np.diff(C,axis=1)!=0).sum(1).mean())
            if r:E=np.zeros_like(B);E[:,1:]=B[:,:-1];E[:,264:]=0.;B=E
            P[nm]=(sv[nm][0],B)
        o.append(' | '.join(c([go(nm,q,ce,cf,.03,s=S[q]) for nm in AV for q in S]) for ce,cf in ((10,8),)))
    print(f'  {lab:12} {np.mean(n):4.1f} ordres/jour · risque moyen, 1 min après {o[0]} · 6 min après (à la main) {o[1]}')
for nm in AV:P[nm]=sv[nm]
print('\nrisque choisi sur une moitié des années, jugé sur l\'autre (moyenne $)')
y=np.array([int(x[:4]) for x in d]);g=np.random.default_rng(4);G=[(ce,cf,dl) for ce in (6,8,10,13,16,20) for cf in (4,6,8,10,13,16) for dl in (.02,.03,.04)]
for lab,A_,B_ in (('paires → impaires',[2016,2018,2020,2022,2024,2026],[2017,2019,2021,2023,2025]),('impaires → paires',[2017,2019,2021,2023,2025],[2016,2018,2020,2022,2024,2026]),('2016–2020 → 2021–2026',[2016,2017,2018,2019,2020],[2021,2022,2023,2024,2025,2026]),('2021–2026 → 2016–2020',[2021,2022,2023,2024,2025,2026],[2016,2017,2018,2019,2020])):
    def tir(Y):ix=np.where(np.isin(y,Y))[0];return ix[g.integers(0,len(ix),(700,252))]
    sa,sb=tir(A_),tir(B_);m=[np.mean([go(nm,'mel',*r,s=sa)[:,0].mean() for nm in AV]) for r in G];b=G[int(np.argmax(m))];o=[go(nm,'mel',*b,s=sb) for nm in AV];o2=[go(nm,'mel',10,8,.03,s=sb) for nm in AV]
    print(f'  {lab:24} choisi {b} : {max(m):+7.0f} sur les années vues →',c(o),'sur les autres · risque « moyen » fixe',c(o2))
print('\ntaille réduite quand le compte est en perte (moyen 10/8, 3 %)',*[f'{r}: '+c([go(nm,q,10,8,.03,s=S[q],ralenti=r) for nm in AV for q in S]) for r in (0,.3,.5,.7)],sep='\n  ')
print('\nretrait seulement à partir de',*[f'{100*m:.1f} % : '+c([go(nm,q,10,8,.03,s=S[q],minp=m) for nm in AV for q in S]) for m in (.005,.02,.04)],sep='\n  ')
A=sv['avec3'][1][i];print('\nplus grosse position « moyen » : %.1f fois le capital, 1 jour sur 20 au-dessus de %.1f ; journée type ± %.1f %%'%(np.abs(A).max()*10*557*100/200000,np.percentile(np.abs(A[:,186:264]).max(1),95)*10*557*100/200000,100*np.std(voted.pnl2(A*10,PX[i],HI[i],LO[i],U,.02,0.,6000.)[1])/200000));print(f'{time.time()-t:.0f} s')
