# -*- coding: utf-8 -*-
"""Tests du programme MT5 démo, avec un faux MT5 (faux_mt5.py) : python -m unittest test_blitz_demo   (dans ce dossier)"""
import calendar
import os
import tempfile
import unittest

import blitz_demo as B
from faux_mt5 import FauxMT5, Monde


def utc(a, m, j, h=0, mn=0, s=0):
    return calendar.timegm((a, m, j, h, mn, s))


# Mardi 5 janvier 2027, heure d'hiver : 9 h 30 New York = 14 h 30 UTC ; 14 h = 19 h UTC ; 15 h 55 = 20 h 55 UTC
MATIN = utc(2027, 1, 5, 15, 40, 40)  # 40 s après une bougie de 5 min


class Base(unittest.TestCase):
    def setUp(self):
        self.sorties = []

    def poste(self, t0=MATIN, reglages=None, compte=555001, **k):
        """Un PC neuf avec MT5 ouvert sur la démo, programme déjà réglé."""
        self.dossier = tempfile.mkdtemp()
        self.w = Monde(t0, k.pop('prix', None))
        self.mt5 = FauxMT5(self.w, **k)
        if compte:
            B.ecrire_json(os.path.join(self.dossier, 'reglages.json'), {'compte': compte, 'capital': self.mt5.compte.balance, **(reglages or {})})
        return self.programme()

    def programme(self, demander=lambda q: ''):
        self.b = B.Blitz(self.mt5, self.dossier, lire=self.w.lire, horloge=self.w.horloge, mono=self.w.mono, dormir=self.w.dormir, dire=self.sorties.append, demander=demander)
        self.b.annonce = 'neuf'
        return self.b

    def tourner(self, secondes):
        """Comme lancer(), pendant un temps donné."""
        if self.b.annonce == 'neuf':
            self.b.annonce = None
            self.b.demarrer()
        fin = self.w.vrai + secondes
        while self.w.vrai < fin:
            self.w.dormir(max(1, self.b.passage()))

    def dit(self, morceau):
        return sum(morceau in x for x in self.sorties)


class Trades(Base):
    def test_trade_normal(self):
        b = self.poste()
        self.tourner(5)
        p = self.w.ouvrir(d=0.004)
        self.tourner(25)
        self.assertEqual(len(self.mt5.pos), 1)
        x = self.mt5.pos[0]
        self.assertEqual((x.symbol, x.type, x.magic), ('USTEC', 0, B.MAGIC))
        perte = (x.price_open - x.sl) * x.volume
        self.assertLessEqual(perte, 2000)  # 2 % de 100 000
        self.assertGreater(perte, 1980)
        self.assertAlmostEqual((x.price_open - x.sl) / x.price_open, 0.004, places=5)
        self.w.px['USTEC'] = 25200.0
        self.tourner(60)
        self.w.fermer(p)
        self.tourner(90)
        self.assertEqual(self.mt5.pos, [])
        t = b.etat['trades'][0]
        self.assertEqual(t['raison'], 'fermé par le bot')
        self.assertAlmostEqual(t['pnl'] / t['risque'], (25199.4 - 25000.6) / (25000.6 * 0.004), delta=0.02)
        self.assertEqual(len(self.mt5.envois), 2)

    def test_vente(self):
        self.poste()
        self.tourner(5)
        self.w.ouvrir('spx', 'z_noise15', 'short', d=0.003)
        self.tourner(25)
        x = self.mt5.pos[0]
        self.assertEqual((x.symbol, x.type), ('US500', 1))
        self.assertGreater(x.sl, x.price_open)
        self.assertAlmostEqual((x.sl - x.price_open) * x.volume, 2000, delta=5)

    def test_delai_depuis_la_publication(self):
        """Signal à la fin d'une bougie, publié 45 s après : l'ordre part dans les 5 s."""
        self.poste(utc(2027, 1, 5, 15, 44, 0))
        self.tourner(15)
        self.w.publie = False
        t = utc(2027, 1, 5, 15, 45, 45)
        self.w.plan.append((t, lambda: self.w.ouvrir(retard=40)))
        self.tourner(t - self.w.vrai + 6)
        self.assertEqual(len(self.mt5.pos), 1)
        self.assertLessEqual(self.b.etat['positions'][str(self.mt5.pos[0].ticket)]['retard'], 51)

    def test_stop_touche_pas_repris(self):
        self.poste()
        self.tourner(5)
        self.w.ouvrir()
        self.tourner(25)
        self.w.px['USTEC'] = 24800.0
        self.tourner(200)  # le bot garde la position ouverte : on ne rentre pas une 2e fois
        self.assertEqual(self.mt5.pos, [])
        self.assertEqual(self.b.etat['trades'][0]['raison'], 'stop')
        self.assertEqual(len([r for r in self.mt5.envois if 'position' not in r]), 1)

    def test_deux_marches_risque_total_3_pct(self):
        self.poste()
        self.tourner(5)
        self.w.ouvrir('nas100', risk=4000)
        self.w.ouvrir('spx', 'z_orb15', risk=4000)  # le bot aurait limité à 2 000 ; le programme limite aussi
        self.tourner(30)
        r = sorted((p.price_open - p.sl) * p.volume for p in self.mt5.pos)
        self.assertEqual(len(r), 2)
        self.assertAlmostEqual(r[0], 1000, delta=15)
        self.assertLessEqual(sum(r), 3000)

    def test_ferme_puis_ouvre_le_meme_marche(self):
        self.poste()
        self.tourner(5)
        p = self.w.ouvrir('nas100', 'z_noise', 'long')
        self.tourner(100)
        self.w.fermer(p)
        self.w.ouvrir('nas100', 'z_vb', 'short')
        self.tourner(90)
        self.assertEqual([(x.symbol, x.type) for x in self.mt5.pos], [('USTEC', 1)])
        self.assertEqual(self.b.etat['trades'][0]['raison'], 'fermé par le bot')

    def test_petit_compte_en_euros(self):
        self.poste(solde=5000.0, taux=0.9)
        self.tourner(5)
        self.w.ouvrir()
        self.tourner(25)
        x = self.mt5.pos[0]
        self.assertLessEqual((x.price_open - x.sl) * x.volume * 0.9, 100.01)  # 2 % de 5 000 €
        self.assertGreater((x.price_open - x.sl) * x.volume * 0.9, 90)

    def test_trop_petit(self):
        self.poste(solde=200.0)
        self.tourner(5)
        self.w.ouvrir()
        self.tourner(25)
        self.assertEqual(self.mt5.envois, [])
        self.assertTrue(self.dit('trop petit'))

    def test_marge_insuffisante_reduit(self):
        self.poste()
        self.mt5.compte.leverage = 5
        self.tourner(5)
        self.w.ouvrir(d=0.002)
        self.tourner(25)
        x = self.mt5.pos[0]
        self.assertLessEqual(self.mt5.order_calc_margin(0, 'USTEC', x.volume, x.price_open), 90000 * 1.001)

    def test_volume_max(self):
        self.poste()
        self.mt5.infos['USTEC'].volume_max = 5.0
        self.tourner(5)
        self.w.ouvrir()
        self.tourner(25)
        self.assertEqual(self.mt5.pos[0].volume, 5.0)

    def test_autre_echelle_de_prix(self):
        """Le bot lit une autre source (indice au comptant, 0,6 % plus bas) : le stop garde la même distance."""
        self.poste()
        self.w.feed = 'yahoo'
        self.tourner(5)
        self.w.ouvrir(entry=24850.0, d=0.004)
        self.tourner(25)
        x = self.mt5.pos[0]
        self.assertAlmostEqual((x.price_open - x.sl) / x.price_open, 0.004, places=5)


