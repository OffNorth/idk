# -*- coding: utf-8 -*-
"""
Faux MetaTrader 5 pour les tests (le vrai module ne marche que sous Windows) : un courtier simulé, une horloge et un bot simulés.
Constantes et noms de champs : ceux du module officiel 5.0.6231 et de sa documentation (mql5.com/en/docs/python_metatrader5).
"""
import json
import urllib.error
from types import SimpleNamespace as NS


class Monde:
    """Le temps, les prix et le bot. dormir() fait avancer le temps seconde par seconde ; les stops sont surveillés à chaque seconde."""

    def __init__(self, t0, prix=None):
        self.vrai = float(t0)  # heure exacte (UTC)
        self.derive = 0.0  # erreur de l'horloge du PC
        self.px = {'USTEC': 25000.0, 'US500': 7000.0, **(prix or {})}
        self.cours = None  # fonction (symbole, t) → prix, sinon prix fixes
        self.mt5 = None
        self.plan = []  # [(t, fonction)] à exécuter quand l'heure arrive
        self.bot = {'at': t0 - 40, 'open': [], 'capital': 200000, 'phase': 1, 'attempt': 1, 'balance': 200000}
        self.feed = 'mt5'
        self.panne = False  # le bot ne répond plus
        self.panne_suivi = False  # seule la petite adresse ne répond plus
        self.publie = True  # le bot publie 20 s après chaque minute
        self.muet = False
        self.lectures = 0
        self.trades = []

    def horloge(self):
        return self.vrai + self.derive

    def mono(self):
        return self.vrai - 1e9

    def dormir(self, s):
        fin = self.vrai + s
        while self.vrai < fin - 1e-9:
            self.vrai = min(fin, int(self.vrai) + 1)
            for x in [x for x in self.plan if x[0] <= self.vrai]:
                self.plan.remove(x)
                x[1]()
            if self.publie and not self.muet and int(self.vrai) % 60 == 20:
                self.bot['at'] = self.vrai
            if self.mt5:
                self.mt5.surveiller()

    def prix(self, nom):
        return self.cours(nom, self.vrai) if self.cours else self.px[nom]

    def lire(self, url, delai):
        self.lectures += 1
        if self.panne or (self.panne_suivi and '/suivi' in url):
            raise urllib.error.URLError('panne')
        acct = {'id': 'blitz', **{k: v for k, v in self.bot.items() if k != 'at'}}
        prix = {'nas100': self.prix('USTEC') if 'USTEC' in self.px else self.px.get('US100.cash'), 'spx': self.prix('US500') if 'US500' in self.px else self.px.get('US500.cash')}
        at = int(self.bot['at'] * 1000)
        if '/suivi' in url:
            d = {'now': int(self.vrai * 1000), 'at': at, 'version': 'vtest', 'acct': acct, 'markets': {m: {'price': p, 'feed': self.feed} for m, p in prix.items()}}
        elif 'action=trades' in url:
            d = {'trades': self.trades}
        else:
            d = {'data': {'at': at, 'version': 'vtest', 'accounts': [{'id': 'autre'}, acct], 'markets': [{'id': m, 'price': p, 'feed': self.feed} for m, p in prix.items()]}}
        return json.loads(json.dumps(d))

    def ouvrir(self, market='nas100', sid='z_orb60', side='long', d=0.004, entry=None, risk=4000, retard=35):
        """Le bot ouvre un trade maintenant (signal il y a `retard` secondes) et publie son état."""
        entry = entry or self.prix({'nas100': 'USTEC', 'spx': 'US500'}[market])
        p = {'market': market, 'sid': sid, 'side': side, 'entry': entry, 'sl': entry * (1 - d if side == 'long' else 1 + d), 'entryT': int(self.vrai - retard), 'signal': entry, 'risk': risk, 'notional': risk / d}
        p['sl0'] = p['sl']
        self.bot['open'] = self.bot['open'] + [p]
        self.bot['at'] = self.vrai
        return p

    def fermer(self, p):
        self.bot['open'] = [x for x in self.bot['open'] if x is not p]
        self.bot['at'] = self.vrai


