# Flow breakout 4 h — cassure confirmée par volume + delta

## Règles (figées, testées telles quelles)
- Bougies **4 h** de contrats perpétuels Binance (vrai delta = 2 × taker buy − volume).
- **Achat** : la bougie clôture au-dessus du plus haut des **20** bougies précédentes, elle est haussière, son **volume** est > moyenne + 0,5 σ (100 bougies précédentes) et son **delta / volume** est > moyenne + 0,5 σ. **Vente** : symétrique.
- Entrée à l'ouverture de la bougie suivante. Stop initial **1,5 ATR(14)**, puis stop suiveur : meilleur plus haut clôturé − **3 ATR**. Sortie au plus tard après 60 bougies (10 jours). Une position par marché.
- Risque conseillé : 0,5 % par trade et par marché.

## Résultats après frais (BTC/ETH 0,08 % aller-retour, or 0,05 %)
| | Cassure seule | + volume | + volume + vrai delta |
|---|---|---|---|
| BTC 2020–26 | +0,31 R | +0,45 R | **+0,57 R** (326 trades, PF 1,95) |
| ETH 2020–26 | +0,28 R | +0,39 R | **+0,43 R** (335 trades, PF 1,69) |
| BTC+ETH 2020–21 / 22–23 / 24–26 | | | +0,60 / +0,40 / +0,51 R |
| Or (XAUUSDT, déc. 25–oct. 26) | +0,09 R (65) | +0,36 R (46) | +0,83 R (19 trades seulement) |
| Argent / QQQ (perp) | | | −0,10 R (21) / +0,25 R (18) : trop peu de trades |

- Delta **estimé** (prix + volume) = même résultat que le volume seul : le vrai delta apporte un petit plus, pas l'estimation.
- **Nasdaq / S&P en journalier (1999–2026)** : le filtre volume / delta dégrade (QQQ −0,12 R contre +0,09 R pour la cassure seule). Non validé sur le Nasdaq.
- Une grande partie du gain vient de la cassure + stop suiveur (tendance), pas du flux d'ordres : le flux d'ordres ajoute environ +0,1 à +0,25 R par trade.
- Portefeuille BTC+ETH+or+argent+QQQ à 1 % par trade : +4,2 %/mois en moyenne, mais 52 % de mois positifs, pire mois −12,7 %, creux max −22,6 % (dominé par BTC/ETH). Pas compatible avec une limite de perte FTMO / Lucid.

## Non pris en compte
Funding des perpétuels (positions jusqu'à 10 jours), glissement sur les stops, biais haussier du crypto 2020–26, séparation achats / ventes non testée.

Scripts : `of_research.cjs` (5 familles, 15 min / 1 h / 4 h), `flow_breakout.cjs` (grille), `flow_final.cjs` (paramètres figés + portefeuille), `flow_daily.cjs` (Nasdaq / S&P / or journalier). Résultats : `results_*.txt`.

---

## Version compte prop firm « ~1 %/mois, zéro rupture » (FTMO simulé, 11 cryptos CFD)
- Marchés : BTC, ETH, SOL, XRP, ADA, DOGE, LTC, LINK, DOT, BCH, AVAX. Trois variantes de flow breakout par marché : 4 h N20 (volume z>0,5, delta z>0,5), 4 h N40 (idem), 1 h N40 (volume z>1, delta z>1). Stop suiveur comme ci-dessus.
- Gestion : risque par trade 0,1 à 0,2 % ; risque ouvert cumulé max 3 à 4 × le risque par trade (0,3 à 0,6 %) ; arrêt du jour à −1,5 % (clôture de tout) ; **dès que le mois atteint +1 %, on clôture tout et on ne reprend pas avant le mois suivant** ; retrait des gains chaque mois.
- Résultats (2020–oct. 2026, 82 mois, perte jour 3 % et perte max suiveuse 10 % respectées, 0 rupture) : 72 à 85 % des mois à +1 % ou plus (train 71–85 %, test 74–88 %), moyenne 0,45 à 0,55 %/mois (les mois perdants tirent la moyenne vers le bas), pire mois −3,2 à −6,1 %, pire jour −1,1 à −1,6 %, creux max 6,3 à 9,6 %.
- Réglage prudent conseillé : risque 0,1 %, plafond 0,3 %, cible +1 % → 72 % des mois ≥ +1 %, pire mois −3,2 %, creux max 6,3 %.
- Limites : un seul historique, réglage choisi parmi 108 combinaisons, funding et glissement non comptés ; attendre moins en vrai.
- 2 %/mois avec 80 % de mois gagnants : non atteint sans rupture (max 61 % sans rupture). Autres familles testées (retour à la moyenne avec delta, absorption à petite cible, funding extrême, paire ETH/BTC) : toutes perdantes ou nulles après frais (`results_alt.txt`).

---

## Lancer les scripts
Node 18+ (testé Node 26, Windows). Les données Binance (bougies 1 min avec volume des acheteurs agresseurs) sont téléchargées dans `data/` au premier lancement (ignoré par git).
`node of_research.cjs` · `node flow_breakout.cjs` · `node flow_final.cjs` · `node flow_multi.cjs` (11 cryptos + compte FTMO simulé) · `node flow_firms2.cjs` (règles par prop firm). Simulation seulement, aucun ordre envoyé. Pas un conseil financier.