class Comptes(Base):
    def test_compte_reel(self):
        for mode in (1, 2):
            self.poste()
            self.tourner(1)
            self.mt5.compte.trade_mode = mode
            self.w.ouvrir()
            self.tourner(60)
            self.assertEqual(self.mt5.envois, [])
            self.assertTrue(self.dit('pas un compte démo'))

    def test_autre_numero(self):
        self.poste()
        self.tourner(1)
        self.mt5.compte.login = 777
        self.w.ouvrir()
        self.tourner(60)
        self.assertEqual(self.mt5.envois, [])
        self.assertTrue(self.dit('MT5 est sur le compte 777'))

    def test_bascule_pendant_l_ordre(self):
        """Le compte devient réel entre la lecture du signal et l'envoi : rien ne part."""
        self.poste()
        self.tourner(5)
        vrai = self.mt5.order_calc_margin

        def piege(*a):
            self.mt5.compte.trade_mode = 2
            return vrai(*a)
        self.mt5.order_calc_margin = piege
        self.w.ouvrir()
        self.tourner(30)
        self.assertEqual(self.mt5.envois, [])

    def test_premier_lancement(self):
        self.poste(compte=None)
        q = []
        b = self.programme(lambda x: q.append(x) or '555001')
        b.preparer()
        cfg = B.lire_json(os.path.join(self.dossier, 'reglages.json'), None)
        self.assertEqual((cfg['compte'], cfg['capital'], len(q)), (555001, 100000.0, 1))
        self.programme(lambda x: self.fail('question posée une 2e fois')).preparer()

    def test_premier_lancement_mauvais_numero(self):
        self.poste(compte=None)
        with self.assertRaises(B.Refus):
            self.programme(lambda x: '123').preparer()
        self.assertFalse(os.path.exists(os.path.join(self.dossier, 'reglages.json')))

    def test_premier_lancement_reel(self):
        self.poste(compte=None)
        self.mt5.compte.trade_mode = 2
        with self.assertRaises(B.Refus):
            self.programme(lambda x: '555001').preparer()

    def test_prop_firm(self):
        self.poste(compte=None)
        self.mt5.compte.server = 'FTMO-Demo'
        with self.assertRaises(B.Refus):
            self.programme(lambda x: '555001').preparer()
        rep = iter(['essai gratuit', '555001'])
        self.programme(lambda x: next(rep)).preparer()

    def test_reglages_ne_montent_pas_les_limites(self):
        b = self.poste(reglages={'risque_trade_max_pct': 50, 'risque_jour_max_pct': 80, 'perte_totale_max_pct': 0, 'retard_max_s': 9999})
        self.assertEqual([b.cfg[k] for k in ('risque_trade_max_pct', 'risque_jour_max_pct', 'perte_totale_max_pct', 'retard_max_s')], [2.0, 3.0, 9.0, 300])
        self.assertEqual(self.poste(reglages={'risque_trade_max_pct': 0.5}).cfg['risque_trade_max_pct'], 0.5)


