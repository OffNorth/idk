#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Blitz dans MetaTrader 5, sur un COMPTE DÉMO seulement.

Le bot (sur le serveur) décide ; ce programme, sur ton PC, recopie les trades de son compte simulé « Blitz 200K » dans ton MT5.
Il ne demande ni mot de passe ni clé : il se sert du MT5 déjà ouvert et connecté.

    python blitz_demo.py verifier      contrôle tout, sans passer d'ordre
    python blitz_demo.py test          un ordre minuscule ouvert puis fermé, pour voir si les ordres passent
    python blitz_demo.py lancer        suit Blitz (fenêtre à laisser ouverte)
    python blitz_demo.py bilan         compare tes trades à ceux du bot
    python blitz_demo.py tout-fermer   ferme les positions ouvertes par ce programme
    python blitz_demo.py nouvelle-demo passe à un autre compte démo (essai gratuit renouvelé, autre courtier)

Garde-fous, vérifiés ici et pas seulement par le bot :
  - un seul compte, choisi par son numéro, et seulement si MT5 dit que c'est une démo ; contrôlé avant chaque ordre ;
  - stop envoyé avec l'ordre ; une position sans stop est refermée aussitôt ;
  - au plus 2 % du capital par trade, 3 % ouverts ou perdus dans la journée, arrêt à 9 % de perte totale, 6 trades par jour ;
  - un signal n'est jamais pris deux fois, ni avec plus de 3 min de retard, ni à 2 h ou moins de la clôture (règle FTMO) ;
  - tout est fermé à 15 h 55 heure de New York (12 h 55 les jours courts), même si le bot ne répond plus ;
  - il ne touche jamais aux positions qu'il n'a pas ouvertes.
