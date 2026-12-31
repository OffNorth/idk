# Choix des 12 variantes Nasdaq de chaque année, sur les années d'AVANT seulement (3 par famille) → sel.json
# avec : la note « score » du bot peut servir de filtre ; sans : jamais. Il faut d'abord ../out/wf_nas100.* : (cd .. && SELLATE=60 node fam_wf.js nas100 0.006)
import json,numpy as np
J=json.load(open('../out/wf_nas100.json'));N=np.array(J['names']);A=np.fromfile('../out/wf_nas100.f32',dtype='f4').reshape(len(N),-1);D=np.array(J['dates']);k=D>='2011-08-15';A=A[:,k];D=D[k];Y=np.array([d[:4] for d in D]);ys=[str(y) for y in range(2016,2027)]
F=np.array(['orb' if n.startswith('orb') else n.split(' ')[0] for n in N]);sc=np.array([(int(x[-1]) if ' sc' in x else -9) for x in N]);t=lambda a:a.mean(1)/(a.std(1)+1e-9)*a.shape[1]**.5;sel={}
for l,scs in (('sans',(-9,)),('avec',(-9,0,1,2))):
    o=np.zeros(len(D))
    for y in ys+['2027']:
        tr=Y<y;te=Y==y
        for f in ('noise','orb','vb','elan'):
            g=np.where((F==f)&np.isin(sc,scs))[0];q=np.argsort(-t(A[g][:,tr]))[:3];sel.setdefault(l+'3',{}).setdefault(y,[]).extend([[f,str(N[g[i]])] for i in q])
            if te.any():o[te]+=A[g[q]][:,te].mean(0)
    v=o[Y>='2016'];print(l,'S hors échantillon (en R, taille libre) %.2f'%(v.mean()/v.std()*252**.5))
json.dump(sel,open('sel.json','w'),ensure_ascii=False,indent=0)