class Horaires(Base):
    def test_signal_trop_vieux(self):
        self.poste()
        self.w.ouvrir(retard=400)
        self.tourner(40)
        self.assertEqual(self.mt5.envois, [])
        self.assertTrue(self.dit('trop tard'))

    def test_pas_d_entree_a_2_h_de_la_cloture(self):
        for t in (utc(2027, 1, 5, 19, 0, 20), utc(2026, 12, 24, 16, 0, 20), utc(2027, 7, 6, 18, 0, 20)):
            self.poste(t)
            self.tourner(3)
            self.w.ouvrir()
            self.tourner(60)
            self.assertEqual(self.mt5.envois, [], t)

    def test_entree_juste_avant(self):
        for t in (utc(2027, 1, 5, 18, 55, 42), utc(2026, 12, 24, 15, 55, 42), utc(2027, 7, 6, 17, 55, 42)):
            self.poste(t)
            self.w.ouvrir()
            self.tourner(30)
            self.assertEqual(len(self.mt5.pos), 1, t)

    def test_ferme_a_15_h_55_bot_en_panne(self):
        for debut, fin in ((MATIN, utc(2027, 1, 5, 20, 55)), (utc(2026, 11, 27, 15, 40, 40), utc(2026, 11, 27, 17, 55)), (utc(2027, 7, 6, 14, 40, 40), utc(2027, 7, 6, 19, 55))):
            self.poste(debut)
            self.tourner(3)
            self.w.ouvrir()
            self.tourner(25)
            self.assertEqual(len(self.mt5.pos), 1)
            self.w.panne = True
            self.tourner(fin - self.w.vrai - 2)
            self.assertEqual(len(self.mt5.pos), 1)
            self.tourner(6)
            self.assertEqual(self.mt5.pos, [])
            self.tourner(5)
            self.assertEqual(self.b.etat['trades'][-1]['raison'], 'fin de séance')

    def test_pas_de_signal_pas_d_ordre_sur_3_jours(self):
        self.poste(utc(2026, 12, 31, 12, 0, 0))
        self.tourner(5 * 86400)
        self.assertEqual(self.mt5.envois, [])
        self.assertLess(self.w.lectures, 3 * 900)  # jeudi, lundi et mardi : le bot est lu quelques centaines de fois par séance

    def test_jour_ferie(self):
        self.poste(utc(2027, 1, 1, 15, 40, 40))
        self.w.ouvrir()
        self.tourner(120)
        self.assertEqual(self.mt5.envois, [])

    def test_horloge_du_pc_fausse(self):
        for derive in (-600, 45, 3600):
            self.poste()
            self.w.derive = derive
            self.tourner(5)
            self.w.ouvrir()
            self.tourner(30)
            self.assertEqual(len(self.mt5.pos), 1, derive)

    def test_windows_corrige_l_heure_en_route(self):
        """L'horloge du PC saute d'une heure pendant qu'une position est ouverte : rien ne change, la fermeture reste à 15 h 55."""
        for avant, apres in ((-3600, 0), (3600, 0), (0, 3600), (0, -7200)):
            self.poste()
            self.w.derive = avant
            self.tourner(5)
            self.w.ouvrir()
            self.tourner(25)
            self.w.derive = apres
            self.w.panne = True
            self.tourner(utc(2027, 1, 5, 20, 55) - self.w.vrai - 2)
            self.assertEqual(len(self.mt5.pos), 1, (avant, apres))
            self.tourner(6)
            self.assertEqual(self.mt5.pos, [], (avant, apres))

    def test_position_oubliee_fermee_au_reveil(self):
        """PC éteint à 15 h 55 : la position est fermée dès que le programme revient."""
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        self.w.dormir(8 * 3600)
        self.programme()
        self.tourner(10)
        self.assertEqual(self.mt5.pos, [])


