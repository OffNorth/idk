import os,voted
from vote import strat
DL=float(os.environ.get('DLL','2700'))
def data(nm,cap=0.,g=0.):return voted.data2(nm,g,cap,DL,'reel')
