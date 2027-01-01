# Référence pour direct.js : le compte FTMO 200K de fv.py après chaque séance de chaque année (un appel par nombre de séances). Mêmes séances entières que
# ../lucid/petites.py exporter (à lancer avant). python3 exporter.py → ../lucid/exp/ftmo.json et ftmo_px.bin (cours de chaque ordre)
# Une différence avec les tableaux de l'étude : le stop est aussi regardé pendant la minute entre la fin de la bougie et l'ordre, comme le fait le bot (HI2, LO2). L'effet sur les résultats est affiché.
import json,numpy as np
from fv import *
HI2=np.fmax(HI,PX[:,1:]);LO2=np.fmin(LO,PX[:,1:]);A=P['fitavec3'][1];ix={str(x):i for i,x in enumerate(d)};out={};px=[]  # fitavec3 : les 12 variantes du bot
run=lambda s,A,h,l,fin:ftmo(s,np.ones(s.shape),A,PX,h,l,U,.02,CAP,10,8,.03,1147.,.8,10,.005,fin,12.,0.)
if __name__=='__main__':
    for q,o in json.load(open('exp/annees.json'))['annees'].items():
        i=np.array([ix[x] for x in o['jours']]);out[q]=dict(jours=o['jours'],k=len(px),res=[run(i[None,:k],A,HI2,LO2,-1)[0].tolist() for k in range(1,len(i)+1)]);px+=list(PX[i,186:265])
        print(q,len(i),'séances :',' '.join(f'{v:.0f}' for v in out[q]['res'][-1]))
    json.dump(out,open('exp/ftmo.json','w'));np.array(px).tofile('exp/ftmo_px.bin')
    for t,h,l in (('étude',HI,LO),('avec la minute',HI2,LO2)):
        for q in ('mel','années'): print(f'{t:15}{q:7}',lig([run(seqs(q),P[nm][1],h,l,30) for nm in ('avec3','sans3')]))
