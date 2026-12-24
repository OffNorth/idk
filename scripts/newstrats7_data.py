"""Panel Nasdaq / S&P 5 min depuis 2010 (HistData, scripts/histdata-index.py), heure de New York corrigee :
le fichier avance d'1 h pendant l'heure d'ete (americaine jusqu'en 2018, europeenne ensuite, comme l'or)."""
import json, os, numpy as np, pandas as pd
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'research')
def load(p, sw=2019):
    f = os.path.join(R, f'{p}-5m.pkl'); s = os.path.join(R, f'{p}-5m.json')
    d = pd.read_pickle(f) if os.path.exists(f) else pd.DataFrame(json.load(open(s)), columns=list('tohlc'))
    if not os.path.exists(f): d.to_pickle(f)
    u = pd.DatetimeIndex(pd.to_datetime(d.t, unit='s', utc=True))
    def dst(z): x = u.tz_convert(z); return np.array(x.tz_localize(None) - u.tz_localize(None)) / np.timedelta64(1, 'h')
    us = dst('America/New_York') == -4; eu = dst('Europe/Paris') == 2
    shift = np.where(u.year < sw, us, eu)
    d = d.assign(t=d.t - shift * 3600); x = pd.DatetimeIndex(pd.to_datetime(d.t, unit='s', utc=True)).tz_convert('America/New_York')
    d['day'] = x.normalize().tz_localize(None); d['hm'] = x.hour * 60 + x.minute; d['us'] = us; d['eu'] = eu
    return d