class Pannes(Base):
    def test_arret_juste_apres_l_envoi(self):
        """Le programme s'arrête après l'envoi, avant d'avoir noté la position : retrouvée au redémarrage, pas de 2e ordre."""
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.b.adopter = lambda mes: (_ for _ in ()).throw(KeyboardInterrupt()) if mes else None
        with self.assertRaises(KeyboardInterrupt):
            self.tourner(30)
        self.assertEqual(len(self.mt5.pos), 1)
        self.programme()
        self.tourner(60)
        self.assertEqual(len(self.mt5.pos), 1)
        self.assertEqual(len(self.mt5.envois), 1)
        f = list(self.b.etat['positions'].values())[0]
        self.assertTrue(f['k'].startswith('nas100:z_orb60:'))

    def test_redemarrage_avec_position(self):
        self.poste()
        self.tourner(3)
        p = self.w.ouvrir()
        self.tourner(30)
        self.programme()
        self.tourner(100)
        self.assertEqual((len(self.mt5.pos), len(self.mt5.envois)), (1, 1))
        self.w.fermer(p)
        self.tourner(100)
        self.assertEqual(self.mt5.pos, [])

    def test_redemarrage_bot_injoignable(self):
        """Programme relancé alors que le bot ne répond pas : la position est quand même fermée à 15 h 55, même sans etat.json."""
        for efface in (False, True):
            self.poste()
            self.tourner(3)
            self.w.ouvrir()
            self.tourner(25)
            self.w.panne = True
            if efface:
                os.remove(os.path.join(self.dossier, 'etat.json'))
            self.programme()
            self.tourner(utc(2027, 1, 5, 20, 54, 50) - self.w.vrai)
            self.assertEqual(len(self.mt5.pos), 1)
            self.tourner(20)
            self.assertEqual(self.mt5.pos, [])

    def test_etat_perdu(self):
        """etat.json effacé : la position garde son stop, suit le bot, et le trade n'est pas repris."""
        self.poste()
        self.tourner(3)
        p = self.w.ouvrir()
        self.tourner(30)
        os.remove(os.path.join(self.dossier, 'etat.json'))
        self.programme()
        self.tourner(120)
        self.assertEqual((len(self.mt5.pos), len(self.mt5.envois)), (1, 1))
        self.w.fermer(p)
        self.tourner(100)
        self.assertEqual(self.mt5.pos, [])

    def test_reponse_perdue_ordre_execute(self):
        self.poste()
        self.tourner(3)
        self.mt5.reponses = ['perdu']
        self.w.ouvrir()
        self.tourner(120)
        self.assertEqual((len(self.mt5.pos), len(self.mt5.envois)), (1, 1))
        self.assertTrue(list(self.b.etat['positions'].values())[0]['k'].startswith('nas100:z_orb60:'))

    def test_reponse_perdue_ordre_non_execute(self):
        for rep in (None, 10012):
            self.poste()
            self.tourner(3)
            self.mt5.reponses = [rep]
            self.w.ouvrir()
            self.tourner(120)
            self.assertEqual((len(self.mt5.pos), len(self.mt5.envois)), (0, 1), rep)  # jamais renvoyé dans le doute

    def test_ordre_perdu_puis_autre_trade(self):
        """Un envoi resté sans réponse (non exécuté) ne doit pas être confondu avec le trade suivant du même sens."""
        self.poste()
        self.tourner(3)
        self.mt5.reponses = [None]
        a = self.w.ouvrir(sid='z_noise')
        self.tourner(100)
        self.w.fermer(a)
        self.w.ouvrir(sid='z_vb')
        self.tourner(200)
        self.assertEqual(len(self.mt5.pos), 1)
        self.assertTrue(list(self.b.etat['positions'].values())[0]['k'].startswith('nas100:z_vb:'))

    def test_ordre_sans_reponse_compte_dans_le_risque(self):
        """Ordre exécuté mais réponse perdue, puis MT5 déconnecté : le trade suivant ne reçoit que ce qui reste des 3 %."""
        self.poste()
        self.tourner(3)
        self.mt5.reponses = ['perdu']
        self.w.ouvrir('nas100')
        self.mt5.sortie_muette = 10 ** 9
        self.tourner(20)
        self.w.ouvrir('spx', 'z_orb15')
        self.tourner(60)
        self.mt5.sortie_muette = 0
        self.tourner(5)
        self.assertEqual(len(self.mt5.pos), 2)
        self.assertLess(sum((p.price_open - p.sl) * p.volume for p in self.mt5.pos), 3010)
        self.assertEqual(len(self.b.etat['positions']), 2)

    def test_ordre_sans_reponse_jamais_execute(self):
        self.poste()
        self.tourner(3)
        self.mt5.reponses = [None]
        self.w.ouvrir('nas100')
        self.tourner(100)
        self.assertTrue(self.dit('n’est pas passé'))
        self.w.ouvrir('spx', 'z_orb15')
        self.tourner(60)
        self.assertAlmostEqual((self.mt5.pos[0].price_open - self.mt5.pos[0].sl) * self.mt5.pos[0].volume, 2000, delta=10)

    def test_coupure_internet(self):
        """MT5 déconnecté 10 min et liste de positions vide : la position n'est pas déclarée disparue."""
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        self.mt5.terminal.connected = False
        self.mt5.sortie_muette = 600
        self.w.panne = True
        self.tourner(600)
        self.assertEqual((len(self.b.etat['positions']), self.b.etat['trades']), (1, []))
        self.mt5.terminal.connected, self.w.panne, self.mt5.sortie_muette = True, False, 0
        self.tourner(60)
        self.assertEqual((len(self.mt5.pos), len(self.mt5.envois)), (1, 1))

    def test_stop_absent(self):
        self.poste()
        self.tourner(3)
        self.mt5.reponses = ['sans stop']
        self.w.ouvrir()
        self.tourner(20)
        self.assertGreater(self.mt5.pos[0].sl, 0)
        self.assertGreater(list(self.b.etat['positions'].values())[0]['risque'], 1900)

    def test_stop_impossible_position_fermee(self):
        self.poste()
        self.tourner(3)
        self.mt5.reponses = ['sans stop', 10016]
        self.w.ouvrir()
        self.tourner(20)
        self.assertEqual(self.mt5.pos, [])
        self.assertEqual(self.b.etat['trades'][0]['raison'], 'pas de stop')

    def test_stop_absent_refus_repetes(self):
        """Stop refusé, fermeture refusée, plusieurs fois : le programme réessaie jusqu'à ce que ce soit réglé."""
        self.poste()
        self.tourner(3)
        self.mt5.reponses = ['sans stop', 10016, 10018, 10016, 10018, 10016, 10018]
        self.w.ouvrir()
        self.tourner(30)
        self.assertTrue(not self.mt5.pos or self.mt5.pos[0].sl > 0)

    def test_algo_trading_eteint_puis_rallume(self):
        self.poste()
        self.tourner(3)
        self.mt5.terminal.trade_allowed = False
        self.w.ouvrir()
        self.tourner(40)
        self.assertEqual(self.mt5.envois, [])
        self.assertTrue(self.dit('Algo Trading'))
        self.mt5.terminal.trade_allowed = True
        self.tourner(15)
        self.assertEqual(len(self.mt5.pos), 1)

    def test_algo_trading_reste_eteint(self):
        self.poste()
        self.tourner(3)
        self.mt5.terminal.trade_allowed = False
        self.w.ouvrir()
        self.tourner(300)
        self.mt5.terminal.trade_allowed = True
        self.tourner(100)
        self.assertEqual(self.mt5.envois, [])

    def test_api_python_interdite(self):
        self.poste()
        self.tourner(3)
        self.mt5.terminal.tradeapi_disabled = True
        self.w.ouvrir()
        self.tourner(30)
        self.assertEqual(self.mt5.envois, [])
        self.assertTrue(self.dit('API Python'))

    def test_refus_passagers(self):
        for reps in ([10004], [10020, 10021], [10006], [-8], [10031, 10004]):
            self.poste()
            self.tourner(3)
            self.mt5.reponses = list(reps)
            self.w.ouvrir()
            self.tourner(40)
            self.assertEqual(len(self.mt5.pos), 1, reps)

    def test_refus_en_boucle(self):
        self.poste()
        self.tourner(3)
        self.mt5.reponses = [10006] * 500
        self.w.ouvrir()
        self.tourner(400)
        self.assertLessEqual(len(self.mt5.envois), 8)
        self.assertEqual(self.mt5.pos, [])

    def test_plus_de_prix_au_moment_d_envoyer(self):
        """MT5 perd le prix juste avant l'envoi : rien n'est parti, le trade est pris dès que le prix revient."""
        self.poste()
        self.tourner(3)
        vrai, n = self.mt5.symbol_info_tick, [0]

        def tick(nom):
            n[0] += 1
            return None if 2 <= n[0] <= 9 else vrai(nom)
        self.mt5.symbol_info_tick = tick
        self.w.ouvrir()
        for _ in range(12):
            try:
                self.b.tour()
            except B.Attente:
                pass
            self.w.vrai += 1
        self.assertEqual((len(self.mt5.pos), len(self.mt5.envois)), (1, 1))

    def test_refus_definitifs(self):
        for rep in (10019, 10018, 10017, 10016, 10013, -2):
            self.poste()
            self.tourner(3)
            self.mt5.reponses = [rep]
            self.w.ouvrir()
            self.tourner(60)
            self.assertEqual((len(self.mt5.pos), len(self.mt5.envois)), (0, 1), rep)

    def test_mode_d_execution(self):
        for mode in (1, 2, 3):
            self.poste()
            self.mt5.infos['USTEC'].filling_mode = mode
            self.tourner(3)
            p = self.w.ouvrir()
            self.tourner(25)
            self.assertEqual(len(self.mt5.pos), 1, mode)
            self.w.fermer(p)
            self.tourner(90)
            self.assertEqual(self.mt5.pos, [])

    def test_mt5_ne_donne_plus_les_positions(self):
        """Une lecture en erreur ne veut pas dire « tout est fermé »."""
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        self.mt5.panne_positions = True
        self.tourner(60)
        self.assertEqual(self.b.etat['trades'], [])
        self.mt5.panne_positions = False
        self.mt5.sortie_muette = 20  # MT5 revient mais n'est pas encore à jour
        self.tourner(60)
        self.assertEqual((len(self.mt5.pos), len(self.b.etat['trades']), len(self.mt5.envois)), (1, 0, 1))

    def test_fermeture_refusee_puis_acceptee(self):
        self.poste()
        self.tourner(3)
        p = self.w.ouvrir()
        self.tourner(25)
        self.mt5.reponses = [10018] * 6
        self.w.fermer(p)
        self.tourner(120)
        self.assertEqual(self.mt5.pos, [])
        self.assertTrue(self.dit('pas encore fermé'))

    def test_marche_ferme_longtemps(self):
        """Fermeture impossible pendant des heures : les demandes s'espacent, puis la position se ferme."""
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        self.w.dormir(utc(2027, 1, 5, 22, 0, 5) - self.w.vrai)
        self.mt5.ouvert = False
        self.tourner(3600)
        self.assertLess(len(self.mt5.envois), 130)
        self.mt5.ouvert = True
        self.tourner(70)
        self.assertEqual(self.mt5.pos, [])

    def test_petite_adresse_en_panne(self):
        self.poste()
        self.w.panne_suivi = True
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        self.assertEqual(len(self.mt5.pos), 1)

    def test_bot_muet_position_gardee(self):
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        self.w.muet = True
        self.tourner(600)
        self.assertEqual(len(self.mt5.pos), 1)
        self.assertTrue(self.dit('rien publié'))

    def test_vieil_etat_ignore(self):
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        garde = dict(self.w.bot)
        self.w.publie = False
        self.w.bot.update(open=[], at=self.w.vrai - 300)
        self.tourner(100)
        self.assertEqual(len(self.mt5.pos), 1)
        self.w.bot.update(garde)

    def test_compte_absent_chez_le_bot(self):
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        lire = self.b.lire
        self.b.lire = lambda u, d: {**lire(u, d), 'acct': None}
        self.tourner(120)
        self.assertEqual(len(self.mt5.pos), 1)

    def test_fichiers_abimes(self):
        self.poste()
        with open(os.path.join(self.dossier, 'etat.json'), 'w') as f:
            f.write('{"vus": ')
        self.programme()
        self.tourner(5)
        self.assertTrue(os.path.exists(os.path.join(self.dossier, 'etat.json.abime')))