class FauxMT5:
    POSITION_TYPE_BUY, POSITION_TYPE_SELL = 0, 1
    ORDER_TYPE_BUY, ORDER_TYPE_SELL = 0, 1
    ORDER_FILLING_FOK, ORDER_FILLING_IOC, ORDER_FILLING_RETURN = 0, 1, 2
    ORDER_TIME_GTC = 0
    TRADE_ACTION_DEAL, TRADE_ACTION_SLTP = 1, 6
    DEAL_ENTRY_IN, DEAL_ENTRY_OUT, DEAL_ENTRY_INOUT, DEAL_ENTRY_OUT_BY = 0, 1, 2, 3
    DEAL_REASON_EXPERT, DEAL_REASON_SL = 3, 4
    SYMBOL_TRADE_MODE_FULL = 4
    ACCOUNT_TRADE_MODE_DEMO, ACCOUNT_TRADE_MODE_CONTEST, ACCOUNT_TRADE_MODE_REAL = 0, 1, 2
    ACCOUNT_MARGIN_MODE_RETAIL_NETTING, ACCOUNT_MARGIN_MODE_RETAIL_HEDGING = 0, 2
    TRADE_RETCODE_REQUOTE, TRADE_RETCODE_PLACED, TRADE_RETCODE_DONE, TRADE_RETCODE_DONE_PARTIAL = 10004, 10008, 10009, 10010
    TRADE_RETCODE_TIMEOUT, TRADE_RETCODE_PRICE_CHANGED, TRADE_RETCODE_PRICE_OFF, TRADE_RETCODE_INVALID_FILL = 10012, 10020, 10021, 10030

    def __init__(self, monde, login=555001, solde=100000.0, taux=1.0):
        monde.mt5, self.m = self, monde
        self.compte = NS(login=login, trade_mode=0, leverage=100, trade_allowed=True, trade_expert=True, margin_mode=2, balance=solde, equity=solde, margin_free=solde,
                         name='Demo', server='Courtier-Demo', currency='USD', company='Courtier')
        self.terminal = NS(connected=True, trade_allowed=True, tradeapi_disabled=False, build=5000, name='MT5', path='')
        self.taux = taux  # 1 $ en monnaie du compte
        self.ecart = {'USTEC': 1.2, 'US500': 0.5}
        self.infos = {n: self.symbole(n, dec) for n, dec in (('USTEC', 2), ('US500', 2))}
        self.pos, self.deals, self.envois, self.n = [], [], [], 1000
        self.reponses = []  # réponses imposées aux prochains ordres : code, None (réponse perdue), 'perdu' (exécuté mais réponse perdue), 'sans stop'
        self.erreur = (1, 'Success')
        self.panne_positions = False
        self.ouvert = True
        self.sortie_muette = 0  # nombre de lectures où positions_get ne montre rien (MT5 pas encore à jour)

    @staticmethod
    def symbole(n, dec, **k):
        return NS(**{**dict(name=n, digits=dec, point=10 ** -dec, trade_tick_size=10 ** -dec, trade_mode=4, filling_mode=2, trade_stops_level=0, volume_min=0.1, volume_max=250.0, volume_step=0.1,
                            expiration_time=0, contrat=1.0), **k})

    # connexion
    def initialize(self, *a):
        return True

    def shutdown(self):
        pass

    def last_error(self):
        return self.erreur

    def account_info(self):
        return self.compte

    def terminal_info(self):
        return self.terminal

    # symboles
    def symbols_get(self):
        return tuple(self.infos.values())

    def symbol_info(self, n):
        return self.infos.get(n)

    def symbol_select(self, n, oui):
        return n in self.infos

    def symbol_info_tick(self, n):
        p, e = self.m.prix(n), self.ecart.get(n, 1.0)
        return NS(bid=round(p - e / 2, 2), ask=round(p + e / 2, 2), time=int(self.m.vrai) + 7200)  # heure du serveur du courtier, pas UTC

    # calculs, en monnaie du compte
    def order_calc_profit(self, typ, n, lots, a, b):
        return (b - a) * (1 if typ == 0 else -1) * lots * self.infos[n].contrat * self.taux

    def order_calc_margin(self, typ, n, lots, p):
        return lots * p * self.infos[n].contrat * self.taux / self.compte.leverage

    # positions et ordres
    def positions_get(self, symbol=None):
        if self.panne_positions:
            self.erreur = (-10001, 'IPC send failed')
            return None
        self.erreur = (1, 'Success')
        if self.sortie_muette > 0:
            self.sortie_muette -= 1
            return ()
        return tuple(p for p in self.pos if symbol in (None, p.symbol))

    def history_deals_get(self, position=None):
        return tuple(d for d in self.deals if d.position_id == position)

    def _deal(self, p, entry, prix, lots, raison, profit=0.0):
        self.deals.append(NS(position_id=p.ticket, entry=entry, price=prix, volume=lots, reason=raison, profit=profit, commission=0.0, swap=0.0, fee=0.0, symbol=p.symbol))

    def ouvrir_position(self, symbol, achat, lots, prix, sl, magic):
        self.n += 1
        p = NS(ticket=self.n, symbol=symbol, type=0 if achat else 1, volume=lots, price_open=prix, sl=sl, tp=0.0, magic=magic, comment='')
        self.pos.append(p)
        self._deal(p, 0, prix, lots, 3)
        return p

    def fermer_position(self, p, prix, raison):
        self.pos.remove(p)
        g = self.order_calc_profit(p.type, p.symbol, p.volume, p.price_open, prix)
        self._deal(p, 1, prix, p.volume, raison, g)
        self.compte.balance += g
        self.compte.margin_free += g

    def surveiller(self):
        if not self.ouvert:
            return
        for p in list(self.pos):
            k = self.symbol_info_tick(p.symbol)
            if p.sl and (k.bid <= p.sl if p.type == 0 else k.ask >= p.sl):
                self.fermer_position(p, min(p.sl, k.bid) if p.type == 0 else max(p.sl, k.ask), 4)

    def order_send(self, r):
        self.envois.append(r)
        self.m.dormir(0.2)
        assert set(r) <= {'action', 'symbol', 'volume', 'type', 'price', 'deviation', 'magic', 'comment', 'type_time', 'type_filling', 'sl', 'tp', 'position'}, r
        assert len(r.get('comment', '')) <= 27 and r.get('comment', '').isascii()
        rep = 10031 if not self.terminal.connected else self.reponses.pop(0) if self.reponses else 10009
        if rep is None:
            self.erreur = (-10005, 'IPC timeout')
            return None
        if rep in (-8, -2):
            self.erreur = (rep, 'refus')
            return None
        if rep not in (10009, 'perdu', 'sans stop'):
            return NS(retcode=rep, comment='refus', order=0, volume=0.0, price=0.0)
        if not self.ouvert:
            return NS(retcode=10018, comment='Market closed', order=0, volume=0.0, price=0.0)
        k, i = self.symbol_info_tick(r['symbol']), self.infos[r['symbol']]
        if r['action'] == 6:
            next(p for p in self.pos if p.ticket == r['position']).sl = r['sl']
            return NS(retcode=10009, comment='', order=0, volume=0.0, price=0.0)
        if not i.filling_mode & {1: 2, 0: 1, 2: 0}[r['type_filling']]:
            return NS(retcode=10030, comment='Unsupported filling mode', order=0, volume=0.0, price=0.0)
        lots, achat = r['volume'], r['type'] == 0
        prix = k.ask if achat else k.bid
        if not (isinstance(lots, float) and i.volume_min - 1e-9 <= lots <= i.volume_max + 1e-9 and abs(lots / i.volume_step - round(lots / i.volume_step)) < 1e-6):
            return NS(retcode=10014, comment='Invalid volume', order=0, volume=0.0, price=0.0)
        if 'position' in r:
            p = next((p for p in self.pos if p.ticket == r['position']), None)
            if not p:
                return NS(retcode=10036, comment='Position closed', order=0, volume=0.0, price=0.0)
            assert (p.type == 0) != achat and p.volume == lots
            self.fermer_position(p, prix, 3)
            return NS(retcode=10009, comment='', order=0, volume=lots, price=prix)
        sl = r.get('sl', 0.0)
        if sl and (sl >= prix if achat else sl <= prix):
            return NS(retcode=10016, comment='Invalid stops', order=0, volume=0.0, price=0.0)
        if self.order_calc_margin(0, r['symbol'], lots, prix) > self.compte.margin_free:
            return NS(retcode=10019, comment='No money', order=0, volume=0.0, price=0.0)
        self.ouvrir_position(r['symbol'], achat, lots, prix, 0.0 if rep == 'sans stop' else sl, r['magic'])
        if rep == 'perdu':
            self.erreur = (-10005, 'IPC timeout')
            return None
        return NS(retcode=10009, comment='', order=self.n, volume=lots, price=prix)
