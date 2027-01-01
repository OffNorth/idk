# 🇺🇸 Nasdaq 100 + 🥇 Gold — Paper Bot

> **Nasdaq en premier** : marché par défaut du panneau (`/menu`, `/graphique`, `/historique`), du résumé du jour, des bilans et du jeu. L'or continue de trader ; `/menu or`, `/graphique or`, `/historique or` pour l'or.

Bot Telegram qui **trade l'or et le Nasdaq 100 en simulation** (paper trading) avec plusieurs stratégies en parallèle et publie chaque
entrée, chaque sortie et un bilan régulier sur un canal Telegram. Les stratégies actives par défaut ont été choisies
par un **banc d'essai sur 6 ans** de données (voir plus bas).

> ⚠️ **Simulation uniquement.** Aucun ordre réel n'est passé, aucun compte de trading n'est utilisé.
> Ce n'est pas un conseil financier.

## Fonctionnement

```
Toutes les 3 minutes
  │
  ├─ Prix de l'or : PAXG/USD (1 PAXG = 1 once d'or) — Coinbase, secours Kraken (gratuit, sans clé)
  ├─ Stops / objectifs : vérifiés sur les bougies 5 min
  ├─ Signaux : chaque stratégie est évaluée à la clôture de chaque bougie de SON unité de temps (1 h, 6 h ou 1 jour)
  │
  └─► Ouvertures / clôtures publiées sur le canal + bilan toutes les SUMMARY_HOURS
```

- Chaque stratégie a **son propre compte simulé** : `GOLD_SIZE_USD` (1 000 $ par défaut) par trade, long ou short.
- Frais / spread simulés : 0,05 % à l'entrée et à la sortie.
- Une **référence achat-conservation** (acheter et garder) sert de point de comparaison dans le bilan.
- Les positions sont gardées dans `data/gold.json` (elles survivent à un redémarrage).

## Stratégies actives par défaut (or)

Choisies par le banc d'essai sur **25 ans d'or** (future GC=F, 2000 → 2026 : choix sur 2000–2015, vérification sur
2016–2026, `npm run research -- goldlong`) et confirmées sur le PAXG 2020–2026.

| Stratégie | Idée | 2001 → 2026 (réinvesti) | Pire baisse |
|---|---|---|---|
| 🆕 **Saison OU tendance** (`seasonplus`) | saison d'août à février, et le reste de l'année si l'or est 2 % au-dessus de sa moyenne 200 j | **+10,5 %/an** | −30 % |
| **Saison de l'or** (`season`) | investi d'août à février (demande physique : Inde, Nouvel An chinois), dehors de mars à juillet | **+9,6 %/an** | **−22 %** |
| 🆕 Momentum 12 mois sauf le dernier (`mom12_1`) | hausse sur 12 mois en ignorant le dernier mois (Jegadeesh & Titman) | +8,4 %/an | −34 % |
| 🆕 Croix dorée (`golden`) | investi tant que la moyenne 50 j est au-dessus de la moyenne 200 j | +8,1 %/an | −35 % |
| 🆕 Tendance sur 4 horizons (`trendmix`) | investi si l'or a monté sur au moins 3 des horizons 1, 3, 6 et 12 mois | +8,0 %/an | −31 % |
| **Filtre moyenne 200 jours** (`sma200`) | investi au-dessus de la moyenne 200 j (marge 2 %) | +7,7 %/an | −39 % |
| **Momentum 12 mois** (`mom12`) | investi tant que l'or a monté sur 12 mois (Antonacci) | +7,3 %/an | −40 % |
| Momentum de tendance (`tsmom`) | prix > moyenne 200 j et hausse sur 3 mois | +5,9 %/an | −30 % |
| Nouveau plus haut annuel (`high52`) | achat au plus haut de 52 semaines, revente au plus bas de 50 jours | +5,1 %/an | −18 % |
| MACD + EMA 200 (`macd@1d`) | croisement MACD dans le sens de l'EMA 200 | +1,8 %/an | −38 % |
| *Référence : garder l'or* (`hold`) | achète une fois et garde | *+10,8 %/an* | *−44 %* |

![Évolution simulée des stratégies or depuis 2001](docs/historique-or-2001.png)

**À retenir** : sur 25 ans, la **saison de l'or** fait presque aussi bien que garder l'or avec **deux fois moins de baisse**,
et fait mieux sur 2021–2026 (+12,9 %/an contre +12,7 %). Les stratégies choisies au départ sur seulement 4 ans de PAXG
(Dollar + or, MM 10/60, Vote, EMA 20/50) **ne tiennent pas sur 25 ans** (entre −1 et +1 %/an) : elles restent
disponibles mais ne sont plus actives. Les filtres « taux US 10 ans », « indice du dollar » et « valeur refuge (VIX) »
ont été testés et sont perdants sur 2000–2015.

Nouvelles testées mais non activées : `season200` (saison ET tendance, +6,6 %/an), `dualmom` (double momentum or /
Nasdaq, +4,2 %/an mais −43 %), `silver` (argent en tête, +2,9 %/an), `riskoff` (refuge quand la Bourse baisse, perdante).

Toutes les autres restent disponibles (`GOLD_STRATEGIES`, voir Réglages) : `vote`, `dollar`, `sma1060@1d`, `ema@1d`,
`fibo@6h`, `vixcalm`, `yields`, `dxy`, `fear`, `breakout`, `meanrev`, `supertrend`, `pvt`, `turtle`, `ichimoku`…,
et n'importe laquelle sur une autre unité (`ema@6h`…).

### Nouvelles stratégies or (`npm run gold-new`, `src/gold2.js`)

| Stratégie | Idée | Résultat |
|---|---|---|
| **Rebond après une mauvaise semaine** (`g_weekrev`, journalier) | −3 % en 5 séances au-dessus de la moyenne 200 j → achat, revente au plus haut de 5 séances | ✅ +29 % cumulés 2000–2015, +63 % 2016–2026, 77 % gagnants |
| **Plus bas de 10 jours** (`g_low10`) | clôture au plus bas de 10 séances au-dessus de la moyenne 200 j → achat | ✅ +35 % puis +56 %, 67 % gagnants |
| **Chute rapide des taux** (`g_yieldfall`) | taux 10 ans −5 % en 5 séances et or > moyenne 50 j | ✅ +17 % puis +38 % |
| L'argent prend de l'avance (`g_silverlead`) | l'argent fait 5 points de mieux que l'or sur 10 séances | ✅ +17 % puis +10 % (plus faible) |
| **Séance asiatique** (`g_asia`, 5 min) | RSI 2 dans la tendance 1 h entre 0 h et 6 h UTC | ✅ +36 % 2020–2024 mais +2,7 % depuis ; pas ajoutée au compte FTMO (réussite récente 59 → 57 %) |
| Chute rapide du dollar (`g_dollarfall`) | | ❌ −10 % sur 2000–2015 |

Toutes actives sur le compte or (paper trading).

## 📈 Portefeuille (gains réinvestis)

Chaque stratégie a **son propre compte**, qui démarre avec `GOLD_START_CAPITAL` (1 000 $) et **mise tout son capital**
(`GOLD_POSITION_PCT` = 100 %) à chaque trade : les gains sont réinvestis, les pertes aussi.

- La valeur de chaque compte est enregistrée **toutes les heures** (`data/gold.json`).
- Un **graphique de l'évolution** est publié sur le canal chaque jour (`CHART_HOURS`), et à la demande avec `/portfolio`.
- `/simulation [or|nasdaq] [année]` rejoue les stratégies actives sur l'historique avec réinvestissement (or : depuis 2001 avec le future GC=F, depuis 2021 avec le PAXG).

### Historique simulé 2021 → oct. 2026 (1 000 $ au départ par stratégie, frais inclus)

![Évolution simulée des stratégies actives depuis 2021](docs/historique-2021.png)

| | Stratégie | Valeur finale | Pire baisse |
|---|---|---|---|
| 🟪 | Croisement MM 10/60 | 2 037 $ (+104 %) | −23 % |
| ⬛ | *Référence achat-conservation* | *2 019 $ (+102 %)* | *−30 %* |
| 🟦 | Vote de 5 signaux | 1 819 $ (+82 %) | −24 % |
| 🟧 | Momentum de tendance | 1 804 $ (+80 %) | −22 % |
| 🟥 | **MACD + EMA 200** | 1 682 $ (+68 %) | **−9 %** |
| 🟩 | Dollar + or | 1 623 $ (+62 %) | −16 % |
| 🟫 | Convergence Fibonacci | 1 388 $ (+39 %) | −16 % |
| 🟨 | EMA 20/50 | 1 196 $ (+20 %) | −10 % |

Toutes gagnent, **aucune ne bat nettement le simple achat-conservation** sur une période où l'or a doublé,
mais elles subissent des baisses bien plus faibles (MACD + EMA 200 : −9 % au pire, contre −30 %).

## Banc d'essai (`npm run research`)

**Données** : PAXG/USDT en 1 h depuis l'archive publique de Binance, **sept. 2020 → oct. 2026** (54 000 bougies),
agrégées en 6 h et en journalier, + EUR/USD (même archive) pour la stratégie dollar.
**23 stratégies × 3 unités de temps = 67 combinaisons** testées.

**Méthode** : les combinaisons sont **choisies** sur sept. 2020 → juin 2024 avec une règle fixée à l'avance
(gain > 0, profit factor ≥ 1,15, ≥ 20 trades, positive ≥ 60 % des années), puis **vérifiées** sur juil. 2024 → oct. 2026,
période qu'on ne regarde pas pour choisir. Test répété avec des frais doublés et d'autres dates de coupure.

### Ce qu'on a appris
1. **En bougies 1 h, tout perd** sur la période de choix — y compris les stratégies maison. Les frais et le bruit
   mangent tout. Les 5 stratégies d'origine tournaient en 1 h : c'est pour ça qu'elles perdaient.
2. **En journalier, plusieurs stratégies gagnent.** Une seule est retenue dans **toutes** les variantes du test
   (frais 0,05 % et 0,1 %, coupures 2023, 2024, 2025) et reste positive en vérification à chaque fois :
   **MACD + EMA 200 en journalier**. Elle gagne **chaque année de 2021 à 2026**, à l'achat (+435 $) comme à la vente
   (+78 $), avec une perte maximale de 68 $ sur 6 ans.
   Le **vote de 5 signaux** (journalier) est retenu dans 3 variantes sur 4 et toujours positif en vérification ;
   **dollar + or** est positif en vérification à chaque fois mais plus sensible aux frais.
   Ichimoku, ADX, Heikin-Ashi, compression de Bollinger, alignement de moyennes et inside bar ne sont pas retenus.
3. Elles font **moins que l'achat-conservation** en valeur absolue (l'or a doublé sur la période), mais avec beaucoup
   moins de temps en position et des pertes maximales bien plus faibles.

### Résultats des stratégies actives (1 000 $ par trade, frais 0,05 %)

| Combinaison | Choix 2020→mi-2024 | Vérif mi-2024→2026 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|---|---|---|---|
| **MACD + EMA 200 (1 j)** | **+243 $** | **+232 $** | +20 | +71 | +116 | +42 | +151 | +74 |
| **Vote de 5 signaux (1 j)** | +128 $ | +496 $ | −158 | +98 | +55 | +127 | +188 | +313 |
| Dollar + or (1 j) | +75 $ | +374 $ | −39 | +80 | +121 | +53 | +87 | +237 |
| Momentum de tendance (1 j) | +64 $ | +606 $ | −71 | −34 | +38 | +228 | +508 | +1 |
| MM 10/60 (1 j) | +73 $ | +665 $ | −92 | −4 | +3 | +193 | +146 | +482 |
| EMA 20/50 (1 j) | +221 $ | +65 $ | +97 | +18 | +63 | −58 | +41 | +95 |
| Convergence Fibonacci (6 h) | +109 $ | +246 $ | −88 | +117 | −21 | +108 | +31 | +207 |
| *Achat-conservation* | *+168 $* | *+688 $* | | | | | | |

Attention : la période de vérification est une forte hausse de l'or, qui avantage les stratégies acheteuses.
Avec 67 combinaisons testées, quelques-unes peuvent sembler bonnes par hasard : c'est pour ça que le paper trading
en direct continue de les départager. **Résultats passés ≠ résultats futurs.**

Pour relancer : `npm run research` (frais 0,05 %), `npm run research -- 0.1` (frais 0,1 %),
`npm run research -- 0.05 2023-07-01` (autre coupure). Les données sont mises en cache dans `data/research/`.

## 🇺🇸 Nasdaq 100 en paper trading

Le bot trade aussi le **Nasdaq 100** en simulation, comme un CFD NAS100 :
- Prix : **indice ^NDX** via Yahoo Finance (gratuit, sans clé, non officiel), bougies 5 min pour les stops.
- Stratégies (retenues par le banc d'essai : choix 1985–2009, vérification 2010–2026, **achat seul** car vendre le Nasdaq
  à découvert fait perdre sur le long terme) — résultats 2010–2026 avec gains réinvestis :

| Stratégie | Idée | CFD (financement 6 %/an) | Sans financement |
|---|---|---|---|
| 🆕 **Croix dorée** (`golden`) | moyenne 50 j au-dessus de la moyenne 200 j | **+10,1 %/an**, pire baisse −30 % | |
| 🆕 **Momentum 12 mois sauf le dernier** (`mom12_1`) | hausse sur 12 mois en ignorant le dernier mois | +9,6 %/an, −33 % | |
| 🆕 **Feu vert macro** (`macro`) | au moins 2 feux verts sur 3 : indice > moyenne 200 j, VIX bas, taux 10 ans en baisse | +8,8 %/an, **−21 %** | |
| 🆕 Tendance sur 4 horizons (`trendmix`) | hausse sur au moins 3 des horizons 1, 3, 6 et 12 mois | +8,6 %/an, −30 % | |
| **Momentum 12 mois** (`mom12`) | investi tant que l'indice a monté sur 12 mois | +8,0 %/an, −36 % | +12,3 %/an |
| **Filtre moyenne 200 jours** (`sma200`) | investi au-dessus de la moyenne 200 j (marge 2 %) | +7,0 %/an, −32 % | +11,3 %/an |
| **Volatilité basse** (`lowvol`) | volatilité 20 j sous sa moyenne d'un an + tendance haussière | +5,5 %/an, −31 % | +9,1 %/an |
| **Marché calme (VIX)** (`vixcalm`) | VIX sous sa moyenne 50 j + indice au-dessus de sa moyenne 50 | +5,4 %/an, −22 % | +9,0 %/an |
| **« Sell in May »** (`halloween`) | investi de novembre à avril (Bouman & Jacobsen 2002) | +5,1 %/an, −31 % | +8,0 %/an |
| **Taux US en baisse** (`rates`) | taux 10 ans sous sa moyenne 50 j + indice au-dessus de sa moyenne 50 | +4,4 %/an, **−20 %** | +6,4 %/an |
| Momentum de tendance (`tsmom`) | prix > moyenne 200 et hausse sur 3 mois | +3,9 %/an, −28 % | +8,2 %/an |
| MACD + EMA 200, achat seul (`macd_long`) | croisement MACD dans le sens de l'EMA 200 | +3,6 %/an, −18 % | +5,8 %/an |
| Chasse aux stops (`sweep`, intraday 5 min) | formation TradingView, stratégie C | à l'essai | |
| *Référence : garder l'indice* | | *+17,0 %/an, −36 %* | |

  Nouvelles testées mais non activées : `sox` (semi-conducteurs, +3,5 %/an), `dualmom` (+3,0 %/an), `dollarweak` (+1,2 %/an).
  Aussi disponibles (`NAS_STRATEGIES`) : `rsi2`, `cumrsi`, `double7`, `tom` (≈ +3 %/an), `high52`, `dip5`, `ibs`,
  `down3`, `vixspike`, `ema_long`, et `tuesday` / `pctb` (≈ 0 %/an, non retenues). Données VIX et taux 10 ans : Yahoo.
- Coûts : 0,01 % par côté **+ financement de nuit 6 %/an** (`NAS_FINANCING_PCT`) au prorata des jours en position.
- Messages marqués 🇺🇸 sur le canal, bilan et graphique séparés ; commande `/nasdaq`, `/historique nasdaq 2010`.

### Effets de calendrier (`npm run nas-new`, `src/nas2.js`)

| Stratégie | Idée | Résultat |
|---|---|---|
| **Effet de nuit** (`n_overnight`, 5 min) | achat à la clôture de 16 h New York, revente sur la 1re bougie après l'ouverture, toutes les nuits | ✅ QQQ 2024–2026 : +8,9 % puis +3,9 % après frais et financement CFD (+13,8 % / +8,5 % sans financement). Sur 25 ans de ^NDX, la nuit rapporte ≈ +9,6 %/an contre +4 à +8 % pour la journée. **Active** |
| **Veille de jour férié** (`n_preholiday`, journalier) | achat la veille de la veille d'un férié NYSE, revente la veille | ✅ +12,8 % cumulés 1985–2009, +16,3 % 2010–2026, 57 % gagnants. Retirée (−3 % en 2000–2009) |
| **Rebond après une mauvaise semaine** (`n_weekrev`, journalier) | −3 % sur 5 séances au-dessus de la moyenne 200 j → achat, revente au plus haut de 5 séances | ✅ +103 % cumulés 1985–2009, +58 % 2010–2026, 72 % gagnants. **Active** |
| **Plus bas de 10 jours dans la tendance** (`n_low10`, journalier) | clôture au plus bas de 10 séances au-dessus de la moyenne 200 j → achat, revente au plus haut de 5 séances | ✅ +128 % cumulés 1985–2009, +62 % 2010–2026, 73 % gagnants. **Active** |
| **Rebond après une forte baisse d'un jour** (`n_drop`) | −2,5 % en une séance au-dessus de la moyenne 200 j → achat, revente au-dessus du plus haut de la veille | ✅ +69 % puis +48 %, 73 % gagnants. **Active** |
| **Chute rapide des taux** (`n_yieldfall`) | taux 10 ans −5 % en 5 séances et Nasdaq > moyenne 50 j → achat, revente quand les taux remontent au-dessus de leur moyenne 10 j | ✅ +52 % puis +74 %, 70 % gagnants. Retirée (−4 % en 1985–1999) |
| **Chute rapide du dollar** (`n_dollarfall`) | DXY −2 % en 10 séances et Nasdaq > moyenne 50 j → achat, revente quand le dollar repasse au-dessus de sa moyenne 10 j | ✅ +68 % puis +15 %, 55 % gagnants. **Active** |
| **Nasdaq plus fort que le S&P 500** (`n_rsspx`) | investi quand le Nasdaq 100 bat le S&P 500 sur 3 mois et est au-dessus de sa moyenne 50 j | ✅ +213 % 1985–1999, +12 % 2000–2009, +63 % 2010–2026. **Active** |
| **Deux fortes baisses de suite** (`n_2down`) | 2 séances à −1 % au-dessus de la moyenne 200 j → achat | ✅ +11 %, +12 %, +27 % sur les 3 périodes. **Active** |
| Chute rapide de l'or (`n_goldfall`) | or −4 % en 10 séances → afflux vers le risque | ✅ faible : +5 % puis +17 %. **Active** |
| RSI 14 sous 30 (`n_rsi30`), chute du pétrole (`n_oilfall`) | | ❌ perdante sur une période |
| Journée de retournement (`n_reversal`), vendre la panique du VIX (`n_vixfade`) | | ❌ perdante / trop faible sur 1985–2009 |

**Règle stricte des 3 périodes** (1985–1999, 2000–2009, 2010–2026 : positive sur chacune) : `n_rsspx`, `n_low10`, `n_weekrev`,
`n_drop`, `n_2down`, `n_dollarfall` la passent ; `n_opex` (−22 % en 2000–2009), `n_preholiday` (−3 %) et `n_yieldfall`
(−4 % en 1985–1999, 7 trades) échouent : **retirées** (toujours disponibles dans `NAS_STRATEGIES`).
| Nouveau plus haut d'un an (`n_ath`), semi-conducteurs en tête (`n_soxlead`) | suivi de tendance | ❌ ≈ 0 sur 1985–2009 (bonnes seulement depuis 2010) |
| Très forte journée de hausse (`n_bigup`), repli d'un mois dans une forte tendance (`n_mompb`) | | ❌ perdantes sur 2010–2026 |
| **Semaine d'expiration des options** (`n_opex`, journalier) | achat le vendredi d'avant, revente le 3e vendredi du mois | ✅ +34 % puis +25 %, 55 % gagnants. Retirée (−22 % en 2000–2009) |
| Rallye de Noël (`n_santa`) | 5 derniers jours de décembre + 2 premiers de janvier | ❌ +58 % 1985–2009 mais −2,6 % 2010–2026 |
| 1re demi-heure → dernière (`n_halfhalf`), journée de tendance VWAP (`n_trendday`) | intraday QQQ | ❌ perdantes la 2e année |
| Comblement de l'écart d'ouverture (`n_gapfill`) | gap de 0,4 à 1,5 % → retour vers la clôture de la veille | ❌ perdante la 2e année |
| Première heure forte (`n_firsthour`) | suivre une première heure à ±0,5 % jusqu'à la clôture | ❌ perdante |

Jours fériés NYSE calculés par les règles officielles (Pâques, 3e lundi…, report du samedi / dimanche).

### Historique simulé 2010 → 2026 (1 000 $ au départ, gains réinvestis, frais + financement)

![Évolution simulée des stratégies Nasdaq 100 depuis 2010](docs/historique-nasdaq-2010.png)


⚠️ **Sur le Nasdaq, garder l'indice reste devant toutes les stratégies** depuis 2010 (+17 %/an) : l'indice a été multiplié
par 14, les stratégies ne sont en position qu'une partie du temps et paient le financement du CFD. La meilleure
(momentum 12 mois) fait +8 %/an en CFD, +12 %/an sans financement, en évitant une partie des krachs.
Le paper trading les compare en direct à la référence.

### Intraday NAS100 (formation TradingView, module 5) — `npm run nas-intraday`

Les 3 stratégies de la formation ont été codées sur bougies 5 min de l'indice (heures de New York, changement d'heure géré),
fenêtre 9:30–11:30 New York (15:30–17:30 Paris), tout fermé avant la clôture, 2 trades par jour au plus.
Test sur les **60 dernières séances** (limite gratuite de Yahoo pour le 5 min), choix sur la 1re moitié, vérification sur la 2e :

| Stratégie | Trades | Gagnants | Avant frais | Verdict |
|---|---|---|---|---|
| A. Cassure du range d'ouverture 15 min (`orb15`) | 26 | 19 % | ≈ 0 par trade | pas d'avantage, non activée |
| B. Repli VWAP / EMA 20 (`vwappb`) | 32 | 16 % | −0,22 R par trade | perdante, non activée |
| C. Chasse aux stops puis retournement (`sweep`) | 4 | 50 % | +2,25 R par trade | positive mais **4 trades seulement** : activée **à l'essai** en paper trading |

60 séances, c'est trop court pour conclure : le paper trading en direct (évalué toutes les 3 min sur les bougies 5 min)
sert à accumuler des trades. Pas de financement de nuit puisque tout est fermé le jour même.

## Banc d'essai Nasdaq 100 (`npm run research -- nas100`)

Données Yahoo Finance (gratuites) : **indice ^NDX en journalier depuis 1985** (41 ans : bulle internet, 2008, Covid, 2022)
et **future NQ en 1 h** sur ~2,4 ans. Choix sur 1985 → 2009, vérification sur 2010 → 2026 (1 h / 6 h : choix avant
août 2025). Frais 0,01 % par côté (CFD NAS100).

| Stratégie (journalier) | Vérif 2010–2026 | Après financement CFD (~6 %/an) | Remarque |
|---|---|---|---|
| **RSI 2 (achat seul)** | +728 $ | **+600 $** | en position 13 % du temps, trades de ~5 jours : le classique de Connors fonctionne sur les indices actions |
| **Momentum de tendance (achat seul)** | +1 513 $ | **+772 $** | positions longues (~51 jours) : le financement coûte cher |
| **MACD + EMA 200** | +820 $ | +433 $ | ventes à découvert perdantes (−207 $) : en version achat seul ce serait mieux |
| PVT + EMA 50 | +739 $ | +350 $ | |
| Momentum achat + vente, Turtle | +643 $ / +275 $ | **négatif** | vendre le Nasdaq à découvert coûte plus que ça ne rapporte |