"""
import calendar
import collections
import csv
import json
import math
import os
import re
import socket
import sys
import time
import traceback
import urllib.request

VERSION = '1.1'
DOSSIER = os.path.dirname(os.path.abspath(__file__))
SERVEUR = 'https://glvxxxoxcxsxdnbofgqf.supabase.co/functions/v1'
COMPTE_BOT = 'blitz'
MAGIC = 26123001  # signature des ordres de ce programme dans MT5
PORT = 47615  # réservé sur ce PC pendant que le programme tourne : une seule copie à la fois, sinon chaque trade serait pris deux fois
NOMS = {'nas100': 'Nasdaq', 'spx': 'S&P 500'}
# Débuts de noms possibles chez les courtiers, du plus sûr au moins sûr (USTEC et US500 : ceux du relais de bougies)
RACINES = {
    'nas100': ['USTEC', 'US100', 'NAS100', 'NDX100', 'UT100', 'NASDAQ100', 'NQ100', 'USTECH', 'TECH100', 'NDX', 'NASDAQ'],
    'spx': ['US500', 'SPX500', 'SP500', 'USA500', 'S&P500', 'SPX'],
}
PROPS = re.compile(r'ftmo|5ers|five ?percent|fundednext|funding ?pips|fundedtrad|e8 ?market|topstep|apex|prop ?firm|blueberry funded|goat ?funded', re.I)
REGLAGES = {
    'compte': 0,  # numéro du compte démo (demandé au premier lancement)
    'capital': 0,  # capital de départ, base de tous les % (solde du compte au premier lancement)
    'chemin_mt5': '',  # vide : le MT5 ouvert ; sinon le chemin complet de terminal64.exe (si plusieurs MT5 sont installés)
    'symboles': {'nas100': '', 'spx': ''},  # vide : trouvés tout seuls
    'risque_trade_max_pct': 2.0,
    'risque_jour_max_pct': 3.0,
    'perte_totale_max_pct': 9.0,
    'retard_max_s': 180,
}
PLAFONDS = {'risque_trade_max_pct': 2.0, 'risque_jour_max_pct': 3.0, 'perte_totale_max_pct': 10.0, 'retard_max_s': 300}
MAX_ENTREES_JOUR = 6  # 6 stratégies, un signal par jour chacune au plus
MAX_ENVOIS_JOUR = 100  # demandes au courtier après lesquelles plus aucun trade ne s'ouvre (FTMO : 2 000 au plus) ; fermer reste permis
PASSAGERS = (-8, 10004, 10006, 10020, 10021, 10024, 10027, 10031)  # refus nets et passagers : rien n'est parti, on peut réessayer
API_COUPEE = 'MT5 interdit les ordres venant de Python : Outils → Options → Expert Advisors, décoche l’option qui parle de l’API Python'
CODES = {
    -8: API_COUPEE, -2: 'demande refusée par MT5 (erreur du programme)',
    10004: 'prix changé', 10006: 'ordre rejeté par le courtier', 10012: 'pas de réponse du courtier à temps', 10013: 'ordre invalide',
    10014: 'nombre de lots invalide', 10015: 'prix invalide', 10016: 'stop refusé (trop proche ?)', 10017: 'trading désactivé sur ce compte',
    10018: 'marché fermé', 10019: 'pas assez d’argent sur le compte', 10020: 'prix changé', 10021: 'pas de prix en ce moment',
    10024: 'trop de demandes', 10026: 'le courtier interdit le trading automatique sur ce compte',
    10027: 'le bouton « Algo Trading » de MT5 est éteint : clique dessus, il doit être vert', 10030: 'mode d’exécution refusé',
    10031: 'MT5 n’est pas connecté au courtier', 10032: 'réservé aux comptes réels', 10034: 'volume maximum atteint', 10040: 'nombre maximum de positions atteint',
}


class Refus(Exception):
    """Rien ne doit partir : mauvais compte ou réglage impossible."""


class Attente(Exception):
    """Momentané (MT5 ou le bot ne répond pas) : on réessaie."""


# ---------------------------------------------------------------- heure et calendrier de la Bourse de New York (mêmes règles que le bot)

def _jour(a, m, j):
    return calendar.timegm((a, m, j, 0, 0, 0)) // 86400


def _semaine(jour):
    return (jour + 3) % 7  # 0 = lundi (le 1/1/1970 était un jeudi)


def _nieme(a, m, sem, n):
    d = _jour(a, m, 1)
    return d + (sem - _semaine(d)) % 7 + 7 * (n - 1)


def decalage_ny(t):
    """Secondes à ajouter à l'heure UTC : heure d'été du 2e dimanche de mars au 1er dimanche de novembre."""
    a = time.gmtime(t).tm_year
    ete = _nieme(a, 3, 6, 2) * 86400 + 7 * 3600 <= t < _nieme(a, 11, 6, 1) * 86400 + 6 * 3600
    return -4 * 3600 if ete else -5 * 3600


def _paques(a):
    c, n = a // 100, a % 19
    k = (c - 17) // 25
    i = (c - c // 4 - (c - k) // 3 + 19 * n + 15) % 30
    i -= (i // 28) * (1 - (i // 28) * (29 // (i + 1)) * ((21 - n) // 11))
    j = (a + a // 4 + i + 2 - c + c // 4) % 7
    mois = 3 + (i - j + 40) // 44
    return _jour(a, mois, i - j + 28 - 31 * (mois // 4))


def feries(a):
    """Jours de fermeture de la Bourse de New York."""
    def fixe(m, j):
        d = _jour(a, m, j)
        return d - 1 if _semaine(d) == 5 else d + 1 if _semaine(d) == 6 else d
    dernier_mai = _jour(a, 5, 31)
    l = {fixe(1, 1), _nieme(a, 1, 0, 3), _nieme(a, 2, 0, 3), _paques(a) - 2, dernier_mai - _semaine(dernier_mai), fixe(7, 4), _nieme(a, 9, 0, 1),
         _nieme(a, 11, 3, 4), fixe(12, 25)}
    return l | ({fixe(6, 19)} if a >= 2022 else set())


def jour_court(jour):
    """Clôture à 13 h : lendemain de Thanksgiving, 3 juillet et 24 décembre du lundi au jeudi."""
    g, s = time.gmtime(jour * 86400), _semaine(jour)
    return (g.tm_mon == 11 and s == 4 and 23 <= g.tm_mday <= 29) or (s <= 3 and (g.tm_mon, g.tm_mday) in ((7, 3), (12, 24)))


Seance = collections.namedtuple('Seance', 'date ouverture fin_entrees sortie fermeture')


def seance(t):
    """Séance du jour de New York où l'on est à l'instant t (heures UTC, en secondes) ; None si la Bourse est fermée ce jour-là."""
    dec = decalage_ny(t)
    jour = int((t + dec) // 86400)
    a = time.gmtime(jour * 86400).tm_year
    if _semaine(jour) > 4 or jour in feries(a):
        return None
    minuit, ferme = jour * 86400 - dec, (13 if jour_court(jour) else 16) * 3600
    return Seance(time.strftime('%Y-%m-%d', time.gmtime(jour * 86400)), minuit + 34200, minuit + ferme - 7200, minuit + ferme - 300, minuit + ferme)


def prochaine_seance(t):
    for i in range(12):
        s = seance(t + i * 86400)
        if s and s.sortie > t:
            return s
    return None


# ---------------------------------------------------------------- fichiers, affichage, réseau

def lire_json(chemin, defaut):
    try:
        with open(chemin, encoding='utf-8-sig') as f:
            return json.load(f)
    except FileNotFoundError:
        return defaut
    except (ValueError, OSError) as err:
        print(f'ATTENTION {os.path.basename(chemin)} illisible ({err}) : mis de côté, je repars des valeurs de départ')
        try:
            os.replace(chemin, chemin + '.abime')
        except OSError:
            pass
        return defaut


def ecrire_json(chemin, objet):
    """Écriture en deux temps : le fichier n'est jamais à moitié écrit, même si le PC s'éteint."""
    tmp = chemin + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(objet, f, ensure_ascii=False, indent=1)
        f.flush()
        os.fsync(f.fileno())
    for i in range(10):
        try:
            os.replace(tmp, chemin)
            return
        except PermissionError:  # Windows : fichier lu au même moment par un autre programme
            time.sleep(0.05 * (i + 1))
    os.replace(tmp, chemin)


def lire_adresse(url, delai=6):
    req = urllib.request.Request(url, headers={'Accept': 'application/json', 'User-Agent': 'blitz-demo/' + VERSION})
    with urllib.request.urlopen(req, timeout=delai) as r:
        return json.loads(r.read().decode('utf-8'))


def nb(x, d=2):
    """12345.6 → « 12 345,60 »."""
    return f'{x:,.{d}f}'.replace(',', ' ').replace('.', ',')


def heure(t):
    return time.strftime('%H:%M', time.localtime(t))


def cle(p):
    return f"{p['market']}:{p['sid']}:{int(p['entryT'])}"


def pas(x, unite):
    """Arrondi vers le bas au multiple de `unite`."""
    return round(math.floor(x / unite + 1e-9) * unite, 8)


def au_tick(info, prix):
    """Prix arrondi à ce que le courtier accepte pour ce symbole."""
    u = info.trade_tick_size or info.point
    return round(round(prix / u) * u, info.digits)


# ---------------------------------------------------------------- le programme

class Blitz:
    def __init__(self, mt5, dossier=DOSSIER, lire=lire_adresse, horloge=time.time, mono=time.monotonic, dormir=time.sleep, dire=print, demander=input):
        self.mt5, self.dossier, self.lire, self.horloge, self.mono, self.dormir, self._dire, self.demander = mt5, dossier, lire, horloge, mono, dormir, dire, demander
        self.f_reglages, self.f_etat = os.path.join(dossier, 'reglages.json'), os.path.join(dossier, 'etat.json')
        self.cfg = {**REGLAGES, **lire_json(self.f_reglages, {})}
        self.cfg['symboles'] = {**REGLAGES['symboles'], **(self.cfg.get('symboles') or {})}
        for k, haut in PLAFONDS.items():  # les réglages peuvent baisser les limites, jamais les monter
            v = self.cfg[k]
            self.cfg[k] = min(float(v), haut) if isinstance(v, (int, float)) and v > 0 else REGLAGES[k]
        self.etat = {'debut': None, 'vus': {}, 'positions': {}, 'trades': [], 'jours': {}, **lire_json(self.f_etat, {})}
        self.base = horloge() - mono()  # t() = chronomètre + base ; recalé sur l'heure du serveur, donc insensible à une horloge de PC fausse ou changée en route
        self.sym = {}  # marché → symbole MT5
        self.exec = {}  # symbole → mode d'exécution accepté
        self.lu = None  # dernier état du bot
        self.essai_t = 0  # dernière lecture tentée
        self.apres = {}  # clé d'un signal, ou ticket sans stop → pas de nouvel essai avant cette heure
        self.essais = {}  # clé → nombre d'envois refusés
        self.ferme_t = {}  # ticket → [heure de la dernière demande de fermeture, nombre de demandes]
        self.dits = {}
        self.lien = None  # MT5 connecté au courtier sans coupure depuis
        self.annonce = None

    # ------------------------------------------------ outils
    def t(self):
        return self.mono() + self.base

    def dire(self, texte):
        ligne = time.strftime('%d/%m %H:%M:%S  ', time.localtime(self.t())) + texte
        self._dire(ligne)
        try:
            with open(os.path.join(self.dossier, 'journal.log'), 'a', encoding='utf-8') as f:
                f.write(ligne + '\n')
        except OSError:
            pass

    def avis(self, texte, sujet=None, tous_les=300):
        """Message qui revient souvent : dit au plus toutes les 5 minutes."""
        k = sujet or texte
        if self.t() - self.dits.get(k, -1e9) >= tous_les:
            self.dits[k] = self.t()
            self.dire(texte)

    def sauver(self):
        vieux = self.t() - 40 * 86400
        self.etat['vus'] = {k: v for k, v in self.etat['vus'].items() if v.get('t', 0) > vieux}
        ecrire_json(self.f_etat, self.etat)

    def jour(self, t=None):
        """Compteurs du jour de New York : trades, gain, demandes au courtier, solde du matin."""
        t = t or self.t()
        d = time.strftime('%Y-%m-%d', time.gmtime(t + decalage_ny(t)))
        return self.etat['jours'].setdefault(d, {'n': 0, 'pnl': 0.0, 'envois': 0})

    # ------------------------------------------------ MT5
    def connecter(self):
        chemin = os.path.normpath(self.cfg['chemin_mt5']) if self.cfg['chemin_mt5'] else ''
        if not (self.mt5.initialize(chemin) if chemin else self.mt5.initialize()):
            raise Attente(f'MT5 ne s’ouvre pas {self.mt5.last_error()} : ' + (f'je ne trouve pas {chemin}, corrige « chemin_mt5 » dans reglages.json' if chemin and not os.path.exists(chemin)
                                                                              else 'ouvre-le et connecte-toi à ton compte démo'))

    def compte(self):
        """Le compte ouvert dans MT5, seulement si c'est la démo choisie. Appelé avant chaque ordre."""
        a = self.mt5.account_info()
        if a is None:
            self.mt5.shutdown()
            self.connecter()
            a = self.mt5.account_info()
            if a is None:
                raise Attente('MT5 n’a pas de compte connecté')
        if a.trade_mode != self.mt5.ACCOUNT_TRADE_MODE_DEMO:
            raise Refus(f'le compte {a.login} n’est pas un compte démo : je ne fais rien')
        if self.cfg['compte'] and a.login != int(self.cfg['compte']):
            raise Refus(f'MT5 est sur le compte {a.login}, pas sur ta démo {self.cfg["compte"]} : je ne fais rien. Si c’est ta nouvelle démo, lance nouvelle_demo.bat')
        return a

    def positions(self, symbole=None):
        l = self.mt5.positions_get(symbol=symbole) if symbole else self.mt5.positions_get()
        if l is None:  # erreur, ou aucune position selon la version : last_error() tranche
            if self.mt5.last_error()[0] != 1:
                raise Attente(f'MT5 ne donne pas les positions {self.mt5.last_error()}')
            return []
        return list(l)

    def mes_positions(self):
        return [p for p in self.positions() if p.magic == MAGIC]

    def tick(self, nom):
        for _ in range(6):
            k = self.mt5.symbol_info_tick(nom)
            if k and k.bid > 0 and k.ask >= k.bid:
                return k
            self.dormir(0.5)
        raise Attente(f'pas de prix pour {nom}')

    def symboles(self):
        """Nom du Nasdaq et du S&P 500 chez ce courtier ; les derniers prix du bot évitent de se tromper d'instrument."""
        tous, prix = None, {m: x.get('price') for m, x in (self.lu.get('markets') or {}).items()}
        for m in NOMS:
            if m in self.sym:
                continue
            ref, choisi, muet, coupes = prix.get(m), self.cfg['symboles'].get(m), None, []
            if choisi:
                noms = [choisi]
            else:
                tous = tous if tous is not None else list(self.mt5.symbols_get() or ())
                rang = {}
                for s in tous:
                    b = re.sub(r'[^A-Z0-9&]', '', s.name.upper())
                    r = next((i for i, x in enumerate(RACINES[m]) if b.startswith(x)), None)
                    if r is not None and not getattr(s, 'expiration_time', 0):
                        rang[s.name] = (s.trade_mode != self.mt5.SYMBOL_TRADE_MODE_FULL, r, len(s.name))  # ceux qu'on peut trader d'abord
                noms = sorted(rang, key=rang.get)[:8]
            for nom in noms:
                info = self.mt5.symbol_info(nom)
                if info and info.trade_mode != self.mt5.SYMBOL_TRADE_MODE_FULL:
                    coupes.append(nom)
                    continue
                if not self.mt5.symbol_select(nom, True):
                    continue
                try:
                    k = self.tick(nom)
                except Attente:
                    muet = muet or nom
                    continue
                if not ref or abs(k.bid / ref - 1) < 0.05:
                    self.sym[m] = nom
                    break
            if m not in self.sym and muet:
                raise Attente(f'MT5 n’a pas encore de prix pour {muet}')
            if m not in self.sym and coupes:
                a = self.mt5.account_info()
                raise Refus(f"{NOMS[m]} : ce courtier donne le prix de {coupes[0]} mais n’y autorise pas les trades (serveur {a.server if a else '?'}). Il faut une démo d’un autre courtier, voir LISEZMOI.txt")
            if m not in self.sym:
                raise Refus(f'{NOMS[m]} introuvable chez ce courtier' + (f' (« {choisi} »)' if choisi else '') + ' : écris son nom exact dans reglages.json, « symboles »')
        return self.sym

    def envoyer(self, req):
        """Seul endroit qui envoie quelque chose au courtier : bon compte, démo, et pas trop de demandes."""
        self.compte()
        j = self.jour()
        if j['envois'] >= (1000 if 'position' in req else MAX_ENVOIS_JOUR):
            raise Refus('trop de demandes au courtier aujourd’hui : j’arrête, regarde journal.log')
        j['envois'] += 1
        return self.mt5.order_send(req)

    def modes(self, info):
        m = self.mt5
        l = ([m.ORDER_FILLING_IOC] if info.filling_mode & 2 else []) + ([m.ORDER_FILLING_FOK] if info.filling_mode & 1 else [])
        l += [x for x in (m.ORDER_FILLING_RETURN, m.ORDER_FILLING_IOC, m.ORDER_FILLING_FOK) if x not in l]
        f = self.exec.get(info.name)
        return l if f is None else [f] + [x for x in l if x != f]

    def ordre(self, info, achat, lots, stop=None, position=None, magic=MAGIC, note='Blitz'):
        """Ordre au marché. Retourne (code, résultat) ; code None : réponse inconnue, l'ordre est peut-être passé, ne jamais le renvoyer."""
        m, code, r = self.mt5, None, None
        for mode in self.modes(info):
            for essai in range(3):
                k = self.tick(info.name)
                prix = k.ask if achat else k.bid
                req = {'action': m.TRADE_ACTION_DEAL, 'symbol': info.name, 'volume': float(lots), 'type': m.ORDER_TYPE_BUY if achat else m.ORDER_TYPE_SELL,
                       'price': prix, 'deviation': max(10, int(prix * 0.0005 / info.point)), 'magic': magic, 'comment': note,
                       'type_time': m.ORDER_TIME_GTC, 'type_filling': mode}
                if stop is not None:
                    req['sl'] = stop(prix) if callable(stop) else stop
                if position is not None:
                    req['position'] = position
                r = self.envoyer(req)
                if r is None:
                    err = m.last_error()
                    # −2 : demande mal formée, −8 : ordres automatiques interdits par MT5 ; dans les deux cas rien n'est parti
                    return (err[0] if err and err[0] in (-2, -8) else None), err
                code = r.retcode
                if code in (m.TRADE_RETCODE_DONE, m.TRADE_RETCODE_DONE_PARTIAL, m.TRADE_RETCODE_PLACED):
                    self.exec[info.name] = mode
                    return code, r
                if code == m.TRADE_RETCODE_TIMEOUT:
                    return None, r
                if code in (m.TRADE_RETCODE_REQUOTE, m.TRADE_RETCODE_PRICE_CHANGED, m.TRADE_RETCODE_PRICE_OFF):
                    self.dormir(0.3)
                    continue
                break
            if code != m.TRADE_RETCODE_INVALID_FILL:
                break
        return code, r

    # ------------------------------------------------ le bot
    def lire_bot(self):
        t0 = self.t()
        try:
            d = self.lire(f'{SERVEUR}/suivi?acct={COMPTE_BOT}', 6)
            if 'at' not in d:
                raise ValueError('réponse inattendue')
        except Exception as err:  # secours : l'état complet du bot, plus lourd
            try:
                g = self.lire(f'{SERVEUR}/bot?action=get&slot=main', 12)['data']
                d = {'at': g['at'], 'version': g.get('version'), 'acct': next((a for a in g['accounts'] if a.get('id') == COMPTE_BOT), None),
                     'markets': {m['id']: m for m in g.get('markets') or []}}
            except Exception:
                raise Attente(f'le bot ne répond pas ({err.__class__.__name__}) : vérifie Internet') from err
        t1 = self.t()
        if d.get('now') and t1 - t0 < 3:
            e = d['now'] / 1000 - (t0 + t1) / 2
            self.base += e if abs(e) > 1.5 else 0.0
        if not d.get('at'):
            raise Attente('le bot n’a rien publié')
        d['at'] = d['at'] / 1000
        return d

    def a_lire(self, t, s, ouvertes):
        """
        Quand relire le bot. Il publie une fois par minute, environ 20 s après la minute, 45 s quand il ouvre un trade. Ses signaux tombent
        à la fin des bougies de 5 min : lecture toutes les 3 s à ce moment-là, une par minute le reste du temps, aucune si rien ne peut arriver.
        """
        if t < s.ouverture + 300 or (t >= s.fin_entrees + 120 and not ouvertes):
            return False
        at, b5, b1 = (self.lu or {}).get('at', 0), t // 300 * 300, t // 60 * 60
        if at < b5 + 12 and 17 <= t - b5 <= 150:
            return t - self.essai_t >= 3
        return at < b1 + 12 and t - b1 >= 27 and t - self.essai_t >= (5 if t - at < 300 else 20)

    # ------------------------------------------------ taille d'un trade
    def risque(self, info, achat, lots, prix, stop):
        """Perte au stop, en monnaie du compte."""
        p = self.mt5.order_calc_profit(self.mt5.ORDER_TYPE_BUY if achat else self.mt5.ORDER_TYPE_SELL, info.name, float(lots), prix, stop)
        if p is None:
            raise Attente(f'MT5 ne calcule pas la valeur du point de {info.name} {self.mt5.last_error()}')
        return max(0.0, -p)

    def taille(self, a, info, achat, prix, stop, voulu):
        """(lots, risque) sans dépasser le risque voulu, la marge libre ni les limites du symbole ; lots = 0 si c'est trop petit."""
        un = self.risque(info, achat, 1.0, prix, stop)
        if not un > 0:
            return 0.0, 0.0
        lots = pas(min(voulu / un, info.volume_max), info.volume_step)
        marge = self.mt5.order_calc_margin(self.mt5.ORDER_TYPE_BUY if achat else self.mt5.ORDER_TYPE_SELL, info.name, max(lots, info.volume_min), prix)
        if marge and marge > 0.9 * a.margin_free:
            avant, lots = lots, pas(lots * 0.9 * max(0.0, a.margin_free) / marge, info.volume_step)
            self.avis(f'marge trop juste : {nb(lots)} lots au lieu de {nb(avant)}', 'marge')
        return (lots, un * lots) if lots >= info.volume_min else (0.0, 0.0)

    def reste(self, a):
        """Ce qu'on peut encore risquer : (avant 3 % ouverts ou perdus dans la journée, avant 9 % de perte totale)."""
        cap, j = self.cfg['capital'], self.jour()
        ouvert = sum(f.get('risque', 0) for f in self.etat['positions'].values())
        ouvert += sum(v['risque'] for v in self.etat['vus'].values() if v.get('s') == 'envoi')  # ordre sans réponse : compté tant qu'on ne sait pas
        perdu = max(0.0, -j['pnl'], j.get('solde', a.balance) - a.balance)
        return cap * self.cfg['risque_jour_max_pct'] / 100 - ouvert - perdu, a.balance - cap + cap * self.cfg['perte_totale_max_pct'] / 100 - ouvert

    # ------------------------------------------------ entrées
    def entrer(self, k, o, e, s):
        """Prend un trade que le bot vient d'ouvrir, ou note pourquoi non."""
        t, m, nom_m = self.t(), self.mt5, NOMS[o['market']]
        if t < self.apres.get(k, 0):
            return
        achat = o['side'] == 'long'
        quoi = f"{'achat' if achat else 'vente'} {nom_m} ({o['sid']})"

        def non(raison):
            self.etat['vus'][k] = {'t': t, 's': 'non', 'raison': raison}
            self.sauver()
            self.dire(f'NON PRIS {quoi} : {raison}')

        def plus_tard(raison, delai=4):
            self.apres[k] = t + delai
            self.avis(f'EN ATTENTE {quoi} : {raison}', k + raison)

        age = t - o['entryT']
        if age > self.cfg['retard_max_s']:
            return non(f'ouvert par le bot il y a {nb(age / 60, 0)} min, trop tard')
        if t >= s.fin_entrees:
            return non('2 h ou moins avant la clôture (règle FTMO)')
        if self.jour()['n'] >= MAX_ENTREES_JOUR:
            return non(f'déjà {MAX_ENTREES_JOUR} trades aujourd’hui')
        a, ti = self.compte(), m.terminal_info()
        if ti is None or not ti.connected:
            return plus_tard(CODES[10031])
        if not ti.trade_allowed:
            return plus_tard(CODES[10027])
        if getattr(ti, 'tradeapi_disabled', False):
            return plus_tard(API_COUPEE)
        nom = self.sym[o['market']]
        info = m.symbol_info(nom)
        if info is None:
            return plus_tard(f'{nom} introuvable')
        la = self.positions(nom)
        if any(p.magic == MAGIC for p in la):
            return plus_tard('la position précédente se ferme')
        if la and a.margin_mode != m.ACCOUNT_MARGIN_MODE_RETAIL_HEDGING:
            return non(f'tu as déjà une position à toi sur {nom}, et ce compte les mélange')
        # Stop à la même distance (en %) que celui du bot : le même risque, même si ce courtier n'a pas exactement les mêmes prix
        d, sens = abs(o['entry'] - (o.get('sl0') or o['sl'])) / o['entry'], 1 if achat else -1
        tick = self.tick(nom)
        prix = tick.ask if achat else tick.bid
        if not 0.0005 < d < 0.05:
            return non(f'distance du stop anormale ({nb(d * 100)} %)')
        if abs(prix / o['entry'] - 1) > 0.02:
            return non(f'{nom} est à {nb(prix)}, trop loin du prix du bot ({nb(o["entry"])})')
        if (e.get('markets') or {}).get(o['market'], {}).get('feed') == 'mt5' and sens * (prix / o['entry'] - 1) < -0.8 * d:
            return non('le prix est déjà presque au stop')
        if tick.ask - tick.bid > 0.25 * d * prix:
            return non(f'écart achat / vente trop grand ({nb(tick.ask - tick.bid)} points)')

        def stop(p):
            return au_tick(info, p * (1 - sens * d))
        if abs(prix - stop(prix)) <= info.trade_stops_level * info.point:
            return non('stop trop proche pour ce courtier')
        voulu = o['risk'] / (e['acct'].get('capital') or 200000) * self.cfg['capital']
        jour, total = self.reste(a)
        permis = min(voulu, self.cfg['capital'] * self.cfg['risque_trade_max_pct'] / 100, jour, total)
        if permis < 0.25 * voulu:
            return non(f"limite de {nb(self.cfg['perte_totale_max_pct'], 0)} % de perte totale atteinte : défi raté, relance lancer.bat pour en recommencer un" if total < 0.25 * voulu
                       else f"limite de {nb(self.cfg['risque_jour_max_pct'], 0)} % ouverts ou perdus aujourd’hui atteinte")
        lots, risque = self.taille(a, info, achat, prix, stop(prix), permis)
        if not lots:
            return non(f'trop petit : {nb(permis)} {a.currency} de risque, moins que {nb(info.volume_min)} lot')
        # Noté AVANT l'envoi : si le programme s'arrête à cet instant, le trade ne sera jamais pris deux fois
        self.etat['vus'][k] = {'t': t, 's': 'envoi', 'symbole': nom, 'achat': achat, 'risque': risque, 'papier': {'entry': o['entry'], 'sl': o.get('sl0') or o['sl'], 'entryT': o['entryT']}}
        self.sauver()
        try:
            code, r = self.ordre(info, achat, lots, stop=stop)
        except (Attente, Refus):  # plus de prix, ou plus le bon compte : aucun ordre n'est passé, le signal reste à prendre
            del self.etat['vus'][k]
            self.sauver()
            raise
        self.essais[k] = self.essais.get(k, 0) + 1
        if code in PASSAGERS and self.essais[k] < 8:
            del self.etat['vus'][k]  # rien n'est parti : on réessaie tant que le signal est frais
            self.sauver()
            return plus_tard(CODES[code])
        if code is None:
            return self.dire(f'ATTENTION {quoi} : réponse inconnue de MT5 {r}. Je ne renvoie pas l’ordre ; si la position apparaît, je la gère.')
        if code not in (m.TRADE_RETCODE_DONE, m.TRADE_RETCODE_DONE_PARTIAL, m.TRADE_RETCODE_PLACED):
            return non(f"{CODES.get(code, 'refusé par MT5')} (code {code}{', ' + str(getattr(r, 'comment', '') or r) if r is not None else ''})")
        for _ in range(20):
            p = next((p for p in self.positions(nom) if p.magic == MAGIC), None)
            if p:
                self.adopter([p])
                if not p.sl:
                    self.poser_stop(p)
                return
            self.dormir(0.25)
        self.dire(f'ATTENTION {quoi} : ordre accepté mais position pas encore visible, je la cherche')

    def adopter(self, mes):
        """Fiche d'une position de ce programme qui n'en a pas encore (elle vient de s'ouvrir, ou le programme s'était arrêté juste après l'envoi)."""
        for p in mes:
            if str(p.ticket) in self.etat['positions']:
                continue
            achat, t = p.type == self.mt5.POSITION_TYPE_BUY, self.t()
            k, v = max(((k, v) for k, v in self.etat['vus'].items() if v.get('s') == 'envoi' and v['symbole'] == p.symbol and v['achat'] == achat), key=lambda x: x[1]['t'], default=(None, None))
            marche = k.split(':')[0] if k else next((m for m in NOMS if p.symbol == self.sym.get(m) or p.symbol.upper().startswith(tuple(RACINES[m]))), '?')
            pap = v['papier'] if v else {}
            info = self.mt5.symbol_info(p.symbol)
            risque = self.risque(info, achat, p.volume, p.price_open, p.sl) if p.sl and info else (v or {}).get('risque', 0)
            f = {'k': k or f'?:{marche}:{p.ticket}', 'marche': marche, 'achat': achat, 'lots': p.volume, 'prix': p.price_open, 'sl': p.sl, 'risque': risque, 't': t, 'papier': pap}
            if pap.get('entryT'):
                f['retard'] = round(t - pap['entryT'] // 300 * 300)  # depuis la fin de la bougie du signal
            self.etat['positions'][str(p.ticket)] = f
            if v:
                v['s'] = 'pris'
            self.jour()['n'] += 1
            self.sauver()
            dev = getattr(self.compte(), 'currency', '')
            self.dire(f"OUVERT {'achat' if achat else 'vente'} {NOMS.get(marche, p.symbol)} : {nb(p.volume)} lots {p.symbol} à {nb(p.price_open)}, stop {nb(p.sl)}, risque {nb(risque, 0)} {dev}"
                      + (f", {f['retard']} s après la bougie" if 'retard' in f else ' (retrouvé)'))

    def sans_suite(self, t):
        """Ordre resté sans réponse et aucune position après 1 min, MT5 bien connecté : il n'est pas passé."""
        ti = self.mt5.terminal_info()
        self.lien = None if ti is None or not ti.connected else self.lien or t
        for k, v in self.etat['vus'].items():
            if v.get('s') == 'envoi' and self.lien and t - max(self.lien, v['t']) > 60:
                v.update(s='non', raison='ordre envoyé, jamais exécuté')
                self.sauver()
                return self.dire(f"L’ordre sans réponse sur {v['symbole']} n’est pas passé : rien d’ouvert, je continue.")

    def poser_stop(self, p):
        """Jamais de position sans stop : il est posé, sinon la position est fermée. Rappelé tant que ce n'est pas réglé."""
        m, f = self.mt5, self.etat['positions'][str(p.ticket)]
        if self.t() < self.apres.get(p.ticket, 0):
            return
        self.apres[p.ticket] = self.t() + 3
        if f['papier'].get('entry'):
            info, d = m.symbol_info(p.symbol), abs(f['papier']['entry'] - f['papier']['sl']) / f['papier']['entry']
            sl = au_tick(info, p.price_open * (1 - (1 if f['achat'] else -1) * d))
            r = self.envoyer({'action': m.TRADE_ACTION_SLTP, 'position': p.ticket, 'symbol': p.symbol, 'sl': sl, 'tp': 0.0, 'magic': MAGIC})
            if r is not None and r.retcode == m.TRADE_RETCODE_DONE:
                f.update(sl=sl, risque=self.risque(info, f['achat'], p.volume, p.price_open, sl))
                self.sauver()
                return self.dire(f'Stop posé à {nb(sl)}')
        self.avis('ATTENTION position sans stop : je la ferme', f'nue{p.ticket}')
        self.fermer(p, 'pas de stop')

    # ------------------------------------------------ sorties
    def fermer(self, p, raison):
        t, (avant, n) = self.t(), self.ferme_t.get(p.ticket, (-1e9, 0))
        if t - avant < (3 if n < 10 else 15 if n < 30 else 60):
            return
        self.ferme_t[p.ticket] = (t, n + 1)
        f = self.etat['positions'].get(str(p.ticket))
        if f and f.get('raison') != raison:
            f['raison'] = raison
            self.sauver()
        info = self.mt5.symbol_info(p.symbol)
        code, r = self.ordre(info, p.type == self.mt5.POSITION_TYPE_SELL, p.volume, position=p.ticket, note='Blitz fin')
        if code not in (self.mt5.TRADE_RETCODE_DONE, self.mt5.TRADE_RETCODE_DONE_PARTIAL, self.mt5.TRADE_RETCODE_PLACED):
            pourquoi = CODES.get(code) or f'réponse pas claire de MT5 {r}'
            self.avis(f'ATTENTION {p.symbol} pas encore fermé : {pourquoi}. Je réessaie ; tu peux aussi la fermer dans MT5.', f'ferme{p.ticket}{code}')

    def suivre(self, mes):
        """Positions qui ont disparu (stop touché, fermées par nous ou à la main) : résultat lu dans l'historique de MT5."""
        m, t, la = self.mt5, self.t(), {str(p.ticket) for p in mes}
        for tk, f in list(self.etat['positions'].items()):
            if tk in la:
                f.pop('perdue', None)
                continue
            deals = m.history_deals_get(position=int(tk)) or ()
            fins = [d for d in deals if d.entry in (m.DEAL_ENTRY_OUT, m.DEAL_ENTRY_OUT_BY, m.DEAL_ENTRY_INOUT)]
            if not fins:
                ti = m.terminal_info()
                if ti is None or not ti.connected:  # coupure Internet : la position est toujours chez le courtier, avec son stop
                    f.pop('perdue', None)
                    continue
                f.setdefault('perdue', t)
                if t - f['perdue'] < 120:  # MT5 n'est peut-être pas à jour (reconnexion)
                    continue
                self.dire(f'ATTENTION position {tk} disparue sans trace dans MT5 : résultat inconnu')
            vol = sum(d.volume for d in fins)
            pnl = sum(d.profit + d.commission + d.swap + getattr(d, 'fee', 0.0) for d in deals)
            raison = 'stop' if any(d.reason == m.DEAL_REASON_SL for d in fins) else f.get('raison', 'fermé à la main') if fins else 'inconnu'
            tr = {x: f.get(x) for x in ('k', 'marche', 'achat', 'lots', 'prix', 'sl', 'risque', 't', 'retard', 'papier')}
            tr.update(sortie=sum(d.price * d.volume for d in fins) / vol if vol else None, fin=t, pnl=round(pnl, 2), raison=raison)
            self.etat['trades'].append(tr)
            del self.etat['positions'][tk]
            self.ferme_t.pop(int(tk), None)
            self.apres.pop(int(tk), None)
            self.jour(f['t'])['pnl'] += pnl  # le jour de l'ouverture, même si on ne l'apprend que le lendemain
            self.sauver()
            r = f" ({'+' if pnl >= 0 else '-'}{nb(abs(pnl) / f['risque'])} R)" if f.get('risque') else ''
            self.dire(f"FERMÉ {NOMS.get(f['marche'], '?')} : {'+' if pnl >= 0 else '-'}{nb(abs(pnl), 0)}{r}, {raison}")

    def appliquer(self, s):
        """Met MT5 d'accord avec le dernier état du bot : ferme ce qu'il a fermé, ouvre ce qu'il vient d'ouvrir."""
        e = self.lu
        if not e.get('acct'):
            return self.avis('le compte Blitz n’est pas chez le bot en ce moment : aucun nouveau trade', 'absent')
        ouverts = {cle(o): o for o in e['acct'].get('open') or [] if o.get('market') in NOMS}
        for p in self.mes_positions():
            f = self.etat['positions'].get(str(p.ticket))
            if not f or f['k'] in ouverts:
                continue
            if f['k'][0] == '?' and any(o['market'] == f['marche'] and (o['side'] == 'long') == f['achat'] for o in ouverts.values()):
                continue
            self.fermer(p, 'fermé par le bot')
        for k, o in ouverts.items():
            if k not in self.etat['vus']:
                self.entrer(k, o, e, s)

    def tour(self):
        """Un passage. Retourne le nombre de secondes à attendre avant le suivant."""
        t, s = self.t(), seance(self.t())
        self.jour().setdefault('solde', self.compte().balance)
        mes = self.mes_positions()
        self.adopter(mes)
        self.suivre(mes)
        self.sans_suite(t)
        for p in mes:
            if not p.sl:
                self.poser_stop(p)
        if s is None or t < s.ouverture or t >= s.sortie:
            for p in mes:
                self.fermer(p, 'fin de séance')
            if mes:
                return 1
            n = prochaine_seance(t)
            if self.annonce != n.date:
                self.annonce = n.date
                self.dire(f"Bourse de New York fermée. Prochaine séance : {time.strftime('%d/%m', time.localtime(n.ouverture))}, {heure(n.ouverture)} → {heure(n.sortie)} (heure du PC).")
            return max(1, min(20, n.ouverture - t))
        if self.a_lire(t, s, bool(mes)):
            self.essai_t = t
            try:
                e = self.lire_bot()
                if e['at'] >= (self.lu or {}).get('at', 0):
                    self.lu = e
            except Attente as err:
                self.avis(f'EN ATTENTE {err}')
        if self.lu:
            if len(self.sym) < len(NOMS):
                self.symboles()
            if t < s.fin_entrees and t > s.ouverture + 600 and t - self.lu['at'] > 240:
                self.avis(f"le bot n’a rien publié depuis {nb((t - self.lu['at']) / 60, 0)} min : aucun nouveau trade pour l’instant", 'vieux')
            sources = {x.get('feed') for m, x in (self.lu.get('markets') or {}).items() if m in NOMS}
            if t < s.fin_entrees and t - s.ouverture > 900 and sources and sources != {'mt5'}:
                self.avis('le bot ne reçoit plus les bougies de ton MT5 (relais arrêté ?) : ses signaux viennent d’une source moins précise', 'relais', 1800)
            self.avis(f"en route : bot lu il y a {nb(max(0, t - self.lu['at']), 0)} s, {len(self.etat['positions'])} position ouverte, {self.jour()['n']} trade aujourd’hui", 'vie', 1800)
            self.appliquer(s)
        return 1

    # ------------------------------------------------ commandes
    def choisir_compte(self):
        a = self.compte()
        if self.cfg['compte']:
            return a
        if not self.lu:  # première fois : si ce courtier ne propose pas les deux indices, on le sait avant d'enregistrer le compte
            self.lu = self.lire_bot()
        self.symboles()
        self._dire(f'\nCompte ouvert dans MT5 : n° {a.login}, serveur {a.server}, solde {nb(a.balance)} {a.currency}, levier 1:{a.leverage}. MT5 dit : compte démo.')
        if PROPS.search(f"{a.server} {a.company} {getattr(a, 'name', '')}"):
            self._dire('\nC’est un compte de prop firm. Un défi PAYÉ s’affiche aussi comme « démo » dans MT5, et ce programme n’a pas encore fait ses preuves :\n'
                       'ne le mets que sur un essai gratuit.')
            if self.demander('Si c’est bien un essai gratuit, tape ESSAI GRATUIT : ').strip().upper() != 'ESSAI GRATUIT':
                raise Refus('pas un essai gratuit : je ne fais rien')
        if self.demander('Tape le numéro du compte pour confirmer que c’est ta démo : ').strip() != str(a.login):
            raise Refus('ce n’est pas le bon numéro : je ne fais rien')
        self.cfg.update(compte=a.login, capital=round(a.balance, 2))
        ecrire_json(self.f_reglages, self.cfg)
        return a

    def ouvrir_compte(self):
        self.connecter()
        a = self.choisir_compte()
        if not self.cfg['capital'] > 0:
            self.cfg['capital'] = round(a.balance, 2)
            ecrire_json(self.f_reglages, self.cfg)
        return a

    def preparer(self):
        a = self.ouvrir_compte()
        self.lu = self.lire_bot()
        self.symboles()
        return a

    def defi_rate(self, a):
        """9 % de perte totale : plus aucun trade, sauf si on demande un nouveau départ."""
        cap = self.cfg['capital']
        if self.etat['positions'] or self.reste(a)[1] >= 0.005 * cap:
            return
        self._dire(f"\nLa démo est passée de {nb(cap, 0)} à {nb(a.balance, 0)} {a.currency} : c’est un défi raté, le programme n’ouvre plus rien.")
        if self.demander('Pour recommencer un défi avec le solde actuel, tape RECOMMENCER : ').strip().upper() != 'RECOMMENCER':
            raise Refus('défi raté, pas de nouveau départ demandé')
        self.cfg['capital'] = round(a.balance, 2)
        ecrire_json(self.f_reglages, self.cfg)
        self.jour().update(pnl=0.0, solde=a.balance)
        self.sauver()

    def verifier(self):
        """Liste de contrôle, sans aucun ordre. Retourne True si tout est prêt."""
        bon = True

        def point(titre, ok, texte):
            nonlocal bon
            bon = bon and ok
            self._dire(f"[{'OK' if ok else 'À RÉGLER'}] {titre} : {texte}")
        a, ti = self.preparer(), self.mt5.terminal_info()
        point('Compte', True, f"n° {a.login}, démo, {nb(a.balance)} {a.currency}, levier 1:{a.leverage}, {a.server}")
        point('Connexion', bool(ti and ti.connected), 'MT5 est connecté au courtier' if ti and ti.connected else CODES[10031])
        auto = bool(ti and ti.trade_allowed)
        point('Algo Trading', auto, 'allumé' if auto else CODES[10027])
        if getattr(ti, 'tradeapi_disabled', False):
            point('Ordres depuis Python', False, API_COUPEE)
        if not (a.trade_allowed and a.trade_expert):
            point('Ordres automatiques', False, CODES[10026])
        for m, nom in self.sym.items():
            info, k = self.mt5.symbol_info(nom), self.tick(nom)
            prix, d, voulu = k.ask, 0.002, self.cfg['capital'] * self.cfg['risque_trade_max_pct'] / 100
            lots, risque = self.taille(a, info, True, prix, au_tick(info, prix * (1 - d)), voulu)
            point(NOMS[m], lots > 0, f'{nom} à {nb(k.bid)}, écart {nb(k.ask - k.bid)} ; un trade typique (stop à 0,2 %) ferait {nb(lots)} lots, {nb(risque, 0)} {a.currency} de risque'
                  + ('' if risque > 0.8 * voulu else f' au lieu de {nb(voulu, 0)} : levier trop faible ou compte trop petit'))
        e, age = self.lu, self.t() - self.lu['at']
        point('Bot', bool(e['acct']) and age < 300, f"{e['version']}, dernier état il y a {nb(age, 0)} s, " + (f"Blitz trouvé, {len(e['acct']['open'])} trade ouvert" if e['acct'] else 'compte Blitz introuvable'))
        e = abs(self.t() - self.horloge())
        point('Horloge du PC', True, 'à l’heure' if e < 2 else f'fausse de {nb(e, 0)} s, je corrige tout seul')
        s = prochaine_seance(self.t())
        s = s if self.t() < s.fin_entrees else prochaine_seance(s.fermeture)
        self._dire(f"\nPremiers trades possibles : {time.strftime('%d/%m', time.localtime(s.ouverture))} de {heure(s.ouverture + 300)} à {heure(s.fin_entrees)} ; tout est fermé à {heure(s.sortie)} (heure du PC).")
        self._dire('Tout est prêt.' if bon else 'Règle les points « À RÉGLER », puis recommence.')
        return bon

    def test(self):
        """Le plus petit ordre possible, avec un stop à 1 %, ouvert puis fermé."""
        a = self.preparer()
        nom = self.sym['nas100']
        info = self.mt5.symbol_info(nom)
        self._dire(f'\nTest : achat de {nb(info.volume_min)} lot {nom} sur la démo {a.login}, puis fermeture.')
        t0 = self.horloge()
        code, r = self.ordre(info, True, info.volume_min, stop=lambda p: au_tick(info, p * 0.99), magic=MAGIC + 1, note='Blitz test')
        t1 = self.horloge()
        if code not in (self.mt5.TRADE_RETCODE_DONE, self.mt5.TRADE_RETCODE_PLACED, self.mt5.TRADE_RETCODE_DONE_PARTIAL):
            self._dire(f'Ordre refusé : {CODES.get(code, r)} (code {code}).' + (' Recommence quand le Nasdaq est ouvert.' if code == 10018 else ''))
            return False
        p = None
        for _ in range(20):
            p = next((p for p in self.positions(nom) if p.magic == MAGIC + 1), None)
            if p:
                break
            self.dormir(0.25)
        if not p:
            self._dire('Ordre accepté, mais je ne vois pas la position : regarde dans MT5.')
            return False
        self._dire(f'Ouvert en {nb(t1 - t0)} s à {nb(p.price_open)}, stop {nb(p.sl) if p.sl else "ABSENT"}.')
        self.dormir(2)
        code, r = self.ordre(info, False, p.volume, position=p.ticket, magic=MAGIC + 1, note='Blitz test')
        ferme = code in (self.mt5.TRADE_RETCODE_DONE, self.mt5.TRADE_RETCODE_PLACED, self.mt5.TRADE_RETCODE_DONE_PARTIAL)
        self._dire('Fermé. Les ordres passent : tu peux lancer le programme.' if ferme and p.sl else 'Fermé, mais le stop n’a pas été posé : ne lance pas le programme et dis-le-moi.' if ferme
                   else f'PAS FERMÉ : {CODES.get(code, r)}. Ferme-le à la main dans MT5.')
        return bool(ferme and p.sl)

    def nouvelle_demo(self):
        """Repart de zéro sur le compte ouvert dans MT5. L'ancien historique est gardé à côté ; rien ne change tant que le numéro n'est pas confirmé."""
        verrou, ancien = self.verrouiller(), self.cfg['compte']
        try:
            self.cfg.update(compte=0, capital=0)
            self.connecter()
            if self.compte().login == ancien:
                raise Refus(f'MT5 est encore sur la démo {ancien} : connecte-le d’abord à la nouvelle')
            self.choisir_compte()
            if self.etat['positions']:
                self._dire(f"ATTENTION : {len(self.etat['positions'])} position(s) notée(s) ouverte(s) sur l’ancienne démo {ancien}. Si elle existe encore, ferme-les à la main.")
            if os.path.exists(self.f_etat):
                os.replace(self.f_etat, os.path.join(self.dossier, f'etat-{ancien}.json'))
            self.etat = {'debut': None, 'vus': {}, 'positions': {}, 'trades': [], 'jours': {}}
        finally:
            verrou.close()
        return self.verifier()

    def tout_fermer(self):
        self.connecter()
        self.compte()
        for _ in range(30):
            mes = [p for p in self.positions() if p.magic in (MAGIC, MAGIC + 1)]
            if not mes:
                self._dire('Aucune position de ce programme n’est ouverte.')
                return True
            for p in mes:
                self.fermer(p, 'fermé par toi')
            self.dormir(1)
        self._dire('Il reste des positions : ferme-les à la main dans MT5.')
        return False

    def bilan(self):
        """Mes trades à côté de ceux du bot, en R (1 R = le risque du trade)."""
        bot = {}
        try:
            for x in self.lire(f'{SERVEUR}/bot?action=trades&acct={COMPTE_BOT}&limit=1000', 12)['trades']:
                bot[cle(x)] = x
        except Exception:
            self._dire('(le bot ne répond pas : seulement tes trades)')
        lignes, somme, papier, retards = [], 0.0, 0.0, []
        for x in self.etat['trades']:
            b, r = bot.get(x['k']), x['pnl'] / x['risque'] if x.get('risque') else None
            rb = b['pnl'] / b['risk'] if b and b.get('risk') else None
            somme += r or 0
            if rb is not None:
                papier += rb
            if x.get('retard') is not None:
                retards.append(x['retard'])
            lignes.append([time.strftime('%d/%m/%Y %H:%M', time.localtime(x['t'])), NOMS.get(x['marche'], '?'), 'achat' if x['achat'] else 'vente', x['lots'], x['prix'], (x.get('papier') or {}).get('entry'),
                           x['sortie'], x['pnl'], r, rb, x.get('retard'), x['raison']])
        titres = ['date', 'marché', 'sens', 'lots', 'mon entrée', 'entrée du bot', 'ma sortie', 'gain', 'en R', 'R du bot', 'retard (s)', 'sortie']
        court = ((0, 16), (1, 8), (2, 5), (7, 10), (8, 6), (9, 8), (10, 10), (11, 16))  # colonnes montrées à l'écran ; tout est dans bilan.csv
        self._dire('\n' + ' | '.join(f'{titres[i]:>{n}}' for i, n in court))
        for l in lignes:
            self._dire(' | '.join(f"{(nb(l[i]) if isinstance(l[i], float) else '' if l[i] is None else str(l[i])):>{n}}" for i, n in court))
        miens = {x['k'] for x in self.etat['trades']} | {f['k'] for f in self.etat['positions'].values()}
        manques = {k: (v['t'], v['raison']) for k, v in self.etat['vus'].items() if v.get('s') == 'non'}
        for k, x in bot.items():
            if x['entryT'] > (self.etat['debut'] or 9e9) and k not in miens and k not in manques:
                manques[k] = (x['entryT'], 'le programme ne tournait pas')
        self._dire(f"\n{len(lignes)} trades : {nb(somme)} R pour toi, {nb(papier)} R pour le bot sur les mêmes trades." + (f' Retard moyen : {nb(sum(retards) / len(retards), 0)} s.' if retards else ''))
        gain = sum(x['pnl'] for x in self.etat['trades'])
        if self.cfg['capital']:
            self._dire(f"Gain total : {nb(gain, 0)}, soit {nb(100 * gain / self.cfg['capital'], 1)} % du capital (défi FTMO : réussi à +10 %, raté à -10 %).")
        if len(lignes) < 40:
            self._dire('Moins de 40 trades : trop peu pour juger la stratégie, assez pour voir si les ordres suivent.')
        for k, (t, raison) in sorted(manques.items(), key=lambda x: x[1][0])[-15:]:
            self._dire(f"  pas pris : {k.rsplit(':', 1)[0]}, {time.strftime('%d/%m %H:%M', time.localtime(t))} : {raison}")
        try:
            with open(os.path.join(self.dossier, 'bilan.csv'), 'w', newline='', encoding='utf-8-sig') as f:
                w = csv.writer(f, delimiter=';')
                w.writerow(titres)
                w.writerows([[str(round(x, 5)).replace('.', ',') if isinstance(x, float) else x for x in l] for l in lignes])
        except OSError:
            self._dire('(bilan.csv est ouvert dans un autre programme : pas mis à jour)')
        return lignes

    def demarrer(self):
        """Compte et positions d'abord : ils sont gérés même si le bot ne répond pas encore."""
        while True:
            try:
                a = self.ouvrir_compte()
                break
            except Attente as err:
                self.avis(f'EN ATTENTE {err}')
                self.dormir(10)
        self.defi_rate(a)
        if not self.etat['debut']:
            self.etat['debut'] = int(self.t())
            self.sauver()
        self.dire(f"Blitz démo {VERSION} : compte {a.login}, capital de départ {nb(self.cfg['capital'], 0)} {a.currency}. Laisse cette fenêtre et MT5 ouverts, PC allumé.")
        try:
            self.lu = self.lire_bot()
            self.symboles()
            self.dire(f"Bot {self.lu['version']} trouvé, " + ', '.join(f'{NOMS[m]} = {n}' for m, n in self.sym.items()))
        except Attente as err:
            self.avis(f'EN ATTENTE {err}')

    def passage(self):
        """Un tour ; aucune erreur n'arrête la gestion des positions. Retourne l'attente avant le suivant."""
        try:
            return self.tour()
        except Attente as err:
            self.avis(f'EN ATTENTE {err}')
            return 2
        except Refus as err:
            self.avis(f'ARRÊT {err}')
            return 10
        except Exception:
            self.avis('ERREUR inattendue (je continue) :\n' + traceback.format_exc(), 'bug' + str(sys.exc_info()[1]))
            return 3

    @staticmethod
    def verrouiller():
        verrou = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            verrou.bind(('127.0.0.1', PORT))
        except OSError:
            verrou.close()
            raise Refus('le programme tourne déjà dans une autre fenêtre')
        return verrou

    def lancer(self):
        verrou = self.verrouiller()  # gardé ouvert tant que le programme tourne
        ne_pas_dormir()
        self.demarrer()
        while verrou:
            self.dormir(self.passage())


def ne_pas_dormir():
    """Empêche la mise en veille de Windows tant que le programme tourne (l'écran peut s'éteindre)."""
    try:
        import ctypes
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)
    except Exception:
        pass