class Hasard(Base):
    """Pannes, refus, redémarrages et changements d'heure tirés au hasard : les règles de sécurité tiennent à chaque seconde."""

    def journee(self, graine):
        import random
        h = random.Random(graine)
        self.poste(utc(2027, 1, 5, 14, 28))
        w, m = self.w, self.mt5
        ouverture, sortie = utc(2027, 1, 5, 14, 30), utc(2027, 1, 5, 20, 55)
        signaux, ouvertures, ennuis = [], [], [True]
        w.publie = False

        def seconde():  # à chaque seconde : prix, bot, pannes
            t = int(w.vrai)
            for n in w.px:
                w.px[n] *= 1 + h.gauss(0, 0.00006)
            if t % 60 == 20 and t % 300 != 20 or t % 300 == 20 and not w.attendu:
                w.bot['at'] = t
            if t % 300 == 1:
                w.attendu = ouverture + 300 < t < sortie - 7000 and h.random() < 0.12
            if t % 300 == 45 and w.attendu:
                marche = h.choice(['nas100', 'spx'])
                if not any(p['market'] == marche for p in w.bot['open']):
                    signaux.append(w.ouvrir(marche, f's{t}', h.choice(['long', 'short']), d=h.uniform(0.0011, 0.006), risk=h.choice([4000, 3000, 2000]), retard=40))
                w.bot['at'] = t
            for p in list(w.bot['open']):
                x = w.px[{'nas100': 'USTEC', 'spx': 'US500'}[p['market']]]
                if (x - p['sl']) * (1 if p['side'] == 'long' else -1) <= 0 or t >= sortie or h.random() < 0.0002:
                    w.fermer(p)
            if ennuis[0]:
                if h.random() < 0.004:
                    m.reponses = [h.choice([None, 'perdu', 'sans stop', 10004, 10006, 10012, 10016, 10018, 10019, 10021, 10030, 10031, -8]) for _ in range(h.randint(1, 3))]
                if h.random() < (0.02 if w.panne else 0.0015):  # coupures de 50 s en moyenne
                    w.panne = not w.panne
                if h.random() < (0.0015 if m.terminal.connected else 0.02):
                    m.terminal.connected = not m.terminal.connected
                    m.sortie_muette = 0 if m.terminal.connected else 10 ** 9
                if h.random() < 0.0004:
                    w.derive = h.choice([0, 0, -3600, 7200, 40])
            for n in ('USTEC', 'US500'):
                l = [p for p in m.pos if p.symbol == n]
                self.assertLessEqual(len(l), 1, 'deux positions sur le même marché')
            for p in m.pos:
                risque = abs(p.price_open - p.sl) * p.volume if p.sl else 0
                self.assertLess(risque, 2500, 'plus de 2 % sur un trade')  # le prix bouge pendant l'envoi : un peu plus de 2 %, surtout si le stop est serré
                p.nu = 0 if p.sl else p.nu + m.terminal.connected
                self.assertLess(p.nu, 40, 'position sans stop alors que MT5 répond')
            self.assertLess(sum(abs(p.price_open - p.sl) * p.volume for p in m.pos if p.sl), 3400, 'plus de 3 % ouverts')
        w.attendu = False
        surveiller = m.surveiller
        m.surveiller = lambda: (seconde(), surveiller())
        ouvrir = m.ouvrir_position

        def note(*a):
            p = ouvrir(*a)
            p.nu = 0
            ouvertures.append((a[0], a[1], w.vrai))
            return p
        m.ouvrir_position = note
        while w.vrai < sortie - 60:
            if h.random() < 0.0008:
                self.programme()  # arrêt brutal puis relance
            self.tourner(1)
        ennuis[0], w.panne, m.reponses, m.terminal.connected, m.sortie_muette = False, False, [], True, 0
        while w.vrai < sortie + 90:
            self.tourner(1)
        self.assertEqual(m.pos, [], 'position encore ouverte après 15 h 56')
        for i, (n, achat, t) in enumerate(ouvertures):  # chaque ouverture vient d'un signal récent, et d'un seul
            x = [s for s in signaux if {'nas100': 'USTEC', 'spx': 'US500'}[s['market']] == n and (s['side'] == 'long') == achat and 0 <= t - s['entryT'] <= 200]
            self.assertTrue(x, 'ouverture sans signal')
        self.assertLessEqual(len(ouvertures), len(signaux))
        self.assertLessEqual(len(ouvertures), B.MAX_ENTREES_JOUR + 1)
        self.assertGreater(m.compte.balance, 100000 * 0.965, 'plus de 3 % perdus dans la journée (glissement compris)')
        self.assertEqual(self.dit('ERREUR'), 0)
        return len(signaux), len(ouvertures), len(m.envois)

    def test_journees_au_hasard(self):
        s, o, e = map(sum, zip(*(self.journee(g) for g in range(int(os.environ.get('JOURS', 12))))))
        self.assertGreater(o, 0.4 * s)  # malgré les pannes, la plupart des trades sont pris