**À retenir**
- Comme pour l'or, **le journalier marche, l'intraday beaucoup moins** (1 h / 6 h : historique court, résultats faibles).
- **MACD + EMA 200 en journalier est retenue sur les deux marchés**, ce qui renforce la confiance en elle.
- Le Nasdaq monte sur le long terme : **les ventes à découvert font perdre**, les versions « achat seul » sont meilleures.
- Avec un CFD, **le financement de nuit** réduit fortement les gains des stratégies qui gardent longtemps
  (un future NQ ou un ETF comme QQQ n'a pas ce coût).
- Les montants sont en « 1 000 $ par trade » (sans réinvestissement), donc non comparables directement à
  l'achat-conservation de l'indice, qui a été multiplié par ~100 depuis 1985.

## Scalp, 2e série (bougies 1 et 5 min, or + Nasdaq) — `npm run scalp2`

9 nouvelles idées, pensées pour viser des mouvements plus amples que la 1re série (objectif ≥ 1,5–2 fois le risque),
aux heures où le marché bouge (or : Londres + New York ; Nasdaq : séance de New York, heure d'été gérée), dans le sens
de la tendance 1 h quand c'est pertinent. Code : `src/scalp2.js`. Frais par côté réalistes : or 0,004 %, Nasdaq 0,003 %.

| Stratégie | Idée | Résultat |
|---|---|---|
| **RSI 2 dans la tendance 1 h** (`x_rsi2`) | tendance 1 h haussière + RSI 2 < 5 sur 5 min → achat, sortie RSI 2 > 60, stop 1,5 ATR (et l'inverse) | ✅ **Or 5 min, 6 ans** : 2,7 trades/jour, 64 % gagnants, PF 1,70 (choix) / 1,27 (vérification), positive chaque année 2020–2026 (2025 ≈ 0), robuste aux réglages, supporte jusqu'à 0,01 % de frais. **Active sur l'or.** Nulle en 1 min (trop de trades → frais) et non validée sur le Nasdaq |
| Repli sur EMA 20 dans la tendance (`x_trendpb`) | contact de l'EMA 20 puis reprise, stop sous les 5 dernières bougies, objectif 2R | ❌ perdante en 5 min, ≈ 0 en 1 min |
| Rebond sur le VWAP (`x_vwapbounce`) | tendance au-dessus du VWAP, retour au VWAP | ❌ trop rare |
| Chasse aux stops du range de nuit (`x_rangesweep`) | range asiatique (or) / pré-ouverture (Nasdaq) dépassé puis réintégré | ❌ perdante |
| Faux départ sur la veille (`x_pdsweep`) | dépassement du plus haut / bas de la veille puis retour, objectif VWAP | ❌ ≈ 0 après frais |
| Cassure des 5 premières minutes (`x_orb5`) | 1re bougie de la séance, cassure avec volume dans la tendance | ❌ perdante sur l'or, trop peu de trades Nasdaq |
| Momentum de la dernière demi-heure (`x_lasthalf`) | effet Gao et al. (2018) : le sens de la journée continue de 15 h 30 à 16 h | ❌ perdante (6 ans d'or, 60 jours de Nasdaq) |
| Compression puis cassure (`x_squeeze`) | bandes de Bollinger au plus serré sur 100 bougies, cassure | ❌ perdante |
| Cassure du plus haut des 20 bougies (`x_break20`) | cassure avec volume dans la tendance | ❌ perdante sur l'or ; Nasdaq 1 min retenue au choix puis perdante en vérification |

**Nasdaq** : Yahoo ne donne gratuitement que 60 jours en 5 min et ~30 jours en 1 min (future NQ=F) : trop court pour valider
un scalp. Aucune stratégie n'y passe le test choix → vérification ; aucune n'est activée sur le Nasdaq.

En direct, `x_rsi2` trade le PAXG sur des bougies 5 min Coinbase (historique glissant de 5 jours) ; quand une stratégie
1 / 5 min est active, le bot vérifie chaque minute pour entrer juste après la clôture de la bougie.

## Scalp (bougies 1 et 5 min) — 1re série, testée, non retenue (`npm run scalp`)

6 stratégies de scalp testées, uniquement pendant les séances de Londres et New York (7 h–20 h UTC), tout fermé le soir :
EMA 9/21 + VWAP, retour au VWAP (±2 écarts-types + RSI 7), Bollinger + RSI 7, cassure du range d'ouverture
(Londres 07:00 / New York 13:30 UTC), stochastique dans la tendance, accélération sur 3 bougies.

Données : PAXG 5 min sur 6 ans (648 000 bougies) et 1 min sur 12 mois (525 000 bougies), avec choix / vérification.
Frais testés par côté : 0,005 % (compte ECN XAU/USD), 0,01 % (broker CFD classique), 0,05 % (PAXG crypto).

| Constat | Détail |
|---|---|
| Une bougie 5 min bouge en moyenne de 0,056 %, une bougie 1 min de 0,014 % | avec 0,05 % de frais par côté, il faudrait gagner ~2 bougies 5 min entières par trade juste pour payer les frais |
| 5 des 6 stratégies perdent **avant même les frais** en 5 min | gain moyen par trade négatif |
| Seule **Bollinger + RSI 7 (5 min)** a un petit avantage brut : +0,0245 % par trade | supporte au maximum ~0,012 % de frais par côté ; en vérification : +94 $ avec un compte ECN, −313 $ avec un broker classique |
| En 1 min, rien ne fonctionne | gains bruts quasi nuls (≤ 0,007 % par trade) |

**Conclusion : pas de stratégie de scalp viable sur l'or avec ces règles**, et aucune n'est activée dans le bot.
Le scalp ne peut se jouer qu'avec des frais quasi nuls et une exécution très rapide, ce que le paper trading
toutes les 3 minutes ne reproduit pas. À noter : le PAXG sur Binance est moins liquide que l'or « réel »
(XAU/USD), donc ses bougies 1 min ne reflètent qu'imparfaitement le scalp sur l'or.

Avec des frais de broker (0,01 %), les stratégies en 1 h restent elles aussi presque toutes perdantes ;
les stratégies journalières restent les meilleures (`npm run research -- 0.01`).

## 🧪 Test en masse Nasdaq (`npm run nas-grid`)

346 variantes de 11 familles, ^NDX 1985–2026, achat seul. Mesure : **alpha** = gain au-delà de ce qu'aurait rapporté le Nasdaq
pendant les mêmes jours en position (donc ce que la stratégie apporte vraiment, pas juste « être investi dans un marché qui
monte »). Choix sur 1985–1999 ET 2000–2009, vérification sur 2010–2026.

| Famille | Testées | Choisies | Confirmées 2010–2026 |
|---|---|---|---|
| RSI (survente dans la tendance) | 72 | 18 | **15** |
| Chutes (−x % en n jours) | 25 | 13 | **11** |
| Replis (plus bas de n jours) | 54 | 9 | 5 |
| Calendrier (tournant du mois) | 21 | 11 | 5 |
| Moyennes, croisements, momentum, cassures, volatilité | 61 | 3 | **0** |
| Autres marchés (taux, dollar, pétrole, or, VIX, S&P) | 108 | 8 | 2 |

**À retenir** : acheter un excès de baisse court dans la tendance haussière apporte un vrai avantage sur les 3 périodes
(62 % des choisies confirmées, concentrées dans cette famille). Le suivi de tendance ne choisit pas de meilleurs jours que le
hasard : il sert à éviter les krachs, pas à battre l'indice. Ajoutées : **`n_rsi4`** (RSI 4 < 20 au-dessus de la moyenne
200 j, sortie RSI 4 > 50) et **`tom`** (tournant du mois), toutes deux validées par l'audit des 3 périodes.

## 🧪 Test en masse or (`npm run gold-grid` et `npm run gold-scalp-grid`)

**Journalier** : les mêmes 346 variantes que pour le Nasdaq, sur l'or (GC=F 2000–2026, frais 0,05 %). Choix sur 2000–2008 ET
2009–2016, vérification sur 2017–2026 : **29 choisies, 15 confirmées (52 %)**, contre 62 % sur le Nasdaq. Les confirmées
viennent surtout des replis (5) et des RSI bas (6) ; moyennes, cassures, calendrier et jours de la semaine : 0. Comme sur le
Nasdaq, suivre la tendance n'apporte presque rien de plus que d'être simplement investi.

**Scalps 5 / 15 min** : 112 variantes de retour à la moyenne dans la tendance 1 h (RSI, IBS, Bollinger, Williams %R,
Keltner ; achat et vente) sur PAXG sept. 2020 → 2026, frais CFD 0,005 %, 3 tranches de 2 ans. **77 choisies, 77
confirmées** sur la tranche la plus récente : la famille est solide. Les gains par trade sont en revanche faibles et baissent
depuis 2024 (environ 3 à 5 fois moins que sur 2020–2022).

Ajoutées (validées par l'audit des 3 périodes) :

| Stratégie | Règle | 3 périodes |
|---|---|---|
| **`g_oilfall`** | pétrole −4 % en 20 j et or > SMA 50 → achat, 20 j | +53 % · +12 % · +82 % |
| **`g_ibsh@5m`** | bougie fermée en bas (IBS < 0,2) sous l'EMA 20, sortie au-dessus du plus haut précédent | +157 % · +85 % · +18 % |

Les scalps du compte or sont maintenant simulés avec les frais d'un CFD (`GOLD_SCALP_FEE_PCT`, 0,005 % par défaut) au lieu
des 0,05 % de l'or au comptant, qui rendaient perdante toute stratégie à plusieurs trades par jour.

## ⚡ Intraday Nasdaq : test en masse (`npm run nas-scalp-grid`, `npm run nas-intraday-grid`)

QQQ 1 min (Polygon, nov. 2024 → nov. 2026) regroupé en 5 et 15 min, frais 0,003 % + financement, 3 tranches de 8 mois
(choix sur les 2 premières, vérification sur la dernière).

- **Retour à la moyenne** (les 112 variantes qui marchent si bien sur l'or) : **1 seule** choisie et confirmée.
- **Momentum** (131 variantes : cassure du range d'ouverture, sens de la matinée, VWAP, cassures, gaps) : 32 choisies,
  **7 confirmées**. Gains faibles ; avec seulement 2 ans de données, une partie peut être due au hasard.

Ajoutées **à l'essai** (≈ 1,6 trade de plus par jour, validées par l'audit des 3 tranches) :

| Stratégie | Règle | 3 tranches | Trades / jour |
|---|---|---|---|
| **`n_mom10`** | à 10 h, +/− 0,5 % depuis la veille → même sens de 15 h à 15 h 55 | +0,3 % · +0,9 % · +2,9 % | ≈ 0,5 |
| **`n_orb15`** | ouverture au-dessus de la veille, cassure du plus haut des 15 premières minutes → achat jusqu'à la clôture | +3,5 % · +0,6 % · +2,0 % | ≈ 0,4 |
| **`n_orb5s`** | cassure du plus bas des 5 premières minutes → vente jusqu'à la clôture | +0,6 % · +8,5 % · +1,3 % | ≈ 0,7 |

## 🔎 Audit des 3 périodes (`npm run audit`)

Toutes les stratégies actives doivent être **positives sur chacune de 3 périodes** (frais inclus) : Nasdaq journalier
1985–1999 / 2000–2009 / 2010–2026 ; or journalier 2000–2008 / 2009–2016 / 2017–2026 ; scalp or (PAXG 2020–2026) et intraday
Nasdaq (QQQ 2024–2026) en 3 tranches égales. Audit du 18/11/2026 — **12 stratégies retirées** (toujours disponibles) :

| Marché | Retirées (période perdante) |
|---|---|
| Nasdaq journalier | `macro` (−76 % en 2000–2009), `vixcalm` (−24 %), `halloween` (−30 %), `tsmom` (−31 %), `macd_long` (−8 %) |
| Nasdaq intraday (2 ans seulement, jugement plus fragile) | `sweep`, `m_down3`, `x_lasthalf`, `x_orb5`, `n_overnight` |
| Or | `seasonplus` (−1 % en 2009–2016), `g_silverlead` (−8 % en 2000–2008) |

Restent actives : Nasdaq `golden`, `mom12_1`, `trendmix`, `mom12`, `sma200`, `lowvol`, `rates`, `n_weekrev`, `n_low10`, `n_drop`,
`n_dollarfall`, `n_rsspx`, `n_2down`, `n_goldfall` ; or `season`, `golden`, `trendmix`, `sma200`, `mom12_1`, `mom12`, `tsmom`,
`high52`, `macd@1d`, les 6 scalps (`x_rsi2`, `m_bb@5m`, `m_ibs`, `m_rsi2x`, `m_wr@5m`, `m_keltner@5m`), `g_asia`, `g_weekrev`,
`g_low10`, `g_yieldfall`. Le compte FTMO Nasdaq ne garde que les stratégies journalières retenues.

## 🏦 Compte FTMO simulé (`/ftmo`) — banc d'essai `npm run ftmo`

> ⚠️ **Découverte importante (`npm run ftmo-long`, or au comptant HistData 2009–2026)** : les scalps or ont été choisis
> sur **PAXG** (jeton or de Binance), pas sur l'or au comptant que trade un compte FTMO (XAU/USD). Les deux ne se
> comportent pas pareil en 5 min : PAXG a 19 % de bougies sans mouvement et une forte autocorrélation négative
> (−0,19 en 2023 : chaque mouvement est en partie annulé au suivant, effet d'un marché peu liquide), l'or au comptant
> presque aucune (+0,02) ; leurs rendements 5 min ne sont corrélés qu'à 0,11 (0,38 en 1 h).
> Résultat sur l'or au comptant : les 7 scalps du compte FTMO **perdent** sur presque toutes les périodes (ex. `x_rsi2`
> +10 % · −2 % · −8 % · −25 % sur 2009–2012 · 2013–2016 · 2017–2019 · 2020–2026), seules 2 variantes sur 112 tiennent
> sur 2009–2019, et la partie or du challenge 1 étape ne réussit que 4 à 33 % selon la période (13 % sur 2020–2026).
> **Le « retour à la moyenne » des scalps or venait surtout de la microstructure de PAXG** : les taux de réussite FTMO
> calculés plus bas (≈ 45 %) sont donc trop optimistes pour un vrai compte FTMO.
>
> **Compte refait sur l'or réel (`npm run ftmo-real`)** : candidates = stratégies positives sur chacune des périodes
> 2009–2012, 2013–2016, 2017–2019 (or au comptant HistData en 5 / 15 min, GC=F, ^NDX et EUR/USD en journalier) ;
> 23 passent (2 scalps or seulement). Toutes ensemble, risque choisi sur 2009–2019 (× 3 → 1,5 % par trade), puis retrait
> de celles qui gênent ; vérification sur 2020–2026 (challenge 1 étape) :
>
> | | 2009–2019 (choix) | 2020–2026 (vérification) |
> |---|---|---|
> | Réussite en moins de 6 mois | 44 % | **32 %** |
> | Réussite en moins d'un an | 64 % | **49 %** (139 j en médiane) |
>
> Stratégies suivies (toutes journalières, risque 1,5 %) : or `down3`, `pctb`, `ema_long`, `g_yieldfall` ; EUR/USD `ibs` ;
> Nasdaq `rsi2`, `ibs`, `down3`, `dip5`, `n_low10`, `n_drop`, `n_2down`, `n_dollarfall`, `rates`, `g_yieldfall`. Le scalp
> or retenu (RSI 4 < 15 en 15 min, quasi nul sur 2020–2026) n'est pas repris. Le cours de l'or du bot vient maintenant
> du future GC=F (`GOLD_FEED=future`) et non plus de PAXG.
>
> **Le groupe ne voit que le compte FTMO (`PUBLISH_FTMO_ONLY=1`, par défaut)** : seuls les trades du compte FTMO
> (ouverture, clôture), sa réussite / son échec et son image du jour sont publiés. Les trades paper de chaque stratégie
> et de chaque marché sont toujours calculés et gardés (le compte FTMO les suit) et restent visibles à la demande dans
> le panneau (`/menu`, qui s'ouvre sur le compte FTMO), `/historique`, `/nasdaq`, `/gold`… mais ne sont plus publiés
> (ni messages par trade, ni résumé du jour, ni bilans, ni graphiques paper). `PUBLISH_FTMO_ONLY=0` pour tout publier.

> **Garde-fous et `/verif`** : à chaque passage, le compte FTMO clôture toute position dont le cours a franchi le stop
> (au cours actuel) et toute position dont la stratégie n'est plus en position en paper trading (au prix de sortie du
> trade paper : « réconciliation ») ; en paper, le stop est vérifié avec le cours actuel quand les bougies 5 min manquent.
> `/verif` (admins) liste les incohérences : position au-delà de son stop, stop du mauvais côté, gain enregistré différent
> du calcul, sortie « stop loss » loin du stop, position FTMO sans position paper.

> **Pas de positions opposées (`FTMO_NO_HEDGE=1`, par défaut)** : le compte FTMO n'est jamais acheteur et vendeur du même
> marché en même temps ; un signal de sens opposé à une position FTMO déjà ouverte sur ce marché est ignoré (le paper
> trading de la stratégie continue). L'image `/ftmo` détaille la valeur du compte : gains **latents** des positions ouvertes
> (et le gain latent de chacune) et gains **réalisés** des trades clôturés.

> **Annonce des trades FTMO (`FTMO_TRADE_MESSAGES=1`, par défaut)** : chaque ouverture du compte FTMO simulé est
> publiée dans le groupe (sens, marché, stratégie, entrée, stop, montant engagé, levier, risque en $ et en %), puis chaque
> clôture (gain ou perte en $, solde du compte, progression vers l'objectif), avec le bouton « 🏦 Voir le compte ».

> **Stratégies intraday sur le compte FTMO (≈ 5 trades par jour demandés, `npm run ftmo-intraday`)** : or `g_orb30`,
> `g_orb60`, `g_mom8`, `g_gap` (momentum sur l'or réel) et Nasdaq `n_noise`, `n_orb5s`, `n_mom10`, `n_orb15`, à 0,5 % par
> trade (`FTMO_INTRADAY_RISK_PCT`), les journalières restant à 1,5 %. Ajoutées à la demande, **même si la réussite baisse** :
>
> | Période | Journalières seules | + intraday |
> |---|---|---|
> | nov. 2024 → nov. 2026 (tout) | 0,5 trade/j · < 6 mois 22 % · < 1 an 70 % (216 j) | **6,7 trades/j** · 40 % · 40 % (34 j) |
> | 2009 → 2019 (sans Nasdaq intraday) | 0,5 trade/j · 41 % · 58 % (136 j) | 3,6 trades/j · 25 % · 26 % (53 j) |
> | 2020 → 2026 (sans Nasdaq intraday) | 0,5 trade/j · 33 % · 67 % (176 j) | 3,7 trades/j · 30 % · 30 % (48 j) |
>
> Avec l'intraday, un challenge se joue en 1 à 2 mois (réussite ou échec rapides) au lieu de 4 à 7 : la réussite en
> moins de 6 mois tient ou monte sur 2024–2026, mais la réussite finale (< 1 an) baisse nettement.

> **S&P 500 (`npm run ftmo-spx`, 4e marché du bot : 🗽, `/sp500`, Yahoo ^GSPC)** : ajouter d'un coup S&P 500, Dow, DAX et
> argent fait BAISSER la réussite (vérification 32 % / 49 % → 16 % / 26 %) : les indices actions perdent les mêmes jours.
> Testées une par une sur le compte actuel (0,25 à 1,5 %), deux stratégies S&P 500 l'améliorent un peu et sont ajoutées
> au compte FTMO à 1,5 % : **`spx:down3`** (3 baisses de suite) et **`spx:n_goldfall`** (chute de l'or) — choix
> 41 % / 58 % → 40 % / 60 %, vérification 31 % / 66 % → **34 % / 67 %** (« < 6 mois / < 1 an », même calcul que ce script).
>
> **Momentum intraday sur l'or réel (`npm run gold-intraday-grid`, `src/goldmom.js`)** : à l'inverse de PAXG, l'or au
> comptant prolonge ses mouvements dans la journée — 40 variantes de momentum sur 46 choisies sont confirmées en
> 3 tranches égales (2009–2015 · 2015–2020 · 2020–2026). Trois en ont été tirées : `g_orb30` (cassure des 30 premières
> minutes de Londres, +24 % · +22 % · +24 %), `g_mom8` (sens de la matinée à 8 h UTC), `g_gap` (écart d'ouverture qui se
> prolonge). Mais sur les 4 périodes de la règle stricte du compte FTMO, **toutes perdent sur 2009–2012** (−13 %, −13 %,
> −9 %), et `g_mom8` / `g_gap` aussi sur 2017–2019 : elles ne sont donc **pas** ajoutées au compte FTMO (disponibles,
> non actives) ; **`g_orb30` est à l'essai** en paper trading (`TRIAL_STRATEGIES`), hors compte FTMO.


> **Objectif : réussir une évaluation FTMO.** Par défaut (`FTMO_COMBINED=1`), le bot tient **un seul compte FTMO qui trade
> l'or ET le Nasdaq** (FTMO l'autorise) : scalps or à **0,5 %** de risque par trade, stratégies Nasdaq journalières à **1 %**
> (`FTMO_COMBO_NAS_RISK_PCT`). `npm run ftmo-combo`, challenges lancés chaque semaine de sept. 2020 à aujourd'hui :
>
> | Réglage | < 6 mois | < 1 an | Récent (2 ans) < 6 mois / < 1 an |
> |---|---|---|---|
> | **Or 0,5 % + Nasdaq 1 % (compte unique)** | **74 %** (49 j) | **80 %** | **45 % / 54 %** |
> | Or 0,5 % seul | 74 % (39 j) | 77 % | 39 % / 48 % |
> | Or 0,35 % seul | 79 % (56 j) | 89 % | 44 % / 46 % |
> | Nasdaq 3 % seul | 29 % | 39 % | 14 % / — |
> | Or 0,75 % ou 1 %, ou Nasdaq à 2–3 % en plus | moins bien (plus d'échecs sur la perte du jour) | | |
>
> **Ajout (`npm run ftmo-more`)** : `g_asia` (séance asiatique) et `m_down3` (3 baisses de suite, 15 min) sur l'or. Choisies
> parmi 38 candidates sur sept. 2020 → oct. 2024 : réussite < 6 mois **86 → 97 %** ; sur les 2 dernières années (vérification)
> la réussite reste à **46 %**, mais en **34 jours** au lieu de 55. Aucune autre candidate, ni règle de risque (risque réduit à
> l'étape 2, stop du jour à −1 ou −3 %), ne fait vraiment mieux sur la vérification.
>
> Le Nasdaq journalier, peu corrélé aux scalps or, lisse la courbe ; à 3 % il la rend trop risquée. Sur les 2 dernières
> années, les scalps or rapportent moins : environ une évaluation sur deux réussit. `FTMO_COMBINED=0` pour revenir aux
> deux comptes séparés.

> **Autres marchés (`npm run ftmo-markets`)** : 19 stratégies journalières sur S&P 500, Dow, DAX, argent, pétrole et
> EUR/USD (depuis 1990 ou le début des données, règle des 3 périodes). Les retours à la moyenne tiennent sur le S&P 500
> (17 sur 19) et le Dow ; peu sur le DAX, l'argent et le pétrole ; sur l'EUR/USD, seule `ibs` (+68 % · +85 % · +84 %,
> 2003–2026). Ajoutées au compte FTMO, **aucune n'améliore la période de choix** (déjà à 100 %, et rien de mieux à 30,
> 60 ou 90 jours) : rien n'est activé. La meilleure sur la vérification est `ibs` sur l'EUR/USD (45 → 53–55 %), mais la
> choisir pour ce chiffre serait se servir des données de vérification pour choisir.
>
> **EUR/USD à l'essai** : 3e marché du bot (💶, `/eurusd`, journalier via Yahoo `EURUSD=X`, frais 0,002 % + financement
> 3 %/an), stratégie `ibs` (+ la référence `hold`), en paper trading seulement — **pas sur le compte FTMO**
> (`TRIAL_STRATEGIES=nas100:n_noise,eurusd:ibs`). `EURUSD_TRADING=0` pour le couper.

> **Momentum intraday sur l'or (`npm run gold-intraday-grid`)** : les 131 variantes de momentum du Nasdaq (cassure du
> range d'ouverture, sens de la matinée, VWAP, cassures, gaps), transposées à la séance de l'or (7 h–20 h UTC, PAXG
> 2020–2026) : **aucune** n'est positive sur les 2 tranches de choix. L'or intraday revient à sa moyenne (77 variantes sur
> 77 confirmées) au lieu de prolonger ses mouvements : le momentum n'y a pas sa place.

> **Formule du challenge (`npm run ftmo-formulas`, `FTMO_PROGRAM`)** : le même compte rejoué sous chaque formule FTMO
> (règles 2026 d'après des sources secondaires — propfirm-escape-pod, tradetanto, thetrustedprop, proptradingvibes —
> à vérifier sur le site de FTMO) :
>
> | Formule | Règles | Meilleur réglage | Vérification (2 ans) < 6 mois |
> |---|---|---|---|
> | 2 étapes Standard | +10 % puis +5 %, perte du jour 5 %, perte max 10 % fixe | or 0,5 % · Nasdaq 1 % · stop du jour 2 % | 45 % en 46 j |
> | 2 étapes Swing | idem, levier 1:10 sur or et indices | idem | 48 % en 46 j |
> | **1 étape (retenue)** | +10 %, perte du jour **3 %**, perte max 10 % **suiveuse**, meilleur jour ≤ 50 % du gain | **or 0,35 % · Nasdaq 0,5 % · stop du jour 1 %** | **46 % en 35 j** |
>
> Sur la période de choix (2020–2024), toutes les formules réussissent 100 % des challenges : la réussite ne les
> départage pas. Le 1 étape va au compte financé **plus vite** (une seule phase : 43 j en médiane contre 50 sur la
> période de choix, 35 contre 46 sur la vérification), à réussite égale. Avec sa perte du jour de 3 %, il faut moins de
> risque : 0,5 % sur l'or donne 13 échecs sur la perte du jour en vérification, 0,35 % aucun. Le compte en direct
> applique la formule de `FTMO_PROGRAM` (`1step` par défaut, `2step`, `swing`) ; changer de formule relance un
> challenge.

> **Levier dynamique (`npm run ftmo-sizing`, `src/sizing.js`, `FTMO_SIZING`)** : la taille de chaque trade est déjà
> « risque ÷ distance au stop » (le levier varie donc avec le stop : un stop serré donne plus de levier, plafonné à 1:30).
> 12 règles qui ajustent EN PLUS ce risque ont été testées (volatilité, forme récente de la stratégie, compte en perte,
> perte du jour, proche de l'objectif, positions déjà ouvertes, combinaisons ; choix 2020–2024, vérification 2 ans) :
>
> | Règle | Choix | Vérification |
> |---|---|---|
> | Risque fixe (avant) | 97 % (4 échecs perte du jour) | 46 % (10) |
> | **Risque ÷ 2 dès 2 positions déjà ouvertes (retenue)** | **100 %** (0) | **45 %** (0) |
> | Moins de risque proche de l'objectif | 93 % | 50 % |
> | Moins de risque si marché agité | 90 % | 30 % |
> | Plus de risque quand la stratégie gagne | 90 % | 40 % |
> | Plus de risque quand le compte gagne | 74 % | 35 % |
>
> Aucune règle n'augmente vraiment la réussite : les échecs récents viennent surtout de la perte maximale (les scalps or
> rapportent moins), pas du levier. La règle retenue supprime les échecs sur la perte du jour, à réussite égale ; le
> levier de chaque position est affiché sur l'image `/ftmo`.

> **Stratégies tirées de la littérature (`npm run ftmo-papers`, `src/research2.js`)** — aucune retenue :
> - effet de nuit de l'or (Blose, Gondhalekar & Kort 2014 / 2018 ; thèse CBS « Gold Price Dynamics Around the Clock ») :
>   24 variantes d'horaires, toutes perdantes sur 2020–2022 puis gagnantes depuis → pas stable ;
> - zone de bruit (Zarattini, Aziz & Barbon, « Beat the Market », 2024) sur le Nasdaq : +4,5 % · −0,6 % · +8,3 % → échoue
>   de peu ; **à l'essai** en paper trading (`n_noise`, `TRIAL_STRATEGIES`), pas sur le compte FTMO ; la version or ne fonctionne pas ;
> - sens de la 1re bougie de 5 min (Zarattini & Aziz, « Can Day Trading Really Be Profitable? », 2023) : quasi nul après
>   frais, comme la réplication publiée.
> Nos 112 variantes de scalps or (`npm run ftmo-grid`) n'améliorent pas non plus la vérification : 46 % reste le plafond.

> **Mode FTMO seul (`FTMO_ONLY=1`, par défaut)** : le bot ne fait tourner que les stratégies des deux comptes FTMO
> (or : `x_rsi2`, `m_bb@5m`, `m_ibs`, `m_rsi2x`, `m_keltner@5m` ; Nasdaq : `ibs`, `cumrsi`, `n_dollarfall`, `tom`,
> `ema_long`, `rsi2`, `n_low10`, `n_rsi4`, `vixspike`), plus la référence `hold`. `GOLD_STRATEGIES` / `NAS_STRATEGIES` sont
> ignorées ; `FTMO_ONLY=0` pour revenir à toutes les stratégies. Environ 10 trades par jour, presque tous sur l'or.

Le bot fait comme s'il avait un **compte FTMO** (challenge en 2 étapes, règles 2026) : 100 000 $, **1 % du solde risqué par
trade** (taille = risque ÷ distance au stop, levier max 1:30), frais d'un CFD (or 0,005 %, Nasdaq 0,003 % par côté).
- Étape 1 : **+10 %**, étape 2 : **+5 %**, minimum 4 jours de trading, pas de limite de temps ; puis compte financé (partage 80 %).
- Échec si la **perte du jour** atteint 5 % (sous le solde de la veille, positions ouvertes comprises, jour à l'heure de Prague)
  ou si la **perte totale** atteint 10 %. Après un échec, un nouveau challenge démarre le jour de trading suivant.
- Prudence « maison » : plus de nouveau trade dans la journée après −2 % (`FTMO_DAY_STOP_PCT`).
- Le compte suit les trades des stratégies de `FTMO_STRATEGIES` (par défaut `gold:x_rsi2`). Image d'état avec `/ftmo` ou le
  bouton « 🏦 » du panneau ; la réussite d'une étape ou un échec est publié dans le groupe.

**2e compte, 100 % Nasdaq** (`/ftmo`, `/ftmo or` pour l'or ; `FTMO_NAS_STRATEGIES`, données `data/ftmo-nas.json`) :
mêmes règles, **risque 3 % par trade** (`FTMO_NAS_RISK_PCT`), aucune limite de positions ouvertes. Il suit 9 stratégies
journalières choisies par `npm run ftmo-nas-port` : `ibs`, `cumrsi`, `n_dollarfall`, `tom`, `ema_long`, `rsi2`, `n_low10`,
`n_rsi4`, `vixspike`.

| Challenge FTMO Nasdaq (2 étapes en moins d'un an, départ chaque semaine) | 1985–1999 | 2000–2009 | 2010–2026 (vérification) |
|---|---|---|---|
| **Portefeuille choisi, risque 3 %** | **42 %** | **43 %** | **39 %** |
| Même méthode, risque 4 % (7 stratégies) | 46 % | 48 % | 40 % |
| Ancien portefeuille (9 stratégies), risque 3 % | 24 % | 16 % | 21 % |
| N'importe quel portefeuille à 0,5 ou 1 % | 0 % | 0 % | 0 % |

Choix glouton sur 1985–1999 ET 2000–2009 (on ajoute la stratégie qui relève le plus le pire des deux taux), vérification sur
2010–2026. Les stratégies journalières sont trop rares pour faire +10 % en un an à faible risque ; à 3 %, environ 6 challenges
sur 10 échouent quand même, surtout sur la perte du jour (−5 %) quand plusieurs positions perdent ensemble.

**Banc d'essai** (`ftmo.js`, `src/ftmo.js`) : chaque stratégie est rejouée comme des challenges lancés chaque semaine ;
« réussite » = les 2 étapes en moins de 6 mois (un challenge non fini compte comme raté).

| Stratégie | Réussite en < 6 mois (risque 1 %) | Remarque |
|---|---|---|
| **Scalp RSI 2, or 5 min** (`x_rsi2`) | **72 %**, médiane **53 jours** (2020–2026) ; **43 %** sur la seule période récente | seule à pouvoir passer le challenge ; avantage plus faible depuis 2024 |
| Tendances journalières (croix dorée, tendance 4 horizons, momentum 12 mois, moyenne 200 j) | 0 % | rentables, mais avec 1 % de risque sur un stop large il faut des années pour faire +10 % |
| 6 nouvelles stratégies « style FTMO » : repli 1 h dans la tendance, cassure de la veille, cassure du range de nuit, jour intérieur, NR7, cassure de la semaine passée | 0 % | espérance nulle ou négative aux frais FTMO |

### 🎯 Réglage du risque FTMO et Lucid (`npm run lucid-tune`) et stratégies d'événements (`npm run ftmo-events`)

Sous-ensembles de stratégies × risque intraday × risque journalier, choix sur 2009–2019, vérification ensuite.
Réussite en moins d'un an (2009–2019 / 2020–2026 / nov. 2024 → nov. 2026) :

| Compte | Réglage | Réussite | Durée médiane |
|---|---|---|---|
| FTMO 1 étape (avant) | intraday 0,5 % · journalières 1,5 % | 37 % / 46 % / 44 % | 47 à 113 j |
| **FTMO 1 étape** | **intraday 0,15 % · journalières 2 %** | **64 % / 67 % / 83 %** | 123 à 204 j |
| LucidFlex 50K (avant) | idem FTMO | 13 % / 11 % / 21 % | 29 à 52 j |
| **LucidFlex 50K** | **sans intraday · journalières 2,5 %** | **62 % / 67 % / 73 %** | 100 à 187 j |

Les stratégies intraday ajoutent surtout de la variance : sur FTMO elles restent (≈ 6 trades par jour demandés) mais en
tout petit ; sur Lucid (perte max serrée), l'intraday **or** est retiré (les cassures de Londres font chuter la
réussite : 63 → 43 % sur 2009–2019 à 0,15 %), mais l'intraday **Nasdaq** (`n_noise`, `n_orb5s`, `n_mom10`,
`LUCID_INTRADAY_STRATEGIES`) est pris à **0,2 %** (`LUCID_INTRADAY_RISK_PCT`) : 88 % de réussite en moins d'un an sur
nov. 2024 → nov. 2026 contre 71 % sans (seule période avec l'intraday Nasdaq, 2 ans : à confirmer en direct). Le compte
Lucid ne reste donc plus à l'arrêt quand les journalières sont en pause (marchés sous leur moyenne 200 jours).

Stratégies d'événements (`src/events.js`) : **veille de la Fed** (Lucca & Moench 2015) et **veille de jour férié**
(Ariel 1990) sur S&P 500, Nasdaq, or. Fortes sur 2009–2012 et 2020–2026 mais perdantes sur 2017–2019 (effet
affaibli après 2015) ; seule la veille de la Fed sur l'or passe les 3 périodes et elle fait baisser la réussite du
compte (46 → 42 %) : aucune n'est ajoutée.

### 🧠 Adaptation automatique (`src/adapt.js`, `AUTO_ADAPT=1`, `/adapt` admin, `npm run adapt-sim`)

Chaque dimanche, une **revue automatique** (message « 🧠 Revue automatique de la semaine » dans le groupe) :
- **L'IA apprend en direct** : chaque signal jugé (pris ou refusé) est mémorisé avec ses caractéristiques
  (`data/ai-samples.json`) puis étiqueté par le résultat de son trade paper. Dès 150 signaux, le modèle est ré-ajusté
  prudemment (il reste près du modèle d'origine tant qu'il y a peu de données) et **n'est adopté que s'il fait mieux**
  sur les 25 % de signaux les plus récents ; seuil recalé pour refuser ≈ 20 % des signaux (`data/aiModel.live.json`).
- **Sécurité** : si ses refus récents gagnent plus que les trades qu'elle garde, l'IA repasse seule en observation,
  et revient au blocage quand ça s'inverse.
- **Stratégies** (`ADAPT_STRATEGIES=1`, coupé par défaut) : poids × 0,5 / × 1,25, suspension, réintégration selon les
  trades live, candidates (`ADAPT_CANDIDATES`) suivies en paper et promues.

Rejoué semaine par semaine sur 2015–2026 (`npm run adapt-sim`, IA de départ entraînée sur 2009–2014), réussite du
challenge en moins d'un an :

| | 2015–2019 | 2020–2026 |
|---|---|---|
| sans IA | 37 % | 46 % |
| IA figée | 39 % | 50 % |
| **IA qui apprend** (défaut) | **51 %** | 47 % |
| stratégies qui s'adaptent | 32 % ✘ | 47 % |
| tout adaptatif | 49 % | 47 % |

→ l'IA qui apprend est activée ; l'adaptation des poids des stratégies n'aide pas et reste coupée.
`/adapt` : état · `/adapt now` : revue tout de suite · `/adapt reset` : retour à l'origine · `AUTO_ADAPT=0` : tout coupé.

### 🟣 Compte Lucid simulé en direct (`/lucid`, `LUCID=1`)

À côté du compte FTMO, un compte **LucidFlex 50K** (`LUCID_CAPITAL`) suit les mêmes signaux (même IA validatrice,
même risque × `LUCID_RISK_MUL`) avec les règles Lucid : objectif +6 %, pas de perte du jour, perte max 2 000 $
(3 000 $ en 100K) sous le plus haut solde de **clôture** de séance CME (17 h New York), bloquée à capital + 100 $,
meilleur jour ≤ **40 %** du gain pendant l'évaluation (`LUCID_CONSISTENCY_PCT`, 40 % depuis le 19/10/2026), 2 jours minimum, **futures en contrats entiers** (micros MGC, MNQ, MES, SIL, MYM ; euro en contrat standard 6E, Lucid n'ayant pas de micro-devises ; 40 au plus, frais
par contrat). Messages « 🟣 Lucid » dans le groupe, panneau `/lucid` (bouton « 🟣 Compte Lucid » dans `/ftmo`).
Si le risque prévu est trop petit pour 1 contrat, le compte prend **1 micro** quand son risque reste ≤ 1,5 × le risque
prévu et ≤ 40 % de la perte max ; sinon le signal est sauté (affiché dans `/lucid`). En pratique, l'or et le Nasdaq
**journaliers** ne sont pas tradables sur 50K (1 seul micro risquerait ≈ 2 300 à 3 100 $, plus que la perte max) : le
compte Lucid vit surtout de l'intraday, de l'EUR/USD et du S&P 500.
En simulation sur l'historique (`npm run lucid-compare`), il réussit nettement moins souvent que le compte FTMO.

**Règles Lucid vérifiées (sources secondaires nov. 2026, à confirmer sur le site de Lucid)** : bots et copieurs de
trades autorisés (le trader répond des erreurs du bot) ; **couverture interdite** (jamais acheteur et vendeur en même
temps, déjà bloqué par `FTMO_NO_HEDGE`) ; haute fréquence interdite et compte signalé si plus de 50 % des gains
viennent de trades tenus ≤ 5 s (le bot garde ses trades des minutes ou des jours) ; annonces autorisées sur LucidFlex.
Avec la règle des 40 %, la réussite simulée bouge peu : 64 % / 65 % / 71 % en moins d'un an (2009–19 / 2020–26 /
nov. 24–26) contre 65 % / 67 % / 71 % à 50 %.

**Compte financé** (FTMO et Lucid) : plus de règle de régularité ; **retraits simulés** — Lucid après 5 jours gagnants
≥ 150 $ (`LUCID_PAYOUT_MIN_DAY`), 50 % du gain au plus, 2 000 $ (50K) / 3 000 $ (100K) au plus, 500 $ au moins, 90 %
pour le trader ; FTMO : tout le gain tous les 14 jours, 80 %, le compte repart du capital. Message « 💸 Retrait simulé »
dans le groupe, total dans `/ftmo` et `/lucid`. Le risque reste le même qu'en évaluation : le réduire de moitié en
financé diminue le gain net par évaluation achetée sur toutes les périodes.

### 🌊 Order flow (`npm run orderflow`, `-- --gross` sans frais)

Données gratuites : vrai delta minute par minute de Binance (volume des acheteurs agresseurs, BTC et ETH, 2020 → oct. 2026,
3,6 millions de bougies chacun) et delta approximé (« bulk volume ») sur QQQ / SPY (≈ MNQ / MES, 2 ans en 1 min).
Stratégies : delta fort, absorption, divergence du delta cumulé, épuisement ; témoins « prix seul ».
- **Avant frais**, le vrai delta contient un peu d'information à 1 min (absorption +0,09 R, divergence +0,04 R,
  épuisement +0,05 R, stables sur les 3 périodes ; le témoin prix seul fait 0) ; à 5 min, presque plus rien.
- **Après frais**, tout est perdant partout : 0,04 % aller-retour vaut ≈ 0,4 R sur une bougie de 1 min de BTC,
  dix fois l'avantage. Sur QQQ / SPY, seul « épuisement » est positif sur QQQ, mais sur peu de trades, pas sur une
  des 3 périodes et négatif sur SPY : pas fiable.
- Le delta approximé suit le vrai delta à 68 % (corrélation), même signe 78 % du temps.
Conclusion : rien n'est ajouté au bot. L'order flow automatique n'a de sens qu'avec des frais quasi nuls et une
exécution à la seconde.

### 🤖 IA validatrice : bilan hors échantillon (`npm run ai-research`)

Chaque année notée par un modèle entraîné seulement sur les années d'avant ; réussite 2009–19 | 2020–26 | nov. 24–26.
- **FTMO** : refuser les 20 % de signaux les moins bien notés (réglage du bot) aide partout : 34 → 37 %, 43 → 48 %,
  69 → 76 % (AUC 0,67). **Gardé.**
- **Lucid** : l'IA ne distingue pas les bons trades (AUC 0,53) ; refuser 20 % fait passer nov. 24–26 de 53 à 33 % et
  la réussite en ≤ 14 j de 25 à 11 %. → **Lucid en observation** (`LUCID_AI=observe`, défaut) : avis affiché, rien refusé.
- Essayés sans gain robuste : gain attendu en R (ridge), arbres (boosting, AUC 0,68 sur FTMO mais pas meilleure
  réussite), refuser 10 ou 30 %. **Doser le risque** selon la note (× 0,5 / × 1,5) fait nettement baisser la réussite
  (FTMO 34 → 24 %, Lucid 2020–26 61 → 47–65 %) : écarté.

### 🧊 ICT (`npm run ict`)

Règles ICT écrites précisément (FVG, Silver Bullet, balayage PDH / PDL et range asiatique, SMT QQQ / SPY, order blocks),
frais 0,01 %, témoins au hasard. QQQ / SPY 1 et 5 min (nov. 2024 → nov. 2026, ≈ MNQ / MES), or 5 min 2009 → 2026.
- **Perdants partout** : Silver Bullet (−0,05 à −0,19 R), balayages de liquidité (−0,1 à −0,3 R), SMT (−0,3 à −0,4 R),
  order blocks (−0,2 à −0,4 R) ; FVG en 1 min ≈ 0 (Nasdaq) ou négatif (S&P).
- **Une seule règle passe** : FVG en 5 min (trou ≥ 0,25 ATR) dans le sens de la veille, limite au bord ou au milieu, stop
  sous la 1re bougie, 2 R → ≈ +0,1 R par trade, facteur de profit 1,15 – 1,19, positive sur les 3 périodes, sur QQQ ET SPY
  (≈ 800 trades chacun) ; le biais seul perd (−0,11 R), donc c'est bien le FVG qui apporte. Mais elle échoue en 1 min et en
  15 min, et ≈ 0 sur l'or en 17 ans ; QQQ et SPY bougent ensemble (pas deux preuves indépendantes) ; 2 ans seulement.
Conclusion : piste à vérifier sur un historique long du Nasdaq / S&P avant d'aller sur un compte ; rien n'est ajouté au bot.

### 🟣 Lucid en parallèle : compte financé à part + nouvelle évaluation (`LUCID_PARALLEL=1`, défaut)

Quand l'évaluation Lucid réussit, le compte financé n'est plus le même compte : il tourne **à part**
(`data/lucid-funded.json`, « Lucid financé » dans les messages, sur le site et dans /pnl, retraits simulés) et une
**nouvelle évaluation** repart dès le jour de trading suivant, en parallèle de FTMO. Un seul compte financé Lucid à la fois :
si une évaluation réussit pendant qu'il tourne, il continue et une nouvelle évaluation repart. Compte financé perdu → en
sommeil jusqu'à la prochaine évaluation réussie. `/reset` le met en sommeil ; `LUCID_PARALLEL=0` : comportement d'avant
(l'évaluation devient le compte financé).
**Démarrage direct** (`LUCID_FUNDED_DIRECT=1`, défaut) : le compte financé à part démarre tout de suite au premier passage
du bot, sans évaluation (annoncé dans le groupe) ; `/financer lucid` le relance directement s'il est en sommeil
(l'évaluation Lucid, elle, continue).

### 💡 Nouvelles idées testées (`npm run ideas`, 26/11/2026) : rien d'ajouté

- **Seules, frais compris** : dérive de nuit Nasdaq (+0,03 à +0,07 R, positive sur 2000–09 / 2010–19 / 2020–26 avec
  filtre de tendance ou après une journée en baisse ; S&P : nulle), VIX stretch S&P (+0,07 à +0,14 R), mardi de
  retournement Nasdaq / S&P (+0,07 à +0,18 R) passent ; paires or / argent et Nasdaq / S&P, annonces (fade ou cassure
  à 8 h 30, Fed à 14 h, or ou indices) instables ou perdantes.
- **Sur les comptes** : aucune n'améliore la réussite. Dérive de nuit : Lucid 46 / 61 / 53 % → 26–31 / 37–50 / 51–55 %
  (positions de nuit et perte max suiveuse) ; mardi de retournement et VIX stretch : neutres (trop rares). Filtre « pas
  de trade autour des annonces » : FTMO 69 → 67 %, Lucid nov. 24–26 53 → 45 % (il retire de bons trades).
- **Portefeuille perso** (`npm run portfolio-ideas`) : VIX stretch et mardi de retournement comme poches du bot (SPY, QQQ)
  → 10,0 %/an → 9,4–9,6 %/an, pire baisse −27 → −25 % ; bot seul 9,3 → 7,9–8,3 %/an. Pas ajoutées (trop peu de temps investi :
  2 à 12 %, le reste en liquidités).

### 🌏 Séance asiatique, 2e recherche (`npm run asia`, 26/11/2026) : rien d'ajouté

Stratégies qui tradent PENDANT la nuit asiatique (or au comptant 2009–2026, USD/JPY et AUD/USD 2 ans) :
- **Dérive de nuit de l'or** : acheter de 23 h à 5 h UTC rapporte un peu (+0,03 à +0,08 R) mais pas sur 2013–16 (−0,02 R) ;
  vendre perd partout (−0,07 à −0,24 R) : l'or monte bien un peu la nuit, trop peu après frais.
- **Retour au milieu du range asiatique** (or, USD/JPY, AUD/USD) : perdant (−0,03 à −0,31 R), sauf AUD/USD instable.
- **Retournement en Asie d'un gros mouvement de New York** (or) : nul ou instable.
- **Gotobi USD/JPY** (achat avant le fixing de Tokyo les jours en 5 / 10) : −0,07 / +0,03 / −0,05 R, pas mieux que les autres jours.
Aucune n'est stable sur toutes les périodes : la seule stratégie asiatique utile reste g_asiabrk (cassure du range
asiatique à l'ouverture de Londres, déjà sur FTMO).

### 🗽 Séance de New York, idées restantes (`npm run ny`, 26/11/2026) : rien d'ajouté

Contre l'élan d'ouverture (9 h 30 → 10 h), retournement de mi-journée, retournement à la clôture de Londres (11 h 30),
cassure du range de midi ; Nasdaq / S&P (2 ans) et or (2009–2026). **Tout perd** (−0,02 à −0,57 R par trade) : jouer contre
un gros mouvement de la séance de New York perd sur tous les marchés, ce qui confirme que la séance est faite pour le
momentum (cassures d'ouverture, Crabel, Williams, momentum de fin de journée, déjà dans le bot).

### 🧯 Secours quand Yahoo fige ses bougies (`STALE_FEED_FALLBACK=1`, défaut, `src/staleFeed.js`)

Certains jours (Thanksgiving 2026 : plus aucune bougie intraday sur l'or, l'argent, les futures Nasdaq / S&P / Dow
depuis 4 h 55 UTC alors que le cours continuait d'avancer), Yahoo n'envoie plus de bougies. Si la dernière bougie a plus
de 25 min et que le cours Yahoo a moins de 15 min, le bot fabrique ses **bougies maison** de 1 min avec le cours relevé à
chaque passage (regroupées en 5 et 15 min), placées après la dernière bougie Yahoo, jusqu'au retour des vraies bougies.
Moins précis (un cours par minute : pas les pics à l'intérieur de la minute). Marché fermé (cours figé) : rien ; avec
OANDA (`OANDA_TOKEN`), jamais utilisé. Le site l'indique sur le graphique du marché concerné.

### 📅 `/pnl` : PnL du jour des comptes simulés

`/pnl` (ou `/jour`, `/daily`) : pour chaque compte (FTMO, Lucid), gain ou perte de la journée depuis le solde
d'ouverture (réalisé + latent), trades clôturés du jour, marge avant la limite de perte du jour (FTMO), état de la gestion
de la journée (arrêt après un gain ou une perte), jours précédents du challenge et règle du meilleur jour.
`/pnl lucid`, `/pnl ftmo`, `/pnl 30` (nombre de jours).

### ♻️ `/reset` : remettre les comptes à zéro, stats gardées (admin)

`/reset` (les deux comptes), `/reset ftmo` ou `/reset lucid` affiche ce qui va se passer ; ajouter `ok` pour confirmer
(`/reset ok`). Positions ouvertes fermées au dernier cours connu, challenge en cours noté « réinitialisé » dans
l'historique, nouveau challenge (n° + 1) au capital de départ. **Gardé** : historique des challenges, trades archivés
(site, /export), paper trading des stratégies, IA.

### 🏦 `/financer` : passer en compte financé (admin)

`/financer` (les deux comptes), `/financer ftmo` ou `/financer lucid` : l'évaluation en cours est notée « réussite
forcée » (la réponse dit si, en vrai, elle aurait été refusée et pourquoi), ses trades vont dans l'archive, et le compte
repart de son capital en **compte financé** : plus d'objectif, donc **risque normal** (plus de réduction à l'approche
de l'objectif), mêmes limites de perte, retraits simulés. Les positions ouvertes sont gardées.

### 📣 Notifications des trades : groupe + copie en privé (`TRADE_DM`)

Chaque achat / vente des comptes FTMO et Lucid (et réussite, échec, retrait) part dans le groupe
(`TELEGRAM_CHANNEL_ID`). Si le groupe ne le reçoit pas — ID absent (le message était alors ignoré sans bruit),
mauvais ID, bot retiré, droits manquants — une **copie part en privé** aux admins (`ALLOWED_TELEGRAM_USER_IDS`, sinon
la 1re personne qui a écrit au bot en privé). `TRADE_DM=always` : copie en privé à chaque trade ; `off` : jamais.
L'état envoyé au site contient un **diagnostic** sans secret (version, groupe configuré ou non avec ID masqué,
dernier envoi réussi, dernière erreur, pause, signaux sautés par compte) pour trouver la cause à distance.

**Lucid intraday Nasdaq à 0,45 %** (24/11/2026) : à 0,2 %, 1 micro MNQ dépassait presque toujours le risque prévu
(n_orb5s 237 $, n_mom10 507 $ pour 107 $ prévus) et Lucid ne tradait plus. Backtest nov. 24–26 : 67 % de réussite
en moins d'un an (79 j médians) contre 88 % à 0,2 %.

### 🌏 Séances d'Asie et de New York (`npm run sessions`)

Recherche nov. 2026 sur l'or au comptant réel 5 min 2009–2026 (frais compris, heures de Londres et de New York avec
changements d'heure) : 51 variantes — cassure du range asiatique, ouverture de Tokyo / Shanghai, mouvement de la nuit,
effet de nuit, `g_asia` re-testée, cassure de l'ouverture COMEX / New York, fixing de Londres, clôture de Londres,
dernière heure de New York. Seules les 2 cassures du **range asiatique (0 h → 7 h UTC) à l'ouverture de Londres**
sont positives sur les 3 tranches, avec un avantage faible (+0,03 R par trade). Aucune n'améliore les challenges
(FTMO 57 / 52 / 69 % contre 58 / 54 / 71 % ; Lucid nettement moins bien) → **`g_asiabrk` à l'essai en paper trading
seulement**, pas sur les comptes FTMO / Lucid. `g_asia` (retour à la moyenne asiatique, retenue sur PAXG) est
perdante sur l'or réel (−8 / −15 / −16 %) ; les stratégies de New York sur l'or sont toutes perdantes ou instables.

**2e recherche (`npm run sessions2`, 41 nouvelles variantes)** — or : plus haut / plus bas de la veille pendant
New York, passage Londres → New York, séance de New York → nuit asiatique, écart d'ouverture du lundi ; Nasdaq New
York (QQQ avec pré-ouverture) : range de pré-ouverture, écart d'ouverture comblé, range du midi, dernière heure, plus
haut / plus bas de la veille, range de la 1re heure ; Nasdaq en Asie (future NQ=F 1 h) : sens de la nuit → New York,
dérive de nuit, cassure du début de nuit. Positives sur les 3 tranches : **cassure du plus haut / plus bas de la
veille** sur l'or pendant New York (`g_nypdl` : +17 / +23 / +2,8 %, +0,13 R par trade) et sur le Nasdaq (`n_pdlbrk` :
+1,2 / +0,4 / +4,9 %). Aucune n'améliore les challenges → **à l'essai en paper trading** ; rien de stable pour le
Nasdaq la nuit (Asie).

### 🟣 Stratégies pour Lucid : moins de pertes de suite (`npm run lucid-research`)

La perte max Lucid (2 000 $ suiveuse en fin de journée) ne laisse qu'≈ 10 trades perdants d'affilée à 0,45 % de
risque ; les cassures (20–40 % de gagnants, séries de 16 à 49 pertes) la font échouer même quand elles gagnent en
moyenne. Solution retenue : Lucid prend des **variantes « objectif 0,5 R »** de l'intraday Nasdaq (`n_noise_t05`,
`n_orb5s_t05`, `n_mom10_t05`, `n_orb15_t05` : même entrée et même stop, gain pris à 0,5 × le risque) ; le compte
FTMO garde les originales. Sur nov. 2024 → nov. 2026 (Nasdaq sur la séance seule, comme en direct) : 66 % de trades
gagnants, au plus 6 pertes de suite, baisse max 17 R ; évaluation Lucid réussie dans **49 départs sur 49** (contre 49 %
avec les originales + `n_pdlbrk`). Tous les objectifs de 0,3 à 1 R font mieux qu'avant (67 à 100 %), 0,5 R est le
meilleur sur les deux moitiés de la période — mais 2 ans de données seulement : à confirmer en direct. L'intraday or
(cassures de Londres / New York, objectif ou pas) et le retour au VWAP restent mauvais pour Lucid.

### ⚡ Réussir plus vite (`npm run speed`)

Leviers testés (choix sur 2009–2019, vérification ensuite) : risque par stratégie selon son avantage, retrait des
stratégies faibles, « accélérer puis protéger », plus de risque partout. Aucun réglage n'est à la fois plus rapide et
aussi sûr sur toutes les périodes ; appliqués à la demande (25/11/2026) :
- **FTMO : risque × 1,25** (`FTMO_RISK_MUL`, pas appliqué à Lucid) → réussite < 1 an 50 / 51 / 65 % en 67 / 76 / 55 j
  médians (contre 56 / 47 / 69 % en 86 / 85 / 77 j) : ≈ 2–3 semaines plus rapide, un peu moins sûr.
- **Lucid sans les stratégies faibles** (< +0,03 R par trade : `n_noise_t05`, `n_orb5s_t05`, Nasdaq `ibs` via
  `LUCID_EXCLUDE`) → 55 / 72 / 100 % en 85 / 110 / **71 j** (contre 56 / 69 / 100 % en 85 / 110 / 90 j). Fragile : avantage
  du Nasdaq intraday appris sur 1 an seulement.
Risque × 1,5, plus de risque au début, ou risque pondéré par l'avantage : plus rapide mais nettement moins de réussite.

**Lucid, 2e recherche (`npm run lucid-research2`, 36 variantes Nasdaq avec objectif 0,5 / 0,75 R)** : retenues car
positives les deux années et ≤ 6 pertes de suite — cassure à la hausse des 10 et 30 premières minutes (objectif 0,75 R,
`n_orb10l_t075`, `n_orb30l_t075`) et cassure du range de la 1re heure (objectif 0,5 R, `n_or60_t05`). Ajoutées toutes
les trois : Lucid passe de 0,9 à **3 trades intraday par jour**, évaluation ≈ **55 j** au lieu de 70 j, réussite 96 %
(49 départs, pire série 9 pertes) ; avec seulement les deux cassures 10 / 30 min : 100 % en 55 j.

**Lucid, 3e recherche (`npm run lucid-research3`, 26 variantes, idées de Fabio Valentini adaptées aux bougies)** :
profil de volume de la séance précédente (POC, zone de valeur 70 %) — retour dans la zone de valeur (« règle des 80 % »),
cassure ratée du bord de la zone, repli sur le bord en déséquilibre — et balayages de liquidité (plus haut / plus bas
de la veille, range des 15 premières minutes). **Aucune n'est positive sur les deux années** (meilleures : retour dans
la zone de valeur +0,20 R la 1re année, −0,13 R la 2e) → rien d'ajouté. Sa méthode repose sur le flux d'ordres
(delta, absorption, footprint) en 15 secondes, que des bougies 5 min ne remplacent pas.

### 🏆 Stratégies de traders connus (`npm run traders`)

Règles publiées, testables avec des bougies : **Toby Crabel** (cassure du range d'ouverture après une journée étroite
NR4 / NR7), **Larry Williams** (cassure de volatilité : ouverture ± k × range de la veille ; « Oops »), **Linda
Raschke** (« 80-20 », « Turtle Soup », « Holy Grail » journalier). Or : rien de stable sur 2009–2026. Nasdaq (2 ans) :
Crabel NR4 / NR7 et Williams 0,5 / 0,7 positives les deux années, mais toutes font baisser la réussite récente du
challenge FTMO (65 → 59–63 %). Une seule améliore Lucid sans rien coûter : **`n_crabel4_t05`** (Crabel NR4, cassure des
30 premières minutes, objectif 0,5 R : 67 % de gagnants, ≤ 4 pertes de suite) → réussite 100 % en 50 j (contre 98 % en
54 j) ; ajoutée à Lucid. **Puis (même jour, demande « ajoute ce qui est stable »)** : variantes Lucid `n_crabel7_15_t075`, `n_wvb05_t075`,
`n_wvb07_t05` ajoutées → Lucid **94 % en 37 j** (contre 100 % en 50 j). Les versions FTMO (`n_crabel7_15`,
`n_crabel7_30`, `n_crabel4_30`, `n_wvb05`) font baisser la réussite récente FTMO de 67 à 57 % sans aller plus vite :
enregistrées mais pas sur le compte.

### ➕ Plus de positions : le S&P 500 en intraday (`npm run spx-research`)

Les 19 stratégies intraday du Nasdaq appliquées au S&P 500 (SPY 1 min Polygon, séance de New York, nov. 2024 → nov.
2026). Stables : Crabel NR7 / NR4 30 min, `n_orb15_t05`, `n_orb10l_t075` ; la zone de bruit et les autres ne tiennent pas
sur le S&P. Sur les comptes, seule **Crabel NR7 30 min (`s_crabel7_30`) sur FTMO** ne coûte rien (réussite récente
67 % → 67 %, ≈ 0,2 position intraday de plus par jour) ; les autres font baisser FTMO (→ 61 %) ou Lucid (94 → 82–86 %) :
le S&P bouge comme le Nasdaq, les mêmes paris s'additionnent. Le marché S&P du bot charge maintenant 60 jours de 5 min
(Crabel a besoin de 21 séances). Prochaine piste pour plus de positions : marchés moins liés (EUR/USD, pétrole).

### 🥈 Nouveaux marchés : argent et Dow Jones sur Lucid (`npm run markets-research`)

Pétrole, argent, Dow, Russell, EUR/USD, Bitcoin testés (5 min Polygon nov. 2024 → nov. 2026 pour l'intraday,
journalier depuis 2009, corrélation avec le Nasdaq / l'or, effet sur les comptes, réussite < 1 an 2009–19 / 2020–26 /
nov. 24–26). **Chaque marché fait baisser FTMO** (pétrole 67 → 57 %, argent → 51 %, Dow → 59 %, Bitcoin → 59 % ; en
journalier, RSI 2 Dow / Russell et Double 7 argent → 46–51 % sur 2020–26) : rien d'ajouté sur FTMO. Sur **Lucid**,
l'argent (`silver:n_wvb05_t075`, Williams 0,5, objectif 0,75 R) et le Dow (`dow:n_mom10_t05`) ensemble : réussite
inchangée (55 / 72 / 94 %), évaluation en **34 j au lieu de 37 j** → ajoutés. Bitcoin : 88 % (✘), pétrole 76 % (✘).

Deux marchés de plus dans le bot : 🥈 **Argent** (future `SI=F`, micro **SIL** 1 000 onces) et 🏭 **Dow Jones**
(`^DJI`, micro **MYM** 0,5 $ par point), 60 jours de bougies 5 min gardées entre 9 h 30 et 16 h New York (comme les
ETF SLV / DIA de la recherche), stratégies à l'heure de New York. OANDA : `XAG_USD`, `US30_USD`. `SILVER_TRADING=0` /
`DOW_TRADING=0` pour les couper. La Time Machine ne les compte pas encore (journées de `src/mcDays.json`).

### 🌍 Autres marchés et actions (`npm run world-research`)

DAX et Nikkei (bougies 1 h Yahoo, 2 ans), GBP/USD, USD/JPY, obligations US (TLT) et 18 actions (Polygon 5 min nov. 2024 →
nov. 2026, journalier Yahoo depuis 2000). **DAX, Nikkei : rien de stable.** Livre et yen : cassures de l'ouverture de
Londres stables (USD/JPY 30 / 60 min : +0,19 / +0,11 et +0,24 / +0,13 R), mais elles font baisser FTMO (67 → 57–65 %) et
Lucid (94 → 90 %). Actions en journalier (AAPL, MSFT, GOOGL, NFLX, UNH… stables depuis 2000) : toutes font baisser FTMO
(40–55 % sur 2009–19 / 2020–26). Actions en intraday sans effet négatif : TLT, GOOGL, PLTR, LLY, BA (ensemble : FTMO
67 → 69 % sur nov. 24–26, 55 → 50 j) — gain faible, mesuré sur 2 ans seulement ; rien d'ajouté pour l'instant.

### 🟣 Lucid : break-even et journalières S&P (`npm run lucid-research4`)

Améliorer ce que Lucid trade déjà : (1) stop remonté au prix d'entrée après +0,3 / +0,5 R sur chaque stratégie intraday ;
(2) filtres de jour (lundi, vendredi, veille large / étroite, écart d'ouverture) ; (3) journalières de plus sur des
micro-futures CME (argent, Dow, Russell, S&P, Nasdaq, or). Retenus, ajoutés un à un sans baisse nulle part :
- **Dow : `dow:n_mom10_t1be`** (objectif 1 R, stop au prix d'entrée après +0,5 R) à la place de `n_mom10_t05` ;
- **S&P 500 : Double 7 et RSI 2** en journalier, Lucid seulement (`LUCID_DAILY_STRATEGIES`, micro MES).

Lucid : **56 / 76 / 100 %** de réussite < 1 an (74 / 85 / 37 j) contre 55 / 72 / 94 % (85 / 110 / 34 j) sur 2009–19 /
2020–26 / nov. 24–26. Les filtres font monter la réussite récente mais divisent les trades par 2 (évaluation 50–64 j) :
non retenus.

### ⏱️ Objectif « réussir en 2 semaines » (`npm run twoweeks`)

Départ chaque jour ouvré (nov. 24–26, puis vérification 2020–26), par niveau de risque : réussie en ≤ 14 j / ≤ 30 j,
échouée en ≤ 14 j, nombre d'évaluations achetées par compte financé (on recommence le lendemain d'un échec).
À risque normal, ≈ 1 % des évaluations réussissent en 2 semaines (FTMO comme Lucid). FTMO plafonne à 3–5 % même à
× 4 (56 % d'échecs). Lucid, risque intraday pendant l'évaluation : × 2 → 19 % en ≤ 14 j, 52 % en ≤ 30 j (1,6
évaluation) ; **× 3 (choisi : `LUCID_EVAL_INTRADAY_MUL=3`, 1,35 % par trade)** → 22 % en ≤ 14 j, 38 % en ≤ 30 j,
48 % d'échecs dans les 14 jours (≈ 2,3 évaluations par compte financé). Une fois financé, retour à 0,45 %.

### 🟣 Lucid : marchés CME, correction de l'euro (`npm run lucid-markets`)

Lucid ne propose que 34 contrats CME / CBOT / NYMEX / COMEX (liste officielle) : **pas de CAC 40, DAX ni indice européen**, pas
de micro-devises (M6E, M6B), pas de taux, pas de crypto. **Correction** : l'euro ne se trade qu'en 6E standard (≈ 137 000 $),
trop gros pour la perte max de 2 000 $ → l'IBS EUR/USD ne passe jamais sur Lucid ; réussite réelle 45 / 46 / 76 % (au lieu
de 56 / 76 / 100 %). Remplacée par 3 journalières sur des micros (`npm run lucid-research4`) : plus bas 10 j sur le Russell
2000 (M2K, nouveau marché `russell`, ^RUT), Double 7 Nasdaq (MNQ) et argent (SIL) → **50 / 62 / 78 %**. Testés sans gain
utile : cuivre, platine, gaz naturel, maïs, soja, blé, huile / tourteau de soja, bovins, porcs, devises standard (6A, 6B,
6C, 6E, 6J, 6S, 6N) — contrats trop gros pour 50K. Objectif 2 semaines (risque intraday × 3, corrigé) : 20 % des
évaluations en ≤ 14 j, 34 % en ≤ 30 j, 51 % d'échecs en 14 j (≈ 2,6 évaluations par compte financé).

### 📘 Guide « trader à la main » (PDF)

`npm run pdf` régénère aussi `docs/guide-examples.json` (`scripts/guide-examples.js` : dernier trade gagnant de chaque
stratégie type sur les données Yahoo récentes) et ajoute au PDF un guide : R, taille de position, heures de Paris, 9 fiches
(cassure d'ouverture, Crabel, Williams, momentum, or Londres / Asie, replis journaliers, filtres macro, routine) avec
graphiques en bougies (`scripts/guide_pdf.py`).

### 🗓️ Lucid : gestion de la journée (`npm run lucid-research5`)

Pendant l'évaluation Lucid, plus de nouveau trade dès que le gain du jour atteint **25 % de l'objectif (750 $)** — la règle
du meilleur jour ne bloque plus — ou **après le premier trade perdant** (`LUCID_DAY_PROFIT_CAP_PCT=25`,
`LUCID_MAX_LOSSES_DAY=1`, 0 = désactivé ; rien en compte financé). Nov. 24–26, départ chaque jour, risque × 3 : réussie
en ≤ 14 j 20 → 25 %, en ≤ 30 j 34 → 42 %, échecs en ≤ 14 j 51 → 47 %, 2,6 → 2,2 évaluations par compte financé.
Testés sans gain : limite de perte du jour, arrêt après 2–3 pertes, positions simultanées limitées, filtre de tendance
20 j, sortie partielle, « gap and go » (perdant partout), fin / début de mois.

### 📈 Actions / ETF sur le compte FTMO (`src/stocks.js`)

Choix de l'utilisateur (26/11/2026), d'après `npm run world-research` : intraday sur 5 CFD de la séance de New York, au
risque intraday FTMO — **TLT** (obligations US : Crabel NR7 15 min), **Google** (Crabel NR7 30 min), **Palantir** (cassure
15 min, Crabel NR7 15 min, Williams 0,5), **Eli Lilly** (cassure 5 min à la baisse), **Boeing** (Crabel NR7 15 min).
Ensemble : réussite FTMO récente 67 → 69 % (55 → 50 j), mesurée sur 2 ans seulement ; ≈ 1,5 position de plus par jour.
Bougies Yahoo 5 min (60 jours, séance seule), levier plafonné à 1:5, pas sur Lucid (pas d'actions chez Lucid).
`STOCKS_TRADING=0` pour les couper. À vérifier : que ces CFD (surtout TLT) existent bien sur ta plateforme FTMO.

### 🪜 Stop suiveur du compte FTMO (`npm run ftmo-tsl`)

Testé sur toutes les stratégies du compte FTMO (intraday, journalières, ou toutes) : point mort à +1 R, suiveur 1 R après
+1 / +1,5 / +2 R, suiveur 0,5 R, Chandelier 3 / 4 ATR. Retenu : **dès +2 R, stop à 1 R du meilleur cours, sur toutes les
stratégies** — seul réglage qui monte la réussite sur les 3 périodes : 50 / 51 / 67 % → **55 / 57 / 73 %** (2009–19 /
2020–26 / nov. 24–26), délai médian un peu plus long. Le meilleur cours est celui des clôtures de bougie suivies par le
paper trading ; le stop ne recule jamais ; sortie au niveau du stop (« stop suiveur (compte FTMO) »). Lucid n'est pas
concerné. `FTMO_TRAIL_ACT_R=0` pour le couper (`FTMO_TRAIL_DIST_R` : distance en R).

**Lucid, 6e recherche (`npm run lucid-research6`)** : l'intraday or (MGC) n'est stable sur 2009–2026 dans aucune version
(telle quelle, objectif 0,5 / 0,75 R, break-even) ; pétrole, Dow, argent neutres ou négatifs ; Russell rien. Ajouté :
momentum de fin de journée sur le S&P en break-even (`spx:n_mom10_t1be`, MES) : nov. 24–26 51 → 53 %.

### 🎯 Plusieurs objectifs sur un trade (`npm run ftmo-partial`)

Sorties partielles testées sur le compte FTMO (avec le stop suiveur sur le reste) : ½ à +1 / +1,5 / +2 R, ⅓ à +1 R + ⅓
à +2 R. **En évaluation, aucun gain** (réussite ± 1 point, un peu plus lent) → rien ne change. **En compte financé**
(12 mois, 2009–2024) : ⅓ / ⅓ / ⅓ → comptes perdus en 12 mois 95 → 87 %, retraits moyens 14 662 → 14 877 $ → activé
**seulement en compte financé** (`FTMO_FUNDED_PARTIALS=1,2` ; vide = coupé). Messages « objectif partiel +1 R ».

### 🔁 Plan Lucid → FTMO (`npm run lucid-funded`, `npm run ftmo-lucidlike`)

Plan de l'utilisateur : réussir l'évaluation Lucid vite, toucher des retraits Lucid, s'en servir pour payer un compte FTMO
qui doit durer (scaling jusqu'à 2 M$).
- **Lucid financé** : le réglage actuel est le meilleur pour toucher au moins un retrait (85 % en ≤ 60 j, médiane 17 j,
  ≈ 2 700 $ sur 12 mois) ; plus de risque rapporte plus en moyenne mais moins souvent (× 2 : 68 % ; × 3 : 49 %) ; les
  plafonds de journée n'aident pas. Un compte Lucid financé ne dure presque jamais (perte max bloquée à capital + 100 $).
- **FTMO, évaluation « comme Lucid »** : intraday × 2 + journée finie à +2 500 $ ou après 1 perte → 53 / 58 / 76 % de
  réussite (contre 55 / 57 / 73 %), ≈ 25 j plus rapide (`FTMO_EVAL_INTRADAY_MUL=2`, `FTMO_DAY_PROFIT_CAP_PCT=25`,
  `FTMO_MAX_LOSSES_DAY=1`).
- **FTMO financé** : tout le risque × 0,25 (`FTMO_FUNDED_RISK_MUL=0.25`) → comptes en vie à 12 / 24 / 36 mois 15 / 1 / 0 %
  → 100 / 100 / 100 %. **Scaling** (`npm run ftmo-scaling`, règles officielles FTMO nov. 2026 : +25 % tous les 4 mois si
  +10 % de gain net sur la période et ≥ 2 retraits, plafond 2 M$ tous comptes confondus, 90 % pour le trader) : à × 0,25 le
  compte n'atteint jamais +10 % en 4 mois → pas de scaling, ≈ 486 $ / mois pour le trader en moyenne sur 3 ans ; × 0,5 :
  713 $ / mois mais 35 % des comptes en vie à 3 ans ; × 1 : 657 $ / mois, 0 % à 3 ans. (L'ancien calcul « 4 hausses atteintes
  99 % » oubliait la condition des +10 % : faux.) Pour gagner plus : 2 ou 3 comptes identiques à × 0,25 (≈ 970 / 1 460 $ / mois),
  perdus ensemble s'ils le sont.
  **Réglage choisi le 26/11/2026 : × 0,75** (`FTMO_FUNDED_RISK_MUL=0.75`) : en rachetant un challenge après chaque perte
  (réussite 55 %, ≈ 1,7 mois par tentative, 600 $ par tentative ratée), ≈ 1 800 $ / mois en moyenne contre ≈ 486 $ à × 0,25 ;
  compte perdu en ≈ 10 mois en moyenne (27 % encore en vie à 1 an), 42 % des comptes ont au moins une hausse de capital.

### 💼 Portefeuille perso, sans prop firm (`npm run portfolio`)

ETF réels, dividendes inclus (Yahoo, cours ajustés), déc. 2004 → nov. 2026, sans levier, frais 0,1 %, rééquilibrage
mensuel, en euros :

| Portefeuille | €/an | Pire baisse | Pire année | 300 €/mois → |
|---|---|---|---|---|
| Monde (60 % S&P + 40 % hors USA) | 9,8 % | −53 % | −36 % | 320 000 € |
| S&P 500 | 11,5 % | −51 % | −34 % | 438 000 € |
| Nasdaq 100 | 15,3 % | −47 % | −39 % | 791 000 € |
| Tendance 10 mois sur le monde | 10,6 % | −21 % | −17 % | 288 000 € |
| **Cœur + bot (50 % monde, 10 % or, 40 % bot)** | **10,2 %** | **−26 %** | **−14 %** | 299 000 € |
| Bot seul (RSI 2 et Double 7 S&P, croix dorée Nasdaq, tendance et saison or) | 9,3 % | −16 % | −2 % | 252 000 € |

(versé : 79 200 €). Le Nasdaq a eu 20 ans exceptionnels (biais du rétroviseur).

**Compte « Portefeuille perso » dans le bot (`/portefeuille`, `PORTFOLIO=1`, `src/personalPortfolio.js`)** : la
répartition « cœur + bot » tourne comme un compte simulé de `PORTFOLIO_CAPITAL` € (10 000 par défaut), ouvert au premier
passage du bot puis recalculé une fois par jour après la clôture de New York (mêmes règles que la recherche, état dans
`data/portfolio.json`). Messages dans le groupe quand une poche du bot achète ou vend son ETF (8 % du portefeuille
chacune) et au rééquilibrage du mois. Le site l'affiche sous les comptes FTMO et Lucid (valeur, baisse, répartition,
poches, courbe). Argent fictif, pas un conseil financier.

### 🧪 Boucle de test de tout le bot (`npm run selftest`)

Fait tourner le **vrai bot** (`bot.js` chargé sans démarrer) hors ligne : Telegram intercepté, marchés simulés,
horloge simulée, réseau coupé, dossier temporaire — rien n'est envoyé nulle part. Étapes : scénario de 40 jours
(achats / ventes sur l'or, le Nasdaq, le S&P, l'EUR/USD → **un message dans le groupe pour chaque achat et chaque
vente** FTMO et Lucid, signaux refusés par l'IA, réussite, compte financé, retraits, pertes, nouveaux challenges),
36 commandes (admin et membre), tous les boutons atteignables, pannes (groupe refusé, supergroupe, données
indisponibles). `npm run selftest -- --live` ajoute un vrai passage sur les données Yahoo actuelles, sans
publication. La boucle hors ligne fait aussi partie de `npm test`.

### 🔮 Time Machine (`/timemachine`, `npm run mc-build`)

Chances du compte **en cours** (FTMO et Lucid) : 1 000 années simulées, chacune enchaîne des journées de trading
tirées au hasard parmi les vraies journées simulées des stratégies du bot (`src/mcDays.json`, nov. 2024 → nov. 2026,
3 257 trades sur 500 jours ouvrés ; les trades d'une même journée restent ensemble), rejouées avec les mêmes règles
que les backtests, les réglages actuels, en partant de l'**état actuel** du compte (solde, plus haut, meilleur jour,
jours déjà tradés). Ligne « 🔮 » dans `/ftmo` et `/lucid` ; détail (fourchette de délai, causes d'échec) avec
`/timemachine` ; compte financé : part des comptes encore en vie à 3 / 6 / 12 mois. Contrôle : depuis un compte FTMO
neuf, 70 % de réussite (backtest sur la même période : 71 %). Positions ouvertes et IA validatrice non comptées ;
`npm run mc-build` régénère les journées (données de recherche nécessaires). `TIME_MACHINE=0` pour couper.

### 📏 Règle du meilleur jour et taille des trades

Après un très gros jour, la règle du meilleur jour (FTMO 1 étape ≤ 50 %, Lucid ≤ 40 % du gain) oblige à gagner plus
que l'objectif : avec un jour à +7 569 $, il faut 15 138 $ de gain (pas 10 000 $). Le risque qui baisse à l'approche de
l'objectif suit maintenant ce **vrai objectif** (avant : il voyait l'objectif atteint et restait au plancher × 0,4, des
trades de 60 $ qui ne débloquaient jamais le challenge). Historique : réussite inchangée (FTMO 64 / 68 / 82 %, Lucid
63 / 66 / 71 %). Le panneau `/ftmo` affiche « 📏 Règle du meilleur jour : il faut … de gain au total (encore …) ».

Les stratégies **journalières** suivies sont des achats de repli **seulement au-dessus de la moyenne 200 jours** :
quand le Nasdaq, l'or et le S&P passent dessous (novembre 2026), elles ne tradent plus — voulu, c'est ce qui les
protège d'un marché qui baisse. Le compte Lucid, qui ne prend que les journalières, attend alors.

### 📡 Bougies en temps réel : OANDA (`OANDA_TOKEN`)

Par défaut, les bougies viennent de Yahoo Finance, où l'or (future GC=F) est retardé d'environ 10 min. Avec un
**compte démo OANDA** (gratuit, « fxTrade Practice » → « Manage API Access » → jeton) et `OANDA_TOKEN=…` dans le
`.env`, les bougies **intraday** (1 / 5 / 15 min ; 1 h du S&P et de l'EUR/USD, construites sur le 5 min) viennent
d'OANDA en temps réel : `XAU_USD`, `NAS100_USD`, `SPX500_USD`, `EUR_USD` (prix CFD, comme un compte FTMO). Nasdaq et
S&P : seulement la séance de New York (9 h 30 → 16 h), comme l'indice chez Yahoo. Restent sur Yahoo : les bougies
**journalières** (mêmes données que les recherches) et le 1 h de l'or et du Nasdaq (stratégies paper seulement).
Le cours « 30 s après le signal » vient aussi d'OANDA.

- **Changement de source sans faux stop** : le CFD ne cote pas exactement comme GC=F / ^NDX ; au premier passage, le
  bot mesure l'écart (médiane sur les dernières bougies 5 min communes) et décale d'autant les positions ouvertes du
  marché (paper, FTMO, Lucid).
- **Panne OANDA** : passage ignoré (dernières bougies gardées) ; au-delà de 30 min, retour sur Yahoo (avec décalage).
- `/verif` affiche la source de chaque marché et l'âge de la dernière bougie 5 min. `INTRADAY_FEED=yahoo` pour forcer
  Yahoo, `OANDA_ENV=live` pour un compte réel. Volume OANDA = nombre de cotations (pas de contrats) : le VWAP de
  `n_noise` est un peu différent de celui des recherches.

### 🔧 Optimiser le rendement : 7 autres idées (`npm run optimize2`, 26/11/2026)

| Idée | Résultat | Décision |
|---|---|---|
| **Risque selon la marge restante** (compte financé : × marge restante ÷ perte max, entre × 0,25 et × 1) | FTMO financé 24 mois (2009–2026) : retraits **17 052 → 23 768 $**, comptes perdus **99 → 29 %** ; Lucid financé 12 mois : retraits 3 025 → 3 091 $, perdus **100 → 30 %** | ✅ **ajouté aux comptes financés FTMO et Lucid** (`FUNDED_CUSHION=1`) |
| **Deux évaluations Lucid différentes** (une intraday seulement, une journalières seulement) | au moins une réussie < 1 an **92 %** (contre 49 %), délai 34 j (contre 13 j), coût par compte financé **198 $** (contre 279 $) ; ≤ 30 j inchangé (46 %) | à décider (2 comptes Lucid à acheter et suivre) |
| LucidFlex 100K au lieu de 50K | évaluation plus dure (39 % contre 53 % sur nov. 24–26, 49 % contre 61 % sur 2020–26), coût par compte financé 593 $ (prix estimé 230 $) contre 256 $ ; retraits 12 mois 5 140 $ contre 3 025 $ → net ≈ 4 550 $ contre 2 770 $ par compte financé | à confirmer avec le vrai prix |
| Abandonner une évaluation mal partie (sous −750 à −1 500 $) | même réussite, un peu plus d'évaluations achetées | ✘ |
| Objectifs plus longs une fois Lucid financé (1 R, 1,5 R, 2 R, sans) | retraits 12 mois 3 025 $ → 2 977 / 1 574 / 1 687 / 1 022 $ | ✘ |
| Ordre limite sur un repli après une cassure (¼ ou ½ du risque) | 1er essai faussé (exécution dans la bougie de cassure elle-même) ; corrigé : FTMO 42 / 43 / 53 %, Lucid nov. 24–26 53 → 35 % | ✘ |
| Journalières fermées le vendredi soir | FTMO 42 / 47 / 69 → 27 / 30 / 43 % | ✘ (les week-ends rapportent) |

### 🔧 Optimiser le rendement : 7 idées (`npm run optimize`, 26/11/2026)

Même méthode que d'habitude (réussite < 1 an 2009–19 | 2020–26 | nov. 24–26, retenue seulement si rien ne baisse).
Référence de ce banc : FTMO 34 / 43 / 67 %, Lucid 46 / 61 / 53 % (≤ 14 j 25 %).

| Idée | Résultat | Décision |
|---|---|---|
| **Taille selon la corrélation** (× 0,5 si le même groupe — indices US, métaux, devises — est ouvert, ou dès 3 positions) | FTMO **42 / 47 / 69 %** (+2 / +18 / +6 jours médians) ; Lucid moins bien (39 / 46 / 51 %) | ✅ **ajoutée au compte FTMO** (`FTMO_GROUP_SIZING=1`) |
| Prop firms (mêmes stratégies, règles 2026 de sources secondaires) | réussite presque identique partout (44–46 % / 63–64 % / 47–51 %) ; coût par compte financé (catalogue / promo, nov. 24–26) : Lucid 279 / 144 $, Tradeify 339 / 203 $, Topstep 247 $, Apex 359 / 75 $, Take Profit Trader 345 / 207 $ ; sur les longues périodes les abonnements mensuels coûtent 2 à 5 × plus | Lucid reste un bon choix ; Apex seulement pendant ses grosses promos |
| Renfort des gagnants (2e part à +1 R, stop au prix d'entrée), FTMO financé | retraits 12 mois +5 % (15 002 → 15 707 $), comptes perdus inchangés, évaluation −1 point | ✘ trop faible |
| Structure du VIX (VIX / VIX3M) | aucune variante ne fait mieux partout (stress 11 % des jours) | ✘ |
| Risque selon l'heure d'entrée | heures gagnantes instables d'une période à l'autre ; FTMO 28 / 39 / 49 % | ✘ |
| Pas d'action intraday le jour de ses résultats | 53 trades sur 1 039 (−0,01 R contre +0,08 R) ; réussite inchangée | ✘ (sans effet) |
| Or : entrée sur la clôture 1 min au lieu de 5 min (Binance, déc. 2025 → oct. 2026) | total des 6 cassures +34 % → +24 % (g_mom8 +12,5 → +0,1 %) | ✘ |

### 🇬🇧 Messages du bot en anglais (26/11/2026)

Tous les messages Telegram, boutons, images (cartes, comptes, vidéos PnL) et le menu des commandes sont en anglais.
Noms et descriptions des stratégies : `src/strategies.en.json` (par id) ; notes du banc d'essai : `src/verdicts.en.json`.
Commandes anglaises ajoutées (les françaises marchent toujours) : `/chart`, `/history`, `/fund`, `/myportfolio`,
`/game`, `/leaderboard`. Les journaux de la console et la documentation restent en français.

### 🟡 Or et argent en temps réel sans compte : Binance (`BINANCE_FEED=1`, défaut, `src/binance.js`)

OANDA et Capital.com demandent une vérification d'identité. Sans `OANDA_TOKEN`, l'or et l'argent prennent leurs bougies
intraday (1 / 5 / 15 min) sur les **contrats perpétuels publics de Binance** `XAUUSDT` et `XAGUSDT` : données
publiques, **aucun compte, aucune clé, aucune donnée personnelle**, en temps réel (Yahoo : ≈ 10 min de retard).

- **Fidélité** : sur novembre 2026, XAUUSDT suit l'or au comptant à **+7,0 $** près (écart-type 0,64 $), corrélation
  **0,997** des variations 5 min. L'écart avec Yahoo GC=F est mesuré et corrigé au changement de source (positions
  décalées, comme avec OANDA ; dernier écart gardé si Binance tombe). Le site ramène les trades à l'échelle Yahoo.
- **Heures** : Binance cote 24 h/24, 7 j/7 ; les bougies du week-end (vendredi 17 h → dimanche 18 h, New York) et de la
  pause de 17 h sont retirées. Argent : séance de New York seulement, comme avant.
- **Cours d'exécution** (30 s après le signal) : pris chez Binance aussi, même échelle que le signal.
- **Pays / hébergeurs bloqués** (réponse 451 « restricted location », ex. certains clouds) : Yahoo tout de suite,
  nouvel essai toutes les 30 min. Coupure d'une source qui marchait : passage ignoré 10 min, puis Yahoo.
- Indices (Nasdaq, S&P, Dow, Russell) : pas de contrat équivalent → Yahoo. `npm run binance-check` dit si Binance est
  joignable depuis la machine du bot et l'écart avec Yahoo ; `/verif` affiche la source de chaque marché.

### ⏱ Exécution « comme en vrai » (`FILL_DELAY_SEC`, 30 s par défaut)

Les comptes FTMO et Lucid ne sont plus remplis au prix exact du signal : le bot attend **30 secondes** (le temps qu'un
vrai bot reçoive le signal et envoie l'ordre) puis prend le cours de ce moment-là (dernière bougie 1 min de Yahoo,
même source que les signaux). Concerne les **entrées** et les **sorties sur signal** (ordres au marché) ; les **stops**
et objectifs, posés à l'avance chez le courtier, restent exécutés au niveau. Le stop garde son niveau : la taille est
recalculée sur la nouvelle distance, et si le cours a déjà dépassé le stop pendant le délai, le trade n'est pas pris
(« signal manqué » dans le panneau). Le message d'ouverture affiche l'écart : « Entrée $4002.00 (signal $4000.00, 2.00
contre toi) ». Marché fermé ou cours indisponible : prix du signal. `FILL_DELAY_SEC=0` pour couper.

### 🤖 IA validatrice (`npm run ai-train`, `src/aiFilter.js`, `FTMO_AI`)

Pour chaque signal du compte FTMO, un modèle (régression logistique, entraîné sur ≈ 13 000 trades des stratégies du
compte) estime la chance que le trade soit gagnant. Il utilise uniquement ce qui est connu à l'entrée : forme récente
de la stratégie et du marché, distance du stop, heure, jour, tendance, élan et volatilité du marché, VIX. Le seuil
refuse ≈ 20 % des signaux.

| Test (modèle entraîné sans voir la période) | Sans IA | IA, 20 % refusés |
|---|---|---|
| 2020–2026 (entraîné 2009–2019) | 46 % | 55 % |
| nov. 2024 → nov. 2026 | 44 % | 88 % |
| 2017–2019 (entraîné 2009–2016) | 50 % | 42 % ✘ |
| Glissant année par année | — | meilleurs trades gardés **10 années sur 15** |

Résultat encourageant mais pas garanti (2017–2019 ✘). **`FTMO_AI=block` (défaut, à la demande)** : les signaux sous le
seuil ne sont pas pris (message « 🤖 signal refusé par l'IA »), les trades pris portent « ✅ validé · chances estimées
62 % » et `/ftmo` fait le bilan. **Bilan des refusés** (`/ftmo` → « 🤖 Refusés par l’IA ») : chaque signal refusé est gardé
avec la taille qu'il aurait eue ; son trade paper donne ce qu'il aurait fait (« ✅ l’IA a eu raison » si le total est
négatif), latent au cours actuel s'il est encore ouvert. `FTMO_AI=observe` : avis seulement, rien n'est bloqué ; `FTMO_AI=off` : sans IA. Ré-entraîner : `npm run ai-train`.

### Risque qui baisse à l'approche de l'objectif (`npm run ftmo-protect`, `FTMO_SIZING=objectif : dégressif doux`)

**Retiré par défaut depuis le 23/11/2026** : `FTMO_SIZING=plusieurs positions → moins` (risque ÷ 2 seulement avec 2
positions déjà ouvertes, taille normale sinon). Réussite < 1 an (2009–19 / 2020–26 / nov. 24–26) : FTMO 58 / 54 / 71 %
en 87 j médians (contre 64 / 68 / 82 % en 123 j avec le dégressif), Lucid 57 / 71 / 100 % en 80 j (contre
63 / 66 / 71 %). Plus rapide, mais FTMO réussit moins souvent. Pour le remettre : `FTMO_SIZING=objectif : dégressif doux`.

Risque de chaque trade × (1 − 0,75 × avance vers l'objectif), au moins × 0,4 (à +5 % sur +10 % : × 0,625 ; à +8 % :
× 0,4), en plus de « plusieurs positions → moins ». Protège le gain acquis contre la perte du jour de 3 %. Challenge
1 étape, réussite en moins d'un an :

| Réglage | 2009–2019 | 2020–2026 | nov. 2024 → nov. 2026 |
|---|---|---|---|
| avant (risque fixe) | 26 % (53 j) | 30 % (48 j) | 40 % (34 j) |
| **dégressif doux** | **37 %** (94 j) | **46 %** (113 j) | **44 %** (47 j) |

Plus de réussite, mais plus lent : la fin du parcours se fait à risque réduit. La légende `/ftmo` affiche la réduction
en cours.

### FTMO ou Lucid Trading ? (`npm run lucid-compare`)

Les 25 stratégies du compte FTMO rejouées sous les règles de chaque société (sources secondaires 2026, à vérifier) :
LucidFlex = micro-futures CME en contrats entiers, pas de perte du jour, **perte max suiveuse en fin de journée de
2 000 $ (50K) / 3 000 $ (100K)**, objectif +6 %. Phase financée 12 mois au plus (FTMO 80 %, prix remboursé ; Lucid 90 %,
versement par cycle de 5 jours gagnants). Réglage choisi sur 2009–2019, vérifié ensuite :

| Société | Réglage | Réussite < 1 an 2009–19 / 2020–26 / nov. 24–26 | Gain net moyen par challenge 2020–26 |
|---|---|---|---|
| **FTMO 1 étape 100K** | réglage du bot (risque qui baisse) | 37 % / **46 %** / 44 % | **+1 113 $** |
| FTMO 2 étapes 100K | risque × 0,75 | 44 % / 33 % / 27 % | +1 016 $ |
| LucidFlex 50K | risque × 1 (1 micro minimum) | 13 % / 11 % / 21 % | −67 $ |
| LucidFlex 100K | risque × 0,75 | 11 % / 9 % / 17 % | −171 $ |

→ **FTMO 1 étape** : l'absence de perte du jour chez Lucid ne compense pas une perte max 3 à 5 fois plus serrée
(presque tous les échecs Lucid viennent de la perte max). À risque × 0,5 (0,75 % journalières, 0,25 % intraday), le
challenge FTMO réussissait plus souvent (59 % contre 30 % en 2020–2026) avant la règle du risque qui baisse.

### 2e recherche : retour à la moyenne dans la tendance (`npm run ftmo-mr`, `src/meanrev.js`)

La seule stratégie qui passait (`x_rsi2`) est un retour à la moyenne court dans la tendance : 5 variantes testées en 5 min,
15 min et 1 h, or et Nasdaq (tendance de l'unité supérieure : 1 h pour 5 / 15 min, jour pour 1 h ; stop 1,5 ATR).

| Stratégie | Réussite FTMO < 6 mois, risque 1 % (tout / période récente) | |
|---|---|---|
| **`m_bb@5m`** : clôture sous la bande de Bollinger basse dans la tendance, sortie à la moyenne 20 (or 5 min) | **73 % / 53 %** | ✅ active |
| **`m_ibs`** : clôture dans les 15 % bas de la bougie, sous l'EMA 20, dans la tendance (or 15 min) | **71 % / 48 %** | ✅ active |
| `m_rsi2x` : RSI 2 < 10 + clôture basse (or 15 min) | 35 % / 34 % | ✅ active (diversification) |
| `x_rsi2` (rappel, or 5 min) | 72 % / 43 % | ✅ active |
| `m_vwap` (écart au VWAP, or 5 min) | 51 % / 61 % | non retenue sur la période de choix |
| Les mêmes en 1 h, ou sur le Nasdaq (60 jours en 5 / 15 min, 2 ans en 1 h) | 0 % | trop lent ou pas assez de données |

**3e recherche (`npm run ftmo-gold`)** : 5 nouveaux signaux sur l'or 5 et 15 min. Retenues : **`m_wr@5m`** (Williams %R
sous −95 dans la tendance, sortie au-dessus de −30 : 67 % de réussite seule, 27 jours médians, récent 48 %) et
**`m_keltner@5m`** (clôture sous EMA 20 − 2 ATR, sortie à l'EMA 20 : 21 % seule, mais le portefeuille FTMO passe de 53 à
**59 %** sur la période récente). Rejetées : CCI, stochastique rapide, « deux plus bas plus bas », et tout en 15 min.
Les deux sont actives sur l'or ; seule `m_keltner` est ajoutée au compte FTMO (`m_wr` accélère mais baisse un peu la réussite).

**Portefeuille des 4 sur un seul compte** (période 2020–2026, challenges lancés chaque semaine) :
risque 0,5 % par trade → **80 % de réussite, 42 jours médians** (période récente 53 %) ; 0,75 % → 72 % (27 j) ;
1 % → 64 % (20 j, plus d'échecs sur la perte du jour). Le compte FTMO simulé suit donc ces 4 stratégies à **0,5 %**.

### Nasdaq (`npm run ftmo-nas`) — rien ne passe avec les données gratuites

Données disponibles gratuitement : ^NDX journalier depuis 1985, NQ=F en 1 h sur 2 ans, en 5 / 15 min sur 60 jours seulement.
- **Journalier** (retours à la moyenne « Connors » : IBS, RSI cumulé, Double 7, RSI 2, 3 jours de baisse, repli de 5 %, %b,
  début de mois, mardi, pic de VIX ; stop d'origine et stop serré 1,5 ATR) : espérance positive pour plusieurs
  (repli de 5 % +0,26 R, pic de VIX +0,21 R, RSI cumulé +0,16 R en 2010–2026), mais **moins de 2 trades par mois** :
  0 % de challenges réussis en moins de 6 mois, même à 1,5 % de risque et en portefeuille.
- **1 h** (famille de retour à la moyenne) : 0 à 21 % de réussite, rien de retenu.
- **Intraday sur 2 ans** (QQQ en bougies 1 min via l'API Polygon, clé gratuite, `src/polygon.js`, agrégées en 5 min,
  15 min et 1 h ; 17 stratégies intraday : famille de retour à la moyenne, 9 scalps, formation TradingView) : **aucune ne passe
  choix puis vérification**. Plusieurs font de bons chiffres sur la 2e année seulement (ex. 3 bougies de baisse en 15 min,
  momentum de la dernière demi-heure, cassure des 5 premières minutes) mais perdaient sur la 1re : trop dépendant de la période
  pour être retenu. **Ces 3-là sont actives « à l'essai » sur le compte Nasdaq du bot** (`m_down3` 15 min, `x_lasthalf`,
  `x_orb5` 5 min ; pas sur le compte FTMO) pour voir en direct si elles tiennent. Clé : variable `POLYGON_API_KEY` (ou injectée par l'environnement), en-tête `Authorization: Bearer`.

### Nasdaq : effet de nuit au format FTMO (`npm run ftmo-night`)

25 ans de ^NDX (clôture → ouverture), chaque nuit = un trade, taille au risque sur un stop de 1 à 2 %, coûts d'un CFD
(0,003 % par côté + financement 6 %/an par nuit), filtres testés : aucun, moyenne 200 j, moyenne 20 j, VIX < 25.
Le financement de nuit mange presque tout l'avantage : **+0,01 à +0,02 R par nuit**, **3 à 16 % de challenges réussis**
en moins de 6 mois (13 % pour le réglage choisi sur 2000–2015, vérifié sur 2016–2026). Non retenu pour le compte FTMO.

Sources des règles : pages de comparatifs 2026 (ex. propfirm-escape-pod, tradetanto) ; le levier FTMO n'a pas été confirmé
(réglable avec `FTMO_LEVERAGE`).

## 🎛 Dans le groupe : boutons et images

Tout se passe dans le groupe Telegram, avec des **boutons sous les messages** que tous les membres peuvent utiliser.
Les images sont dessinées par le bot lui-même (thème sombre, police DejaVu pré-rendue dans `src/font-data.json`,
aucune dépendance à installer).

- **Panneau `/menu`** (et le graphique publié chaque jour) : une image qui **change sur place** quand on appuie sur les boutons.
  - 🥇 Or / 🇺🇸 Nasdaq pour changer de marché.
  - 📈 Portefeuille : courbes de toutes les stratégies avec la légende dans l'image.
  - 🏆 Classement : barres de gain / perte de chaque stratégie.
  - 📍 Positions : positions ouvertes avec entrée, stop et gain latent.
  - 🕯 Cours : bougies 1 jour ou 1 heure.
  - 🕰 Historique : **les trades réellement pris par le bot** sur le marché (plus récents d'abord, 10 par page), avec
    la clôture, la stratégie, le sens, l'entrée → la sortie, le résultat en % et en $, et un bouton 🧾 par trade.
  - 🏦 Compte FTMO / 🧾 Trades FTMO : état du compte FTMO simulé et ses trades (résultat en % du compte).
  - 📚 Stratégies : liste, puis la fiche de chacune (description, chiffres, courbe, position), avec un bouton « Tester sur l'historique ».
- **Sous chaque ouverture / clôture** : 🧾 carte du trade (résultat, entrée, sortie, stop, durée, cours pendant le trade),
  🕯 cours avec les niveaux (entrée, stop, objectif, sortie), ℹ️ fiche de la stratégie, 🎛 menu.
- **Sous le bilan** : graphique, classement, positions.
- **Résumé du jour** : les trades des stratégies de scalp (bougies 1, 5 et 15 min) ne sont pas publiés un par un mais dans
  **un seul message par jour** à `DIGEST_HOUR_UTC` (21 h UTC, après la clôture de New York) : trades, % gagnants et gain par
  marché et par stratégie, positions ouvertes, état du compte FTMO simulé. Chaque trade est aussi publié au moment où il s'ouvre et se ferme (`TRADE_MESSAGES=1`, par défaut ; 0 = résumé seul).
  Avec `DIGEST_ALL=1` (par défaut), les stratégies journalières y sont aussi (clôtures et nouvelles positions) : plus aucun
  message par trade ; `DIGEST_ALL=0` pour ne regrouper que le scalp.
- **🎯 Pronostic du jour** (jeu entre membres, sans argent) : chaque jour de semaine à `GAME_HOUR_UTC` (13 h UTC par défaut),
  le bot publie le cours de l'or et du Nasdaq avec les boutons ▲ Hausse / ▼ Baisse. On vote pendant `GAME_VOTE_HOURS` heures
  (vote modifiable). Au jour de bourse suivant, même heure, le bot compare les cours, donne 1 point par bonne réponse, publie
  le résultat et le classement, puis relance un tour. `/classement` affiche le tableau des points, `/jeu` l'état du tour.
  Prénoms et points sont gardés dans `data/game.json`, sur le serveur du bot uniquement.

## 🖥 Interface en direct (site, catégorie « Bot »)

À chaque passage (au plus toutes les 15 s), le bot envoie son état (`src/livePush.js` : comptes FTMO et Lucid,
positions avec entrée / SL / TP, derniers trades, refus de l'IA) à la fonction Supabase `bot` ; la catégorie « Bot » de
marches-eight.vercel.app l'affiche en direct avec des graphiques TradingView (Lightweight Charts). Clé d'écriture
générée par le bot au 1er envoi (`data/bot-push-key.json`). `/interface` donne le lien ; `LIVE_PUSH=0` coupe l'envoi.

## 🎬 Vidéos PnL (`/video`, `src/pnlVideo.js`, `src/videoBot.js`)

**Sur ta vidéo** (admin) : envoie une vidéo au bot en privé (ou avec la légende `/video` dans un groupe ; `/video dernier`
pour le dernier trade) → il demande le trade et renvoie **ta vidéo avec la PnL card transparente par-dessus** (textes
avec ombre, bougies, niveaux ; format vertical / horizontal / carré, durée jusqu'à 30 s et son gardés ; 20 Mo au plus).
Signature en bas de la carte : `/signature @nom` (ou `VIDEO_HANDLE`, défaut `@realzigg` ; `/signature aucune` pour la
retirer) ; la mention « DÉMO » reste dans l'en-tête (compte simulé).

`/video` (admin) : choix d'un des 10 derniers trades clôturés des comptes FTMO / Lucid, puis du fond → le bot envoie
une vidéo verticale 1080×1920 (≈ 7 s) : carte animée dessinée par le moteur d'images du bot sur les **vraies bougies**
du marché (Yahoo : 5 min, 15 min, 1 h ou 1 jour selon la durée et l'ancienneté du trade), P&L qui compte, entrée, stop,
zone de gain, sortie. Fonds : Uni, Grille animée, Particules, ou **ta propre vidéo** (envoie-la au bot avec la légende
`/fond nom`, 20 Mo au plus, 10 fonds ; `/fonds` pour la liste et la suppression). Bouton « 🎬 Vidéo » sous chaque
clôture du compte FTMO. Encodage : `ffmpeg-static` (installé par `npm install`) ; sans ffmpeg, la carte est envoyée en
image.

## Commandes Telegram

> `/export` (admin) : envoie un fichier `stats-bot-AAAA-MM-JJ.json` avec les comptes FTMO / Lucid, les trades paper,
> les refus de l'IA et l'état de l'adaptation (sans aucun secret), à transmettre pour une analyse.

| Commande | Rôle |
|---|---|
| `/menu [or\|nasdaq]` | 🎛 Panneau interactif (images qui changent avec les boutons) |
| `/graphique [or\|nasdaq]` | 🕯 Cours en bougies |
| `/jeu` · `/classement` | 🎯 Pronostic du jour · 🏆 points des joueurs |
| `/pronostic` | (admin) lance un tour du jeu tout de suite |
| `/reset [ftmo\|lucid] ok` | (admin) ♻️ comptes simulés remis à zéro, stats gardées |
| `/nasdaq` | Bilan du Nasdaq 100 |
| `/gold` | Bilan de chaque stratégie (valeur du compte, trades, % gagnants, position en cours) |
| `/portfolio` | Graphique de l'évolution du portefeuille depuis le lancement |
| `/historique [or\|nasdaq\|sp500\|eur\|ftmo]` | Historique des trades pris par le bot (ou par le compte FTMO) |
| `/simulation [or\|nasdaq] [année]` | Simulation des stratégies actives sur l'historique des cours (gains réinvestis), avec graphique |
| `/strategies` | Description des stratégies actives |
| `/backtest [jours]` | Backtest récent sur Coinbase (90 jours par défaut, 365 max) |
| `/bilan` | Publie le bilan sur le canal maintenant |
| `/testcanal` | Message de test sur le canal |
| `/settings` | Paramètres actifs |
| `/pause` / `/resume` | Coupe / relance les publications (le paper trading continue) |

## Ce dont le bot a besoin

| Besoin | Pourquoi |
|---|---|
| Un hébergement allumé 24h/24 (ex : Bot-Hosting, serveur **Node.js**) | vérifier les stops toutes les 3 min |
| Node.js 20 ou plus | faire tourner le code |
| Token du bot (@BotFather) + canal / groupe Telegram où le bot peut publier | publier les trades |
| Accès internet à Coinbase / Kraken | prix de l'or et EUR/USD (gratuit, sans clé) |
| ~100 Mo de RAM, quelques Mo de disque | mémoire des positions |

Les stratégies journalières tradent peu : quelques trades par mois au total. C'est normal.

Pour trader un jour en **argent réel**, il faudrait en plus un compte chez un broker avec API pour l'or
(CFD XAU/USD, ou PAXG sur un exchange), des clés API, du capital et des limites de risque. Ce n'est pas branché.

## Installation

```bash
git clone https://github.com/OffNorth/idk.git && cd idk
npm install
cp .env.example .env   # renseigner TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID, ALLOWED_TELEGRAM_USER_IDS
npm start
```

Au démarrage, la console affiche `✅ Canal « … » : publication autorisée.` puis `Bot @… démarré.`

Sur **Bot-Hosting** : serveur de type **Node.js** (pas Java), fichier de démarrage `bot.js`, `.env` créé dans *Files*,
puis *Restart*. Le serveur gratuit doit être renouvelé tous les 4 jours.

### Mode secours : GitHub Actions
`.github/workflows/scanner.yml` (« Paper trading or ») fait un passage toutes les 10 min sur les serveurs de GitHub,
sans les commandes Telegram. À n'activer **que si le bot ne tourne pas ailleurs**, sinon les trades sont publiés en
double. Secrets à créer : `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHANNEL_ID`.

## Réglages (`.env`)

| Variable | Défaut | Rôle |
|---|---|---|
| `GOLD_STRATEGIES` | `season,seasonplus,golden,trendmix,sma200,mom12_1,mom12,tsmom,high52,macd@1d,hold` | Stratégies actives (`id` ou `id@1h/6h/1d`, ou `all`) |
| `NAS_STRATEGIES` | `golden,mom12_1,macro,trendmix,mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,hold` | Stratégies actives sur le Nasdaq |
| `GAME` | 1 | Pronostic du jour dans le groupe (0 = désactivé) |
| `GAME_HOUR_UTC` | 13 | Heure d'ouverture des tours (UTC, jours de semaine) |
| `GAME_VOTE_HOURS` | 3 | Durée des votes (heures) |
| `ALLOWED_TELEGRAM_USER_IDS` | (vide) | IDs autorisés pour `/bilan`, `/settings`, `/pause`, `/resume`, `/testcanal`, `/backtest`, `/pronostic` ; boutons et autres commandes ouverts à tous |
| `GOLD_START_CAPITAL` | 1000 | Capital de départ de chaque stratégie (gains réinvestis) |
| `GOLD_POSITION_PCT` | 100 | Part du capital misée à chaque trade (%) |
| `CHART_HOURS` | 24 | Graphique du portefeuille sur le canal (0 = jamais) |
| `GOLD_FEE_PCT` | 0.05 | Frais / spread par côté (%) |
| `CHECK_INTERVAL_MINUTES` | 3 | Fréquence de vérification |
| `SUMMARY_HOURS` | 4 | Bilan sur le canal (0 = jamais) |

## Structure

```
bot.js             Bot Telegram + passage toutes les CHECK_INTERVAL_MINUTES
once.js            Un seul passage (GitHub Actions / cron)
backtest.js        Backtest récent (Coinbase) en console
research.js        Banc d'essai complet (or : archive Binance · nas100 : Yahoo Finance), choix / vérification
scalp.js           Banc d'essai du scalp (1 / 5 min, plusieurs niveaux de frais)
nas-intraday.js    Test des 3 stratégies intraday NAS100 (60 dernières séances)
src/gold.js        Moteur de paper trading multi-unités de temps + backtest
src/strategies.js  Toutes les stratégies (guides, classiques, maison) + référence
src/indicators.js  EMA, SMA, RSI, ATR, Bollinger, MACD, Donchian, Supertrend, PVT, chandeliers, sessions…
src/history.js     Téléchargement / cache de l'archive Binance, agrégation 6 h / 1 j
src/yahoo.js       Données Yahoo Finance (Nasdaq 100 et autres indices)
src/cycle.js       Un passage : trading + bilan + graphique
src/portfolio.js   Graphique du portefeuille en direct et historique simulé (par marché)
src/intraday.js    Indicateurs et stratégies intraday NAS100 (VWAP, range d'ouverture, sweep…)
src/markets.js     Marchés : or (Coinbase/Kraken) et Nasdaq 100 (Yahoo), stratégies, frais, financement
src/chart.js       Rendu PNG des courbes (sans dépendance)
src/interactive.js Boutons sous les messages : panneau /menu, cartes des trades, fiches
src/cards.js       Images : cours avec niveaux, carte de trade, fiche de stratégie, classements, positions
src/draw.js        Moteur d'images PNG (formes lissées, texte avec vraie police) sans dépendance
src/font-data.json Police DejaVu Sans pré-rendue (scripts/make-font.py)
src/game.js        Jeu « Pronostic du jour » (votes, résolution, classement)
src/catalog.js     Catalogue des stratégies : famille, verdict du banc d'essai, résultat
src/aux.js         Séries externes (taux, dollar, argent, SOX, autre marché) pour certaines stratégies
src/channel.js     Publication Telegram
src/format.js      Messages Telegram
src/store.js       Fichiers JSON du dossier data/
src/config.js      Lecture du .env
```


### 🛑 Prop firms : limite du risque total ouvert (`ONLY=45 npm run lucid-ideas3`, 02/12/2026)

Après la journée du 02/12 (Nasdaq et argent achetés à 5 min d'écart, stoppés ensemble : Topstep perdu, MFFU à 83 % de sa
perte max), test d'un plafond du risque cumulé des positions ouvertes (`maxOpenRiskUsd` dans `runPhase` : la nouvelle
position est réduite pour tenir, ou pas prise). Nov. 24–26, rachat après chaque échec, 1er compte financé :
- **Sans plafond (réglage actuel)** : 96–99 % financés ≤ 30 j, médiane 6–8 j, 2,0–2,7 évaluations achetées par compte.
- **Plafond 1 250–1 500 $** : 88–94 % ≤ 30 j, médiane 11–13 j, 0,1–0,3 évaluation de moins (Bulenox 1,96 → 1,73).
- **Plafond 1 000 $** : 81–87 %, 14–15 j ; **750 $** : 70–74 %, 20–21 j ; **500 $** : ≈ 40 %, 35–44 j.
- Risque × 4 ou × 3 au lieu de × 5 : même tendance (moins d'échecs, plus lent).
Conclusion : le plafond évite quelques échecs mais double le temps pour être financé. Objectif « vite » : non retenu,
réglage actuel gardé. Limite du banc d'essai : le pire moment est vérifié trade par trade, pas pour deux positions
ouvertes ensemble ; les échecs sont donc un peu sous-estimés sans plafond.


### 🔎 7 nouvelles idées (`python3 scripts/newstrats-screen.py`, 02/12/2026)

Intraday QQQ / SPY 1 min (choix nov. 24–25 | vérification nov. 25–26), R par trade frais compris ; journalier ^NDX / ^GSPC
(1990–2009 | 2010–19 | 2020–26) :
- **Gap-and-go** (écart d'ouverture ≥ 0,3–0,8 %, 1re bougie de 15 min dans le même sens, stop à l'autre bout) : **QQQ
  positif les deux années** (≥ 0,3 % → clôture +0,20 / +0,09 R ; ≥ 0,5 % → 2 R +0,18 / +0,08 R ; ≥ 0,8 % → 2 R +0,26 /
  +0,09 R ; 45 à 90 trades par an), SPY instable. À tester sur les comptes.
- **Fin de mois** (avant-dernier jour → 3e jour ouvré) : positif sur les 3 périodes, Nasdaq +0,51 / +0,33 / +0,45 % par
  trade (contre ≈ +0,25 / +0,28 / +0,34 % pour 5 jours quelconques), S&P +0,29 / +0,20 / +0,35 % (≈ +0,09 / +0,18 / +0,22 %).
  Effet connu, petit mais régulier. À tester sur les comptes et le portefeuille perso.
- **Jour de Fed** (clôture veille → clôture) : Nasdaq +0,16 / +0,34 % (2010–19 / 2020–26) contre +0,06 / +0,07 % un jour
  quelconque ; S&P plus faible. Peu de trades (8 par an).
- Perdants ou instables : retour sur le VWAP en tendance, cassure du plus haut / bas de la veille (+0,28 puis −0,09 R),
  momentum de la dernière demi-heure (négatif partout), dérive avant la Fed en intraday, veille de jour férié (Nasdaq).


### 🌐 Mêmes idées sur tous les marchés des prop firms (`python3 scripts/newstrats-markets.py`, 02/12/2026)

37 marchés intraday (indices, métaux, énergie, obligations, 7 devises, Bitcoin, 18 actions FTMO ; séance de New York,
seuils en fraction de l'amplitude journalière, frais 0,04 R) et 46 séries journalières (fin de mois et jour de Fed, en
excès sur une détention quelconque). Résultat complet : `docs/newstrats-markets-2026-12-02.txt`.
- **Intraday : 21 réglages positifs sur les deux moitiés sur 148 essayés, soit moins que le hasard (≈ 1 sur 4 attendu).**
  Avec des seuils adaptés à la volatilité, le gap-and-go du Nasdaq n'est plus stable (−0,13 / +0,01 R ; −0,02 / +0,07 R).
  Les plus nets (2 ans seulement) : gap-and-go TSLA (+0,20 / +0,29 R ; 2 R : +0,30 / +0,28 R), gaz naturel 2 R
  (+0,23 / +0,11 R), cassure de la veille GBP/USD (+0,17 / +0,07 R).
- **Fin de mois : faible une fois retiré le gain normal du marché** (Nasdaq +0,22 / +0,00 / +0,07 % ; S&P −0,02 % sur 2010–19).
- **Jour de Fed : excès positif sur 2010–19 et 2020–26 pour la plupart des actifs** (Nasdaq +0,10 / +0,27 %, S&P +0,07 /
  +0,05 %, or +0,08 / +0,07 %, devises contre le dollar), cohérent avec la baisse du dollar ces jours-là ; 8 jours par an.
Conclusion : rien d'assez solide pour les comptes, sauf peut-être le jour de Fed sur le Nasdaq (à tester sur un compte).


### 🏦 Jour de Fed sur les comptes (`ONLY=46 npm run lucid-ideas3`, 02/12/2026) : rien d'ajouté

Nasdaq acheté à la clôture de la veille d'une annonce de la Fed, revendu à la clôture du jour (stop 1,5 ou 3 %) : 141 jours
depuis 1985, 59 % gagnants, +0,30 % en moyenne. Ajouté aux comptes : **prop firms inchangées** (une évaluation dure 6 à 8 jours,
il n'y a que 8 jours de Fed par an : presque aucune ne le voit), **Lucid inchangé** (32 / 31 / 69 % → 30–32 / 29–33 / 69 %, selon
le stop et le risque), **FTMO un peu mieux mais sans lien avec la taille** (7 / 16 / 27 % → 8 / 18 / 33 % pour tous les réglages,
risque × 1 ou × 2 : l'effet vient surtout des jours de trading en plus, pas du gain du trade). Pas assez pour l'ajouter.
Résultat complet : `docs/fedday-accounts-2026-12-02.txt`.


### 🎲 Monte Carlo des comptes prop firms (`PATHS=1000 ONLY=47 npm run lucid-ideas3`, 03/12/2026)

1 000 historiques de 200 jours ouvrés par compte, fabriqués en recollant des blocs de 5 jours tirés au hasard dans nov. 24 →
nov. 26 (jours entiers : les trades d'un même jour restent ensemble), réglage actuel, rachat après chaque échec. Résultat
complet : `docs/montecarlo-propfirms-2026-12-03.txt`.
- **1re évaluation réussie : seulement 36–51 %** (Bulenox 51 %, Apex et Tradeify 42 %, MFFU 40 %, Topstep 36 %) ; le reste échoue.
- **Mais financé quand même en ≤ 30 j dans 96–99 % des cas** (médiane 5–10 jours) grâce au rachat : 1 à 2 évaluations
  achetées en médiane, **90 % des cas ≤ 4–5, jusqu'à 9–14 dans les pires tirages**.
- **Coût médian pour être financé : Bulenox 19 $, Topstep 98 $, Apex 120 $, MFFU 184 $, Tradeify 198 $** ; 90 % des cas : 76 à 495 $.
- **Bulenox « top 6 » nettement moins bon** : 27 % de 1re réussite, financé ≤ 30 j 46 % (≤ 60 j 74 %), 5 % jamais financé en 120 j,
  médiane 31 jours, 3 évaluations (57 $, 90 % des cas ≤ 133 $) : moins de trades et surtout de l'or, donc plus lent.
Limite : le rééchantillonnage ne crée pas de régimes de marché absents des 2 ans de données ; si ces 2 ans étaient favorables,
les résultats le sont aussi. Il ne couvre que l'évaluation, pas les retraits une fois financé.


### 🐺 Stop suiveur « Infinite RR » de la fiche MT5 (`ONLY=48 npm run lucid-ideas3`, 03/12/2026) : rien d'ajouté

Fiche `mt5-trading` (Babata V6.6) : point mort à +2 R, puis stop derrière les plus bas / hauts des dernières bougies, sans objectif.
Rejoué sur les 13 stratégies Nasdaq / argent / indices des prop firms (liste d'origine reconstituée à l'identique : 6 278 trades),
nov. 24–26, réglages actuels de chaque firme, rachat après chaque échec :
- **Trade par trade** : gagnants 60 % → 50 %, gain moyen +0,07 → +0,05 R, total +201 → +156 R ; meilleur trade +1,0 → +5,6 R (le
  « 1:10 » de la fiche n'existe pas ici, +5,6 R au plus) mais pas assez pour compenser les gains coupés plus tôt.
- **Comptes** : Bulenox 1,96 → 2,44 évaluations achetées, Apex 2,30 → 2,71, Tradeify 2,40 → 2,74 (même vitesse, plus d'échecs) ;
  **Topstep financé ≤ 30 j 96 → 66 % (2,65 → 5,07 évaluations), MFFU 96 → 71 % (2,29 → 4,40)**. +1,5 R ou 6 bougies : pareil.
- Point mort à +1 R avec objectif gardé : identique à l'actuel. Le stop suiveur déjà actif sur FTMO (dès +2 R, 1 R du meilleur
  cours) reste le seul à avoir aidé, parce qu'il garde les objectifs.


### 💼 Monte Carlo du compte financé (`PATHS=1000 ONLY=49 npm run lucid-ideas3`, 03/12/2026) : le financé est le point faible

1 000 années synthétiques (blocs de 20 jours tirés dans 2010–2026), 11 stratégies journalières, risque × 3 puis × 1 après le 1er retrait,
règles de retrait propres à chaque firme. Compte perdu dans l'année : Bulenox 70 %, Topstep 88 %, Apex 76 %, **Tradeify 100 %**, MFFU 78 %.
1er retrait ≤ 60 j : 8 % (Bulenox) à 34 % (Topstep, MFFU) ; gagné dans l'année (part du trader) : médiane 0 $ partout, moyenne 0,6–3,2 k$.
Net la 1re année après coût des évaluations : médiane légèrement négative. Détail : `docs/montecarlo-funded-2026-12-03.txt`.

### 📈 Tesla et gaz naturel en paper : gap-and-go (`n_gapgo`, bot v5.71)

TSLA +0,21 / +0,20 R par trade (28 / 32 trades, an 1 / an 2), UNG +0,14 / +0,01 R (53 / 68). Suivi en paper seulement, aucun compte.

### 🏆 Tesla (gap-and-go) ajouté au Top 6 FTMO (`ADD_TSLA=1 ONLY=37 npm run lucid-ideas3`, 03/12/2026)

+60 trades en 2 ans (levier action 1:5, risque 0,375 %). FTMO top 6, nov. 24–26 : réussite < 1 an 40 → 55 %, délai médian 91 → 84 j ;
financé ≤ 60 j 1 → 3 % (toujours très lent : le compte principal fait 62 %). 2009–26 inchangé (pas de données Tesla avant 2024).
Seulement FTMO : pas de futures Tesla chez Lucid / Bulenox. Petit échantillon (60 trades, 1 seule période).

### 🔧 Stop plus serré sur g_asiabrk (`node scripts/asiabrk-stop.js`, 04/12/2026) : pas retenu

Or au comptant 2009–26, trois tranches, R par trade : stop = range entier (actuel) +0,014 / +0,057 / +0,009 ; plafonné à 4 ATR +0,045 / +0,064 / +0,003 ;
3 ATR −0,005 / +0,117 / −0,044 ; 2 ATR −0,068 / +0,089 / −0,100 ; 1,5 ATR et 1 ATR négatifs sur 2 tranches. Les gagnants chutent de 40 % à 6–25 %.
Le risque par trade étant fixé en % du compte, un stop plus serré ne réduit pas la perte d'un trade perdu (−924 $ le 04/12 = le risque alloué),
il en fait seulement perdre plus souvent. Rien changé.

### 📉 Risque par trade des prop firms : 2 % → 1,5 % (`KS=5,4.375,3.75,3.125 NOCAP=1 ONLY=45 npm run lucid-ideas3`, 04/12/2026)

× 5 ≈ 2 % du compte par trade, × 3,75 ≈ 1,5 %. Financé ≤ 30 j / médiane / évaluations achetées : Bulenox 99 % · 6 j · 1,96 → 95 % · 8 j · 1,81 ;
Topstep 96 % · 8 j · 2,65 → 95 % · 10 j · 2,19 ; Apex 99 % · 6 j · 2,30 → 96 % · 8 j · 1,99 ; Tradeify 99 % · 6 j · 2,40 → 96 % · 8 j · 1,99 ;
MFFU (réglage actuel × 4) 96 % · 8 j · 2,65 (× 5) → 95 % · 10 j · 2,19. Pas appliqué (en attente de la décision de l'utilisateur).

### 🛡️ Risque du compte financé × 1 / 0,67 / 0,5 / 0,33 (`FM=… PATHS=300 FIRM=Bulenox,Topstep,Apex ONLY=49 npm run lucid-ideas3`, 04/12/2026) : idée 1, pas encore appliquée

300 années synthétiques par ligne (± 3 points). Réglage actuel = × 1 (risque × 3 puis × 1 après le 1er retrait).
Compte perdu dans l'année / retrait médian dans l'année / net 1re année (médiane, part perdante) :
- Bulenox : × 1 65 % · 0 $ · −37 $ (61 %) ; × 0,5 71 % · 0 $ · −37 $ (56 %) ; **× 0,33 58 % · 932 $ · +895 $ (37 %)**.
- Topstep : × 1 89 % · 0 $ · −51 $ (55 %) ; × 0,5 75 % · 447 $ · +396 $ (49 %) ; **× 0,33 62 % · 830 $ · +779 $ (36 %)**.
- Apex : × 1 75 % · 0 $ · −138 $ (58 %) ; × 0,5 70 % · 0 $ · −138 $ (54 %) ; **× 0,33 59 % · 783 $ · +646 $ (43 %)**.
Moyenne gagnée : baisse (Topstep 3 656 → 1 247 $) ; les gros gains rares disparaissent, la médiane devient positive. Le compte est toujours perdu dans ~60 % des années.

### 🏆 Risque Nasdaq du Bulenox top 6 : 1,35 % → 1,5 / 1,8 / 2,0 % (`TOPK=1,1.111,1.333,1.5 PATHS=1000 FIRM=Bulenox ONLY=47 npm run lucid-ideas3`, 04/12/2026) : pas appliqué

Financé ≤ 30 j / ≤ 60 j / médiane (Monte Carlo 1 000 années) : 1,35 % 46 / 74 % / 31 j ; 1,5 % 52 / 79 % / 26 j ; 1,8 % 61 / 86 % / 23 j ; 2,0 % 68 / 91 % / 17 j.
Départs historiques nov. 24–26 : 45 → 51 → 56 → 65 % ≤ 30 j, médiane 35 → 29 → 26 → 20 j. 1re évaluation réussie ≈ 27–28 % partout, évaluations achetées
médiane 3, coût médian 57 $ inchangés. Or inchangé (0,2 %). Lucid top 6 non testé (règles proches).

### 🛡️ Risque du compte financé × 1 / 0,5 / 0,33 pour Tradeify et MFFU (`FM=… PATHS=300 FIRM=Tradeify,MFFU ONLY=49`, 04/12/2026) : pas appliqué
Compte perdu dans l'année / retrait médian / net 1re année (médiane, part perdante) : Tradeify × 1 100 % · 0 $ · −238 $ (63 %) ; × 0,5 98 % · 0 $ · −238 $ (53 %) ;
**× 0,33 83 % · 936 $ · +698 $ (39 %)**. MFFU × 1 77 % · 0 $ · −210 $ (56 %) ; × 0,5 76 % · 0 $ · −210 $ (50 %) ; **× 0,33 64 % · 770 $ · +560 $ (39 %)**.
Même schéma que Bulenox / Topstep / Apex.

### 🔎 Pause après 2 pertes sur le compte FTMO principal : déjà en place
`FTMO_MAX_LOSSES_DAY=1` : la journée s'arrête après 1 perte pendant l'évaluation. Le 04/12 les deux pertes (g_asiabrk 08 h 05, g_gap 08 h 30) étaient déjà ouvertes avant la
première sortie : la règle bloque les nouvelles entrées, pas les positions ouvertes. Le vrai levier est la limite de positions simultanées dans le même sens.

## 04/12/2026 — 5 idées d'amélioration testées (rien appliqué)
`npm run lucid-ideas3` (ONLY=47 évaluations, ONLY=49 financé, FM=0.33, 1 000 trajectoires) ; réglages de départ : Bulenox/Topstep/Apex/Tradeify/MFFU.
- Retirer les stratégies d'évaluation à ≈ 0 R (DROPI=n_or60_t05,n_mom10) : financé ≤ 30 j 98/94/98/98/92 % contre 98/96/99/99/96 %, Bulenox coût médian 19 → 38 $ : non.
- Portefeuille « meilleures stratégies seulement » (KEEPI) : 93/89/92/93/85 %, médiane 10–15 j : pire partout.
- Compte financé : plafond de gain du jour 400 $ (DAYCAP) sans effet ; 1 perte max par jour (LOSSD=1) ≈ neutre ; risque × 0,5 après le 1er retrait (AM=0.5) : comptes perdus 60 → 49 % (Bulenox) mais gain moyen − 26 %.
- Risque dégressif près de la perte max (CUSH=0.5) : comptes perdus 60/65/62/80/66 % → 47/51/55/59/51 %, gain médian −7 à −13 %, moyen −6 à −10 %. Compromis, non appliqué (à décider).
- Deux comptes financés séparés (spx,russell | nas100,silver,dow,gold) contre deux identiques : les 2 perdus 60 → 27 % (Bulenox), 65 → 34 % (Topstep), gain médian +14 %, mais gain moyen −25 %.

## 09/12/2026 — 7 nouvelles familles (`python3 scripts/newstrats3-screen.py`, `newstrats3-check.py`, `newstrats3-r.py`)
Jamais testées avant. Détail : `docs/newstrats3-2026-12-09.txt`. Frais compris.
- **✅ Le dollar mène l'or (`g_usdlead`, à tester sur les comptes)** : si l'EUR/USD bouge fort pendant la 1re heure de New York (|z| ≥ 1 sur 60 j),
  l'or est acheté (dollar en baisse) ou vendu (dollar en hausse) à la fin de l'heure et gardé jusqu'à 15 h 55. Base « or à la même heure tous
  les jours » ≈ 0. Sur 6 ans (EUR/USDT 1 h, sept. 2020–22 | 2023–24 | 2025–26), stop 0,6 % : +0,14 / +0,25 / +0,36 R par trade, 56–62 % de
  gagnants, pire série 3–5 pertes, ≈ 60 trades par an ; **les 36 réglages essayés (seuil, stop, objectif) sont positifs sur toutes les tranches**,
  achats et ventes séparément aussi. Vérifié sur EUR/USD 5 min Polygon (signal 9 h 30 → 10 h 30) : +0,44 / +0,28 R. L'or qui suit sa propre
  1re heure ne fait que +0,07 / +0,07 / +0,00 R : l'information vient bien du dollar. Limite : pas de données dollar intraday avant 2020.
- Taux (TLT) → or : positif mais plus faible ; dollar ou taux → Nasdaq : rien.
- Bitcoin de la nuit → Nasdaq : rien de stable.
- Même demi-heure que les 20 jours précédents : signal réel sans frais (t ≈ 5 sur l'or) mais mangé par les frais : rien.
- Ratio or / argent (retour à la moyenne) : perdant depuis 2010.
- Cassure de la semaine précédente sur l'or : seuls les achats gagnent, autant qu'acheter l'or chaque lundi : c'est la hausse de l'or, pas la stratégie.
- Or le lendemain d'un Nasdaq ≥ +2 % : un peu mieux qu'un jour quelconque (+0,08 à +0,12 %), trop peu.
- Taille selon la volatilité (portefeuille perso) : Nasdaq meilleur Sharpe et pire baisse plus faible sur les 3 périodes (−83 → −45 %,
  −23 → −19 %, −36 → −23 %) ; or 2 périodes sur 3. Piste pour le portefeuille perso, pas pour les comptes.

### 💵 Le dollar mène l'or sur les comptes (`ONLY=50 npm run lucid-ideas3`, 09/12/2026) : petit gain, rien d'appliqué
374 trades sept. 2020 → oct. 2026 (EUR/USDT 1 h), 59–66 % gagnants, +0,23 à +0,28 R par trade. Ajoutés au risque de l'or de chaque compte (× 1 et × 2) :
- **FTMO** : 7 / 16 / 27 % → 8 / 18 / 33 %, identique quel que soit le réglage et le risque : comme le jour de Fed, l'effet vient des jours de trading en plus.
- **Lucid** : 2020–26 31 → 34 % (× 1), nov. 24–26 inchangé (69 %), ≤ 30 j inchangé ; × 2 : mélangé.
- **Prop firms** (× 1, stop 0,6 %, sortie 15 h 55) : 1re évaluation réussie +1 à +3 points (Topstep 39 → 42 %, Apex 45 → 47 %, Tradeify 46 → 48 %),
  0,01 à 0,09 évaluation achetée en moins ; financé ≤ 30 j et médiane inchangés.
Conclusion : ne nuit nulle part au risque × 1, aide un peu ; le bot n'a pas encore de flux EUR/USD en direct. Résultat complet : `docs/usdlead-accounts-2026-12-09.txt`.
**→ À l'essai en paper trading (`gold:g_usdlead`, bot v6.47, `src/usdlead.js`)** : EUR/USD 1 h de Binance (EURUSDT au comptant, data-api.binance.vision,
sans clé ; Yahoo EURUSD=X en secours), entrée à 10 h NY, stop 0,6 %, sortie 15 h 55. Rejouée par le moteur du bot sur janv. 2025 → oct. 2026 :
134 trades, 60 % gagnants, +0,31 R par trade (recherche : +0,36 R). Pas sur les comptes. `TRIAL_STRATEGIES` pour la retirer.

### 🧯 Limite de perte du jour plus faible sur tous les comptes (`ONLY=51 npm run lucid-ideas3`, 09/12/2026) : rien d'appliqué
Réglages actuels : FTMO et Lucid −1 % et 1 perte max par jour ; prop firms : 2 ou 3 pertes max par jour + la limite de la firme (Bulenox 1 100 $, Apex 1 000 $, Tradeify 1 250 $).
- FTMO et Lucid : 1,5 / 1 / 0,75 / 0,5 % → résultats identiques : « 1 perte max par jour » arrête déjà la journée avant (une perte = 0,2 à 0,5 % du compte).
- Prop firms, limite 1 000 / 750 / 500 / 400 $ : 1re évaluation réussie à ± 2 points, financé ≤ 30 j inchangé ou 1–3 points de moins (Topstep, MFFU), médiane +1 à +2 j sur Topstep et MFFU. Rien de mieux.
- IA crypto (80 trades, 6 → 9 déc.) : une limite plus basse fait perdre moins en tradant moins, mais chaque trade restant perd autant ou plus (−58 $ → −74 à −95 $ par trade).
Résultat complet : `docs/daystop-accounts-2026-12-09.txt`.

## 2026-12-09 — 5 idées pour le compte « Claude » (LucidFlex 50K)
Monte Carlo 2000 trajectoires sur 500 journées réelles (déc. 2024 → nov. 2026), `scripts/claude-ideas.js`.
- Actuel : réussite ≤ 30 j 45,3 % (calib 49,7 / vérif 41,1), sur 1 an 51,2 %.
- 1. + g_usdlead (or 0,4 %) : 47,5 % (vérif 43,6 %), 1 an 52,6 % → petit gain partout.
- 2. une seule position Nasdaq : ≤ 30 j 23,3 %, 1 an 56,6 % (médiane 37 j) → plus lent, contraire à l'objectif < 1 mois.
- 3. arrêt sur gain du jour 500 / 1000 / 1200 $ / aucun : ≈ identique au 750 $ actuel (vérif 38 % à 500 $).
- 4. Nasdaq 1 % près du plancher : ≤ 30 j −1 à −2 points, 1 an +0,6 à +2,6 points.
- 5. financé 12 mois : risque ×1 → 40 % en vie ; ×0,5 → 61 % (médiane +15 406 $) ; ×0,33 → 76 % (+10 965 $). Sans retraits simulés.
Résultat complet : `docs/claude-ideas-2026-12-09.txt`. Appliqué (v6.49) : idée 1 (CLAUDE_STRATEGIES + gold:g_usdlead) et idée 5 (CLAUDE_FUNDED_MUL=0.33).

## 09/12/2026 — 2e série : 6 nouvelles familles (`python3 scripts/newstrats4-screen.py`, `newstrats4-check.py`)
Détail : `docs/newstrats4-2026-12-09.txt`. Intraday Polygon 5 min nov. 2024 → nov. 2026 (an 1 = choix, an 2 = vérification), or 2009–2026 en 3 tranches. Frais compris.
- **🔎 L'argent / le platine mènent l'or (piste, à confirmer sur 17 ans)** : argent (SLV) ou platine (PPLT) avec |z| ≥ 1 de 9 h 35 à 10 h 30
  → or dans le même sens de 10 h 30 à 15 h 55. SLV : +0,37 / +0,22 % par trade (74 / 64 % gagnants), PPLT : +0,30 / +0,16 % ; en R (stop 0,6 %) :
  SLV +0,63 / +0,42 R, PPLT +0,52 / +0,34 R. Achats et ventes positifs, aussi les jours sans signal du dollar (SLV +0,39 / +0,49 %).
  Références sur la même période : or acheté tous les jours ≈ 0 ; or qui suit sa propre 1re heure ≈ 0 (+0,02 / +0,02 %). Seulement 2 ans :
  **vérifié sur 2009–2026** (argent au comptant 1 h Dukascopy, signal 9 h → 10 h NY, or 10 h → 15 h 55, `scripts/newstrats4-silver.py`) :
  |z| ≥ 1 : +0,25 / +0,23 / +0,21 % par trade (64 / 69 / 65 % gagnants, t ≈ 6 à 8), ≈ 65 trades par an ; achats et ventes positifs sur les
  3 tranches ; aussi quand l'or n'a pas bougé (|z| < 0,5). |z| ≥ 2 : +0,52 / +0,40 / +0,48 %. Or qui suit sa propre heure : ≈ 0 (+0,04 / +0,04 / −0,01 %).
  Heures vérifiées (corrélation 0,985 avec SLV à la même heure, ≈ 0 décalé d'une heure).
- Dollar → or, panier de 7 devises au lieu de l'EUR/USD seul : pas mieux (|z| ≥ 1 : +0,27 / +0,20 % contre +0,19 / +0,32 %). 2e heure
  (10 h → 11 h) : bon l'an 1, nul l'an 2. Séance de Londres (3 h → 4 h, or jusqu'à 9 h 25) : faible (+0,08 / +0,21 %).
- Yen, dollar australien, franc suisse → Nasdaq : rien.
- Or après les chiffres US de 8 h 30 (suivi ou retour) : rien de stable sur 2009–2026.
- Or autour des fixings de Londres (10 h 30 et 15 h) : rien (≈ 0, parfois négatif).
- Nasdaq : les 8 grandes valeurs d'accord avec QQQ à 10 h : instable (an 2 ≈ 0).
**→ À l'essai en paper trading (`gold:g_aglead`, bot v6.50, `src/aglead.js`)** à la demande de l'utilisateur, avant la fin de la vérification sur 17 ans :
argent en bougies 5 min de Yahoo (SI=F), signal de 9 h 35 à 10 h 30 NY (|z| ≥ 1 sur 60 séances), or acheté / vendu à 10 h 30, stop 0,6 %,
sortie 15 h 55. Pas sur les comptes. `TRIAL_STRATEGIES` pour la retirer.

### 🧠 2e avis des IA (« ne pas trader si la 2e IA n'est pas d'accord »), 09/12/2026 : inutilisable
Sur tous les trades clos visibles (IA crypto 84, IA bourse 4) : la 2e IA a dit « disagree » à **73 trades sur 73** et jamais « agree »
(15 trades sans avis). Elle n'apporte aucune information : en veto, les IA ne traderaient plus du tout. Déjà coupée par défaut (`LLM_SECOND=off`).
Les 4 pertes de l'IA bourse du 09/12 (−1 047 $) ont déclenché l'arrêt de sécurité (4 pertes d'affilée) : `/llmkey safety resume` lève
maintenant aussi la pause de l'IA bourse (v6.50).

### 🥈 L'argent mène l'or sur les comptes (`ONLY=52 npm run lucid-ideas3`, `AG=1 node scripts/claude-ideas.js`, 09/12/2026) : gain partout, rien d'appliqué
1 218 trades 2009–2026 (argent au comptant 1 h, signal 9 h → 10 h, or 10 h → 15 h 55, stop 0,6 %) : 65 % gagnants, +0,41 R par trade ; avec le dollar : 1 592 trades, +0,37 R.
- **FTMO** : 7 / 16 / 27 % → 7–8 / 17–18 / 33 % (✅ toutes les variantes).
- **Lucid** (× 1) : 32 / 31 / 69 % → 35 / 35 / 69 % (argent seul), 35 / 38 / 69 % (argent + dollar) ; ≤ 30 j inchangé. × 2 : jusqu'à 37 / 40 / 76 % mais échecs ≤ 14 j ± 1 point.
- **Prop firms** (× 1, argent + dollar) : 1re évaluation réussie Bulenox 54 → 55 %, Topstep 39 → 42 %, Apex 45 → 47 %, Tradeify 46 → 48 %, MFFU 43 → 44 % ; financé ≤ 30 j et médiane inchangés.
- **Compte Claude** (moteur du bot, SLV 9 h 35 → 10 h 30, 132 trades 2024–26, 66 % gagnants, ≈ +0,5 R) : réussite ≤ 30 j 47,5 → 50,8 % (calib 51,9 → 57,1, vérif 43,6 → 44,2),
  échecs ≤ 30 j 46 → 42 %, sur 1 an 52,6 → 57,5 % ; or à 0,6 % : 52,0 % ; à 0,25 % : 45,3 % (trop petit pour 1 micro contrat). Financé (× 0,33) : aucun effet
  (≈ 66 $ de risque, moins qu'1 micro contrat d'or avec un stop de 0,6 %, trades pas pris).
Résultat complet : `docs/aglead-accounts-2026-12-09.txt`.
- **Top 6 et top 6+4** (Monte Carlo 2000 trajectoires, mcDays déc. 2024 → nov. 2026, or à 0,6 %), réussite ≤ 30 j / sur 1 an / financé en vie après 12 mois :
  Lucid top 6 20,4 → 28,6 % / 26,9 → 39,1 % / 11 → 28 % (les deux) ; Bulenox top 6 29,2 → 41,1 % / 37,9 → 52,7 % / 13 → 34 % (les deux) ;
  Lucid top 6+4 30,6 → 33,0 % (argent seul ; le dollar seul ne change rien) / financé 21 → 28 % ; Bulenox top 6+4 42,0 → 46,3 % (argent seul) / 25 → 33 %.
  Gain sur les deux moitiés (calib et vérif) partout, plus fort sur les top 6. Rien d'appliqué.
**→ Appliqué (v6.51, validé par l'utilisateur)** : top 6 Lucid / Bulenox + `gold:g_usdlead` et `gold:g_aglead` à 0,6 % (`TOP6_LEADS`) ; top 6+4 :
`gold:g_aglead` seulement (`TOP10_DROP=gold:g_usdlead`) ; compte Claude + `gold:g_aglead` à 0,4 %. FTMO Top 6 inchangé.

## 09/12/2026 — Monte Carlo sur 1 an, compte par compte (`PATHS=1000 node scripts/year-mc.js`, réglages v6.51)
Une année de journées tirées au hasard (déc. 2024 → nov. 2026, + g_usdlead et g_aglead) : évaluation rachetée après chaque échec, compte financé
avec les retraits de la firme, nouvelle évaluation si le financé est perdu. Gain net = retraits (part du trader) − évaluations achetées.
Médianes : Lucid intraday 6 396 $, Bulenox top 6+4 6 683 $, Bulenox top 6 4 137 $, Lucid top 6+4 3 905 $, Lucid top 6 1 942 $, prop firms 1 300–1 520 $,
**compte Claude 364 $**. Années gagnantes 82–99 %. Détail : `docs/year-mc-2026-12-09.txt`.
**⚠️ Le risque financé × 0,33 (compte Claude, v6.49) coûte cher sur l'année** : × 1 → 6 663 $ médian (7,7 retraits), × 0,5 → 3 009 $, × 0,33 → 364 $ (1,2 retrait).
« En vie après 12 mois » (76 % à × 0,33) était le mauvais critère : une évaluation coûte 136 $ et se repasse vite ; un financé trop prudent ne retire presque rien.
Les prop firms ont aussi × 0,33 une fois financées (`fundedMul`, 04/12/2026) : à revérifier avec ce simulateur.
Limites : 2 ans de journées, pas de frais d'activation ni d'abonnement mensuel (Topstep), pas de glissement en plus, résultats de backtest (le réel fait souvent moins bien).
**Prop firms, risque une fois financées (gain net médian sur 1 an, × 0,33 actuel → × 0,5 → × 1)** : Bulenox 1 518 → 3 505 → 5 343 $, Topstep 1 517 → 3 089 → 10 516 $,
Apex 1 298 → 2 712 → 7 700 $, Tradeify 1 351 → 2 763 → 3 618 $ (19 évaluations achetées par an à × 1), MFFU 1 434 → 2 881 → 8 170 $ ; les 10 % pires années
aussi meilleures à × 1 (840 à 3 800 $). **→ Compte Claude remis à × 1 (v6.52).** Prop firms : en attente de l'accord de l'utilisateur.
**→ Appliqué (v6.52, validé par l'utilisateur)** : prop firms financées au risque × 1 (Bulenox, Topstep, Apex, MFFU), Tradeify × 0,5 (`FIRM_RULES.fundedMul`).

## 09/12/2026 — 3e série : « un marché en annonce un autre », toutes les paires (`newstrats5-matrix.py`, `newstrats5-long.py`, `newstrats5-combo.py`)
- **Matrice** (37 marchés Polygon 5 min → 12 suiveurs tradables, 432 paires, meneur 9 h 35 → 10 h 30, suiveur 10 h 30 → 15 h 55, an 1 choix / an 2 vérif) :
  13 paires passent contre 3,6 par hasard (max 9), presque toutes vers l'or (devises, argent, platine : déjà dans le bot). Autres fenêtres (10 h, 12 h, 15 h) : idem.
  Seule nouvelle piste : cuivre → Dow / S&P (+0,14 / +0,09 % an 2) ; disparaît à |z| ≥ 0,5 ou 1,5.
- **Cuivre → S&P / Nasdaq sur 2012–2026** (Dukascopy 1 h, cuivre 9 h → 10 h, indice 10 h → 16 h) : ≈ 0 partout, négatif 2017–2021. **Rejeté (hasard).**
- **✅ Le dollar mène l'or vérifié sur 2009–2026** (EUR/USD 1 h Dukascopy ; avant : 2020–2026 seulement) : |z| ≥ 1 : +0,10 / +0,11 / +0,08 / +0,24 % par trade
  (2009–13 / 2014–18 / 2019–23 / 2024–26, t 2,3 à 4,5, 54–65 % gagnants), achats et ventes positifs sur toutes les tranches ; or qui suit sa propre heure ≈ 0.
  `g_usdlead` (déjà sur les comptes) est confirmé. Détail : `docs/usdlead-long-2026-12-09.txt`.
- **Dollar et argent ensemble** (`docs/leads-combo-2026-12-09.txt`) : d'accord (≈ 22 j/an) +0,21 / +0,26 / +0,29 / +0,38 % ; argent seul +0,28 / +0,24 / +0,19 / +0,14 % ;
  dollar seul +0,07 / +0,05 / +0,02 / +0,21 % (faible) ; en désaccord (≈ 4 j/an) les deux trades s'annulent (≈ 0, frais payés deux fois). Rien changé.

## 09/12/2026 — Monte Carlo des évaluations sur 1 mois (`HORIZON=30 PATHS=1000 node scripts/year-mc.js`, réglages v6.52)
30 jours tirés au hasard (déc. 2024 → nov. 2026), évaluation rachetée après un échec. Détail : `docs/month-mc-2026-12-09.txt`.
1re évaluation réussie en ≤ 30 j : Claude 50 %, Bulenox 46 %, top 6+4 Bulenox 44 % / Lucid 32 %, Bulenox top 6 40 %, Topstep / MFFU 39 %, Apex / Lucid intraday 38 %,
Tradeify 36 %, Lucid top 6 28 % ; réussite médiane en 11–18 jours. Avec les rachats, financé au moins une fois dans le mois : 82–85 % (prop firms), 34–67 % (Lucid).
Gain net du mois négatif en médiane partout (les retraits demandent plusieurs jours gagnants une fois financé) : le mois sert à obtenir le compte financé.

## 09/12/2026 — Optimiser le gain net sur 1 an (`EM / FX / PSHARE / SKIPDIS / HALF … node scripts/year-mc.js`, résumé `scripts/year-mc-summary.py`)
1000 années par réglage, sur toutes les journées puis sur chaque moitié (déc. 2024 → nov. 2025 | nov. 2025 → nov. 2026). Détail : `docs/optimize-year-2026-12-09.txt`.
- **Risque une fois financé × 1,5 à × 2 (FX)** : gain médian en hausse presque partout, sur les deux moitiés ; Topstep 10 516 → 17 510 (× 1,5) → 25 640 $ (× 2),
  MFFU 8 170 → 12 140 $, Apex 7 700 → 11 640 $ (× 2), Claude 6 663 → 8 592 $. Au-delà (× 2,5, × 3) : plus rien ou pire, plus de comptes perdus.
  Exceptions : Lucid top 6 (2e moitié négative), Bulenox seul (2e moitié ≈ 0), 10 % pires années moins bonnes sur Bulenox top 6 / top 6+4 et Lucid top 6+4.
- **Risque d'évaluation × 1,5 / × 2 (EM)** : petit gain en général, gros sur les Bulenox top 6 / top 6+4 ; Lucid top 6 pire.
- **Les deux ensemble (EM × FX)** : meilleur réglage robuste pour Bulenox top 6 (× 2 / × 2 : 4 137 → 10 572 $), Bulenox top 6+4 (× 2 / × 2 : 6 683 → 14 134 $),
  Bulenox (× 1,5 / × 1,5 : → 7 124 $), Tradeify (× 1,5 / × 1,5 : 2 763 → 5 022 $), Claude (× 1,5 / × 1,5 : → 8 728 $), Lucid intraday (→ 8 044 $), avec des 10 % pires années meilleures.
- **Retirer moins (PSHARE 0,25 / 0,35)** : pire partout. Retirer le maximum permis est le bon choix.
- **Sauter le dollar quand l'argent dit l'inverse (SKIPDIS)** : ≈ 0.
Rien d'appliqué (en attente de l'accord de l'utilisateur). Limites : 2 ans de journées, prix d'évaluation avec code promo (Bulenox 19 $), pas de glissement en plus ;
plus de levier = les erreurs du backtest pèsent plus en réel.
**→ Appliqué (v6.53, « version prudente » validée par l'utilisateur)** : `ACCOUNT_EVAL_MUL` / `ACCOUNT_FUNDED_MUL` (`src/ftmoAccount.js` `accountOf`) :
Topstep, Apex, MFFU financé × 2 ; Bulenox, Bulenox top 6, Bulenox top 6+4, Tradeify, compte Claude × 1,5 en évaluation et une fois financé ; Lucid top 6 / top 6+4 inchangés.
Simulation sur 1 an refaite avec les réglages du bot : mêmes chiffres. Comptes financés perdus par an : Topstep 1,2 → 2,0, Apex 0,9 → 1,4, MFFU 1,0 → 1,5,
Bulenox 0,8 → 1,1, Bulenox top 6+4 3,2 → 4,0, Tradeify 1,9 → 5,1, Claude 3,1 → 4,2 (rachetés, gain net plus haut quand même).

## 09/12/2026 — Un seul trade par jour, plus gros (`ONE=1 EM=… FX=… node scripts/year-mc.js`, idée de l'utilisateur) : rejeté
Le 1er trade qui s'ouvre, puis la journée est finie (gagné ou perdu), risque × 1 / 1,5 / 2 / 3 (en plus des réglages v6.53). Détail : `docs/one-trade-day-2026-12-09.txt`.
Gain net médian sur 1 an : pire sur presque tous les comptes et réglages (Topstep 25 640 → 7 926–17 559 $, MFFU 12 140 → 3 232–6 924 $, Bulenox top 6+4 11 717 → 1 705–7 162 $),
10 % pires années bien moins bonnes (souvent négatives). Seule exception : Bulenox top 6 à × 3 (+1 591 $) mais perdant sur la 1re moitié. Rien d'appliqué.
Raison : le gain vient du nombre de trades (plusieurs stratégies peu liées entre elles) ; garder seulement le 1er (souvent un Nasdaq intraday du matin) retire les
journalières (RSI2), qui font l'essentiel des retraits une fois financé, et un trade plus gros ne compense pas.

## 09/12/2026 — Résultats mois par mois (`MONTHLY=1 node scripts/year-mc.js`, réglages v6.53) : `docs/monthly-mc-2026-12-09.txt`
Mois 1 négatif partout (évaluations achetées, pas encore de retrait), mois 2–3 : premiers retraits, ensuite régime de croisière
(Topstep ≈ 2 300–2 900 $ par mois en moyenne, MFFU ≈ 1 000–1 500 $, Bulenox top 6+4 ≈ 1 100 $, Apex ≈ 1 100 $ puis baisse après le 8e mois
(nombre de retraits plafonné par compte), Claude ≈ 1 200 $ les mois 2–4 puis ≈ 550 $ (plafond de 5 retraits Lucid)). Cumul médian positif à 3 mois pour
Topstep / MFFU / Apex / Bulenox top 6+4 / Claude / Tradeify, à 6 mois pour Bulenox / Bulenox top 6 / Lucid top 6 et top 6+4.

## 10/12/2026 — Compte Lucid « extrême » (demande de l'utilisateur, `lucidx`, v6.54) : `docs/lucid-extreme-grid-2026-12-10.txt`, `docs/lucidx-2026-12-10.txt`
Grille sur les règles LucidFlex 50K (stratégies Claude, top 6+4, top 6, intraday × risque d'évaluation × 1–4 × risque financé × 1–3, en plus de v6.53, 1000 années, deux moitiés) :
**plus de risque ne rapporte pas plus sur Lucid** (retraits plafonnés à 2 000 $ et 5 par compte, évaluation à 136 $) : Claude 8 728 $ (actuel) → 7 776 $ (× 2 / × 2)
→ 6 416 $ (× 4 / × 3, 10 % pires années −656 $) ; la 1re évaluation réussie tombe de 45 % à 28 % puis 18 % ; top 6 / top 6+4 deviennent perdants sur la 2e moitié.
Compte créé quand même, pour comparer en paper, au réglage le plus agressif encore gagnant sur les deux moitiés : stratégies du compte Claude, risque × 3 de la base
(= × 2 du compte Claude v6.53) en évaluation et une fois financé : gain net médian 7 776 $ (10 % pires 4 104 $), 1re évaluation réussie 28 %, 16,8 évaluations achetées par an ;
sur 1 mois : −680 $ médian. Nasdaq 2 625 $ par trade en évaluation pour 2 000 $ de perte max : un stop touché = évaluation ratée. `EXTREME_ACCT=0` pour le couper.
**→ Refait (remarque de l'utilisateur : « il ne doit pas se faire arracher par un trade »)** : perte max par trade plafonnée. Grille de 54 réglages
(stratégies Claude / + 2 Nasdaq du top 6+4 / + top 6, risque × 2–4, plafond 700 / 1 000 / 1 300 $ par trade, 1 ou 2 pertes par jour), deux moitiés :
`docs/lucid-extreme-grid2-2026-12-10.txt`. Retenu : Claude + `n_orb30l_t075` + `n_wvb07_t05`, risque × 4 plafonné à **1 000 $ par trade** (moitié de la perte max),
1 perte par jour : gain net médian 8 374 $ (Claude 8 728 $), 10 % pires années 5 296 $ (4 931 $), 1re évaluation 46 % (45 %), financés perdus 2,9 par an (4,2),
8,4 évaluations achetées (11,4) ; sur 1 mois −272 $ médian (comme Claude). Plafond 700 $ : 1re évaluation 63–65 % mais 6 300 $ ; + top 6 : perdant sur la 2e moitié.

## 2026-12-10 — Sorties des IA (stop minimum × objectif) sur leurs vraies entrées
Rejoue les 117 trades réels clos par stop/objectif (crypto 102, bourse 15) sur bougies Hyperliquid 1 min/5 min, distance du stop déduite de la sortie réelle ; la simulation retrouve la même sortie que le réel pour 110/117.
- IA crypto : réel −0,29 R/trade ; aucun réglage ne devient positif (objectif 2–3 R : −0,38 R ; stop min jusqu'à 1 % : rien).
- IA bourse (15 trades seulement) : réel −0,89 R/trade ; frais = 0,63 R par trade avec les stops actuels. Stop min 1 % à 1 R : −0,40 R (meilleur, réduit les frais) ; objectif 2 R : jamais mieux.
- Conclusion : le problème vient des entrées, pas des sorties. Rien appliqué. Détail : docs/llm-exit-test-2026-12-10.txt.

## 2026-12-10 — Une seule position dans le même sens sur les indices (SAMEDIR=1)
Le 10/12, lucidx et lucidc ont pris 2 achats Nasdaq à 10 min d'écart (n_wvb05 14:40, n_orb10l 14:50 UTC), tous deux stoppés (−1 404 $) : la règle « 1 perte par jour » ne bloque pas un 2e trade ouvert avant que le 1er ne perde. Le simulateur gérait déjà ce cas (positions superposées) ; year-mc.js a maintenant SAMEDIR=n (et le sens des trades, absent jusque-là).
- lucidx : 1re éval réussie 46 → 57 %, évaluations achetées 8,4 → 5,3, financés perdus 2,9 → 2,0 ; mais gain net médian 8 374 → 7 353 $, 10 % pires 5 296 → 4 688 $.
- lucidc : 45 → 50 %, médiane 8 728 → 8 592 $, 10 % pires 4 931 → 4 600 $.
- Lucid top 6, Bulenox, Topstep : nettement pire (Topstep médiane 25 640 → 13 206 $). Rien appliqué. Détail : docs/samedir-2026-12-10.txt.

## 2026-12-10 — Appliqué (v6.55) : une seule position à la fois par marché, sur tous les comptes FTMO / prop firm
Choix de l'utilisateur, en connaissant le coût simulé (docs/one-pos-2026-12-10.txt). 1re éval réussie : extrême 46 → 55 %, Claude 45 → 48 % ; gain net médian 1 an : extrême 8 374 → 7 425 $, Claude 8 728 → 8 708 $, Topstep 25 640 → 17 363 $, Apex 11 640 → 7 760 $, MFFU 12 140 → 8 080 $, Bulenox 7 124 → 5 248 $, Lucid intraday 6 396 → 2 645 $, Tradeify 5 022 → 2 574 $. ONE_POS_PER_MARKET=0 pour revenir en arrière. Les IA tenaient déjà une seule position par crypto.

## 10/12/2026 — 4e série : 4 familles jamais testées (`python3 scripts/newstrats6-screen.py`, `newstrats6-goldsilver.py`) : rien de nouveau
Polygon 5 min nov. 2024 → nov. 2026 (an 1 choix du sens, an 2 vérification), frais 0,02 % par jambe. Détail : `docs/newstrats6-2026-12-10.txt`.
- **112 tests, 2 passent ; par hasard (signes tirés au hasard) : 3,0 en moyenne, 8 au plus** → la série ne trouve rien au-delà du hasard.
- F1 rapports EIA (pétrole mercredi, gaz jeudi 10 h 30 → suite jusqu'à 15 h 55, USO / UNG) : bon l'an 1, nul ou négatif l'an 2. ❌
- F2 matin → après-midi (9 h 35 → 12 / 13 / 14 h, puis jusqu'à 15 h 55 ; Nasdaq, S&P, Russell, Dow, or, argent, pétrole, obligations, EUR/USD, BTC, NVDA, TSLA) : idem, an 2 ≈ 0 ou négatif. ❌
- F4 1re demi-heure à fort volume (≥ 1,5 × la moyenne) → même sens jusqu'à 15 h 55 : rien de stable. ❌
- F3 écarts entre deux marchés (Nasdaq − Russell, S&P − Russell, Nasdaq − Dow, Nasdaq − S&P, S&P − obligations, NVDA − Nasdaq) : rien, sauf **or − argent** (✅ les 2 ans).
  Vérifié sur 2009–2026 : l'effet vient **entièrement de l'or qui rattrape l'argent** (+0,19 à +0,22 % par trade, t 5 à 7 sur les 3 tranches) — c'est `g_aglead`, déjà sur les comptes ;
  la jambe argent ≈ 0 (−0,09 à +0,04 %). Les jours que `g_aglead` ne prend pas (or qui bouge seul, argent sans signal) : +0,07 à +0,10 % par trade, t ≈ 1,4 → trop faible.
Rien ajouté au bot.

## 10/12/2026 — Appliqué (v6.56) : risque adapté à la perte max restante, pendant l'évaluation, tous les comptes FTMO / prop firm
Choix de l'utilisateur, coût connu. Simulé sur 1 an (`docs/room-risk-2026-12-10.txt`) :
- **Plafond** (un trade ≤ 0,33 / 0,5 / 0,75 / 1 × marge restante) : ❌ près du plancher, même 1 micro-contrat est trop gros → le compte ne trade plus (financé : bloqué après le 1er retrait ; gain net ≈ 0 partout).
- **Proportionnel** (risque × marge restante / perte max, entre 0,25 et 1) : ✅ appliqué. 1re éval / gain net médian : extrême 55 → 68 % / 7 425 → 7 058 $, Claude 48 → 51 % / 8 708 → 7 574 $,
  Topstep 36 → 46 % / 17 363 → 12 806 $, MFFU 35 → 46 % / 8 080 → 5 124 $, Apex 31 → 25 % / 7 760 → 5 520 $, Bulenox 39 → 43 % / 5 248 → 3 543 $, Lucid intraday 41 → 50 % / 2 645 → 1 587 $.
  Moins d'évaluations achetées partout, gain annuel plus faible partout. `ROOM_RISK_SCALE=0` pour revenir en arrière ; `ROOM_RISK_FUNDED=1` pour l'étendre aux comptes financés (non testé en direct).

## 10/12/2026 — ⚠️ Le fichier de l'or 5 min (`xauusd-5m.json`) est en avance d'une heure l'été ; notre IA pour l'or (`scripts/goldml.py`) : rien
- **Décalage trouvé** : comparé à l'argent et au dollar 1 h (Dukascopy), à l'argent Polygon et à l'or PAXG de Binance (tous en UTC, alignés entre eux),
  l'or 5 min est décalé d'1 h pendant l'heure d'été (américaine jusqu'en 2018, européenne depuis 2019). `scripts/histdata.py` suppose « UTC−5 toute l'année » : faux.
  Copie corrigée : `data/research/xauusd-5m-utc.json` (non versionnée) ; `GOLD5=xauusd-5m-utc.json` pour relancer `newstrats4-*`, `newstrats5-long/combo`.
- **Conséquence : `g_usdlead` (le dollar mène l'or) et `g_aglead` (l'argent mène l'or) n'ont pas d'avantage.** L'été, l'« or de 10 h à 16 h » était en réalité
  l'or de 9 h à 15 h, qui contient l'heure du signal. À l'heure corrigée (2009–2026, |z| ≥ 1) : dollar −0,03 / +0,02 / −0,04 / +0,07 % par trade (avant +0,10 / +0,11 / +0,08 / +0,24) ;
  argent −0,02 / +0,01 / −0,01 % (avant +0,25 / +0,23 / +0,21) ; « d'accord » ≈ 0. Confirmé avec l'or PAXG de Binance (2020–2026) : dollar −0,04 / +0,00 / +0,08 %, argent +0,06 / −0,01 / −0,03 %.
  Ces deux stratégies sont sur des comptes depuis v6.51 (top 6 Lucid / Bulenox, top 6+4, Claude, extrême) et dans les Monte Carlo (`year-mc.js`) : chiffres surestimés.
- **IA pour l'or** (gradient boosting, 31 indices, 95 000 moments 2009–2026, test année par année 2015–2026) : sur l'ancien fichier +0,20 R par trade (fuite : « argent 1 h » = l'heure suivante) ;
  **à l'heure corrigée : −0,07 R par trade (522 trades, 5 années positives sur 12), comme le hasard. Rien à brancher.**
- Reste à faire : corriger `histdata.py` / `dukascopy.py` et le fichier source, puis revérifier les autres stratégies intraday de l'or (horaires décalés l'été) et les Monte Carlo.

## 10/12/2026 — v6.57 : or corrigé à la source, g_usdlead / g_aglead retirées de tous les comptes (et de l'essai)
- `scripts/histdata.py` retranche maintenant l'heure d'été ; `data/research/xauusd-5m.json` = version corrigée (l'ancienne : `xauusd-5m-raw.json`) ; `src/mcDays.json` reconstruit.
- Sécurité : une position dont la stratégie n'est plus suivie par le compte est fermée au marché (sinon ses sorties ne sont plus lues).
- Autres stratégies intraday de l'or à l'heure corrigée (R par trade 2009–14 / 2015–20 / 2021–26) : g_gap +0,09 / +0,10 / +0,28 (solide) ; g_asiabrk +0,01 / +0,04 / +0,02 ;
  g_orb30 +0,13 / +0,10 / −0,06 ; g_orb60 +0,12 / +0,09 / −0,08 ; g_nypdl −0,02 / +0,16 / +0,04 (avant +0,13 / +0,23 / +0,04) ; g_mom8 −0,07 / −0,02 / +0,07 (avant +0,04 / +0,03 / +0,05).
  g_nypdl et g_mom8 ne passent plus la règle des 3 périodes, mais les retirer est mitigé sur 2024–2026 (top 6 moins bien, Bulenox / Topstep / MFFU un peu mieux) → laissées, à décider.
- Monte Carlo 1 an (v6.56 → v6.57, données honnêtes) : extrême 68 → 53 %, 7 058 → 3 992 $ ; Claude 51 → 47 %, 7 574 → 6 796 $ ; les comptes sans ces deux stratégies ne bougent presque pas.
  Détail : `docs/gold-time-fix-2026-12-10.txt`.

## 10/12/2026 — IA validatrice « boosting » (`src/aiGbm.js`, `AI_GBM=1`, désactivée par défaut)
- Gradient boosting (scikit-learn, 200 arbres) sur les ≈ 31 000 trades simulés des stratégies suivies (or à l'heure corrigée), mêmes indices que l'IA logistique + la stratégie et le marché.
  Exporté en JSON (`scripts/ai-gbm-export.py`) et relu en JavaScript (mêmes probabilités qu'en Python, écart 1e-16).
- Test glissant 2013–2026 (chaque année jugée par un modèle entraîné avant), 30 % refusés : R moyen des trades gardés +0,083 contre +0,063 sans IA, mieux 11 années sur 14
  (IA actuelle : +0,061, 8/14). À 20 % : +0,073 contre +0,063 (actuelle +0,060).
- Comptes (Monte Carlo 1 an, journées déc. 2024 → nov. 2026, trades refusés hors échantillon, 20 %) : 1re évaluation réussie en moyenne sur 12 comptes 42,9 % → 46,4 %,
  somme des gains médians 46 392 → 49 154 $ ; refuser 20 % au hasard : 41,1 à 43,4 %, 34 206 à 41 092 $ ; IA actuelle 43,8 %, 44 477 $. Moins bien sur les top 6 Lucid / Bulenox.
- Limites : 2 ans seulement pour les comptes ; gain modeste (≈ +0,01 R par trade) ; le modèle final voit toute l'histoire (plus de test hors échantillon possible pour lui).
  Détail : `docs/ai-gbm-2026-12-10.txt`.

## 10/12/2026 — IA qui trade elle-même (`scripts/ai-trader.py`) : pas d'avantage
- Gradient boosting qui prédit le lendemain de 8 marchés (Nasdaq, S&P, Russell, Dow, or, argent, pétrole, euro) et prend achat / vente / rien ; test glissant 2013–2026, frais compris.
- Total +0,021 % par trade (t +1,1), 7 années positives sur 14 ; le seul résultat fort (euro, t +5,6) vient des bougies Yahoo EURUSD=X décalées (le dollar du jour même fuit). Sans l'euro ≈ +0,01 %.
- Conclusion : prédire le marché directement ne marche pas ici ; l'IA utile est celle qui trie les signaux des stratégies (`src/aiGbm.js`). Détail : `docs/ai-trader-2026-12-10.txt`.

## 10/12/2026 — v6.57 : IA boosting activée (validé par l'utilisateur)
- `AI_GBM=1` par défaut : l'IA boosting (`src/aiGbm.js`) juge les signaux et refuse ≈ 20 % d'entre eux, aussi sur les comptes Lucid / prop firms
  (`LUCID_AI=block` par défaut avec elle) ; top 6 Lucid / Bulenox (`AI_OBSERVE_ACCOUNTS=lucid6,bulenox6`) : avis seulement. `AI_GBM=0` : ancienne IA.

## 11/12/2026 — v6.58 : n_orb15 à 0,75 R sur le compte Lucid top 6 (validé par l'utilisateur)
- `nas100:n_orb15_t075` (même entrée, même stop, gain pris à 0,75 R) remplace `n_orb15` sur Lucid top 6 seulement ; Bulenox top 6 et
  les top 6+4 gardent l'originale. `LUCID6_ORB15_T075=0` pour revenir en arrière.
- Monte Carlo 1 an (1 000 trajectoires, journées déc. 2024 → nov. 2026) : 1re évaluation 31 → 36 %, gain net médian −294 → −128 $ ;
  semaines gagnantes 55 → 60 %. Moitiés : 35 → 41 % puis 29 → 32 % (2e moitié presque égale). 175 trades seulement.
- Feu vert (IA boosting) en blocage sur ce compte : ne refuse que 3 % des trades et fait un peu moins bien → reste en observation.
  Détail : `docs/orb15-t075-2026-12-11.txt`.

## 11/12/2026 — v6.59 : compte paper « 1 trade par jour » (`lucid1`, demande de l'utilisateur)
- LucidFlex 50K, stratégies du top 6 Lucid (n_orb15 à 0,75 R), seulement le 1er trade qui s'ouvre chaque jour (gagné ou perdu, journée finie),
  risque × 2,5 en évaluation et une fois financé ; feu vert en observation (testé sans lui). `ONE_DAY_ACCT=0` le coupe, `ONE_DAY_RISK_MUL`.
- Monte Carlo 1 an (`ACCTS=lucid6,lucid1 node scripts/year-mc.js`) : gain net médian −128 → +1 857 $ (moitiés +2 271 / +1 384 $), 10 % pires
  années −816 → −1 360 $, 1re évaluation 36 % ; × 2 sans la limite : −138 $ (ce n'est pas que le risque). C'est surtout l'or g_mom8
  (353 jours sur 488, 1er à s'ouvrir) ; g_mom8 seul plus gros perd sur la 1re moitié. Contredit le test du 09/12 (autres comptes) : à suivre en paper.
  Détail : `docs/one-trade-lucid6-2026-12-11.txt`.

## 12/12/2026 — Objectif de gain par stratégie et par compte (`node scripts/tp-sweep-build.js`, `node scripts/tp-sweep.js`) : appliqué en v6.60 (voir plus bas)
Mêmes entrées, même stop, gain pris à K × le risque (K = 0,5 / 0,75 / 1 / 1,5 / 2), une stratégie à la fois sur chaque compte (Monte Carlo 1 an,
journées déc. 2024 → nov. 2026), puis les meilleures combinées et vérifiées sur chaque moitié. Détail : `docs/tp-sweep-2026-12-12.txt`.
Gain net médian (toute la période · 1re moitié · 2e moitié) :
- Bulenox top 6 (n_orb15 1 R, n_crabel4 1,5 R) : 725 → 1 686 $ · 593 → 1 724 · 506 → 1 686.
- Lucid 1 trade/jour (n_orb15 1 R, g_mom8 2 R, n_crabel4 1 R) : 1 919 → 3 531 $ · 2 450 → 3 278 · 1 384 → 3 504.
- MFFU (eurusd ibs 0,5 R, n_orb10l 1 R, n_crabel7_15 1,5 R) : 5 124 → 6 832 $ · 7 016 → 8 724 · 1 340 → 4 664.
- Bulenox top 6+4 (n_noise 2 R, n_orb10l 1 R) : 3 440 → 4 552 $ · 3 977 → 6 111 · 2 251 → 3 467.
- Lucid top 6+4 (n_orb10l 1 R, n_noise 2 R, g_mom8 1,5 R) : 1 002 → 1 707 $ · 1 403 → 2 537 · 484 → 1 412.
- Lucid intraday (n_crabel7_15 1,5 R) : 1 597 → 2 064 $ · 3 137 → 3 531 · 363 → 716.
- Lucid top 6 (n_crabel4 1,5 R) : −126 → +68 $ · −59 → +52 · −205 → +56.
- Topstep / Apex (n_orb10l 1 R, n_crabel7_15 1,5 R) : 13 157 → 13 255 $ / 5 520 → 5 700 $ ; 2e moitié 4 206 → 8 608 / 1 340 → 3 400.
- Bulenox seul ≈ inchangé ; Tradeify et compte Claude : pire sur la 2e moitié → pas retenus.
Limites : choix faits sur les mêmes 2 ans (les moitiés vérifient la régularité, ce n'est pas un test hors échantillon) ; ~100 combinaisons
essayées, une partie du gain est de la chance de sélection. L'ordre des trades d'une même minute change à lui seul la médiane de ≈ 70 $.

## 12/12/2026 — v6.60 : objectif de gain par compte (`ACCOUNT_TP`, validé par l'utilisateur)
- Variantes `…_kK` (même entrée, même stop, gain pris à K × le risque) créées à la demande (`src/strategies.js` tpVariant), risque de la
  stratégie d'origine, l'origine n'est plus tradée par ce compte ; l'IA boosting voit la variante comme l'origine. `ACCOUNT_TP=` (vide) pour revenir.
- Recontrôlé dans l'ordre réel du bot (variantes ajoutées en fin de liste, `src/mcDays.json` reconstruit, journées d'origine identiques) :
  l'ordre des trades d'une même minute compte beaucoup (une position par marché) ; Bulenox top 6+4 ne passe plus (2e moitié 2 136 → 2 077 $) → pas changé.
- Gain net médian sur 1 an (toute la période · 1re moitié · 2e moitié), avant → après :
  Lucid 1 trade/jour 1 857 → 3 562 · 2 271 → 3 412 · 1 384 → 3 442 ; MFFU 5 308 → 6 832 · 7 016 → 8 632 · 2 772 → 4 940 ;
  Bulenox top 6 1 101 → 1 743 · 1 168 → 1 743 · 793 → 1 705 ; Lucid intraday 1 563 → 1 990 · 3 188 → 3 423 · 481 → 666 ;
  Lucid top 6+4 783 → 976 · 831 → 1 373 · 469 → 914 ; Lucid top 6 −128 → −46 · −94 → −47 · −301 → +96 ;
  Topstep 13 173 → 13 353 · 15 265 → 17 039 · 4 304 → 8 853 ; Apex 5 580 → 5 640 · 7 700 → 7 760 · 1 340 → 3 400.
  Réussite de la 1re évaluation : +2 à +6 points (Lucid top 6 36 → 40 %, Bulenox top 6 40 → 45 %, MFFU 46 → 51 %, Topstep 47 → 51 %).

## 12/12/2026 — v6.62 : compte crypto à part, 100 €, 24 h/24, son propre feu vert (`python3 scripts/crypto-acct-research.py`, `crypto-acct-portfolio.py`, `crypto-acct-export.py`)
Demande de l'utilisateur. 11 cryptos (BTC, ETH, SOL, XRP, ADA, DOGE, LTC, LINK, DOT, BCH, AVAX), contrats perpétuels Binance, bougies 1 h / 4 h et
funding réels, janv. 2020 → nov. 2026 ; frais 0,045 % + glissement 0,02 % par côté. Réglages choisis sur 2020–2023, jugés sur 2024 → nov. 2026.
- 60 variantes (cassures 1 h / 4 h, tendance N jours, croisements de moyennes, retours à la moyenne) : les retours à la moyenne perdent partout ;
  les stratégies de tendance tiennent hors échantillon. Retenues : cassure 4 h (20 bougies, stop 2 ATR, suiveur 5 ATR, dans les 2 sens :
  +0,12 R/trade sur 2024–26, 9 cryptos sur 11 positives) + tendance 20 jours en achats (+0,11 R/trade).
- Les 11 cryptos bougent ensemble : les pertes s'additionnent (2026 : jusqu'à −98 R avant de finir à +30 R). D'où 0,25 % de risque par trade.
- Feu vert (boosting, R attendu, entraîné sur les seuls trades de ce compte, refus des 25 % les plus faibles), test glissant année par année :
  gardés mieux que tous en 2022, 2024, 2025, 2026, pas en 2023 (+0,29 contre +0,30 R). Pire baisse en R −174 → −112.
- Portefeuille 100 €, 0,25 % par trade, levier total ≤ 5 × : 2024 → nov. 2026 +19 %/an (pire baisse −36 %) sans feu vert, **+31 %/an (−24 %)** avec.
- Limites : le choix de la combinaison (parmi 5) et du risque a été fait en voyant aussi 2024–26 ; 2025 et 2026 sont presque plats sans feu vert.
  En vrai, positions trop petites pour un exchange (≈ 5 € par position) : c'est un compte de suivi.
Détail : `docs/crypto-acct-2026-12-12.txt`. Bot : `src/cryptoAcct.js`, `/crypto`, carte sur le site ; CRYPTO_ACCT=0 pour couper,
CRYPTO_ACCT_RISK, CRYPTO_ACCT_LEV, CRYPTO_ACCT_AI=record (noter sans bloquer). Prix Binance, Hyperliquid en secours.

## 12/12/2026 — v6.63 : Topstep, règle de constance 55 % (officielle depuis sept. 2026) ; plafond de risque ouvert testé, pas appliqué

Règles Topstep 50K revérifiées sur help.topstep.com : tout correspond sauf la constance (55 %, le bot avait 50 %) → corrigé.
Effet MC minime (+49 $ médian sur l'année). Plafond de risque ouvert (OPENRISK) : 1 000 / 1 500 $ ne se déclenchent jamais
depuis v6.55, 750 $ fait perdre de l'argent → pas appliqué. Les 4 évaluations ratées en live datent d'avant v6.55
(3 positions Nasdaq en même temps, jusqu'à 2 639 $ de risque ouvert). Détail : docs/topstep-rules-2026-12-12.txt

## 12/12/2026 — v6.64 : règles de retrait officielles (Apex 50 %, Bulenox 40 % + 1 000 $ min, Tradeify 35 % + 53 000 $ + 1 500 $ max) ; MFFU en 3 comptes (Builder, Rapid EOD, Pro)

Demande de l'utilisateur après la vérification des règles. Gain net médian 1 an avant → après : Apex 7 580 → 5 580 $, Bulenox 3 562 → 3 524 $,
Bulenox top 6 1 729 → 1 350 $, top 6+4 2 915 → 1 724 $, Tradeify 2 511 → 1 152 $. MFFU : Builder 4 708 $, Rapid EOD 11 456 $, Pro 15 052 $
(les deux derniers probablement optimistes : prix et plafonds non confirmés). Détail : docs/firm-rules-2026-12-12.txt
Ajout (même version) : LucidPro 50K et LucidDaily 50K en comptes séparés. Gain net médian 1 an : LucidFlex intraday 2 410 $,
LucidPro 2 912 $, LucidDaily 5 723 $ (2e moitié 982 / 3 256 / 6 219 $). LucidDirect pas ajouté (pas d'évaluation).

## 12/12/2026 — v6.65 : comptes Crypto Fund Trader « Break » 50K (évaluation + financé) sur les signaux du compte crypto

Demande de l'utilisateur. Prop firms crypto rejouées (scripts/crypto-prop-sim.py, docs/crypto-prop-2026-12-12.txt) : la plupart
perdent avec nos stratégies de tendance ; CFT Break à 1 % de risque avec feu vert : net médian +6 760 $ / an (10 % pires −9 571 $,
~15 financés perdus / an, très variable). Deux comptes paper : cftb_eval (rachetée après chaque échec ou réussite) et cftb_funded
(financé d'office, retrait chaque semaine si meilleur jour ≤ 40 % du gain du cycle, 80 %). Perte max suiveuse 2 000 $ sous le plus
haut solde fermé, touchée par l'équité. Risque fixe 500 $ par trade (CRYPTO_PROP_RISK=1). CRYPTO_PROP=0 pour les couper.

## 24/12/2026 — 7e série sur 16 ans (`histdata-index.py`, `newstrats7-screen.py`, `newstrats7-check.py`, `audit-16y.js`, `eval-16y.js`) : rien d'ajouté, mais alerte sur les stratégies actuelles
Nasdaq 100 et S&P 500 en 5 min 2011 → nov. 2026 (HistData, sans volume ; heures corrigées comme pour l'or). Sur la période commune, mêmes trades que Polygon à peu de chose près (n_noise : +0,16 R contre +0,06 R).
- **266 tests jamais faits** (nuit / Londres → séance, fin de veille → nuit, gamma de fin de séance, écart + 1re demi-heure, force relative Nasdaq − S&P, range de nuit, jour de la semaine) : 2 passent (hasard : 0,03 en moyenne, 1 au plus).
  - Écart + 1re demi-heure dans le même sens, suivi de 10 h à 12 h : positif sur tous les réglages, mais le gain fond avec 1 à 2 min de retard (2022–26 : +0,084 → +0,047 % par trade, t 0,8). ❌
  - Force relative Nasdaq − S&P avant l'ouverture : négative ou nulle en 2022–26 dès qu'on change le réglage. ❌
- ⚠️ **Les 9 stratégies Nasdaq des comptes « 1 trade par jour » n'ont aucun avantage avant 2025** : 0,00 / −0,01 / +0,01 R par trade (2011–16 / 2017–21 / 2022–24), +0,09 R en 2025–26, la période qui a servi à les choisir. Évaluation simplifiée +10 % / −10 % à 2 % : 52 / 45 / 63 % puis 93 %.
- **La zone de bruit sans objectif de gain (`n_noise`) tient sur les 4 périodes** : +0,07 / +0,18 / +0,15 / +0,16 R, 33 à 36 % de gagnants. En 1 trade par jour (30 jours de référence) : +0,18 / +0,28 / +0,21 puis −0,04 R en 2025–26.
Limites : pas de volume (VWAP = moyenne simple), CFD et non future, évaluation simplifiée (sans argent, Dow, S&P, x_vp1x ni IA).

## 25/12/2026 : The5ers 100K et LucidDaily 150K « 1 trade par jour » (comptes paper, demande de l'utilisateur)

`scripts/year-mc.js` (600 parcours, 1 an, sans l'IA feu vert ; toutes les données / 2e moitié). Évaluation LucidDaily 150K comptée 300 $.

| Compte | Risque | 1re évaluation réussie | Gain net médian | 10 % pires (2e moitié) |
|---|---|---|---|---|
| The5ers | 1 500 $ | 89 / 65 % | 20 868 / 5 306 $ | −810 $ |
| The5ers | 1 200 $ | 91 / 64 % | 15 344 / 2 762 $ | −405 $ |
| LucidDaily 150K | 1 000 $ | 87 / 56 % | 2 454 / −600 $ | −900 $ |
| LucidDaily 150K | 750 $ | 86 / 58 % | 1 323 / −300 $ | −600 $ |

Aucun ne respecte le critère v6.71 (10 % pires années positives sur la 2e moitié) : gardés en paper pour comparer. Règles The5ers et
prix à vérifier avant d'acheter. Non simulés : 3 jours gagnants à 500 $ (The5ers), blocage des entrées autour des annonces.

### Réglage des risques (25/12/2026, 1 000 parcours, choix sur la 1re moitié, vérification sur la 2e)

| Compte | Risque éval / financé | Médiane 1re / 2e moitié | 10 % pires 2e | 1re éval réussie 2e | Évals achetées par an (2e) |
|---|---|---|---|---|---|
| The5ers 100K | 2 000 / 2 000 $ (avant 1 500) | 46 985 / 7 419 $ | −1 215 $ (avant −810) | 55 % (avant 65) | 1,8 |
| LucidDaily 150K | 5 000 / 5 500 $ (avant 1 000) | 64 626 / 20 031 $ | 1 721 $ | 25 % | 46,7 |
| LucidDaily 150K, éval à 385 $ | idem | 2e : 15 940 $ | −3 299 $ | 25 % | 46,7 |

LucidDaily 150K : un stop peut dépasser la perte max (4 500 $) ; la rentabilité vient du rachat répété d'évaluations (≈ 14 000 $ de frais par an).
FTMO 1 trade/jour laissé à 2 % : 2e moitié 11 770 $ contre 7 988 $ à 1,5 %.

## 28/12 → 30/12/2026 : Prime 2026, Prime 2027, Blitz, et tous les comptes sur 2012–2024

- **Prime 2026** (12 stratégies choisies après coup sur 2026) : `docs/prime2026-2026-12-28.txt`. **Prime 2027** (4 stratégies Nasdaq / S&P 500 choisies sur 2011–2026) : `docs/prime2027-2026-12-28.txt`.
- **Blitz** (FTMO 2 étapes 200K, 6 cassures Nasdaq / S&P 500, 2 % par trade) : environ 55 000 $ par an sur 2016–2026 avec des réglages choisis à l'aveugle et une entrée 1 minute après le signal (69 000 $ sans retard, 36 000 $ avec 5 minutes, soit à peu près une stratégie sans avantage) ; 2025 et 2026 faibles (1 000 et 5 000 $). Environ la moitié du résultat vient de la perte limitée au prix de l'évaluation. Pas d'entrée à partir de 14 h à New York (règle FTMO des 2 heures, v6.109). Rejetés : ordre limité, 3 % par trade, choix des stratégies avec le retard. `docs/blitz-2026-12-30.txt`.
- **Bougie jugée avant sa fin** : le bot lisait parfois la dernière bougie quelques secondes (jusqu'à 2 min avec Yahoo) avant sa clôture, et passait à un moment de la minute qui dépendait de son démarrage. Corrigé en v6.107 (`src/mt5.js`, `src/markets.js`, `src/gold.js`, `src/ticker.js`, `test/asof.test.js`). Les simulations, elles, utilisent des bougies finies : elles n'étaient pas touchées, mais supposent une entrée pile à la clôture (sauf Blitz sur le site).
- **Les comptes « 1 trade par jour » et Ultra Prime ne tiennent pas hors des 2 années qui ont servi à les choisir** : −4 700 à +3 200 $ par an sur 2012–2024. `docs/annees-anciennes-2026-12-30.txt`.
- **Erreur corrigée** : la Monte Carlo (`scripts/year-mc.js`) n'appliquait pas le filtre de tendance que le bot applique en direct sur FTMO et The5ers. Les tableaux FTMO / The5ers de ce journal
  écrits avant le 30/12/2026 sont donc trop optimistes (exemple : FTMO 100K 1 trade/jour 25 246 → 7 808 $, The5ers 27 493 → 6 817 $). Prime 2026 / 2027, simulés sans ce filtre, ne l'ont plus en direct depuis v6.106.
- **Remettre les stratégies à jour chaque jour, semaine ou mois** : rien à gagner. Avec une mémoire courte (1 à 12 derniers mois), 13 000 à 40 000 $ par an au lieu de 43 000 à 54 000 $ avec 3 ans ou tout le passé ; avec une mémoire longue, le rythme ne change rien de mesurable. `docs/blitz-2026-12-30.txt`.
- **Programme MT5 démo** (`mt5-demo/`) : recopie les trades de Blitz dans un compte démo MetaTrader 5, depuis le PC. Rejoué sur 2024–2026 : 717 trades sur 728 pris, même résultat que le bot à peu de chose près. Pas encore essayé sur un vrai MT5.
- **Meilleur compte Lucid pour 2027** : LucidDaily 150K, perte max en fin de journée dans les 2 phases (≈ 385 $ avec code), vote de 12 stratégies Nasdaq en MNQ. Une évaluation passe dans 55 à 70 % des cas avant fin 2027 et 78 à 87 % en 24 mois (pas de limite de temps) ; 2 à 3 % des comptes financés sautent en 12 mois ; +850 à +3 000 $ en moyenne en 2027, mais 0 $ reçu dans la majorité des cas. Or, pétrole, argent et achat de nuit testés : rejetés. `docs/lucid-2027-2026-12-30.txt`, scripts dans `blitz-lab/lucid/`.
- **Lucid, plusieurs petites évals** : avec une seule éval le plafond est ≈ 63 % en 12 mois (aveugle), toutes tailles. LucidDaily 50K à ≈ 85 $ l'essai (éval fin de journée, financé en séance), 5 essais au plus : financé en 2027 dans 91–94 % des cas, année dans le vert 56–73 % (150K prudent 18–39 %), moyenne +1 600 à +3 300 $, ≈ 260 $ d'évals ; 24 mois : 82–97 %. Mais un compte financé saute dans ≈ 4 années sur 10. Vraies années : 27/52 en 12 mois, 37/48 en 24 mois. Euro (6E) rejeté. `docs/lucid-petites-evals-2026-12-31.txt`.
- **Ce plan dans le bot, en argent fictif** (v6.110, `src/lucidVote.js`, `/vote`) : le code du direct rejoué sur 15 ans donne les mêmes votes et les mêmes comptes que la simulation (6 $ d'écart au plus par an). Joué comme en direct, départ le 1er janvier : 9 années sur 15 dans le vert, moyenne +3 700 $ (réglages choisis avec ces mêmes années). Première éval le 4 janvier 2027.

## 01/01/2027 — v6.111 : compte « Vote 200K » (FTMO), bot qui se relance seul, IA bourse corrigée

- **Vote 200K** (`src/ftmoVote.js`, `FTMO_VOTE`, demande de l'utilisateur) : les 12 votes du compte Lucid sur un défi FTMO 2 étapes 200K, risque moyen, en argent fictif. Simulation à l'aveugle sur un an : +18 800 $ en médiane, 81 % dans le vert, 1 année sur 10 sous −2 600 $ ; autour de zéro en 2016, 2017, 2019 et 2023. Le code du direct donne les mêmes montants que la simulation après chaque séance de 2012 à 2026. `docs/ftmo-vote-2026-12-31.txt`.
- **Direct contre backtest, 19/11 → 31/12/2026** : `docs/direct-vs-backtest-2026-12-31.txt`. Le bot s'est arrêté 2 h 23 le 31/12 pendant qu'il faisait une vidéo, très probablement faute de mémoire (pas prouvé). L'encodage prend maintenant ≈ 90 Mo au lieu de 190 (fichier un peu plus gros, même image), la taille baisse si la mémoire manque, et un petit processus relance le bot s'il tombe ou se bloque (`src/supervisor.js`, `src/life.js`), avec un message privé qui dit combien de temps il a été arrêté.
- **UNG retiré** (gaz, en essai) : perdant en direct.
- **IA bourse** (paper, 150 trades du 15 au 31/12/2026 rejoués) : les frais simulés étaient 10 fois trop élevés, sauf sur l'or (vrais frais de Hyperliquid : 0,009 % par sens, 0,09 % sur l'or), et n'étaient pas comptés dans le risque. Avec les vrais frais, les frais dans le risque et un stop d'au moins 2 fois les frais : −5 800 $ au lieu de −18 800 $ (or −7 400 $, le reste +1 600 $ : petit échantillon). L'or est à plat du vendredi 16 h 45 (New York) à la réouverture. L'IA crypto a le même défaut en plus léger, pas touchée.