def main(args):
    commande = args[0] if args else 'lancer'
    if commande not in ('verifier', 'test', 'lancer', 'bilan', 'tout-fermer', 'nouvelle-demo'):
        print(__doc__)
        return 2
    for flux in (sys.stdout, sys.stderr):
        try:
            flux.reconfigure(encoding='utf-8', errors='replace')
        except (AttributeError, ValueError):
            pass
    try:
        import MetaTrader5 as mt5
    except ImportError:
        if commande != 'bilan':
            print('Le module MetaTrader5 manque : lance installer.bat (il ne marche que sous Windows).')
            return 3
        mt5 = None
    b = Blitz(mt5)
    try:
        r = {'verifier': b.verifier, 'test': b.test, 'lancer': b.lancer, 'bilan': b.bilan, 'tout-fermer': b.tout_fermer, 'nouvelle-demo': b.nouvelle_demo}[commande]()
        return 0 if r is not False else 1
    except (Refus, Attente) as err:
        print(f'\nARRÊT : {err}')
        return 3
    except EOFError:  # lancé sans clavier (par un autre programme) : la confirmation du compte doit venir de la personne
        print('\nARRÊT : il faut répondre à une question. Double-clique toi-même sur le fichier .bat.')
        return 3
    except KeyboardInterrupt:
        n = len(b.etat['positions'])
        print('\nArrêté.' + (f' Attention : {n} position(s) restent ouvertes, avec leur stop. Relance le programme avant la clôture, ou lance tout_fermer.bat.' if n else ''))
        return 0
    finally:
        if mt5:
            mt5.shutdown()


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