class Limites(Base):
    def test_perte_du_jour(self):
        """Après 2 % perdus, le trade suivant est réduit à 1 % ; après 3 %, plus rien."""
        self.poste()
        self.tourner(3)
        for i, (sid, attendu) in enumerate((('z_orb60', 2000), ('z_noise', 1000), ('z_vb', 0))):
            p = self.w.ouvrir(sid=sid)
            self.tourner(55)
            if attendu:
                x = self.mt5.pos[0]
                self.assertAlmostEqual((x.price_open - x.sl) * x.volume, attendu, delta=25)
                self.w.px['USTEC'] = x.sl - 0.4
                self.tourner(5)
            self.assertEqual(self.mt5.pos, [], sid)
            self.w.fermer(p)
            self.tourner(300)
        self.assertTrue(self.dit('limite de 3 % ouverts ou perdus'))

    def test_perte_apprise_le_lendemain(self):
        """Stop touché PC éteint : la perte compte pour la veille, le lendemain garde ses 3 %."""
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        self.w.px['USTEC'] = 24800.0
        self.w.dormir(86400)
        self.w.bot['open'] = []
        self.programme()
        self.tourner(5)
        self.assertEqual(self.b.etat['trades'][0]['raison'], 'stop')
        self.w.ouvrir(sid='z_vb')
        self.tourner(60)
        self.assertAlmostEqual((self.mt5.pos[0].price_open - self.mt5.pos[0].sl) * self.mt5.pos[0].volume, 2000, delta=15)

    def test_perte_totale(self):
        self.poste()
        self.tourner(3)
        self.mt5.compte.balance = 91000.0  # capital de départ 100 000 : arrêt à −9 %
        self.w.ouvrir()
        self.tourner(25)
        self.assertEqual(self.mt5.envois, [])
        self.assertTrue(self.dit('9 % de perte totale atteinte'))
        with self.assertRaises(B.Refus):
            self.programme().defi_rate(self.mt5.compte)
        self.programme(lambda q: 'recommencer').defi_rate(self.mt5.compte)
        self.assertEqual(self.programme(lambda q: self.fail('question en trop')).cfg['capital'], 91000.0)
        self.b.defi_rate(self.mt5.compte)
        self.w.bot['open'] = []
        self.tourner(300)
        self.w.ouvrir(sid='z_vb')
        self.tourner(60)
        self.assertEqual(len(self.mt5.pos), 1)

    def test_six_trades_par_jour(self):
        self.poste()
        self.tourner(3)
        for i in range(9):
            p = self.w.ouvrir(sid=f's{i}')
            self.tourner(25)
            self.w.fermer(p)
            self.tourner(75)
        self.assertEqual(len(self.b.etat['trades']), 6)

    def test_position_a_la_main_jamais_touchee(self):
        self.poste()
        autre = self.mt5.ouvrir_position('USTEC', False, 3.0, 25000.0, 0.0, 0)
        self.tourner(3)
        p = self.w.ouvrir()
        self.tourner(25)
        self.assertEqual(len(self.mt5.pos), 2)
        self.w.fermer(p)
        self.tourner(90)
        self.tourner(utc(2027, 1, 5, 21, 10) - self.w.vrai)
        self.assertEqual(self.mt5.pos, [autre])
        self.assertEqual(autre.volume, 3.0)

    def test_compte_qui_melange_les_positions(self):
        self.poste()
        self.mt5.compte.margin_mode = 0
        self.mt5.ouvrir_position('USTEC', False, 3.0, 25000.0, 0.0, 0)
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        self.assertEqual(self.mt5.envois, [])

    def test_prix_presque_au_stop(self):
        self.poste()
        self.tourner(3)
        self.w.ouvrir(entry=25000.0, d=0.004)
        self.w.px['USTEC'] = 24910.0
        self.tourner(25)
        self.assertEqual(self.mt5.envois, [])

    def test_ecart_trop_grand(self):
        self.poste()
        self.mt5.ecart['USTEC'] = 40.0
        self.tourner(3)
        self.w.ouvrir()
        self.tourner(25)
        self.assertEqual(self.mt5.envois, [])

    def test_prix_d_un_autre_instrument(self):
        self.poste()
        self.tourner(3)
        self.w.ouvrir(entry=26000.0)
        self.tourner(25)
        self.assertEqual(self.mt5.envois, [])

    def test_stop_anormal(self):
        self.poste()
        self.tourner(3)
        self.w.ouvrir(d=0.0001)
        self.w.ouvrir('spx', 'z_vbl', d=0.2)
        self.tourner(25)
        self.assertEqual(self.mt5.envois, [])


class Symboles(Base):
    def test_choix_parmi_des_pieges(self):
        self.poste(prix={'USTEC_H27': 25300.0, 'US100.cash': 25001.0, 'NAS100ft': 2500.0, 'US500.cash': 7000.5, 'US5000': 100.0})
        i = self.mt5.infos
        for n, k in (('USTEC_H27', {'expiration_time': 1800000000}), ('US100.cash', {}), ('NAS100ft', {}), ('US500.cash', {}), ('US5000', {})):
            i[n] = self.mt5.symbole(n, 2, **k)
        self.assertEqual(self.b.preparer() and self.b.sym, {'nas100': 'USTEC', 'spx': 'US500'})
        del i['USTEC'], i['US500']
        self.w.prix, garde = (lambda n: self.w.px[n]), self.w.prix
        self.programme().preparer()
        self.assertEqual(self.b.sym, {'nas100': 'US100.cash', 'spx': 'US500.cash'})

    def test_nom_impose(self):
        self.poste(reglages={'symboles': {'nas100': 'PasLa'}})
        with self.assertRaises(B.Refus):
            self.b.preparer()

    def test_pas_encore_de_prix(self):
        self.poste()
        vrai, self.mt5.symbol_info_tick = self.mt5.symbol_info_tick, lambda n: None
        with self.assertRaises(B.Attente):
            self.b.preparer()
        self.mt5.symbol_info_tick = vrai
        self.b.preparer()

    def test_introuvable(self):
        self.poste()
        del self.mt5.infos['US500']
        with self.assertRaises(B.Refus):
            self.b.preparer()

    def test_trading_coupe_chez_ce_courtier(self):
        """MetaQuotes-Demo : USTEC et US500 ont un prix, mais trade_mode = 0. Le dire, et ne rien enregistrer de ce compte."""
        self.poste(compte=None)
        for n in ('USTEC', 'US500'):
            self.mt5.infos[n].trade_mode = 0
        for commande in ('verifier', 'demarrer'):
            with self.assertRaisesRegex(B.Refus, 'donne le prix de USTEC mais n’y autorise pas'):
                getattr(self.programme(lambda q: '555001'), commande)()
            self.assertFalse(os.path.exists(os.path.join(self.dossier, 'reglages.json')))
        self.poste(reglages={'symboles': {'nas100': 'USTEC'}})
        self.mt5.infos['USTEC'].trade_mode = 3  # fermeture seulement
        with self.assertRaisesRegex(B.Refus, 'autorise pas'):
            self.b.preparer()

    def test_un_autre_nom_se_trade(self):
        self.poste(prix={'USTEC': 25000.0, 'US100.cash': 25001.0, 'US500': 7000.0})
        self.mt5.infos['USTEC'].trade_mode = 0
        self.mt5.infos['US100.cash'] = self.mt5.symbole('US100.cash', 2)
        self.b.preparer()
        self.assertEqual(self.b.sym, {'nas100': 'US100.cash', 'spx': 'US500'})


class Commandes(Base):
    def test_verifier(self):
        self.poste()
        self.assertTrue(self.b.verifier())
        self.assertEqual(self.mt5.envois, [])
        self.mt5.terminal.trade_allowed = False
        self.assertFalse(self.programme().verifier())
        self.assertTrue(self.dit('À RÉGLER'))
        self.assertTrue(self.dit('Premiers trades possibles : 05/01'))
        self.w.vrai = utc(2027, 1, 5, 19, 30)
        self.programme().verifier()
        self.assertTrue(self.dit('Premiers trades possibles : 06/01'))

    def test_petit_ordre(self):
        self.poste()
        self.assertTrue(self.b.test())
        self.assertEqual((self.mt5.pos, len(self.mt5.envois), self.mt5.envois[0]['volume']), ([], 2, 0.1))
        self.mt5.ouvert = False
        self.assertFalse(self.programme().test())
        self.assertTrue(self.dit('marché fermé'))

    def test_bilan(self):
        self.poste()
        self.tourner(3)
        p = self.w.ouvrir()
        self.tourner(25)
        self.w.px['USTEC'] = 25150.0
        self.w.fermer(p)
        self.tourner(90)
        self.w.ouvrir(sid='z_vb', retard=900)
        self.tourner(90)
        self.w.trades = [{**p, 'exit': 25150.0, 'pnl': 6000, 'exitT': int(self.w.vrai)}, {**p, 'sid': 'z_noise', 'entryT': int(self.w.vrai) - 5, 'pnl': 1}]
        self.b.etat['debut'] = int(self.w.vrai) - 3600
        self.b.sauver()
        l = self.programme().bilan()
        self.assertTrue([x for x in self.sorties if 'nas100:z_noise,' in x and 'le programme ne tournait pas' in x])
        self.assertEqual(len(l), 1)
        self.assertAlmostEqual(l[0][8], 1.48, delta=0.03)
        self.assertEqual(l[0][9], 1.5)
        self.assertTrue(self.dit('pas pris : nas100:z_vb'))
        self.assertTrue(os.path.exists(os.path.join(self.dossier, 'bilan.csv')))

    def test_tout_fermer(self):
        self.poste()
        self.tourner(3)
        self.w.ouvrir()
        self.w.ouvrir('spx', 'z_orb15')
        autre = self.mt5.ouvrir_position('USTEC', True, 1.0, 25000.0, 0.0, 0)
        self.tourner(25)
        self.assertEqual(len(self.mt5.pos), 3)
        self.assertTrue(self.programme().tout_fermer())
        self.assertEqual(self.mt5.pos, [autre])

    def test_nouvelle_demo(self):
        """Essai gratuit renouvelé : nouveau numéro, compteurs à zéro, chemin et symboles gardés, ancien historique mis de côté."""
        self.poste(reglages={'chemin_mt5': 'C:/FTMO/terminal64.exe'})
        self.tourner(3)
        p = self.w.ouvrir()
        self.tourner(25)
        self.w.fermer(p)
        self.tourner(90)
        fichier = lambda n: os.path.join(self.dossier, n)
        with self.assertRaisesRegex(B.Refus, 'encore sur la démo 555001'):
            self.programme(lambda q: '555001').nouvelle_demo()
        self.mt5.compte.login, self.mt5.compte.balance = 777002, 200000.0
        with self.assertRaisesRegex(B.Refus, 'nouvelle_demo.bat'):
            self.programme().verifier()
        with self.assertRaises(B.Refus):
            self.programme(lambda q: '555001').nouvelle_demo()  # mauvais numéro tapé : rien ne change
        self.assertEqual(B.lire_json(fichier('reglages.json'), {})['compte'], 555001)
        self.assertEqual(len(B.lire_json(fichier('etat.json'), {})['trades']), 1)
        self.assertTrue(self.programme(lambda q: '777002').nouvelle_demo())
        c = B.lire_json(fichier('reglages.json'), {})
        self.assertEqual((c['compte'], c['capital'], c['chemin_mt5']), (777002, 200000.0, 'C:/FTMO/terminal64.exe'))
        self.assertEqual(len(B.lire_json(fichier('etat-555001.json'), {})['trades']), 1)
        self.programme()
        self.tourner(3)
        self.assertEqual((self.b.etat['trades'], self.b.jour()['n']), ([], 0))
        self.w.ouvrir(sid='z_vb', d=0.004)
        self.tourner(70)  # hors de la fin d'une bougie, le bot n'est relu qu'une fois par minute
        self.assertAlmostEqual((self.mt5.pos[0].price_open - self.mt5.pos[0].sl) * self.mt5.pos[0].volume, 4000, delta=20)

    def test_chemin_faux(self):
        self.poste(reglages={'chemin_mt5': 'C:/PasLa/terminal64.exe'})
        self.mt5.initialize = lambda *a: False
        with self.assertRaisesRegex(B.Attente, 'corrige « chemin_mt5 »'):
            self.b.verifier()

    def test_une_seule_copie(self):
        import socket
        v = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        v.bind(('127.0.0.1', 0))
        port, B.PORT = B.PORT, v.getsockname()[1]
        try:
            self.poste()
            for commande in ('lancer', 'nouvelle_demo'):
                with self.assertRaisesRegex(B.Refus, 'tourne déjà'):
                    getattr(self.programme(), commande)()
        finally:
            B.PORT = port
            v.close()

    def test_codes_de_sortie(self):
        """lancer.bat relance le programme, sauf pour 0 et 3 : une question sans clavier ou un refus ne doit pas le faire tourner en boucle."""
        import contextlib
        import io
        import sys
        from unittest import mock

        def sans_clavier(q):
            raise EOFError

        def sortie(commande, demander, **k):
            self.poste(compte=None, **k)
            b, ecran = self.programme(demander), io.StringIO()
            with mock.patch.dict(sys.modules, MetaTrader5=self.mt5), mock.patch.object(B, 'Blitz', lambda mt5: b), contextlib.redirect_stdout(ecran):
                return B.main([commande]), ecran.getvalue()
        code, ecran = sortie('verifier', sans_clavier)
        self.assertEqual(code, 3)
        self.assertIn('Double-clique', ecran)
        self.assertFalse(os.path.exists(os.path.join(self.dossier, 'reglages.json')))
        self.assertEqual(sortie('verifier', lambda q: '123')[0], 3)
        self.assertEqual(sortie('verifier', lambda q: '555001')[0], 0)
        self.assertEqual(sortie('test', lambda q: '555001')[0], 0)
        self.assertEqual(sortie('n’importe quoi', lambda q: '')[0], 2)


if __name__ == '__main__':
    unittest.main()
