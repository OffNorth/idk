/**
 * Compte FTMO simulé en direct (paper trading) : suit les trades de certaines stratégies du bot, avec une taille
 * calculée au risque, et applique les règles du challenge FTMO en 2 étapes (voir src/ftmo.js).
 *   Étape 1 : +10 % · Étape 2 : +5 % · puis compte « financé » (on suit les gains mensuels, partage 80 %).
 *   Échec si la perte du jour atteint 5 % du capital initial (sous le solde de la veille, positions comprises)
 *   ou si le compte perd 10 % du capital initial. Après un échec, un nouveau challenge démarre le jour de trading suivant.
 * Deux comptes indépendants : « gold » (data/ftmo.json, stratégies FTMO_STRATEGIES) et « nas100 »
 * (data/ftmo-nas.json, stratégies FTMO_NAS_STRATEGIES).
 */
const { ftmoDay, cmeDay, effectiveTarget, payoutConsistent } = require('./ftmo');
const { RULES } = require('./sizing');

/**
 * Micro-futures CME (compte Lucid) : valeur d'un contrat = prix × mult ; frais aller-retour par contrat
 * (commission ≈ 1,5 $ + 1 tick de glissement par côté). Cours en direct : or GC=F, Nasdaq ^NDX, S&P ^GSPC, EUR/USD.
 */
const MICRO = {
  gold: { mult: 10, fee: 3.5, name: 'MGC' }, // 10 onces
  nas100: { mult: 2, fee: 2.5, name: 'MNQ' }, // 2 $ par point
  nasx: { mult: 2, fee: 2.5, name: 'MNQ' }, // Nasdaq 24 h (cours des futures NQ=F) : même micro-contrat
  spx: { mult: 5, fee: 4, name: 'MES' }, // 5 $ par point
  eurusd: { mult: 125_000, fee: 17, name: '6E' }, // 125 000 € : Lucid n'a pas le micro M6E (produits autorisés, nov. 2026)
  silver: { mult: 1000, fee: 3.5, name: 'SIL' }, // 1 000 onces (cours SI=F en $ / once)
  dow: { mult: 0.5, fee: 2.5, name: 'MYM' }, // 0,5 $ par point
  russell: { mult: 5, fee: 2.5, name: 'M2K' }, // 5 $ par point
};

/**
 * Évaluation LucidFlex (sources secondaires nov. 2026, à vérifier sur le site de Lucid) : +6 %, pas de perte du jour
 * (option payante, « souple »), perte max 2 000 $ (50K) / 3 000 $ (100K) suiveuse en fin de journée (séance CME, 17 h
 * New York), bloquée à capital + 100 $, meilleur jour ≤ 40 % du gain (évaluation seulement), micro-futures en contrats
 * entiers (40 / 60 au plus), pas d'achat et de vente en même temps (couverture interdite).
 * Compte financé : pas de règle de régularité ; retrait après 5 jours gagnants ≥ 150 $, ≤ 50 % du gain et ≤ 2 000 /
 * 3 000 $, 500 $ au moins, 90 % pour le trader.
 */
const lucidProgram = (capital, cfg = {}) => ({
  key: `lucid${Math.round(capital / 1000)}k`, label: 'LucidFlex evaluation', firm: 'Lucid', steps: 1, target: 6, daily: Infinity,
  maxUsd: capital > 75_000 ? 3000 : 2000, lockAt: 100, eod: true, bestDay: cfg.lucidConsistency ?? 40, minDays: 2, contracts: true,
  maxContracts: capital > 75_000 ? 60 : 40, levCap: null, split: 90,
  payout: { rule: 'lucid', cycleDays: 5, minDay: cfg.lucidPayoutMinDay ?? 150, share: 0.5, cap: capital > 75_000 ? 3000 : 2000, min: 500, max: 5 },
  /*
   * Compte financé LucidFlex (centre d'aide Lucid, articles « LucidFlex Funded Account », « Scaling Plan »,
   * « Drawdown », « Payouts », oct. 2026) : pas de règle de régularité, pas de perte du jour, perte max 2 000 $ suiveuse
   * en fin de journée, bloquée à capital + 100 $ dès que le solde dépasse capital + 2 100 $ OU dès le 1er retrait ;
   * contrats selon le gain (plan de scaling, mis à jour à la fin de chaque séance, un retrait peut faire redescendre) ;
   * 5 retraits au plus, puis le compte passe en réel.
   */
  funded: {
    label: 'LucidFlex funded', bestDay: 0, minDays: 0,
    scaling: capital > 75_000 ? [[0, 30], [1000, 40], [2000, 50], [3000, 60]] : [[0, 20], [1000, 30], [2000, 40]],
  },
});
/**
 * Autres prop firms futures 50K (demande de l'utilisateur, 01/12/2026), règles d'évaluation d'après des sources
 * secondaires de nov. 2026 (à vérifier sur chaque site) ; npm run lucid-ideas3, idée 39 : en mode « rapide » (comme
 * l'ancienne évaluation Lucid intraday), 1er compte financé en 12–13 j médians, coût moyen 31 $ (Bulenox avec code)
 * à 192 $ (Tradeify). Retraits du compte financé : règles APPROXIMATIVES (cycle de jours gagnants, part du gain, plafond).
 *   fundedMul : facteur sur le risque du compte FINANCÉ (04/12/2026, Monte Carlo ONLY=49 FM=0.33 : retrait médian 0 → 780–930 $ par an,
 *   années perdantes 55–61 → 36–43 %) ; les 5 prop firms (Tradeify et MFFU : 0,33 aussi, 04/12/2026 : retrait médian 770–936 $).
 *   09/12/2026 : remis à 1 (Tradeify 0,5) : Monte Carlo sur 1 an avec rachats et retraits (scripts/year-mc.js), gain net médian
 *   × 0,33 → × 1 : Bulenox 1 518 → 5 343 $, Topstep 1 517 → 10 516 $, Apex 1 298 → 7 700 $, MFFU 1 434 → 8 170 $, Tradeify 1 351 → 2 763 $ (× 0,5).
 *   dayStopUsd : perte du jour qui ferme les positions et arrête la journée (pas un échec) ; windowDays : jours
 *   calendaires pour réussir (sinon échec) ; lockAt null : perte max qui suit toujours (pas de blocage).
 *   evalMul / maxLosses : (04/12/2026 : 5 → 3.75 pour 1,5 % par trade au lieu de 2 %, ONLY=45) risque intraday d'évaluation (× au lieu du × 3 de Lucid) et pertes par jour, choisis firme par
 *   firme (npm run lucid-ideas3, idée 41, 01/12/2026, rachat après chaque échec, nov. 24–26) : 1er compte financé en
 *   6–8 j médians au lieu de 12–13 j, financé en ≤ 30 j 96–99 % au lieu de 84–89 %, coût moyen +6 à +48 $ (évaluations
 *   rachetées plus souvent) ; les stratégies actuelles restent les meilleures (ajouter d'autres stratégies Nasdaq ou les
 *   journalières ralentit partout).
 */
const FIRM_RULES = {
  // 12/12/2026 (vérification des règles officielles, demande de l'utilisateur) : règle de régularité au retrait
  // (consistency : meilleur jour du cycle ≤ x % du gain du cycle), buffer (seul le gain au-dessus est retirable) ;
  // docs/firm-rules-2026-12-12.txt
  bulenox: { brand: 'Bulenox', evalMul: 3.75, fundedMul: 1, maxLosses: 2, maxUsd: 2500, lockAt: 100, bestDay: 0, minDays: 1, maxContracts: 70, dayStopUsd: 1100, split: 90, price: '175 $ (≈ 19 $ avec code)',
    payout: { rule: 'lucid', cycleDays: 10, minDay: 1, share: 0.5, cap: 2000, min: 1000, consistency: 40 } },
  topstep: { brand: 'Topstep', evalMul: 3.75, fundedMul: 1, maxLosses: 3, maxUsd: 2000, lockAt: 0, bestDay: 55, minDays: 2, maxContracts: 50, split: 90, price: '49 $ / mois',
    payout: { rule: 'lucid', cycleDays: 5, minDay: 150, share: 0.5, cap: 5000, min: 125 } },
  // bots : 'banned' = la firme interdit le trading automatisé (Apex : interdit sur les comptes financés PA, d'après la vérification des règles de décembre 2026) ;
  // le compte reste simulé ici, mais en vrai il se trade à la main, signal par signal (site : badge « bots interdits »)
  apex: { brand: 'Apex', bots: 'banned', evalMul: 3.75, fundedMul: 1, maxLosses: 2, maxUsd: 2000, lockAt: 100, bestDay: 0, minDays: 1, maxContracts: 60, dayStopUsd: 1000, windowDays: 30, split: 100, price: '249 $ (≈ 60 $ avec code) + activation',
    payout: { rule: 'lucid', cycleDays: 5, minDay: 250, share: 0.5, cap: 2000, min: 500, max: 6, consistency: 50 } },
  // Tradeify Growth : solde ≥ 53 000 $ pour retirer (buffer 3 000 $), 1 500 $ max par retrait, régularité 35 %
  tradeify: { brand: 'Tradeify', evalMul: 3.75, fundedMul: 0.5, maxLosses: 2, maxUsd: 2000, lockAt: null, bestDay: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1250, split: 90, price: '145 $ (≈ 99 $ avec code)',
    payout: { rule: 'lucid', cycleDays: 5, minDay: 150, share: 0.5, cap: 1500, min: 500, buffer: 3000, consistency: 35 } },
  // MyFundedFutures (centre d'aide MFFU, 12/12/2026) : 3 plans 50K suivis à part
  // Builder (153 $) : pas de régularité en évaluation, perte du jour 1 000 $ (pause), 40 micros ; retrait : 2 jours, au-dessus
  // d'un buffer de 2 100 $, 2 000 $ max, régularité 50 %, 5 retraits, 80 % pour le trader
  mffu: { brand: 'MyFundedFutures', label: 'MFFU Builder 50K', evalMul: 3.75, fundedMul: 1, maxLosses: 3, maxUsd: 2000, lockAt: 100, bestDay: 0, minDays: 1, maxContracts: 40, dayStopUsd: 1000, split: 80, price: '153 $ (≈ 92 $ avec code)',
    payout: { rule: 'lucid', cycleDays: 2, minDay: 1, share: 1, cap: 2000, min: 500, max: 5, buffer: 2100, consistency: 50 } },
  // Rapid EOD (≈ 138 $) : régularité 30 %, 4 jours minimum, 30 micros, pas de perte du jour ; retrait chaque jour dès 500 $
  // au-dessus du buffer de 2 100 $, pas de plafond publié, 90 %
  mffur: { brand: 'MyFundedFutures', label: 'MFFU Rapid EOD 50K', evalMul: 3.75, fundedMul: 1, maxLosses: 3, maxUsd: 2000, lockAt: 100, bestDay: 30, minDays: 4, maxContracts: 30, split: 90, price: '≈ 138 $',
    payout: { rule: 'lucid', cycleDays: 1, minDay: -Infinity, share: 1, cap: Infinity, min: 500, buffer: 2100 } },
  // Pro (≈ 133 $) : régularité 50 %, 2 jours minimum, 30 micros ; retrait après 14 jours calendaires (≈ 10 séances) au-dessus
  // du buffer de 2 100 $, 1 000 $ minimum, 80 %
  mffup: { brand: 'MyFundedFutures', label: 'MFFU Pro 50K', evalMul: 3.75, fundedMul: 1, maxLosses: 3, maxUsd: 2000, lockAt: 100, bestDay: 50, minDays: 2, maxContracts: 30, split: 80, price: '≈ 133 $',
    payout: { rule: 'lucid', cycleDays: 10, minDay: -Infinity, share: 1, cap: Infinity, min: 1000, buffer: 2100 } },
  // Lucid Trading, autres plans 50K (12/12/2026, demande de l'utilisateur ; support.lucidtrading.com + sites de comparaison) :
  // marque « Lucid Trading » (et pas 'Lucid') pour rester des comptes à part (pas le compte financé Lucid commun)
  // LucidPro (≈ 172 $) : pas de régularité en évaluation, 1 jour, 40 micros ; financé : retrait au-dessus du buffer de 2 100 $,
  // dès 500 $, 2 000 $ max (2 500 $ ensuite, pas modélisé), régularité 40 % par cycle, 5 retraits, 90 %
  lucidpro: { brand: 'Lucid Trading', label: 'LucidPro 50K', evalMul: 3.75, fundedMul: 1, maxLosses: 3, maxUsd: 2000, lockAt: 100, bestDay: 0, minDays: 1, maxContracts: 40, split: 90, price: '≈ 172 $',
    payout: { rule: 'lucid', cycleDays: 3, minDay: -Infinity, share: 1, cap: 2000, min: 500, max: 5, buffer: 2100, consistency: 40 } },
  // LucidDaily (≈ 94–122 $) : régularité 50 % en évaluation (officiel), 2 jours, 40 micros, perte max en fin de journée ;
  // financé : retrait chaque jour au-dessus du buffer de 2 100 $, dès 500 $, pas de plafond publié, pas de régularité, 90 %
  // annonces US fortes interdites en financé : à plat autour (src/newsCal.js, 15/12/2026) ; pas modélisé : revue « live » après un jour à + 8 000 $
  luciddaily: { brand: 'Lucid Trading', label: 'LucidDaily 50K', evalMul: 3.75, fundedMul: 1, maxLosses: 3, maxUsd: 2000, lockAt: 100, bestDay: 50, minDays: 2, maxContracts: 40, split: 90, price: '≈ 108 $',
    payout: { rule: 'lucid', cycleDays: 1, minDay: -Infinity, share: 1, cap: Infinity, min: 500, buffer: 2100 } },
};
const FIRM_IDS = Object.keys(FIRM_RULES);
// Comptes de prop firms futures suivis par le bot : les 5 firmes + Bulenox « top 6 » (règles Bulenox, 6 meilleures stratégies)
// Comptes « Ultra Prime » (13/12/2026) : un par prop firm, id = base + « u »
const ULTRA_BASE = Object.fromEntries([...FIRM_IDS, 'lucid'].map((b) => [`${b}u`, b]));
const ULTRA_IDS = Object.keys(ULTRA_BASE);
// Comptes « sélectifs » (15/12/2026) : id = base + « s » (LucidDaily 100K : luciddaily100s)
const SELECT_BASE = { bulenoxs: 'bulenox', topsteps: 'topstep', apexs: 'apex', mffus: 'mffu', mffurs: 'mffur', mffups: 'mffup', lucidpros: 'lucidpro', luciddailys: 'luciddaily', luciddaily100s: 'luciddaily' };
const SELECT_IDS = Object.keys(SELECT_BASE);
const ONE_DAY_BASE = { bulenox1: 'bulenoxu', topstep1: 'topstep', topstepu1: 'topstepu', apexu1: 'apexu', mffuu1: 'mffuu', lucidprou1: 'lucidprou', luciddailyu1: 'luciddailyu', luciddaily1: 'luciddailyu', luciddaily150: 'luciddailyu', alphas1: 'alphas' };
// Versions 1 trade/jour gardées en 50K même si leur compte de base est passé en 100K (ACCOUNTS_100K) : LucidDaily 50K 1 trade/day (17/12/2026)
const ONE_DAY_50K = new Set(['luciddaily1', 'luciddaily150']);
const PROP_IDS = [...FIRM_IDS, 'bulenox6', 'lucid10', 'bulenox10', 'lucidc', 'lucidx', 'lucid1', ...SELECT_IDS, ...ULTRA_IDS, 'alphas', ...Object.keys(ONE_DAY_BASE)];
const firmProgram = (id) => {
  const F = FIRM_RULES[id];
  return {
    key: `${id}50k`, label: `${F.brand} evaluation`, firm: F.brand, steps: 1, target: 6, daily: Infinity, maxUsd: F.maxUsd, lockAt: F.lockAt, eod: true,
    bestDay: F.bestDay, minDays: F.minDays, contracts: true, maxContracts: F.maxContracts, levCap: null, split: F.split, dayStopUsd: F.dayStopUsd, windowDays: F.windowDays,
    // compte financé : plan de contrats progressif comme Lucid (sans lui, les journalières à 7,5 % prendraient plus que la perte max)
    payout: F.payout, funded: { label: `${F.brand} funded`, bestDay: 0, minDays: 0, windowDays: undefined, dayStopUsd: undefined, scaling: [[0, 20], [1000, 30], [2000, 40]] },
  };
};
/**
 * The5ers High Stakes 100K, règles relevées le 25/12/2026 (centre d'aide cité par des sites tiers, à vérifier avant d'acheter) : 2 étapes
 * (+10 % puis +5 %), perte du jour 4 %, perte max 8 % fixe, 3 jours à ≥ 0,5 % de gain (500 $) par étape et par retrait, retraits tous les
 * 14 jours, 80 %, 500 à 4 000 $ (le reste du gain reste sur le compte), pas d'ordre 2 min autour des annonces fortes (garder une position
 * est permis). Bots permis seulement si le trader possède le code source ; copie de signaux d'autres personnes interdite. Prix ≈ 405 $, 70 % remboursés.
 */
const THE5ERS_PROGRAM = { key: 'the5ers100k', label: 'High Stakes challenge', firm: 'The5ers', steps: 2, daily: 4, max: 8, trailing: false, bestDay: 0, levCap: null,
  minDays: 3, profitDays: 3, profitDayUsd: 500, split: 80, price: 405, refund: 0.7, payout: { rule: 'ftmo', every: 14, min: 500, cap: 4000, goodDays: 3, goodUsd: 500 } };
/** FTMO 200K 2 étapes du compte Blitz (règles officielles relues le 30/12/2026, ftmo.com/en/trading-objectives) : +10 % puis +5 %, perte du jour
 *  5 %, perte max 10 % fixe, 4 jours de trading par étape, pas de règle du meilleur jour, 80 % du gain, 1 080 € remboursés au 1er retrait. */
const BLITZ_PROGRAM = { key: 'ftmo-2step-200k', label: '2-step challenge 200K', steps: 2, daily: 5, max: 10, trailing: false, bestDay: 0, levCap: null, minDays: 4, split: 80, price: 1147, refund: 1 };
/** Plafond de contrats du compte financé Lucid selon le gain du début de séance (plan de scaling). */
const scaledContracts = (tiers, profit) => tiers.reduce((n, [from, max]) => (profit >= from ? max : n), tiers[0][1]);
/** Retraits FTMO (compte financé) : tout le gain tous les 14 jours, 80 % pour le trader, le compte repart du capital. */
const FTMO_PAYOUT = { rule: 'ftmo', every: 14 };

const LUCID_FUNDED_FILE = 'lucid-funded.json';
/** Marchés crypto (compte FTMO seulement ; pas de micro-contrat crypto pris en compte pour Lucid). */
const CRYPTO_MARKETS = new Set(['btc', 'eth']);
/** Marchés à règles propres (risque fixe, pas de filtre de tendance ni de blocage par l'IA) : crypto + Nasdaq 24 h. */
const OWN_MARKETS = new Set(['btc', 'eth', 'nasx']);
/** Lucid financé, après le 1er retrait : risque ramené de × LUCID_FUNDED_RISK_MUL à × LUCID_FUNDED_RISK_MUL_AFTER. */
const lucidAfterPayoutMul = (cfg) => { const b = cfg.lucidFundedRiskMul ?? 1, a = cfg.lucidFundedRiskMulAfter ?? b; return b > 0 ? a / b : 1; };
/**
 * Réglages d'un compte simulé : 'gold' (FTMO, or ou compte combiné), 'nas100' (FTMO Nasdaq), 'lucid' (LucidFlex,
 * évaluation), 'lucid2' (2e évaluation LucidFlex, LUCID_SPLIT) ou 'lucidf' (compte Lucid financé qui tourne à part,
 * LUCID_PARALLEL).
 * LUCID_SPLIT (npm run optimize2, 26/11/2026) : deux évaluations Lucid en même temps, 'lucid' ne prend que l'intraday
 * et 'lucid2' que les journalières (leurs pertes ne s'additionnent plus le même jour) : au moins une réussie en moins
 * d'un an 92 % contre 49 % (nov. 24–26), coût par compte financé 198 $ contre 279 $. Le compte financé prend tout.
 */
function accountOfRaw(cfg, id = 'gold') {
  if (id === 'lucidf') {
    const L = accountOfRaw({ ...cfg, lucidSplit: false }, 'lucid');
    // LUCID_FUNDED_DAILY_ONLY (npm run lucid-improve, 27/11/2026) : le compte financé ne prend que les journalières
    // (retraits 12 mois nov. 24–26 2 253 → 3 021 $, comptes perdus 91 → 78 % ; 2020–24 égal)
    const intra = (st) => !!(st && st.tf && st.tf !== '1d');
    // + LUCID_FUNDED_STRATEGIES : journalières prises seulement par le compte financé (russell:rsi2)
    return { ...L, id: 'lucidf', label: `${L.label} funded`, file: LUCID_FUNDED_FILE, fundedOnly: true, tag: 'funded', enabled: L.enabled && !!cfg.lucidParallel,
      strategies: [...new Set([...L.strategies, ...(cfg.lucidFundedStrategies || [])])],
      riskOf: (m, st, phase) => (cfg.lucidFundedDailyOnly !== false && intra(st) ? 0 : L.riskOf(m, st, phase)) };
  }
  if (id === 'lucidc') {
    // Compte « Claude » (carte blanche de l'utilisateur, 08/12/2026, objectif : réussir une évaluation Lucid en moins d'un mois) :
    // règles et machinerie du compte Lucid top 6, stratégies et risque choisis par Claude (CLAUDE_STRATEGIES, CLAUDE_RISK_NAS_PCT).
    // Sélection pas à pas sur 21 candidates, calibrée sur les 300 premiers jours (déc. 2024 → fév. 2026) et vérifiée sur les
    // 200 derniers : réussite en 30 jours ou moins 53,7 % / 41,2 % (tout 47,7 %) contre 29,2 % / 15,2 % (21,6 %) pour le top 6.
    const list = cfg.claudeStrategies || [];
    const C = accountOfRaw({ ...cfg, top6: true, top6LucidStrategies: list, top6RiskNasPct: cfg.claudeRiskNasPct ?? 0.5, top6RiskGoldPct: cfg.claudeRiskGoldPct ?? 0.4, top6FundedMul: 1 }, 'lucid6');
    const fm = cfg.claudeFundedMul ?? 1; // financé : tout le risque × CLAUDE_FUNDED_MUL (1 depuis le 09/12/2026, docs/year-mc-2026-12-09.txt)
    return { ...C, id, label: 'LucidFlex 50K Claude', emoji: '🤖', file: 'pf-lucidc.json', tag: 'claude', enabled: C.enabled && cfg.claudeAcct !== false, strategies: list,
      riskOf: (m, st, phase) => C.riskOf(m, st, phase) * (phase === 'funded' ? fm : 1) };
  }
  if (id === 'lucidx') {
    // Compte « extrême » (demande de l'utilisateur, 10/12/2026) : LucidFlex 50K, machinerie du compte Claude, risque × EXTREME_RISK_MUL
    // en évaluation et une fois financé, mais jamais plus de EXTREME_MAX_TRADE_USD perdus sur un trade (« il ne doit pas se faire arracher
    // par un trade » : perte max du compte 2 000 $), au plus EXTREME_MAX_LOSSES_DAY pertes par jour ; stratégies EXTREME_STRATEGIES.
    // Réglages choisis par Monte Carlo 1 an (grille de 54 réglages, docs/lucid-extreme-grid2-2026-12-10.txt) : × 4, 1 000 $, 1 perte, Claude + 2 Nasdaq :
    // gain net médian 8 374 $ (Claude 8 728 $), 10 % pires années 5 296 $ (4 931 $), 1re évaluation 46 % (45 %), 2,9 financés perdus par an (4,2).
    // Sans plafond (× 3, 2 625 $ par trade Nasdaq pour 2 000 $ de perte max) : 7 776 $, 1re évaluation 28 %. EXTREME_ACCT=0 pour le couper.
    const list = cfg.extremeStrategies || cfg.claudeStrategies || [];
    const C = accountOfRaw({ ...cfg, claudeStrategies: list }, 'lucidc');
    const k = cfg.extremeRiskMul ?? 1, capPct = ((cfg.extremeMaxTradeUsd ?? Infinity) / (C.program?.capital || C.capital || 50_000)) * 100;
    return { ...C, id, label: 'LucidFlex 50K extreme', emoji: '🔥', file: 'pf-lucidx.json', tag: 'extreme', enabled: C.enabled && cfg.extremeAcct !== false, strategies: list,
      maxLosses: cfg.extremeMaxLossesDay ?? C.maxLosses, riskOf: (m, st, phase) => Math.min(C.riskOf(m, st, phase) * k, capPct) };
  }
  if (id === 'lucid1') {
    // Compte « 1 trade par jour » (demande de l'utilisateur, 11/12/2026, paper pour comparer) : compte Lucid top 6 (mêmes stratégies,
    // n_orb15 à 0,75 R), mais seulement le 1er trade qui s'ouvre chaque jour (la journée est finie ensuite, gagné ou perdu), risque
    // × ONE_DAY_RISK_MUL (2,5) en évaluation et une fois financé. Monte Carlo 1 an (docs/one-trade-lucid6-2026-12-11.txt) : gain net
    // médian +1 857 $ (top 6 : −128 $), 2 moitiés +2 271 / +1 384 $, 1re évaluation 36 %, 10 % pires années −1 360 $. Surtout l'or g_mom8
    // (1er à s'ouvrir, 12 h 15 UTC) ; un trade Nasdaq risque 1 250 $ pour 2 000 $ de perte max. ONE_DAY_ACCT=0 pour le couper.
    const L6 = accountOfRaw({ ...cfg, top6: true }, 'lucid6');
    const k = cfg.oneDayRiskMul ?? 2.5;
    return { ...L6, id, label: 'LucidFlex 50K 1 trade/day', emoji: '1️⃣', file: 'pf-lucid1.json', tag: 'oneday', oneTradeDay: true,
      enabled: L6.enabled && cfg.oneDayAcct !== false, riskOf: (m, st, phase) => L6.riskOf(m, st, phase) * k };
  }
  if (id === 'lucid10' || id === 'bulenox10') {
    // « Top 10 » (demande de l'utilisateur, 06/12/2026) : mêmes comptes que Lucid top 6 / Bulenox top 6 (règles, risques, évaluation)
    // avec 4 stratégies Nasdaq de plus (TOP10_EXTRA : n_orb10l_t075, n_wvb05_t075, n_orb30l_t075, n_wvb07_t05), pour comparer.
    const list = [...new Set([...(cfg.top6LucidStrategies || []).filter((k) => !(cfg.top10Drop || []).includes(k)), ...(cfg.top10Extra || [])])];
    const L10 = accountOfRaw({ ...cfg, top6: true, top6LucidStrategies: list, lucid6Orb15T075: false }, id === 'lucid10' ? 'lucid6' : 'bulenox6');
    return { ...L10, id, label: L10.label.replace(/top 6/, 'top 6+4'), file: `pf-${id}.json`, tag: 'top10', enabled: L10.enabled && cfg.top10 !== false, strategies: list };
  }
  if (id === 'bulenox6') {
    // Bulenox « top 6 » (demande de l'utilisateur, 02/12/2026) : règles et programme du compte Bulenox (perte max 2 500 $,
    // perte du jour 1 100 $, retraits), stratégies et risques du compte Lucid top 6 (TOP6_STRATEGIES, × 3 en évaluation,
    // or à LUCID_EVAL_GOLD_RISK_PCT). BULENOX_TOP6=0 pour le couper.
    const B = accountOfRaw(cfg, 'bulenox');
    const L6 = accountOfRaw({ ...cfg, top6: true, lucid6Orb15T075: false }, 'lucid6');
    return { ...B, id: 'bulenox6', label: 'Bulenox 50K top 6', file: 'pf-bulenox6.json', tag: 'top6', maxSameDir: 0,
      enabled: B.enabled && !!cfg.top6 && cfg.bulenoxTop6 !== false, strategies: L6.strategies, maxLosses: L6.maxLosses, riskOf: L6.riskOf };
  }
  if (SELECT_BASE[id]) {
    // Comptes « sélectifs » (demande de l'utilisateur, 15/12/2026 : peu de trades, les plus sûrs, avec le feu vert) : règles et programme
    // de la prop firm de base (SELECT_BASE), seulement SELECT_STRATEGIES (≈ 3 trades par semaine), intraday à SELECT_RISK[base] % du capital,
    // journalières à × SELECT_DAILY_MUL (15 : 11,25 pour 0,75 %, comme le compte de base) ; même risque en évaluation et une fois financé.
    // Bulenox (bulenoxs) : choisi parmi 9 stratégies (≥ 0,2 R par trade sur la 1re moitié), 1 492 réglages calculés sur la 1re moitié,
    // vérifiés sur la 2e ; autres firmes : mêmes stratégies, risque 0,5 / 0,75 / 1 % le meilleur sur la 2e moitié (docs/bulenox-selectif-2026-12-15.txt).
    // Monte Carlo 1 an, Bulenox : gain net médian 5 324 $ (Bulenox 3 524, Ultra 5 248), 10 % pires années 2 790 $ (−133 / 1 724),
    // 1re évaluation 82 % (50 / 37 %). LucidDaily 100K (luciddaily100s) : règles LucidDaily, capital 100 000 $, perte max 3 000 $,
    // 60 micros (sites de comparaison, à vérifier chez Lucid). SELECT_ACCT=0 pour tous les couper, SELECT_ACCOUNTS pour choisir.
    const base = SELECT_BASE[id], B = accountOfRaw(cfg, base), list = cfg.selectStrategies || [], set = new Set(list);
    const r = cfg.selectRisk?.[id] ?? cfg.selectRiskPct ?? 0.75, dm = cfg.selectDailyMul ?? 15;
    const big = id === 'luciddaily100s';
    const program = big ? { ...B.program, key: 'luciddaily100k', maxUsd: 3000, maxContracts: 60, payout: { ...B.program.payout, buffer: 3100 } } : B.program;
    return { ...B, id, label: `${(B.label || '').replace(/ 50K/, big ? ' 100K' : ' 50K')} selective`, emoji: '🎯', file: `pf-${id}.json`, tag: 'selective', strategies: list,
      ...(big ? { capital: 100_000 } : {}), program,
      enabled: B.enabled && cfg.selectAcct !== false && (cfg.selectAccounts || []).includes(id),
      riskOf: (m, st) => (!st || !set.has(`${m}:${st.id}`) ? 0 : st.tf && st.tf !== '1d' ? r : r * dm) };
  }
  if (ULTRA_IDS.includes(id)) {
    // « Ultra Prime » (demande de l'utilisateur, 13/12/2026) : un compte par prop firm, mêmes règles, programme et stratégies que le
    // compte de base (ULTRA_BASE), quelques stratégies en moins (cfg.ultra[base].drop) et un risque réglé au Monte Carlo 1 an
    // (ACCOUNT_EVAL_MUL / ACCOUNT_FUNDED_MUL « <id>u » ; voir docs/ultra-prime-2026-12-13.txt). ULTRA_ACCOUNTS=… pour choisir les bases.
    const base = ULTRA_BASE[id], B = accountOfRaw(cfg, base); // LucidFlex : l'évaluation intraday (compte « lucid » du Monte Carlo)
    const on = base === 'lucid' ? cfg.lucidEnabled : B.enabled; // stratégies retirées : dans accountOf (après les objectifs ACCOUNT_TP de la base)
    return { ...B, id, label: `${B.label.replace(/ intraday$/, '')} Ultra Prime`, emoji: '💎', file: `pf-${id}.json`, tag: 'ultra',
      enabled: !!on && (cfg.ultraAccounts || []).includes(base) };
  }
  if (FIRM_RULES[id]) {
    // Prop firm futures (Bulenox, Topstep, Apex, Tradeify, MyFundedFutures) : stratégies et risques de l'ancienne
    // évaluation Lucid intraday (« rapide » : × 3, 2 pertes par jour, Nasdaq hors séance) ; une fois financé, sur place,
    // journalières seulement comme le compte Lucid financé
    const Lb = accountOfRaw({ ...cfg, lucidSplit: false }, 'lucid');
    const intra = (st) => !!(st && st.tf && st.tf !== '1d');
    const F = FIRM_RULES[id];
    return { ...Lb, id, firm: F.brand, futures: true, label: F.label || `${F.brand} 50K`, emoji: '🟠', file: `pf-${id}.json`, tag: null, program: firmProgram(id), price: F.price,
      enabled: Lb.enabled && (cfg.propFirms || []).includes(id), maxLosses: F.maxLosses ?? cfg.lucidIntradayMaxLossesDay ?? 2,
      strategies: [...new Set([...Lb.strategies, ...(cfg.lucidFundedStrategies || [])])],
      riskOf: (m, st, phase) => (phase === 'funded' ? (intra(st) ? 0 : Lb.riskOf(m, st, phase) * (F.fundedMul ?? 1))
        : (intra(st) ? Lb.riskOf(m, st, phase) * ((F.evalMul ?? 3) / (cfg.lucidEvalIntradayMul || 3)) : 0)) };
  }
  if (id === 'ftmo1') {
    // FTMO 100K 1 étape « 1 trade par jour » (demande de l'utilisateur, 24/12/2026) : stratégies du compte LucidDaily 50K 1 trade/jour,
    // un seul trade par jour, mais règles FTMO (CFD, perte du jour 3 %, perte max 10 %) et risque maximum FTMO_ONE_DAY_RISK_PCT (1,5 %, demande du 27/12/2026 ; 2 % avant)
    // en évaluation comme une fois financé. Monte Carlo 1 an, 2e moitié des données : gain médian ≈ 7 900 $, 1re éval réussie 80 %, ratée 5 %
    // (délai médian 106 j), aucun compte financé perdu ; sans l'IA feu vert (LIKEFTMO=1 dans scripts/year-mc.js).
    const G = accountOfRaw({ ...cfg, ftmoSpeedMul: 1 }, 'gold');
    const L1 = accountOf(cfg, 'luciddaily1');
    const list = (L1?.strategies || []).filter((k) => { const [m, sid] = k.split(':'); return L1.riskOf(m, { id: sid, tf: '5m' }, 'eval') > 0; });
    const risk = cfg.ftmoOneDayRisk ?? 1.5;
    return { ...G, id: 'ftmo1', label: '100K 1 trade/day', emoji: '1️⃣', file: 'ftmo1.json', tag: 'oneday', oneTradeDay: true, maxSameDir: 0,
      enabled: G.enabled && cfg.ftmoOneDay !== false, strategies: list,
      riskOf: (m, st, phase) => (list.includes(`${m}:${st?.id}`) && st?.tf !== '1d' ? risk : 0) };
  }
  if (id === 'prime26') {
    // FTMO 100K « Prime 2026 » (demande de l'utilisateur, 28/12/2026) : les 12 stratégies intraday au meilleur résultat de l'année 2026,
    // CHOISIES APRÈS COUP. Paper seulement. Simulation 1 an : gain médian 45 653 $ sur 2026 (1re éval réussie 96 %), mais −1 477 $ sur 2025
    // (13 % réussie, 82 % ratée) ; même sélection faite sur janv.–juin 2026 : −0,05 R par trade sur juil.–déc. (docs/prime2026-2026-12-28.txt).
    // trendFilter: false (v6.106) : choisi et simulé sans le filtre de tendance ; avec lui, 9 245 $ au lieu de 46 869 $ sur 2026.
    const G = accountOfRaw({ ...cfg, ftmoSpeedMul: 1 }, 'gold');
    const list = cfg.prime26Strategies || [], risk = cfg.prime26RiskPct ?? 0.75;
    return { ...G, id, label: 'Prime 2026', emoji: '🧪', file: 'prime26.json', tag: 'prime26', maxSameDir: 0, trendFilter: false,
      enabled: G.enabled && cfg.prime26 !== false && list.length > 0, strategies: list,
      riskOf: (m, st) => (list.includes(`${m}:${st?.id}`) && st?.tf !== '1d' ? risk : 0) };
  }
  if (id === 'prime27') {
    // FTMO 100K « Prime 2027 » (demande de l'utilisateur, 28/12/2026) : 4 stratégies Nasdaq / S&P 500 au meilleur résultat sur 16 ans (2011–2026),
    // pas sur une seule année. Méthode vérifiée hors échantillon : choix sur les années passées, résultat de l'année suivante, 2016 → 2026 :
    // +0,07 R par trade, 9 années sur 11 positives en R (docs/prime2027-2026-12-28.txt). Paper seulement ; perdant en 2025 et 2026 dans ce test.
    // trendFilter: false (v6.106) : choisi et simulé sans le filtre de tendance ; vrai moteur 2012–2026 : 9 461 $ par an en moyenne sans, 2 664 $ avec.
    const G = accountOfRaw({ ...cfg, ftmoSpeedMul: 1 }, 'gold');
    const list = cfg.prime27Strategies || [], risk = cfg.prime27RiskPct ?? 1;
    return { ...G, id, label: 'Prime 2027', emoji: '🛡️', file: 'prime27.json', tag: 'prime27', maxSameDir: 0, trendFilter: false,
      enabled: G.enabled && cfg.prime27 !== false && list.length > 0, strategies: list,
      riskOf: (m, st) => (list.includes(`${m}:${st?.id}`) && st?.tf !== '1d' ? risk : 0) };
  }
  if (id === 'blitz') {
    // FTMO 200K « Blitz » (30/12/2026, carte blanche de l'utilisateur : « rapporter le + possible le plus rapidement possible »). Paper seulement.
    // 3 cassures × Nasdaq et S&P 500 (src/blitz.js), défi en 2 étapes, 2 % par trade en évaluation, 1,5 % une fois financé (du capital de départ).
    // fixedRisk : une position par marché, risque ouvert ≤ openPct, perte du jour + risque ouvert ≤ dayPct, positions fermées dès l'objectif atteint,
    // et aucun des réglages FTMO généraux (filtre de tendance, stop suiveur, sorties partielles, réduction selon la marge…) : la simulation est faite sans.
    const G = accountOfRaw({ ...cfg, ftmoSpeedMul: 1 }, 'gold');
    const list = cfg.blitzStrategies || [];
    return { ...G, id, label: 'Blitz 200K', emoji: '⚡', file: 'blitz.json', tag: 'blitz', capital: 200_000, program: BLITZ_PROGRAM, price: '≈ 1 080 €', maxSameDir: 0, dayMgmt: false, newsNoEntry: ['funded'],
      fixedRisk: { openPct: cfg.blitzOpenRiskPct ?? 3, dayPct: cfg.blitzDayRiskPct ?? 3, daysPct: 0.02, reviewDays: 2 },
      enabled: G.enabled && cfg.blitz !== false && list.length > 0, strategies: list,
      riskOf: (m, st, phase) => (list.includes(`${m}:${st?.id}`) && st?.tf !== '1d' ? (phase === 'funded' ? cfg.blitzFundedRiskPct ?? 1.5 : cfg.blitzRiskPct ?? 2) : 0) };
  }
  if (id === 'the5ers1') {
    // The5ers High Stakes 100K « 1 trade par jour » (demande de l'utilisateur, 25/12/2026) : compte ftmo1 (CFD, mêmes stratégies), règles
    // The5ers et risque fixe THE5ERS_RISK_USD (2 000 $) en évaluation comme une fois financé.
    const F1 = accountOfRaw({ ...cfg, ftmoOneDayRisk: ((cfg.the5ersRiskUsd ?? 2000) / 100_000) * 100 }, 'ftmo1');
    return { ...F1, id, firm: 'The5ers', label: '100K 1 trade/day', file: 'the5ers1.json', capital: 100_000, program: THE5ERS_PROGRAM, price: '≈ 405 $', newsNoEntry: true,
      enabled: accountOfRaw(cfg, 'gold').enabled && cfg.the5ersOneDay !== false };
  }
  if (id === 'ftmo6' || id === 'lucid6') {
    // « Top 6 » (demande de l'utilisateur, 01/12/2026) : un compte FTMO et une évaluation Lucid qui ne tradent que les
    // 6 stratégies qui ont le plus rapporté en paper depuis le démarrage (19/11 → 30/11, 1 000 $ par trade) : TOP6_STRATEGIES.
    // Mêmes règles et mêmes risques que les autres comptes de la même société ; sur Lucid, l'or à LUCID_EVAL_GOLD_RISK_PCT.
    // 11/12/2026 (demande de l'utilisateur) : sur le seul compte Lucid top 6, n_orb15 avec objectif 0,75 R (Monte Carlo 1 an : 1re évaluation
    // réussie 31 → 36 %, semaines gagnantes 55 → 60 % ; docs/orb15-t075-2026-12-11.txt). LUCID6_ORB15_T075=0 pour l'originale.
    // Bulenox top 6 et les top 6+4 (qui reprennent cette machinerie) gardent l'originale : lucid6Orb15T075 = false.
    const top = ((id === 'lucid6' ? cfg.top6LucidStrategies : null) || cfg.top6Strategies || []).map((k) => (id === 'lucid6' && cfg.lucid6Orb15T075 && k === 'nas100:n_orb15' ? 'nas100:n_orb15_t075' : k));
    const intra = (st) => !!(st && st.tf && st.tf !== '1d');
    if (id === 'ftmo6') {
      const G = accountOfRaw({ ...cfg, ftmoSpeedMul: 1 }, 'gold');
      // + Tesla gap-and-go (03/12/2026, demande de l'utilisateur) : FTMO seulement (pas de futures Tesla chez Lucid / Bulenox)
      const topF = [...top, ...(cfg.top6FtmoExtra || [])].map((k) => (cfg.top6Gorb30Tp3 ? k.replace(/:g_orb30$/, ':g_orb30_t2') : k)); // g_orb30 avec objectif 2 R (08/12/2026)
      return { ...G, id: 'ftmo6', label: 'Top 6', emoji: '🏆', file: 'ftmo6.json', tag: 'top6', maxSameDir: 0, enabled: G.enabled && !!cfg.top6, strategies: topF,
        riskOf: (m, st, phase) => (topF.includes(`${m}:${st?.id}`) ? G.riskOf(m, st?.id === 'g_orb30_t2' ? { ...st, id: 'g_orb30' } : st, phase) : 0) };
    }
    const L = accountOfRaw({ ...cfg, lucidSplit: false }, 'lucid');
    const evalMul = cfg.lucidEvalIntradayMul ?? 3;
    return { ...L, id: 'lucid6', label: `${L.label} top 6`, file: 'lucid6.json', tag: 'top6', enabled: L.enabled && !!cfg.top6, strategies: top,
      maxLosses: cfg.lucidIntradayMaxLossesDay ?? cfg.lucidMaxLossesDay,
      riskOf: (m, st, phase) => (!top.includes(`${m}:${st?.id}`) ? 0
        : !intra(st) ? L.riskOf(m, st, phase)
          : phase === 'funded' && (cfg.top6FundedMul ?? 1) !== 1 ? (cfg.top6FundedMul ?? 1) * accountOfRaw({ ...cfg, top6FundedMul: 1 }, 'lucid6').riskOf(m, st, phase)
          : m === 'gold' && cfg.top6RiskGoldPct != null ? cfg.top6RiskGoldPct // or 300 $ par trade (0,6 % de 50 000 $) depuis le 08/12/2026 ; TOP6_RISK_GOLD_PCT=0 pour l'ancien risque
          : m !== 'gold' && cfg.top6RiskNasPct != null ? cfg.top6RiskNasPct // 06/12/2026 : Nasdaq 500 $ par trade (1 %) ; TOP6_RISK_NAS_PCT=0 pour l'ancien risque
            : m === 'gold' ? (phase === 'funded' ? cfg.lucidEvalGoldRisk ?? 0.2 : cfg.lucidEvalGoldRisk ?? 0.2)
            : phase === 'funded' ? cfg.lucidIntradayRisk ?? 0.45
              : cfg.top6EvalRisk ?? (cfg.lucidIntradayRisk ?? 0.45) * evalMul) }; // évaluation : 1,5 % (04/12/2026, ONLY=47 TOPK : financé ≤ 30 j 46 → 52 %, médiane 31 → 26 j)
  }
  if (id === 'lucid4') {
    // 2e évaluation intraday, plus agressive (LUCID_AGGRESSIVE) : mêmes stratégies et mêmes règles que l'évaluation
    // intraday, risque intraday × LUCID_AGGRESSIVE_EVAL_MUL (5) au lieu de × LUCID_EVAL_INTRADAY_MUL (3) pendant l'évaluation
    const I = accountOfRaw(cfg, 'lucid');
    const k = (cfg.lucidAggressiveEvalMul ?? 5) / (cfg.lucidEvalIntradayMul || 3);
    return { ...I, id: 'lucid4', label: `${I.label.replace(/ intraday$/, '')} intraday ×${cfg.lucidAggressiveEvalMul ?? 5}`, file: 'lucid4.json', tag: 'aggressive',
      enabled: accountOfRaw({ ...cfg, lucidSplit: false }, 'lucid').enabled && !!cfg.lucidSplit && !!cfg.lucidAggressive,
      riskOf: (m, st, phase) => I.riskOf(m, st, phase) * (phase === 'funded' ? 1 : k) };
  }
  if (id === 'lucid5') {
    // Évaluation intraday « sûre » (LUCID_SAFE) : mêmes stratégies, risque intraday × LUCID_SAFE_EVAL_MUL (1,5) au lieu de × 3,
    // journée finie après LUCID_SAFE_MAX_LOSSES_DAY perte (1) : le plus de chances de réussir avec une seule évaluation
    const I = accountOfRaw(cfg, 'lucid');
    const k = (cfg.lucidSafeEvalMul ?? 1.5) / (cfg.lucidEvalIntradayMul || 3);
    return { ...I, id: 'lucid5', label: `${I.label.replace(/ intraday$/, '')} intraday safe`, file: 'lucid5.json', tag: 'safe',
      enabled: accountOfRaw({ ...cfg, lucidSplit: false }, 'lucid').enabled && !!cfg.lucidSplit && !!cfg.lucidSafe, maxLosses: cfg.lucidSafeMaxLossesDay ?? 1,
      // pas d'intraday les jours de décision de la Fed (LUCID_SAFE_SKIP_EVENTS, npm run lucid-ideas3, idée 40 : réussite
      // 98 → 100 %, échecs en ≤ 14 j 8 → 6 %, même vitesse ; intraday ces jours-là −0,40 R par trade)
      skipEvents: cfg.lucidSafeSkipEvents || [],
      riskOf: (m, st, phase) => I.riskOf(m, st, phase) * (phase === 'funded' ? 1 : k) };
  }
  if (id === 'lucid3') {
    // 3e évaluation (LUCID_COMBINED, demande de l'utilisateur 27/11/2026) : la version fusionnée, intraday + journalières
    // sur le même compte (avec la gestion de la journée), à côté des deux évaluations séparées
    const L = accountOfRaw({ ...cfg, lucidSplit: false }, 'lucid');
    return { ...L, id: 'lucid3', label: `${L.label} combined`, file: 'lucid3.json', tag: 'combined', enabled: L.enabled && !!cfg.lucidSplit && !!cfg.lucidCombined,
      riskOf: (m, st, phase) => (m === 'nasx' ? 0 : L.riskOf(m, st, phase)) }; // VP1 hors séance : intraday seulement (idée 26)
  }
  if (id === 'lucid2') {
    const L = accountOfRaw({ ...cfg, lucidSplit: false }, 'lucid');
    const intra = (st) => !!(st && st.tf && st.tf !== '1d');
    // Sans gestion de la journée (LUCID_DAILY_DAY_MGMT=0, npm run lucid-improve) : réussie 46 → 49 %, ≤ 30 j 61 → 62 %
    return { ...L, id: 'lucid2', label: `${L.label} daily`, file: 'lucid2.json', tag: 'daily', enabled: L.enabled && !!cfg.lucidSplit && cfg.lucidDailyEval !== false,
      dayMgmt: !!cfg.lucidDailyDayMgmt,
      riskOf: (m, st, phase) => (intra(st) ? 0 : L.riskOf(m, st, phase)) };
  }
  if (id === 'lucid' && cfg.lucidSplit) {
    const L = accountOfRaw({ ...cfg, lucidSplit: false }, 'lucid');
    const intra = (st) => !!(st && st.tf && st.tf !== '1d');
    // Évaluation intraday : journée finie après LUCID_INTRADAY_MAX_LOSSES_DAY pertes (2) au lieu de 1, et l'accumulation de
    // volume Nasdaq hors séance (npm run lucid-ideas3, idée 26, 30/11/2026 : 1er compte financé en rachetant après chaque
    // échec, médiane 27 → 14 j, ≤ 30 j 59 → 87 %, coût 593 → 617 $ pour les 3 évaluations ensemble)
    // LUCID_INTRADAY_EVAL=0 : évaluation intraday arrêtée (sautée le 30/11/2026, demande de l'utilisateur 01/12/2026)
    return { ...L, label: `${L.label} intraday`, tag: 'intraday', maxLosses: cfg.lucidIntradayMaxLossesDay ?? cfg.lucidMaxLossesDay, enabled: L.enabled && cfg.lucidIntradayEval !== false,
      riskOf: (m, st, phase) => (intra(st) ? L.riskOf(m, st, phase) : 0) };
  }
  if (id === 'lucid') {
    // Mêmes stratégies et mêmes risques que le compte FTMO combiné (× LUCID_RISK_MUL), règles et contrats Lucid
    // (FTMO_RISK_MUL ne s'applique pas à Lucid : il a son propre multiplicateur LUCID_RISK_MUL)
    const base = accountOfRaw({ ...cfg, ftmoCombined: true, ftmoRiskMul: 1, ftmoEvalIntradayMul: 1, ftmoFundedRiskMul: 1, ftmoSpeedMul: 1 }, 'gold');
    const excluded = new Set(cfg.lucidExclude || []);
    const capital = cfg.lucidCapital || 50_000;
    const mul = cfg.lucidRiskMul ?? 1;
    return {
      ...base, id: 'lucid', firm: 'Lucid', futures: true, maxSameDir: 0, label: `LucidFlex ${Math.round(capital / 1000)}K`, emoji: '🟣', file: 'lucid.json',
      // + ses stratégies intraday propres (variantes « objectif 0,5 R »), que le compte FTMO ne suit pas
      // − LUCID_EXCLUDE (stratégies du compte FTMO que Lucid ne prend pas)
      strategies: [...new Set([...base.strategies, ...(cfg.lucidIntradayStrategies || []), ...(cfg.lucidDailyStrategies || [])])].filter((k) => !excluded.has(k)),
      enabled: !!(cfg.ftmoEnabled && cfg.lucidEnabled), capital, program: lucidProgram(capital, cfg),
      // Intraday : seulement LUCID_INTRADAY_STRATEGIES, à LUCID_INTRADAY_RISK_PCT (× LUCID_EVAL_INTRADAY_MUL pendant
      // l'évaluation : phase ≠ 'funded') ; journalières : risque FTMO × LUCID_RISK_MUL
      // Compte financé : tout × LUCID_FUNDED_RISK_MUL (2 : retraits 12 mois 2 054 → 2 611 $ sur nov. 24–26, 1 841 → 2 749 $
      // sur 2020–24, npm run lucid-funded avec les règles officielles ; 1er retrait en ≤ 60 j 85 → 67 % sur nov. 24–26)
      riskOf: (m, st, phase) => (st && excluded.has(`${m}:${st.id}`) ? 0
        : cfg.lucidNoNasDaily && m === 'nas100' && !(st && st.tf && st.tf !== '1d') ? 0
        : (phase === 'funded' ? cfg.lucidFundedRiskMul ?? 1 : 1) * (st && st.tf && st.tf !== '1d'
          ? ((cfg.lucidIntradayStrategies || []).includes(`${m}:${st.id}`) ? (cfg.lucidIntradayRisk ?? 0) * (phase === 'funded' ? 1 : cfg.lucidEvalIntradayMul ?? 1)
            : phase !== 'funded' && (cfg.lucidEvalGold || []).includes(`${m}:${st.id}`) ? cfg.lucidEvalGoldRisk ?? 0.2 : 0)
          : base.riskOf(m, st) * mul)),
    };
  }
  if (id === 'nas100') {
    const risk = cfg.ftmoNasRisk * (cfg.ftmoRiskMul ?? 1);
    return { id, label: 'Nasdaq', emoji: '🇺🇸', file: 'ftmo-nas.json', enabled: cfg.ftmoEnabled && cfg.ftmoNasEnabled && !cfg.ftmoCombined, strategies: cfg.ftmoNasStrategies, risk, riskOf: () => risk };
  }
  if (cfg.ftmoCombined) {
    // Compte unique or + Nasdaq (npm run ftmo-combo) : chaque marché garde son propre risque par trade
    return {
      id: 'gold', firm: 'FTMO', label: 'Gold + Nasdaq + EUR/USD', emoji: '🌍', file: 'ftmo.json', enabled: cfg.ftmoEnabled, maxSameDir: cfg.ftmoMaxSameDir || 0,
      strategies: [...cfg.ftmoStrategies, ...cfg.ftmoNasStrategies, ...(cfg.cryptoEnabled ? cfg.ftmoCryptoStrategies || [] : []), ...(cfg.nasxEnabled ? cfg.ftmoNasxStrategies || [] : [])], risk: cfg.ftmoRisk,
      // Stratégies intraday (tf ≠ 1d) : risque propre (FTMO_INTRADAY_RISK_PCT), plus petit que celui des journalières
      // × FTMO_RISK_MUL (1,25 : challenge ≈ 2–3 semaines plus rapide, npm run speed)
      // Réglage « comme Lucid » (npm run ftmo-lucidlike) : intraday × FTMO_EVAL_INTRADAY_MUL pendant l'évaluation ;
      // compte financé : tout × FTMO_FUNDED_RISK_MUL (le compte dure et décroche les hausses de capital)
      riskOf: (marketId, strat, phase) => (phase !== 'funded' && phase !== undefined ? cfg.ftmoSpeedMul || 1 : 1) * ((() => {
        // Crypto (cassure 4 h BTC / ETH) : risque propre FTMO_CRYPTO_RISK_PCT (0,25 %), × FTMO_FUNDED_RISK_MUL une fois financé
        // Nasdaq 24 h (accumulation de volume hors séance) : FTMO_NASX_RISK_PCT (0,3 %), idem
        if (marketId === 'nasx') return (cfg.ftmoNasxRisk ?? 0.3) * (phase === 'funded' ? cfg.ftmoFundedRiskMul ?? 1 : 1);
        if (CRYPTO_MARKETS.has(marketId)) return (cfg.ftmoCryptoRisk ?? 0.25) * (phase === 'funded' ? cfg.ftmoFundedRiskMul ?? 1 : 1);
        const intra = !!(strat && strat.tf && strat.tf !== '1d');
        const r = (cfg.ftmoRiskMul ?? 1) * (intra && cfg.ftmoIntradayRisk ? cfg.ftmoIntradayRisk
          : marketId === 'nas100' ? cfg.ftmoComboNasRisk : marketId === 'eurusd' ? cfg.ftmoEurRisk ?? cfg.ftmoRisk : marketId === 'spx' ? cfg.ftmoSpxRisk ?? cfg.ftmoRisk : cfg.ftmoRisk);
        if (phase === 'funded') return r * (cfg.ftmoFundedRiskMul ?? 1);
        return r * (intra && phase !== undefined ? cfg.ftmoEvalIntradayMul ?? 1 : 1);
      })()),
    };
  }
  return { id: 'gold', label: 'Gold', emoji: '🥇', file: 'ftmo.json', enabled: cfg.ftmoEnabled, strategies: cfg.ftmoStrategies, risk: cfg.ftmoRisk, riskOf: () => cfg.ftmoRisk * (cfg.ftmoRiskMul ?? 1) };
}
/** Comptes FTMO actifs. */
/**
 * Risque × par compte, en évaluation / une fois financé (09/12/2026, demande de l'utilisateur, « version prudente ») :
 * ACCOUNT_EVAL_MUL / ACCOUNT_FUNDED_MUL (« id:×,… »), en plus des réglages de chaque compte. Monte Carlo sur 1 an
 * (scripts/year-mc.js, docs/optimize-year-2026-12-09.txt), gain net médian : Topstep 10 516 → 25 640 $ (financé × 2),
 * MFFU 8 170 → 12 140 $, Apex 7 700 → 11 640 $, Bulenox top 6+4 6 683 → 11 717 $ (× 1,5 / × 1,5), Bulenox top 6 4 137 → 6 991 $,
 * Bulenox 5 343 → 7 124 $, Tradeify 2 763 → 5 022 $, Claude 6 663 → 8 728 $ ; mieux sur les deux moitiés des données.
 */
/**
 * Pas de position gardée la nuit (NO_OVERNIGHT, 15/12/2026, demande de l'utilisateur) : Bulenox, Topstep, Apex, MFFU et les comptes
 * simulés Lucid imposent d'être à plat chaque soir (docs/no-overnight-2026-12-15.txt). Comptes futures : journalières à 0 ; une fois
 * financé, les stratégies intraday de l'évaluation au risque d'évaluation × FUNDED_INTRA_FK[compte] (choisi au Monte Carlo 1 an, INTRA=1)
 * au lieu des journalières. DISABLED_ACCOUNTS : comptes coupés (10 % pires années négatives sur la 2e moitié des données).
 */
/**
 * Comptes dérivés d'un compte existant (16/12/2026, demande de l'utilisateur) : stratégies et risques du compte de base
 * (après ACCOUNT_TP, Ultra Prime, ACCOUNT_EVAL_MUL / ACCOUNT_FUNDED_MUL et le passage intraday NO_OVERNIGHT), risque × eval / × funded.
 *  - alphas : Alpha Futures Standard 50K (help.alpha-futures.com, pages de juil. 2026, vérifiées le 15/12/2026) : 129 $ / mois, objectif
 *    3 000 $, perte max 2 000 $ en fin de journée bloquée au capital, pas de perte du jour en évaluation, régularité 50 % en évaluation,
 *    50 micros ; financé : retrait de 50 % du gain tous les 5 jours gagnants ≥ 200 $, 500 à 3 000 $, régularité 40 %, 90 % ; pas d'ordre
 *    exécuté 2 min autour des annonces fortes (compte à plat autour, comme LucidDaily). Non publiés : jours minimum, buffer.
 *  - bulenox1 : Bulenox Ultra Prime, 1 seul trade par jour (le 1er qui s'ouvre), risque × 1,5 en évaluation (compte à comparer).
 */
// bots : 'banned' : Alpha Futures interdit officiellement le trading automatisé (vérification des règles de décembre 2026)
const ALPHA_STANDARD = { brand: 'Alpha Futures', bots: 'banned', maxUsd: 2000, lockAt: 0, bestDay: 50, minDays: 1, maxContracts: 50, split: 90,
  payout: { rule: 'lucid', cycleDays: 5, minDay: 200, share: 0.5, cap: 3000, min: 500, consistency: 40 } };
// Versions « 1 trade par jour » (16/12/2026, demande de l'utilisateur) : id → compte de base ; risque × éval / × financé dans ONE_DAY_MULS
function derivedAccount(cfg, id) {
  const oneBase = ONE_DAY_BASE[id], base = oneBase || cfg.alphaBase || 'bulenoxu';
  const B = accountOf({ ...cfg, disabledAccounts: [], ...(ONE_DAY_50K.has(id) ? { accounts100k: {} } : {}) }, base);
  if (!B) return null;
  const m = oneBase ? cfg.oneDayMuls?.[id] || { eval: 1, funded: 1 } : { eval: cfg.alphaEvalMul ?? 1, funded: cfg.alphaFundedMul ?? 1 }, r = B.riskOf;
  const drop = (oneBase && cfg.oneDayDrop?.[id]) || [], strategies = drop.length ? B.strategies.filter((k) => !drop.includes(k)) : B.strategies; // ONE_DAY_DROP
  const common = { ...B, strategies, id, file: `pf-${id}.json`, riskOf: (mk, st, phase) => r(mk, st, phase) * (phase === 'funded' ? m.funded : m.eval) };
  if (id === 'luciddaily150') {
    // LucidDaily 150K 1 trade/jour (demande de l'utilisateur, 25/12/2026) : objectif 9 000 $, perte max 4 500 $, buffer 4 600 $, 100 micros,
    // régularité 40 % ; risque fixe LUCID150_RISK_USD (5 000 $) en évaluation, LUCID150_FUNDED_RISK_USD (5 500 $)
    // une fois financé : même logique que le 50K, un stop peut suffire à perdre le compte (à 1 000 $ : médiane négative sur la 2e moitié). Plan de contrats du financé non trouvé : aucun.
    const P = B.program || {}, pct = (phase) => ((phase === 'funded' ? cfg.lucid150FundedRiskUsd ?? 5500 : cfg.lucid150RiskUsd ?? 5000) / 150_000) * 100;
    return { ...common, label: 'LucidDaily 150K 1 trade/day', emoji: '1️⃣', tag: 'oneday', oneTradeDay: true, oneDayBase: base, capital: 150_000, price: '≈ 220–385 $',
      enabled: B.enabled && cfg.lucid150 !== false, riskOf: (mk, st, phase) => (r(mk, st, 'eval') > 0 ? pct(phase) : 0),
      program: { ...P, key: `${P.key || base}-150k`, maxUsd: 4500, lockAt: 100, bestDay: 40, maxContracts: 100, payout: { ...P.payout, buffer: 4600 }, funded: { ...(P.funded || {}), scaling: null } } };
  }
  if (oneBase) return { ...common, label: `${String(B.label || '').replace(/ Ultra Prime$/, '')} 1 trade/day`, emoji: '1️⃣', tag: 'oneday', oneTradeDay: true, oneDayBase: base };
  const F = ALPHA_STANDARD, P = B.program || {};
  return { ...common, label: 'Alpha Standard 50K', emoji: '🅰️', tag: 'alpha', firm: F.brand, price: '129 $ / mois', newsFlat: ['funded'],
    program: { ...P, key: 'alphas50k', label: `${F.brand} evaluation`, firm: F.brand, target: 6, maxUsd: F.maxUsd, lockAt: F.lockAt, eod: true, bestDay: F.bestDay,
      minDays: F.minDays, maxContracts: F.maxContracts, split: F.split, dayStopUsd: undefined, windowDays: undefined, payout: F.payout,
      funded: { ...(P.funded || {}), label: `${F.brand} funded` } } };
}
const DERIVED_IDS = ['alphas', ...Object.keys(ONE_DAY_BASE)];
/** Règle de la firme sur les bots ('banned' ou null), d'après sa marque (A.firm). */
const botsOf = (brand) => [...Object.values(FIRM_RULES), ALPHA_STANDARD].find((F) => F.brand === brand)?.bots || null;

function accountOf(cfg, id = 'gold') {
  if (DERIVED_IDS.includes(id)) {
    const D = derivedAccount(cfg, id);
    return D && { ...D, enabled: !!D.enabled && !(cfg.disabledAccounts || []).includes(id) };
  }
  let A = accountOfTp(cfg, id);
  if (A && A.futures && cfg.noOvernight !== false) {
    const fk = cfg.fundedIntraFk?.[id], r = A.riskOf, intra = (st) => !!(st && st.tf && st.tf !== '1d');
    A = { ...A, noOvernight: true, riskOf: (m, st, phase) => (!intra(st) ? 0 : phase === 'funded' && fk != null ? r(m, st, 'eval') * fk : r(m, st, phase)) };
  }
  // 15/12/2026 : LucidDaily financé : à plat autour des annonces USD à fort impact (règle éliminatoire, src/newsCal.js) ;
  // LUCID_NEWS_FLAT=0 coupe, LUCID_NEWS_PHASES=funded,eval l'applique aussi en évaluation
  if (A && cfg.lucidNewsFlat !== false && (id === 'luciddaily' || ULTRA_BASE[id] === 'luciddaily' || SELECT_BASE[id] === 'luciddaily')) A = { ...A, newsFlat: cfg.lucidNewsPhases || ['funded'] };
  // 15/12/2026 (demande de l'utilisateur) : comptes en version 100K (ACCOUNTS_100K « id=mul:contrats ») : capital 100 000 $, perte max
  // 3 000 $, plafond de contrats du 100K, buffer Lucid 3 100 $, risque × mul (évaluation et financé). Monte Carlo 1 an : Topstep Ultra
  // 26 357 → 37 196 $ de gain net médian, LucidDaily Ultra 18 328 → 28 746 $ (avant le prix plus élevé des évaluations 100K).
  // Nouveau programme (clé …100k) : le compte repart d'une nouvelle évaluation, l'ancienne reste dans l'historique.
  const big = A && cfg.accounts100k?.[id];
  if (big) {
    const r = A.riskOf, P = A.program || {}, lucid = /^lucid/.test(ULTRA_BASE[id] || SELECT_BASE[id] || id);
    A = { ...A, capital: 100_000, label: String(A.label || '').replace(/ 50K/, ' 100K'), price: big.price || A.price,
      program: { ...P, key: /50k/.test(P.key || '') ? P.key.replace('50k', '100k') : `${P.key || id}-100k`, maxUsd: 3000, maxContracts: big.contracts,
        ...(lucid ? { payout: { ...P.payout, buffer: 3100 } } : {}) },
      riskOf: (m, st, phase) => r(m, st, phase) * big.mul };
  }
  if (A && (cfg.disabledAccounts || []).includes(id)) A = { ...A, enabled: false };
  return A;
}

function accountOfTp(cfg, id = 'gold') {
  const A0 = accountOfRaw(cfg, id);
  let A = withTp(cfg, id, A0);
  if (A && ULTRA_BASE[id]) {
    // Ultra Prime : stratégies retirées (noms après ACCOUNT_TP, ex. …_k15)
    const drop = new Set(cfg.ultra?.[ULTRA_BASE[id]]?.drop || []), r0 = A.riskOf;
    A = { ...A, strategies: A.strategies.filter((k) => !drop.has(k)), riskOf: (m, st, phase) => (st && drop.has(`${m}:${st.id}`) ? 0 : r0(m, st, phase)) };
  }
  const e = cfg.accountEvalMul?.[id] ?? 1, f = cfg.accountFundedMul?.[id] ?? 1;
  if (!A || (e === 1 && f === 1)) return A;
  const r = A.riskOf;
  return { ...A, riskOf: (m, st, phase) => r(m, st, phase) * (phase === 'funded' ? f : e) };
}

/**
 * Objectif de gain par compte (ACCOUNT_TP, 12/12/2026) : les stratégies listées pour ce compte sont remplacées par leur variante
 * « objectif K R » (`…_kK`, même entrée, même stop) ; le risque est celui de la stratégie d'origine.
 */
function withTp(cfg, id, A) {
  const tp = cfg.accountTp?.[id] ?? cfg.accountTp?.[ULTRA_BASE[id]]; // Ultra Prime : objectifs de la base
  if (!A || !tp || !Object.keys(tp).length) return A;
  const orig = {};
  const strategies = (A.strategies || []).map((k) => {
    if (tp[k] == null) return k;
    const v = `${k}_k${String(tp[k]).replace('.', '')}`; orig[v.split(':')[1]] = k.split(':')[1]; return v;
  });
  const r = A.riskOf;
  const replaced = new Set(Object.keys(tp)); // « marché:stratégie » d'origine : plus tradée par ce compte (sa variante la remplace)
  return { ...A, strategies, tpOrig: orig,
    riskOf: (m, st, phase) => (st && replaced.has(`${m}:${st.id}`) ? 0 : r(m, st && orig[st.id] ? { ...st, id: orig[st.id] } : st, phase)) };
}

const ftmoAccounts = (cfg) => ['nas100', 'gold', 'ftmo6', 'ftmo1', 'prime26', 'prime27', 'blitz', 'the5ers1', 'lucidf', 'lucid', 'lucid4', 'lucid5', 'lucid6', 'lucid2', 'lucid3', ...PROP_IDS].map((id) => accountOf(cfg, id)).filter((a) => a.enabled);
const TARGET = { 1: 10, 2: 5 };

/**
 * Formules FTMO (FTMO_PROGRAM) — règles 2026 d'après des sources secondaires, à vérifier sur le site de FTMO :
 *   2step : +10 % puis +5 %, perte du jour 5 %, perte max 10 % fixe
 *   swing : idem, levier max 1:10 sur l'or et les indices (1:30 sur le forex)
 *   1step : +10 % en une étape, perte du jour 3 %, perte max 10 % suiveuse (depuis le plus haut solde),
 *           meilleur jour ≤ 50 % du gain total
 */
const PROGRAMS = {
  '2step': { label: '2-step challenge', steps: 2, daily: 5, max: 10, trailing: false, bestDay: 0, levCap: null },
  swing: { label: '2-step Swing challenge', steps: 2, daily: 5, max: 10, trailing: false, bestDay: 0, levCap: { gold: 10, nas100: 10, spx: 10, eurusd: 30 } },
  '1step': { label: '1-step challenge', steps: 1, daily: 3, max: 10, trailing: true, bestDay: 50, levCap: null },
};
const programOf = (cfg) => PROGRAMS[cfg.ftmoProgram] || PROGRAMS['2step'];

function createFtmo({ cfg, store, account = 'gold' }) {
  const A = accountOf(cfg, account);
  const P0 = A.program || programOf(cfg);
  // Règles du compte selon sa phase : compte financé Lucid → règles du financé (pas de régularité, scaling…)
  const rulesOf = (s) => (s && s.phase === 'funded' && P0.funded ? { ...P0, ...P0.funded } : P0);
  const P = P0;
  const PKEY = A.program ? A.program.key : cfg.ftmoProgram;
  const CAP = A.capital ?? cfg.ftmoCapital;
  const dayOf = P.eod ? cmeDay : ftmoDay; // Lucid : séance des futures CME
  const FILE = A.file;
  const fresh = (attempt = 1) => ({
    attempt, phase: 1, capital: CAP, balance: CAP, startedAt: Math.floor(Date.now() / 1000),
    day: null, dayStart: CAP, days: [], open: {}, closed: [], log: [], waitDay: null, funded: null,
    peak: CAP, eodPeak: CAP, dayPnl: {}, program: PKEY,
  });
  /** Objectif de la phase en % (null en compte financé). */
  const targetPct = (s) => (s.phase === 'funded' ? null : P.target ?? TARGET[s.phase]);
  /** Meilleur jour du challenge en cours ($). */
  const bestDayOf = (s) => Math.max(0, ...Object.values(s.dayPnl || {}));
  /** Objectif à vraiment atteindre (%) : relevé par la règle du meilleur jour après un gros jour. */
  const effTarget = (s) => (targetPct(s) === null ? null : effectiveTarget(targetPct(s), P.bestDay, s.capital, bestDayOf(s)));
  /** Seuil de perte max : Lucid = plus haut solde de clôture − perte max ($), bloqué à capital + 100 $ ; FTMO = 10 %. */
  const maxFloor = (s) => (P.maxUsd
    // Lucid financé : perte max bloquée à capital + lockAt dès le 1er retrait demandé (lockAt null = jamais bloquée, Tradeify)
    ? (s.phase === 'funded' && P.lockAt != null && s.funded?.payouts?.length ? s.capital + P.lockAt
      : Math.min((s.eodPeak ?? s.capital) - P.maxUsd, s.capital + (P.lockAt ?? Infinity)))
    // FTMO 1 étape : perte max suiveuse recalculée à minuit (heure de Prague) sur le plus haut solde de fin de journée
    // (règle FTMO des comptes commandés depuis le 12/10/2026), jamais sous le capital de départ
    : (P.trailing ? Math.max(s.capital, s.eodPeak ?? s.capital) : s.capital) - (s.capital * P.max) / 100);
  const dailyFloor = (s) => (Number.isFinite(P.daily) ? s.dayStart - (s.capital * P.daily) / 100 : -Infinity);
  // Compte à risque fixe (A.fixedRisk, Blitz) : risque en $ du prochain trade, en % du capital de départ. Le plus petit entre le risque de base,
  // ce qui reste sous le plafond de risque ouvert, ce qui reste à perdre dans la journée et la marge avant les limites de FTMO.
  // Objectif déjà atteint mais jours de trading manquants : trades minuscules, juste pour compter les jours.
  const X = A.fixedRisk || null;
  const goalOf = (s) => s.capital * (1 + (targetPct(s) ?? Infinity) / 100);
  /** Attente réelle chez FTMO après une étape réussie (vérification) ou un retrait (nouveau compte) : X.reviewDays jours ouvrés sans nouveau trade. */
  const holdAfter = (t) => { let n = X?.reviewDays || 0, d = t; while (n > 0) { d += 86400; if (![0, 6].includes(new Date(d * 1000).getUTCDay())) n--; } return d; };
  const fixedRiskUsd = (s, riskPct) => {
    const pc = s.capital / 100, open = Object.values(s.open).reduce((a, p) => a + (p.risk || 0), 0);
    return Math.min((s.balance >= goalOf(s) ? X.daysPct : riskPct) * pc, X.openPct * pc - open, X.dayPct * pc + Math.min(0, s.balance - s.dayStart) - open,
      (s.balance - dailyFloor(s) - open) * 0.97, s.balance - maxFloor(s) - open);
  };
  const load = () => {
    const s = store.loadJson(FILE, null);
    if (!s || !s.capital) return fresh();
    if (s.dormant) return { ...fresh(s.attempt || 1), ...s }; // compte financé à part en sommeil : rien à réinterpréter
    // Changement de formule (FTMO_PROGRAM) : nouveau challenge, l'ancien reste dans l'historique
    if ((s.program || '2step') !== PKEY) {
      archive(s);
      const next = fresh((s.attempt || 0) + 1);
      next.history = [...(s.history || []), { attempt: s.attempt, phase: s.phase, outcome: `stopped (switch to ${P.label.toLowerCase()})`, at: Math.floor(Date.now() / 1000), balance: s.balance }].slice(-20);
      return next;
    }
    return s;
  };
  const save = (s) => store.saveJson(FILE, s);
  const ARCHIVE = FILE.replace(/\.json$/, '-archive.json');
  /** Garde les trades clôturés d'un challenge (ou d'une étape) qui se termine : <compte>-archive.json, 3 000 au plus. */
  const archive = (s) => {
    if (!s?.closed?.length) return;
    const list = store.loadJson(ARCHIVE, []);
    const k = (t) => `${t.attempt}:${t.market}:${t.sid}:${t.entryT}:${t.exitT}`;
    const seen = new Set(list.map(k));
    const add = s.closed.map((t) => ({ ...t, attempt: s.attempt, phase: s.phase })).filter((t) => !seen.has(k(t)));
    if (!add.length) return;
    list.push(...add);
    store.saveJson(ARCHIVE, list.slice(-3000));
  };
  const adapt = require('./adapt');
  // Stratégies suivies + candidates promues par l'adaptation automatique (AUTO_ADAPT)
  const follows = (ev) => A.strategies.includes(`${ev.market.id}:${ev.strategy.id}`) || adapt.promotedOf(cfg, store).includes(`${ev.market.id}:${ev.strategy.id}`);
  const key = (marketId, sid, entryT) => `${marketId}:${sid}:${entryT}`;
  const fee = (marketId) => (marketId === 'nas100' || marketId === 'nasx' ? cfg.ftmoFeeNas : cfg.ftmoFeeGold);
  /** Frais d'une position : par contrat (futures, Lucid) ou en % du montant (CFD, FTMO) ; sides = 1 (sortie) ou 2. */
  const costOf = (p, sides) => (p.n ? (p.n * p.cfee * sides) / 2 : (p.notional * sides * fee(p.market)) / 100);
  const pnlAt = (p, px, sides) => p.notional * (p.side === 'long' ? 1 : -1) * (px / p.entry - 1) - costOf(p, sides);

  /** Nouveau jour de trading : solde de clôture de la veille ; retourne le jour qui se termine (ou null). */
  function rollDay(s, t) {
    const d = dayOf(t);
    if (s.day !== d) {
      const prev = s.day;
      if (s.day) s.eodPeak = Math.max(s.eodPeak ?? s.capital, s.balance); // solde de clôture de la journée précédente
      s.day = d;
      s.dayStart = s.balance;
      s.dayLosses = 0;
      return prev;
    }
    return null;
  }

  const PAY = P.payout || FTMO_PAYOUT;
  /**
   * Retrait simulé du compte financé, décidé à la clôture d'une journée (positions toutes fermées) :
   *  - Lucid : après PAY.cycleDays jours gagnants ≥ PAY.minDay $, retrait ≤ PAY.share du gain et ≤ PAY.cap $ (≥ PAY.min $) ;
   *  - FTMO : tout le gain tous les 14 jours, le compte repart du capital.
   */
  function payoutCheck(s, prevDay, t, out) {
    s.funded = s.funded || { since: t };
    const f = s.funded;
    f.payouts = f.payouts || [];
    const gain = s.balance - s.capital;
    let amount = 0;
    if (PAY.goodDays && (s.dayPnl?.[prevDay] || 0) >= PAY.goodUsd) f.good = (f.good || 0) + 1; // The5ers : jours gagnants avant un retrait
    if (PAY.rule === 'lucid') {
      if ((s.dayPnl?.[prevDay] || 0) >= PAY.minDay) f.good = (f.good || 0) + 1;
      if (prevDay != null) { f.cyc = f.cyc || {}; f.cyc[prevDay] = s.dayPnl?.[prevDay] || 0; }
      if (PAY.max && f.payouts.length >= PAY.max) return; // 5 retraits au plus (le compte passe ensuite en réel chez Lucid)
      // gain net positif sur le cycle (depuis le dernier retrait)
      if ((f.good || 0) < PAY.cycleDays || gain <= 0 || s.balance <= (f.cycleStart ?? s.capital) || Object.keys(s.open).length) return;
      // règle de régularité au retrait (meilleur jour du cycle ≤ consistency % du gain du cycle)
      if (!payoutConsistent(PAY, f.cyc)) return;
      // buffer : seul le gain au-dessus de capital + buffer est retirable (MFFU, Tradeify)
      amount = Math.min(PAY.buffer ? gain - PAY.buffer : gain * PAY.share, PAY.cap);
      if (!(amount >= (PAY.min || 0)) || !(amount > 0)) return;
      f.good = 0; f.cyc = {};
    } else {
      const last = f.payouts.length ? f.payouts[f.payouts.length - 1].t : f.since;
      if (t - last < PAY.every * 86400 || gain <= 0 || Object.keys(s.open).length) return;
      if (PAY.goodDays && (f.good || 0) < PAY.goodDays) return;
      amount = Math.min(gain, PAY.cap ?? Infinity); // The5ers : retrait plafonné, le reste du gain reste sur le compte
      if (amount < (PAY.min || 0)) return;
      f.good = 0;
    }
    amount = Math.round(amount * 100) / 100;
    const trader = Math.round(amount * (P.split || 80)) / 100;
    s.balance -= amount;
    s.dayStart = s.balance;
    f.cycleStart = s.balance;
    if (PAY.rule !== 'lucid') { s.peak = s.balance; s.eodPeak = s.balance; } // FTMO : le compte repart du capital, limite remise à zéro
    // perte max suiveuse en dollars : le retrait baisse aussi le plus haut de clôture (sinon le retrait seul ferait
    // tomber le solde sur le seuil et perdre le compte)
    if (P.maxUsd) s.eodPeak = Math.max(s.balance, (s.eodPeak ?? s.capital) - amount);
    f.payouts.push({ t, amount, trader });
    f.paid = (f.paid || 0) + amount;
    f.traderPaid = (f.traderPaid || 0) + trader;
    if (X) s.holdUntil = holdAfter(t);
    out.push({ type: 'payout', s, amount, trader, total: f.traderPaid, n: f.payouts.length });
  }

  /** Valeur du compte avec les positions ouvertes au cours actuel. */
  function equity(s, prices) {
    let eq = s.balance;
    for (const p of Object.values(s.open)) {
      const px = prices[p.market];
      if (px) eq += pnlAt(p, px, 1);
    }
    return eq;
  }

  /** Clôture de toutes les positions (limite de perte atteinte) : chaque clôture est annoncée comme une autre. */
  function closeAll(s, prices, t, reason, out = null) {
    for (const [k, p] of Object.entries(s.open)) {
      const px = prices[p.market] || p.entry;
      const pnl = pnlAt(p, px, 2);
      s.balance += pnl;
      s.dayPnl = s.dayPnl || {};
      s.dayPnl[s.day] = (s.dayPnl[s.day] || 0) + pnl;
      const done = { ...p, exit: px, exitT: t, pnl, reason };
      s.closed.push(done);
      delete s.open[k];
      // comme une clôture normale : plus haut du compte (perte max suiveuse) et pertes du jour
      s.peak = Math.max(s.peak ?? s.capital, s.balance);
      if (pnl < 0) s.dayLosses = (s.dayLosses || 0) + 1;
      if (out) out.push({ type: 'trade', s, p: done });
    }
  }

  const refusedFile = A.file.replace(/\.json$/, '-ia-refuses.json');

  /**
   * Bilan des signaux refusés par l'IA : ce qu'ils auraient fait sur le compte FTMO (taille qu'ils auraient eue ×
   * résultat du trade paper correspondant ; gain latent au cours actuel s'ils sont encore ouverts).
   */
  function refusedReport(prices = {}) {
    const list = store.loadJson(refusedFile, []);
    const papers = {};
    const rows = list.map((r) => {
      papers[r.market] ??= store.loadJson(`${r.market}.json`, null);
      const acc = papers[r.market]?.accounts?.[r.sid];
      const done = (acc?.closed || []).find((c) => Math.abs(c.entryT - r.entryT) < 2);
      if (done) return { ...r, state: 'closed', pnl: (r.notional * done.pnlPct) / 100, exit: done.exit, exitT: done.exitT };
      const px = prices[r.market] ?? papers[r.market]?.lastPrice;
      if (acc?.position && Math.abs(acc.position.entryT - r.entryT) < 2 && px) return { ...r, state: 'open', pnl: r.notional * ((r.side === 'long' ? 1 : -1) * (px / r.entry - 1) - fee(r.market) / 100) };
      return { ...r, state: 'unknown', pnl: 0 };
    });
    const closed = rows.filter((x) => x.state === 'closed');
    const open = rows.filter((x) => x.state === 'open');
    const sum = (l) => l.reduce((a, x) => a + x.pnl, 0);
    return { rows, n: rows.length, closed: closed.length, closedPnl: sum(closed), wins: closed.filter((x) => x.pnl > 0).length, open: open.length, openPnl: sum(open) };
  }

  /**
   * Signaux refusés par l'IA dont le trade fictif (paper) vient de se terminer : bilan à annoncer, une seule fois
   * (« l'IA a eu raison / tort »). Seulement les refus enregistrés avec `watch` (pas d'annonce en rafale des anciens) ;
   * abandon après 30 jours.
   */
  function refusedVerdicts(t) {
    const list = store.loadJson(refusedFile, []);
    if (!list.some((r) => r.watch && !r.told)) return [];
    const papers = {};
    const res = [];
    for (const r of list) {
      if (!r.watch || r.told) continue;
      papers[r.market] ??= store.loadJson(`${r.market}.json`, null);
      const done = (papers[r.market]?.accounts?.[r.sid]?.closed || []).find((c) => Math.abs(c.entryT - r.entryT) < 2);
      if (done) { r.told = true; res.push({ ...r, pnl: (r.notional * done.pnlPct) / 100, exit: done.exit, exitT: done.exitT, reason: done.reason }); }
      else if (t - r.entryT > 30 * 86400) r.told = true;
    }
    store.saveJson(refusedFile, list);
    return res;
  }

  /** Avis de l'IA validatrice sur un signal (historique et contexte du paper trading du marché), ou null. */
  function aiOpinion(ev, p) {
    try {
      const paper = store.loadJson(`${ev.market.id}.json`, null);
      if (!paper?.accounts) return null;
      const marketClosed = Object.values(paper.accounts).flatMap((a) => a.closed || []);
      const tf = require('./strategies').tfOf(ev.strategy);
      const sig = { entryT: p.entryT, entry: p.entry, sl: p.initSl ?? p.sl, side: p.side, market: ev.market.id, sid: `${ev.market.id}:${ev.strategy.id}`, intraday: tf !== '1d' };
      if (cfg.aiGbm && require('./aiGbm').load()?.extra) sig.extra = require('./aiGbm').extraFeatures(cfg, store, sig);
      return require('./aiFilter').judge(cfg, sig, paper.accounts[ev.strategy.id], marketClosed, paper.ctx, paper.view);
    } catch (err) {
      console.warn('[ftmo] IA validatrice indisponible :', err.message);
      return null;
    }
  }

  /** Clôture d'une position FTMO (gain, solde, plus haut, gain du jour, historique, message). */
  function closeOne(s, k, exit, exitT, reason, out, signalExit = null) {
    const p = s.open[k];
    const pnl = pnlAt(p, exit, 2);
    s.balance += pnl;
    s.peak = Math.max(s.peak ?? s.capital, s.balance);
    s.dayPnl = s.dayPnl || {};
    s.dayPnl[s.day] = (s.dayPnl[s.day] || 0) + pnl;
    if (pnl < 0) s.dayLosses = (s.dayLosses || 0) + 1;
    const done = { ...p, exit, exitT, pnl, reason, ...(signalExit && signalExit !== exit ? { signalExit } : {}) };
    s.closed.push(done);
    delete s.open[k];
    out.push({ type: 'trade', s, p: done });
  }

  /**
   * Garde-fous à chaque passage (une clôture manquée ne doit jamais laisser une position FTMO ouverte) :
   *  - stop propre au compte FTMO : cours actuel au-delà du stop → clôture au cours actuel ;
   *  - réconciliation avec le paper trading : la position de la stratégie n'est plus ouverte (même date d'entrée) →
   *    clôture au prix de sortie du trade paper, sinon au cours actuel.
   */
  function reconcile(s, prices, t, out) {
    const papers = {};
    // Stop suiveur du compte FTMO (npm run ftmo-tsl) : dès que le meilleur cours de clôture des bougies de la stratégie
    // (suivi par le paper trading) a fait +FTMO_TRAIL_ACT_R × le risque initial, le stop suit à FTMO_TRAIL_DIST_R × le
    // risque de ce meilleur cours ; il ne recule jamais. Lucid n'est pas concerné.
    const trailAct = !A.futures && !X ? cfg.ftmoTrailActR || 0 : 0; // ni sur un compte à risque fixe (Blitz)
    for (const [k, p] of Object.entries(s.open)) {
      const px = prices[p.market];
      papers[p.market] ??= store.loadJson(`${p.market}.json`, null);
      const acc = papers[p.market]?.accounts?.[p.sid];
      const paperPos = acc?.position && Math.abs(acc.position.entryT - p.entryT) < 2 ? acc.position : null;
      // Compte financé FTMO : sorties partielles (FTMO_FUNDED_PARTIALS, en R) — à chaque niveau atteint, une part égale de
      // la position d'origine est fermée au niveau (ordre limite) ; le reste suit le stop suiveur (npm run ftmo-partial)
      if (!A.futures && !X && s.phase === 'funded' && (cfg.ftmoFundedPartials || []).length && p.sl) {
        p.sl0 ??= p.sl;
        p.notional0 ??= p.notional;
        const r0 = Math.abs(p.entry - p.sl0);
        const long = p.side === 'long';
        const levels = cfg.ftmoFundedPartials.map(Number).filter((x) => x > 0);
        const share = 1 / (levels.length + 1);
        p.partsDone = p.partsDone || [];
        const reach = long ? Math.max(px || -Infinity, paperPos?.best ?? -Infinity) : Math.min(px || Infinity, paperPos?.best ?? Infinity);
        for (const lv of levels) {
          if (p.partsDone.includes(lv) || !(r0 > 0)) continue;
          const target = long ? p.entry + lv * r0 : p.entry - lv * r0;
          if (long ? reach < target : reach > target) continue;
          const part = Math.min(p.notional, p.notional0 * share);
          const piece = { ...p, notional: part, risk: (p.risk || 0) * (part / p.notional) };
          const pnl = pnlAt(piece, target, 2);
          s.balance += pnl;
          s.peak = Math.max(s.peak ?? s.capital, s.balance);
          s.dayPnl = s.dayPnl || {};
          s.dayPnl[s.day] = (s.dayPnl[s.day] || 0) + pnl;
          const done = { ...piece, exit: target, exitT: t, pnl, reason: `partial target +${lv} R` };
          s.closed.push(done);
          out.push({ type: 'trade', s, p: done });
          p.risk = (p.risk || 0) * (1 - part / p.notional);
          p.notional -= part;
          p.partsDone.push(lv);
        }
      }
      if (trailAct > 0 && p.sl && paperPos && Number.isFinite(paperPos.best)) {
        p.sl0 ??= p.sl;
        const r0 = Math.abs(p.entry - p.sl0);
        const long = p.side === 'long';
        p.best = long ? Math.max(p.best ?? p.entry, paperPos.best) : Math.min(p.best ?? p.entry, paperPos.best);
        const fav = long ? p.best - p.entry : p.entry - p.best;
        if (r0 > 0 && fav >= trailAct * r0) {
          const next = long ? p.best - (cfg.ftmoTrailDistR ?? 1) * r0 : p.best + (cfg.ftmoTrailDistR ?? 1) * r0;
          if (long ? next > p.sl : next < p.sl) { p.sl = next; p.trailing = true; }
        }
      }
      if (px && p.sl && (p.side === 'long' ? px <= p.sl : px >= p.sl)) {
        // Stop suiveur : ordre stop posé au niveau ; stop initial : au cours actuel (déjà au-delà, prudent en cas de trou)
        if (p.trailing) closeOne(s, k, p.sl, t, 'trailing stop (FTMO account)', out);
        else closeOne(s, k, px, t, 'stop loss (FTMO account)', out);
        continue;
      }
      // Stratégie retirée du compte (10/12/2026 : g_usdlead / g_aglead) : ses signaux de sortie ne sont plus lus et son paper
      // trading s'arrête → position fermée au marché au lieu de rester ouverte sans gestion
      if (px && !A.strategies.includes(`${p.market}:${p.sid}`) && !adapt.promotedOf(cfg, store).includes(`${p.market}:${p.sid}`)) { closeOne(s, k, px, t, 'strategy removed from the account', out); continue; }
      if (!acc) continue; // stratégie inconnue du paper trading : rien à comparer
      if (acc.position && Math.abs(acc.position.entryT - p.entryT) < 2) continue;
      const tr = [...(acc.closed || [])].reverse().find((c) => Math.abs(c.entryT - p.entryT) < 2);
      if (tr) closeOne(s, k, tr.exit, tr.exitT, `${tr.reason} (reconciliation)`, out);
      else if (px) closeOne(s, k, px, t, 'reconciliation (paper position not found)', out);
    }
  }

  /**
   * Traite les événements du passage et vérifie les règles. Retourne les messages à publier.
   * prices : { gold: cours, nas100: cours }
   */
  /** Compte financé à part (lucidf) : actif seulement entre la réussite d'une évaluation et sa perte. */
  const asleep = () => { if (!A.fundedOnly) return false; const x = store.loadJson(FILE, null); return !x || x.dormant || x.phase !== 'funded'; };
  /** Positions ouvertes des AUTRES comptes Lucid actifs (contrôle du hedging entre comptes). */
  const otherLucidOpen = () => ftmoAccounts(cfg).filter((a) => a.firm === 'Lucid' && a.file !== FILE).flatMap((a) => {
    const x = store.loadJson(a.file, null);
    return x && !x.dormant ? Object.values(x.open || {}) : [];
  });

  /** Compte Lucid financé à part : démarré directement en compte financé (sans évaluation). */
  const startFunded = (t, extra = {}) => {
    const prev = store.loadJson(FILE, null);
    if (prev && !prev.dormant && prev.phase === 'funded') archive(prev);
    const s = { ...fresh(prev?.attempt ? prev.attempt + 1 : 1), phase: 'funded', startedAt: t, funded: { since: t, direct: true }, history: (prev?.history || []).slice(-20), ...extra };
    save(s);
    return s;
  };

  function onCycle(events, prices, t = Math.floor(Date.now() / 1000), { fills = null } = {}) {
    // LUCID_FUNDED_DIRECT : le compte financé à part démarre tout de suite s'il n'a jamais existé
    const direct = A.enabled && A.fundedOnly && cfg.lucidFundedDirect && !store.loadJson(FILE, null);
    if (direct) startFunded(t);
    if (!A.enabled || asleep()) return [];
    const s = load();
    const out = [];
    if (direct) out.push({ type: 'fundedStart', s: { ...s } });
    for (const v of refusedVerdicts(t)) out.push({ type: 'refusedResult', s, p: v });
    let aiMode = adapt.aiModeOf(cfg, store); // l'adaptation peut repasser l'IA en observation
    // Lucid : l'IA ne refuse rien par défaut (LUCID_AI=observe, voir config.js) ; avis toujours affiché
    if (A.futures && aiMode && aiMode !== 'off') aiMode = cfg.lucidAi === 'block' ? aiMode : cfg.lucidAi === 'off' ? 'off' : 'observe';
    if (aiMode === 'block' && (X || (cfg.aiObserveAccounts || []).includes(A.id))) aiMode = 'observe'; // AI_OBSERVE_ACCOUNTS : avis seulement
    if (aiMode === 'block' && require('./aiMarket').versionOf(cfg) && !(cfg.aiMarketAccounts || []).includes(A.id)) aiMode = 'observe'; // IA « marché » : bloque seulement là où les tests le justifient (AI_MARKET_ACCOUNTS)
    const prevDay = rollDay(s, t);
    if (prevDay && s.phase === 'funded') payoutCheck(s, prevDay, t, out);
    // Annonce USD à fort impact proche (A.newsFlat, LucidDaily financé) : positions fermées, pas de nouvelle entrée
    const NC = require('./newsCal');
    const flat = A.newsFlat?.includes(s.phase);
    const noEntry = Array.isArray(A.newsNoEntry) ? A.newsNoEntry.includes(s.phase) : A.newsNoEntry;
    const news = flat || noEntry ? NC.flatWindow(NC.eventsNear(store, t).events, t) : null; // newsNoEntry (The5ers) : pas d'entrée, position gardée
    if (news && flat && Object.keys(s.open).length) { closeAll(s, prices, t, `flat for US news: ${news.title}`, out); s.newsFlat = (s.newsFlat || 0) + 1; }
    if (s.waitDay && s.day !== s.waitDay) s.waitDay = null; // nouveau challenge : reprise le jour suivant

    for (const ev of events) {
      // IA : chaque signal paper (toutes stratégies, suivies ou non) est jugé et mémorisé pour l'apprentissage, par le
      // compte FTMO principal (AI_LEARN_ALL, 27/11/2026 : ≈ 2 à 3 fois plus d'exemples qu'avec les seuls trades du compte)
      if (ev.type === 'open' && A.id === 'gold' && cfg.autoAdapt && cfg.aiLearnAll !== false && ev.strategy?.id !== 'hold' && ev.market.id !== 'sol' && !follows(ev)) { // pas le compte Solana à part
        const ai0 = aiOpinion(ev, ev.pos);
        if (ai0) adapt.recordSignal(store, { market: ev.market.id, sid: ev.strategy.id, entryT: ev.pos.entryT, x: ai0.x, p: ai0.p, rank: ai0.rank, ok: ai0.ok, side: ev.pos.side, entry: ev.pos.entry, sl: ev.pos.initSl ?? ev.pos.sl, v: ai0.version, paperOnly: true });
      }
      if (!follows(ev)) continue;
      if (ev.type === 'open' && !s.waitDay && !(s.holdUntil > t)) {
        const p = ev.pos;
        // Exécution FILL_DELAY_SEC secondes après le signal (cours de ce moment-là) ; le stop reste au même niveau
        const fill = fills?.[ev.market.id];
        const entry = fill?.price || p.entry;
        const sl = p.initSl ?? p.sl;
        if (fill && (p.side === 'long' ? entry <= sl : entry >= sl)) {
          s.missed = (s.missed || 0) + 1; // le cours a déjà dépassé le stop pendant le délai : pas de trade
          continue;
        }
        const stopPct = (Math.abs(entry - sl) / entry) * 100;
        if (!(stopPct > 0)) continue;
        if (!X && cfg.ftmoDayStop > 0 && s.balance <= s.dayStart - (s.capital * cfg.ftmoDayStop) / 100) continue; // stop du jour maison
        if (rulesOf(s).dayStopUsd && s.dayStopDay === s.day) continue; // perte du jour de la prop firm atteinte : journée finie
        // jours d'annonces évités (A.skipEvents : 'fomc', 'cpi', 'nfp') : pas de nouvelle position intraday ce jour-là
        if (A.skipEvents?.length && require('./strategies').tfOf(ev.strategy) !== '1d' && require('./econEvents').eventsOn(p.entryT || t, A.skipEvents).length) { s.eventSkip = (s.eventSkip || 0) + 1; continue; }
        // Lucid, pendant l'évaluation (npm run lucid-research5) : journée finie dès que le gain du jour atteint
        // LUCID_DAY_PROFIT_CAP_PCT % de l'objectif ou après LUCID_MAX_LOSSES_DAY trade(s) perdant(s)
        // FTMO pendant l'évaluation, même gestion (FTMO_DAY_PROFIT_CAP_PCT, FTMO_MAX_LOSSES_DAY ; npm run ftmo-lucidlike)
        // Compte « 1 trade par jour » (A.oneTradeDay) : plus rien après le 1er trade ouvert de la journée
        if (A.oneTradeDay && s.lastEntryDay === dayOf(p.entryT || t)) { s.oneDaySkip = (s.oneDaySkip || 0) + 1; continue; }
        if (news) { s.newsSkip = (s.newsSkip || 0) + 1; continue; } // fenêtre d'annonce : pas d'entrée
        if (s.phase !== 'funded' && A.dayMgmt !== false) {
          const lucid = A.futures;
          const capPct = lucid ? cfg.lucidDayProfitCapPct : cfg.ftmoDayProfitCapPct;
          const maxL = lucid ? A.maxLosses ?? cfg.lucidMaxLossesDay : cfg.ftmoMaxLossesDay;
          const cap = ((capPct ?? 0) / 100) * s.capital * ((P.target ?? TARGET[s.phase] ?? 10) / 100);
          if (cap > 0 && s.balance - s.dayStart >= cap) { s.dayCapped = (s.dayCapped || 0) + 1; continue; }
          if ((maxL ?? 0) > 0 && (s.dayLosses || 0) >= maxL) { s.dayCapped = (s.dayCapped || 0) + 1; continue; }
        }
        // FTMO : intraday seulement dans le sens de la tendance journalière de la veille (clôture, EMA 50, EMA 200 alignées ;
        // rien si neutre), FTMO_TREND_FILTER (npm run lucid-ideas3, idée 17) ; pas sur Lucid (moins bien en test), ni sur Prime 2026 / 2027 (A.trendFilter)
        if (!A.futures && !X && A.trendFilter !== false && cfg.ftmoTrendFilter && require('./strategies').tfOf(ev.strategy) !== '1d' && !OWN_MARKETS.has(ev.market.id)) {
          const tr = store.loadJson(`${ev.market.id}.json`, {})?.trend;
          if (tr && (tr.dir === 0 || (tr.dir === 1) !== (p.side === 'long'))) { s.trendSkip = (s.trendSkip || 0) + 1; continue; }
        }
        // Pas plus de A.maxSameDir positions ouvertes dans le même sens sur un même groupe de marchés (indices ensemble :
        // Nasdaq, S&P, Dow, Russell, Nasdaq 24 h ; les autres marchés chacun à part) : npm run lucid-ideas3, idées 38 et 42
        if (A.maxSameDir > 0) {
          const grp = (m) => (['nas100', 'spx', 'dow', 'russell', 'nasx'].includes(m) ? 'idx' : m);
          const same = Object.values(s.open).filter((o) => o.side === p.side && grp(o.market) === grp(ev.market.id)).length;
          if (same >= A.maxSameDir) { s.sameDirSkip = (s.sameDirSkip || 0) + 1; continue; }
        }
        // Pas d'achat et de vente en même temps sur le même marché (FTMO_NO_HEDGE) : le signal opposé est ignoré
        if (cfg.ftmoNoHedge !== false && Object.values(s.open).some((o) => o.market === ev.market.id && o.side !== p.side)) {
          s.skipped = (s.skipped || 0) + 1;
          continue;
        }
        // Une seule position à la fois par marché (ONE_POS_PER_MARKET) : 2 trades sur le même marché = un seul gros pari
        if (cfg.onePosPerMarket && Object.values(s.open).some((o) => o.market === ev.market.id)) {
          s.samePosSkip = (s.samePosSkip || 0) + 1;
          continue;
        }
        // Lucid : pas de position inverse d'un compte Lucid à l'autre (hedging entre comptes interdit chez Lucid,
        // LUCID_NO_CROSS_HEDGE) : le signal est ignoré si un autre compte Lucid tient le sens opposé sur ce marché
        if (A.firm === 'Lucid' && cfg.lucidNoCrossHedge !== false && otherLucidOpen().some((o) => o.market === ev.market.id && o.side !== p.side)) {
          s.skippedCross = (s.skippedCross || 0) + 1;
          continue;
        }
        // IA validatrice (src/aiFilter.js, FTMO_AI) : avis sur le signal ; en mode « block », refus sous le seuil
        const ai = aiMode && aiMode !== 'off' ? aiOpinion(ev, p) : null;
        const skey = `${ev.market.id}:${ev.strategy.id}`;
        // Signal jugé mémorisé pour l'apprentissage de l'IA (tous les comptes ; un même signal n'est gardé qu'une fois)
        if (ai && cfg.autoAdapt) {
          adapt.recordSignal(store, { market: ev.market.id, sid: ev.strategy.id, entryT: p.entryT, x: ai.x, p: ai.p, rank: ai.rank, ok: ai.ok, side: p.side, entry: p.entry, sl: p.initSl ?? p.sl, v: ai.version });
        }
        // Poids appris par l'adaptation (× 0 = stratégie suspendue, × 0,5 réduite, × 1,25 renforcée)
        const wAdapt = adapt.weightOf(cfg, store, skey);
        if (!(wAdapt > 0)) {
          s.suspendedSkip = (s.suspendedSkip || 0) + 1;
          continue;
        }
        // Levier dynamique (src/sizing.js, FTMO_SIZING) : le risque du trade est ajusté selon l'état du compte
        const rule = require('./sizing').ruleFor(cfg, A.futures ? 'Lucid' : A.firm);
        const mul = X ? 1 : rule({ ...p, market: ev.market.id, sid: `${ev.market.id}:${ev.strategy.id}` }, { balance: s.balance, capital: s.capital, dayStart: s.dayStart, target: effTarget(s) ?? Infinity, open: Object.keys(s.open).length, openTrades: Object.values(s.open) });
        if (!(mul > 0)) continue;
        // levier max (par marché sur le compte Swing ; actions / ETF : 1:5 chez FTMO)
        const cap = Math.min((P.levCap && P.levCap[ev.market.id]) || cfg.ftmoLeverage, require('./stocks').STOCKS[ev.market.id] ? require('./stocks').STOCK_LEVERAGE : Infinity);
        const riskPct = A.riskOf(ev.market.id, ev.strategy, s.phase);
        if (!(riskPct > 0)) continue; // stratégie non prise par ce compte (ex. intraday sur Lucid)
        // Compte financé : risque selon la marge restante avant la perte max (npm run optimize2, FUNDED_CUSHION) :
        // × 1 avec toute la marge, × 0,5 à mi-chemin de la perte max, × 0,25 au plus bas
        // (FTMO seulement : sur Lucid financé, la perte max bloquée dès le 1er retrait rend la règle nuisible — retraits
        // 12 mois 1 304 → 2 054 $ sans elle, npm run lucid-funded avec les règles officielles)
        const cushion = s.phase === 'funded' && !A.futures && cfg.fundedCushion !== false
          ? require('./sizing').cushionMul((s.balance - maxFloor(s)) / (P.maxUsd || (s.capital * P.max) / 100)) : 1;
        // Lucid financé : × LUCID_FUNDED_RISK_MUL jusqu'au 1er retrait, puis × LUCID_FUNDED_RISK_MUL_AFTER (npm run lucid-ideas3)
        const afterPay = A.futures && s.phase === 'funded' && s.funded?.payouts?.length ? lucidAfterPayoutMul(cfg) : 1;
        // Risque adapté à la perte max restante (ROOM_RISK_SCALE, évaluation) : × marge restante / perte max, entre 0,25 et 1
        const roomMul = cfg.roomRiskScale && !(cfg.roomRiskOff || []).includes(A.oneDayBase || A.id) && (s.phase !== 'funded' || cfg.roomRiskFunded)
          ? require('./sizing').cushionMul((s.balance - maxFloor(s)) / (P.maxUsd || (s.capital * P.max) / 100)) : 1;
        let notional = X ? Math.min((fixedRiskUsd(s, riskPct * wAdapt) * 100) / stopPct, s.balance * cap)
          : Math.min((s.balance * riskPct * mul * wAdapt * cushion * afterPay * roomMul) / stopPct, s.balance * cap);
        if (X && !(notional > 0)) { s.riskSkip = (s.riskSkip || 0) + 1; continue; } // plafond de risque ouvert ou du jour atteint
        let lots = null;
        if (P.contracts) {
          // Futures (Lucid) : contrats entiers de micro-futures, arrondis vers le bas, plafond de contrats ouverts
          const mc = MICRO[ev.market.id];
          if (!mc) continue;
          const used = Object.values(s.open).reduce((a, o) => a + (o.n || 0), 0);
          // Compte financé Lucid : plafond selon le gain du début de séance (plan de scaling)
          const R = rulesOf(s);
          const maxC = R.scaling ? scaledContracts(R.scaling, (s.dayStart ?? s.balance) - s.capital) : P.maxContracts;
          const room = maxC - used;
          lots = Math.min(Math.floor(notional / (entry * mc.mult)), room);
          if (!(lots >= 1) && room >= 1) {
            // Risque prévu trop petit pour 1 contrat : 1 micro quand même si son risque reste raisonnable
            // (≤ 1,5 × le risque prévu et ≤ 40 % de la perte max) ; sinon le signal est trop gros pour ce compte
            const oneRisk = (entry * mc.mult * stopPct) / 100;
            const want = (notional * stopPct) / 100;
            if (oneRisk <= Math.min(1.5 * want, 0.4 * (P.maxUsd || Infinity))) lots = 1;
            else {
              s.tooBig = (s.tooBig || 0) + 1;
              s.tooBigBy = s.tooBigBy || {};
              s.tooBigBy[skey] = Math.round(oneRisk);
              continue;
            }
          }
          if (!(lots >= 1)) {
            s.tooSmall = (s.tooSmall || 0) + 1; // plafond de contrats atteint
            continue;
          }
          notional = lots * entry * mc.mult;
        }
        // (crypto : l'IA n'a jamais vu ces marchés → avis seulement, jamais de refus)
        if (ai && !ai.ok && aiMode === 'block' && !OWN_MARKETS.has(ev.market.id)) {
          // Refusé : gardé (avec la taille qu'il aurait eue) pour le bilan des trades refusés
          s.aiRefused = (s.aiRefused || 0) + 1;
          const r = { market: ev.market.id, sid: ev.strategy.id, name: ev.strategy.name, side: p.side, entry: p.entry, sl: p.initSl ?? p.sl, entryT: p.entryT, notional, risk: (notional * stopPct) / 100, ai: { p: ai.p, rank: ai.rank, ok: ai.ok, min: ai.min }, watch: true };
          const list = store.loadJson(refusedFile, []);
          list.push(r);
          store.saveJson(refusedFile, list.slice(-1000));
          out.push({ type: 'refused', s, p: r });
          continue;
        }
        const pos = { market: ev.market.id, sid: ev.strategy.id, name: ev.strategy.name, side: p.side, entry, sl, notional, entryT: p.entryT, ...(Number.isFinite(p.tp) ? { tp0: p.tp } : {}), ...(fill ? { signal: p.entry, fillT: fill.t } : {}), lev: notional / s.balance, mul, risk: (notional * stopPct) / 100, ...(wAdapt !== 1 ? { wAdapt } : {}), ...(lots ? { n: lots, cfee: MICRO[ev.market.id].fee, contract: MICRO[ev.market.id].name } : {}), ...(ai ? { ai: { p: ai.p, rank: ai.rank, ok: ai.ok, min: ai.min } } : {}) };
        s.open[key(ev.market.id, ev.strategy.id, p.entryT)] = pos;
        if (A.oneTradeDay) s.lastEntryDay = dayOf(p.entryT || t);
        if (!s.days.includes(s.day)) s.days.push(s.day);
        out.push({ type: 'open', s, p: pos });
      } else if (ev.type === 'close') {
        const k = key(ev.market.id, ev.strategy.id, ev.trade.entryT);
        if (!s.open[k]) continue;
        // Stop / objectif : ordre posé à l'avance, exécuté au niveau ; autre sortie (signal, fin de séance…) : ordre au
        // marché, exécuté FILL_DELAY_SEC secondes plus tard au cours de ce moment-là
        const fill = fills?.[ev.market.id];
        const resting = /^(stop loss|take profit)$/.test(ev.trade.reason || '');
        if (fill && !resting) closeOne(s, k, fill.price, fill.t, ev.trade.reason, out, ev.trade.exit);
        else closeOne(s, k, ev.trade.exit, ev.trade.exitT, ev.trade.reason, out);
      }
    }
    reconcile(s, prices, t, out);

    // FTMO pendant le challenge : journée verrouillée dès +FTMO_DAY_LOCK_PCT % (positions fermées), pour qu'un seul gros
    // jour ne pèse pas plus de 50 % du gain (npm run lucid-ideas3, idée 17, 28/11/2026)
    if (s.phase !== 'funded' && !A.futures && !X && cfg.ftmoDayLockPct > 0 && Object.keys(s.open).length
      && equity(s, prices) - s.dayStart >= (s.capital * cfg.ftmoDayLockPct) / 100) {
      closeAll(s, prices, t, `day locked at +${cfg.ftmoDayLockPct}%`, out);
      s.dayLocked = (s.dayLocked || 0) + 1;
    }

    // Compte à risque fixe (Blitz) : positions fermées dès que l'objectif de l'étape est atteint, frais de sortie compris (+ 0,03 % de marge)
    if (X && s.phase !== 'funded' && Object.keys(s.open).length && !out.some((e) => e.type === 'open')) {
      const out2 = Object.values(s.open).reduce((a, p) => a + (prices[p.market] ? pnlAt(p, prices[p.market], 2) : 0), s.balance);
      if (out2 >= goalOf(s) + (s.balance >= goalOf(s) ? 0 : s.capital * 0.0003)) closeAll(s, prices, t, 'step target reached', out);
    }

    // Règles du challenge (positions ouvertes comprises)
    if (s.phase !== 'funded') {
      const eq = equity(s, prices);
      const dFloor = dailyFloor(s);
      const mFloor = maxFloor(s);
      // Perte du jour de la prop firm (Apex, Bulenox, Tradeify) : positions fermées, journée finie, pas un échec
      if (P.dayStopUsd && eq <= s.dayStart - P.dayStopUsd && eq > mFloor && s.dayStopDay !== s.day) {
        closeAll(s, prices, t, `${A.firm} daily loss limit ($${P.dayStopUsd.toLocaleString('en-US')}): day over`, out);
        s.dayStopDay = s.day;
      }
      const timeUp = P.windowDays && t - s.startedAt > P.windowDays * 86400;
      if (eq <= dFloor || eq <= mFloor || timeUp) {
        closeAll(s, prices, t, `${A.firm || 'FTMO'} rule`, out);
        const why = timeUp && !(eq <= dFloor || eq <= mFloor) ? `not passed within ${P.windowDays} days`
          : eq <= mFloor
          ? (P.maxUsd ? `max loss ($${P.maxUsd.toLocaleString('en-US')} below the highest closing balance) hit` : `max loss (−${P.max}%${P.trailing ? ' from the high' : ''}) hit`)
          : `daily loss (−${P.daily}%) hit`;
        out.push({ type: 'fail', s: { ...s }, why });
        archive(s);
        const next = fresh(s.attempt + 1);
        next.history = [...(s.history || []), { attempt: s.attempt, phase: s.phase, outcome: 'failed', why, at: t, balance: s.balance }].slice(-20);
        next.waitDay = dayOf(t);
        save(next);
        return out;
      }
      const goal = s.capital * (1 + targetPct(s) / 100);
      // Règle du meilleur jour (1 étape) : le meilleur jour ne doit pas dépasser P.bestDay % du gain total
      const bestOk = !(P.bestDay > 0) || Math.max(0, ...Object.values(s.dayPnl || {})) <= ((s.balance - s.capital) * P.bestDay) / 100;
      if (s.balance >= goal && !Object.keys(s.open).length && s.days.length >= (P.minDays ?? 4) && bestOk
        && (!P.profitDays || Object.values(s.dayPnl || {}).filter((v) => v >= P.profitDayUsd).length >= P.profitDays)) {
        const done = s.phase;
        s.history = [...(s.history || []), { attempt: s.attempt, phase: done, outcome: 'passed', at: t, balance: s.balance, days: s.days.length }].slice(-20);
        if (!(A.firm === 'Lucid' && !A.fundedOnly && cfg.lucidParallel && !(done === 1 && P.steps === 2))) out.push({ type: 'pass', s: { ...s }, phase: done });
        if (done === 1 && P.steps === 2) {
          archive(s);
          Object.assign(s, { phase: 2, balance: s.capital, dayStart: s.capital, days: [], closed: [], startedAt: t, peak: s.capital, dayPnl: {}, ...(X ? { holdUntil: holdAfter(t) } : {}) });
        } else if (A.firm === 'Lucid' && !A.fundedOnly && cfg.lucidParallel) {
          // Lucid : le compte financé tourne à part (lucid-funded.json, 1 seul à la fois) ; nouvelle évaluation dès demain
          archive(s);
          const prev = store.loadJson(LUCID_FUNDED_FILE, null);
          const busy = !!(prev && !prev.dormant && prev.phase === 'funded');
          if (!busy) {
            store.saveJson(LUCID_FUNDED_FILE, { ...fresh(s.attempt), phase: 'funded', startedAt: t, funded: { since: t }, fromAttempt: s.attempt,
              history: [...(prev?.history || [])].slice(-20) });
          }
          out.push({ type: 'parallel', s: { ...s }, kept: !busy, next: s.attempt + 1 });
          const next = fresh(s.attempt + 1);
          next.history = (s.history || []).slice(-20);
          next.waitDay = dayOf(t);
          for (const k of Object.keys(s)) delete s[k];
          Object.assign(s, next);
        } else {
          archive(s);
          Object.assign(s, { phase: 'funded', balance: s.capital, dayStart: s.capital, days: [], closed: [], startedAt: t, funded: { since: t }, peak: s.capital, eodPeak: s.capital, dayPnl: {}, ...(X ? { holdUntil: holdAfter(t) } : {}) });
        }
      }
    } else {
      // Compte financé : mêmes limites de perte ; on suit le gain (partage 80 %)
      const eq = equity(s, prices);
      if (eq <= dailyFloor(s) || eq <= maxFloor(s)) {
        closeAll(s, prices, t, `${A.firm || 'FTMO'} rule`, out);
        const paidTxt = s.funded?.traderPaid ? ` after ${s.funded.payouts.length} payout${s.funded.payouts.length > 1 ? 's' : ''} ($${Math.round(s.funded.traderPaid).toLocaleString('en-US')} for you)` : ' with no payout';
        out.push({ type: 'fail', s: { ...s }, why: `funded account lost (loss limit)${paidTxt}` });
        archive(s);
        if (A.fundedOnly) {
          // Compte financé à part : en sommeil jusqu'à la prochaine évaluation réussie
          save({ dormant: true, program: PKEY, attempt: s.attempt, capital: s.capital, balance: s.balance, history: [...(s.history || []), { attempt: s.attempt, phase: 'funded', outcome: 'lost', at: t, balance: s.balance, payouts: s.funded?.payouts?.length || 0, traderPaid: Math.round(s.funded?.traderPaid || 0) }].slice(-20) });
          return out;
        }
        const next = fresh(s.attempt + 1);
        next.history = [...(s.history || []), { attempt: s.attempt, phase: 'funded', outcome: 'lost', at: t, balance: s.balance, payouts: s.funded?.payouts?.length || 0, traderPaid: Math.round(s.funded?.traderPaid || 0) }].slice(-20);
        next.waitDay = dayOf(t);
        save(next);
        return out;
      }
    }
    s.closed = s.closed.slice(-200);
    save(s);
    return out;
  }

  /** Résumé chiffré (pour l'image et les messages). */
  function status(prices = {}) {
    const s = load();
    const eq = equity(s, prices);
    const tp = targetPct(s);
    const target = tp === null ? null : s.capital * (1 + tp / 100);
    const floor = maxFloor(s);
    return {
      s,
      account: A,
      program: rulesOf(s),
      maxContracts: rulesOf(s).scaling ? scaledContracts(rulesOf(s).scaling, (s.dayStart ?? s.balance) - s.capital) : P.maxContracts,
      equity: eq,
      unrealized: eq - s.balance, // gains / pertes des positions encore ouvertes (frais de sortie inclus)
      realized: s.balance - s.capital, // gains / pertes des trades clôturés
      openPnl: (p) => (prices[p.market] ? pnlAt(p, prices[p.market], 1) : null),
      target,
      targetPct: tp,
      floor,
      progress: target ? Math.max(0, (eq - s.capital) / (target - s.capital)) : null,
      // Règle du meilleur jour : gain total nécessaire (≥ objectif) et ce qu'il manque
      needed: tp === null ? null : (s.capital * effTarget(s)) / 100,
      bestDay: bestDayOf(s),
      dailyUsed: Number.isFinite(P.daily) ? Math.max(0, (s.dayStart - eq) / ((s.capital * P.daily) / 100)) : 0,
      maxUsed: P.maxUsd ? Math.max(0, 1 - (eq - floor) / P.maxUsd) : Math.max(0, ((P.trailing ? s.peak ?? s.capital : s.capital) - eq) / ((s.capital * P.max) / 100)),
      wins: s.closed.filter((c) => c.pnl > 0).length,
      trades: s.closed.length,
      // Journée en cours (pour /pnl) : solde d'ouverture, trades clôturés aujourd'hui, limite de perte du jour
      day: s.day,
      dayStart: s.dayStart,
      today: s.closed.filter((c) => dayOf(c.exitT) === s.day),
      dayFloor: dailyFloor(s),
    };
  }

  /**
   * Passage forcé en compte financé (commande /financer) : l'évaluation en cours est notée « réussite forcée » (même si
   * une règle, ex. le meilleur jour, la bloquait), ses trades sont archivés, le compte repart du capital en phase
   * financée : plus d'objectif, donc plus de réduction du risque à l'approche de l'objectif. Positions ouvertes gardées.
   */
  function forceFunded(t = Math.floor(Date.now() / 1000)) {
    if (A.fundedOnly) {
      // Compte Lucid financé à part : (re)démarré directement en compte financé
      if (!asleep()) return { already: true, s: load() };
      return { already: false, direct: true, s: startFunded(t) };
    }
    const s = load();
    if (s.phase === 'funded') return { already: true, s };
    const gain = s.balance - s.capital;
    const best = bestDayOf(s);
    const blocked = [];
    if (targetPct(s) !== null && s.balance < s.capital * (1 + targetPct(s) / 100)) blocked.push(`+${targetPct(s)}% target not reached`);
    if (P.bestDay > 0 && gain > 0 && best > (gain * P.bestDay) / 100) blocked.push(`best day ${Math.round((best / gain) * 100)}% of the gain > ${P.bestDay}%`);
    if (s.days.length < (P.minDays ?? 4)) blocked.push(`${s.days.length} trading day(s) out of ${P.minDays ?? 4}`);
    const was = { attempt: s.attempt, phase: s.phase, balance: s.balance, gainPct: (gain / s.capital) * 100, blocked };
    s.history = [...(s.history || []), { attempt: s.attempt, phase: s.phase, outcome: 'forced pass (/financer)', ...(blocked.length ? { why: blocked.join(', ') } : {}), at: t, balance: s.balance, days: s.days.length }].slice(-20);
    archive(s);
    Object.assign(s, { phase: 'funded', balance: s.capital, dayStart: s.capital, days: [], closed: [], startedAt: t, funded: { since: t, forced: true }, peak: s.capital, eodPeak: s.capital, dayPnl: {}, waitDay: null });
    save(s);
    return { already: false, was, s };
  }

  /**
   * Remise à zéro (commande /reset) : positions ouvertes fermées au dernier cours connu, challenge en cours archivé
   * (trades gardés dans <compte>-archive.json, ligne « réinitialisé » dans l'historique), nouveau challenge n° + 1 au
   * capital de départ. Les stats (historique des challenges, trades archivés, paper trading, IA) ne sont pas touchées.
   */
  function restart(prices = {}, t = Math.floor(Date.now() / 1000)) {
    const s = load();
    if (A.fundedOnly) {
      if (asleep()) return { was: null, asleep: true, s };
      // Compte financé à part : fermé et mis en sommeil (une nouvelle évaluation réussie le relancera)
      const nOpen0 = Object.keys(s.open || {}).length;
      if (!asleep()) closeAll(s, prices, t, 'reset (/reset)');
      archive(s);
      const was0 = { attempt: s.attempt, phase: s.phase, balance: s.balance, gainPct: ((s.balance - s.capital) / s.capital) * 100, nOpen: nOpen0 };
      save({ dormant: true, program: PKEY, attempt: s.attempt, capital: s.capital, balance: s.balance, history: [...(s.history || []), { attempt: s.attempt, phase: 'funded', outcome: 'reset (/reset)', at: t, balance: s.balance }].slice(-20) });
      return { was: was0, s: { ...fresh(s.attempt), dormant: true } };
    }
    const nOpen = Object.keys(s.open || {}).length;
    closeAll(s, prices, t, 'reset (/reset)');
    const was = { attempt: s.attempt, phase: s.phase, balance: s.balance, gainPct: ((s.balance - s.capital) / s.capital) * 100, nOpen };
    archive(s);
    const next = fresh((s.attempt || 0) + 1);
    next.history = [...(s.history || []), { attempt: s.attempt, phase: s.phase, outcome: 'reset (/reset)', at: t, balance: s.balance, days: (s.days || []).length }].slice(-20);
    save(next);
    return { was, s: next };
  }

  return { onCycle, status, load, refusedReport, follows, forceFunded, restart, asleep, archived: () => store.loadJson(ARCHIVE, []), account: A, reset: () => save(fresh()) };
}

/** /financer : passe les comptes simulés (tous, « ftmo » ou « lucid ») en compte financé ; texte de réponse (HTML). */
function financerReport(cfg, store, arg = '') {
  const a0 = String(arg || '').trim().toLowerCase();
  const accts = ftmoAccounts(cfg).filter((a) => (a0 === 'lucid' ? a.futures : a0 === 'ftmo' ? !a.futures : true));
  if (!accts.length) return 'No active simulated account. Usage: /financer · /financer ftmo · /financer lucid';
  const money = (v) => `$${Math.round(v).toLocaleString('en-US')}`;
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = ['🏦 <b>Switch to funded account (simulation)</b>'];
  for (const a of accts) {
    // Lucid en parallèle : l'évaluation continue, c'est le compte financé à part qui démarre directement
    if (a.firm === 'Lucid' && !a.fundedOnly && cfg.lucidParallel) continue;
    const r = createFtmo({ cfg, store, account: a.id }).forceFunded();
    const name = `${a.firm || 'FTMO'} ${a.emoji} ${esc(a.label)}`;
    if (r.direct) {
      lines.push(`• ${name}: funded account started directly (${money(r.s.capital)}), alongside the Lucid evaluation and FTMO`);
      continue;
    }
    if (r.already) {
      lines.push(`• ${name}: already a funded account`);
      continue;
    }
    const w = r.was;
    lines.push(`• ${name}: evaluation #${w.attempt} stopped at ${money(w.balance)} (${w.gainPct >= 0 ? '+' : ''}${w.gainPct.toFixed(2)}%)${w.blocked.length ? ` — for real it would not be validated: ${esc(w.blocked.join(', '))}` : ''}`);
    const nOpen = Object.keys(r.s.open).length;
    lines.push(`  → funded account of ${money(r.s.capital)}, normal risk (no more target), simulated payouts${nOpen ? `, ${nOpen} open position(s) kept` : ''}`);
  }
  lines.push('', '<i>Simulation: the evaluation trades stay in the archive.</i>');
  return lines.join('\n');
}

/** /reset : remet les comptes simulés (tous, « ftmo » ou « lucid ») à zéro en gardant les stats ; « ok » pour confirmer. */
function resetReport(cfg, store, arg = '') {
  const words = String(arg || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const which = words.includes('lucid') ? 'lucid' : words.includes('ftmo') ? 'ftmo' : 'tous';
  const accts = ftmoAccounts(cfg).filter((a) => (which === 'lucid' ? a.futures : which === 'ftmo' ? !a.futures : true));
  if (!accts.length) return 'No active simulated account.';
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const money = (v) => `$${Math.round(v).toLocaleString('en-US')}`;
  const names = accts.map((a) => `${a.firm || 'FTMO'} ${a.emoji} ${esc(a.label)}`).join(', ');
  if (!words.includes('ok')) {
    return [`♻️ <b>Reset</b>: ${names}`,
      'New challenge at the starting capital; open positions closed at the last price. <b>Kept</b>: challenge history, archived trades (site, /export), paper trading, AI.',
      `To confirm: <code>/reset ${which === 'tous' ? '' : `${which} `}ok</code>`].join('\n');
  }
  // Dernier cours connu de chaque marché (fichiers du paper trading)
  const prices = {};
  for (const m of require('./markets').allMarkets(cfg)) { const p = store.loadJson(m.file, {})?.lastPrice; if (p) prices[m.id] = p; }
  const lines = ['♻️ <b>Simulated accounts reset</b> (stats kept)'];
  for (const a of accts) {
    const r = createFtmo({ cfg, store, account: a.id }).restart(prices);
    const w = r.was;
    if (a.fundedOnly) {
      lines.push(r.asleep ? `• ${a.firm} ${a.emoji} ${esc(a.label)}: already asleep` : `• ${a.firm} ${a.emoji} ${esc(a.label)}: stopped at ${money(w.balance)} (${w.gainPct >= 0 ? '+' : ''}${w.gainPct.toFixed(2)}%)${w.nOpen ? `, ${w.nOpen} position(s) closed` : ''} → asleep (/financer lucid to restart it)`);
      continue;
    }
    lines.push(`• ${a.firm || 'FTMO'} ${a.emoji} ${esc(a.label)}: ${w.phase === 'funded' ? 'funded account' : `challenge #${w.attempt}`} stopped at ${money(w.balance)} (${w.gainPct >= 0 ? '+' : ''}${w.gainPct.toFixed(2)}%)${w.nOpen ? `, ${w.nOpen} position(s) closed` : ''} → challenge #${r.s.attempt} at ${money(r.s.capital)}`);
  }
  return lines.join('\n');
}

/**
 * /pnl [ftmo|lucid] [jours] : gain / perte du jour de chaque compte simulé (réalisé + latent, depuis le solde
 * d'ouverture de la journée), trades du jour, marge avant la limite de perte du jour, et les derniers jours.
 */
function dailyReport(cfg, store, arg = '') {
  const words = String(arg || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const nDays = Math.min(30, Math.max(1, Number(words.find((w) => /^\d+$/.test(w))) || 7));
  const which = words.includes('lucid') ? 'lucid' : words.includes('ftmo') ? 'ftmo' : 'tous';
  const accts = ftmoAccounts(cfg).filter((a) => (which === 'lucid' ? a.futures : which === 'ftmo' ? !a.futures : true));
  if (!accts.length) return 'No active simulated account.';
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const usd = (v) => `${v < -0.004 ? '−' : v > 0.004 ? '+' : ''}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  const pct = (v, cap) => `${v < 0 ? '−' : '+'}${Math.abs((v / cap) * 100).toFixed(2)} %`;
  const dot = (v) => (v > 0.5 ? '🟢' : v < -0.5 ? '🔴' : '⚪');
  const prices = {};
  for (const m of require('./markets').allMarkets(cfg)) { const px = store.loadJson(m.file, {})?.lastPrice; if (px) prices[m.id] = px; }
  const lines = ['📅 <b>Daily PnL</b> (simulated accounts)'];
  for (const a of accts) {
    const book = createFtmo({ cfg, store, account: a.id });
    if (book.asleep()) { lines.push('', `${a.firm} ${a.emoji} <b>${esc(a.label)}</b>: asleep (restarts at the next passed evaluation or with /financer lucid)`); continue; }
    const st = book.status(prices);
    const s = st.s;
    const realized = s.dayPnl?.[s.day] || 0;
    const total = st.equity - st.dayStart; // depuis l'ouverture de la journée (réalisé + latent)
    const wins = st.today.filter((x) => x.pnl > 0).length;
    const nOpen = Object.keys(s.open).length;
    lines.push('', `${a.firm || 'FTMO'} ${a.emoji} <b>${esc(a.label)}</b> · ${s.phase === 'funded' ? 'funded account' : `challenge #${s.attempt}`} · trading day ${esc(s.day || '—')}`);
    lines.push(`${dot(total)} <b>${usd(total)}</b> (${pct(total, s.capital)}) · realized ${usd(realized)} · unrealized ${usd(st.unrealized)}${nOpen ? ` (${nOpen} position(s))` : ''}`);
    lines.push(`Trades closed today: ${st.today.length}${st.today.length ? ` (${wins} winner(s))` : ''}`);
    for (const x of st.today.slice(-8)) lines.push(`  ${x.pnl > 0 ? '✅' : '❌'} ${esc(x.market)} ${esc(x.sid)} ${x.side === 'long' ? 'achat' : 'vente'} ${usd(x.pnl)}`);
    if (Number.isFinite(st.dayFloor)) {
      const room = Math.max(0, st.equity - st.dayFloor);
      lines.push(`Daily loss: $${Math.round(room).toLocaleString('en-US')} left before the limit (${st.program.daily}%, floor $${Math.round(st.dayFloor).toLocaleString('en-US')})`);
    }
    // Gestion de la journée pendant l'évaluation (arrêt après un gain ou N pertes)
    const lucid = a.futures;
    const maxL = lucid ? a.maxLosses ?? cfg.lucidMaxLossesDay : cfg.ftmoMaxLossesDay;
    const capPct = lucid ? cfg.lucidDayProfitCapPct : cfg.ftmoDayProfitCapPct;
    if (s.phase !== 'funded' && a.dayMgmt !== false && (maxL > 0 || capPct > 0)) {
      const cap = ((capPct ?? 0) / 100) * s.capital * ((st.program.target ?? TARGET[s.phase] ?? 10) / 100);
      const done = (maxL > 0 && (s.dayLosses || 0) >= maxL) || (cap > 0 && s.balance - st.dayStart >= cap);
      lines.push(`Day management: ${done ? '⏸ day over (no new trades today)' : 'open'}${cap > 0 ? ` · stop at +$${Math.round(cap).toLocaleString('en-US')}` : ''}${maxL > 0 ? ` or after ${maxL} loss(es) (${s.dayLosses || 0} today)` : ''}`);
    }
    const days = Object.entries(s.dayPnl || {}).filter(([d]) => d !== s.day).sort((p, q) => (p[0] < q[0] ? 1 : -1)).slice(0, nDays);
    if (days.length) {
      lines.push(`Previous days (${days.length}, this challenge):`);
      for (const [d, v] of days) lines.push(`  ${dot(v)} ${esc(d)} ${usd(v)}`);
      const best = Math.max(...Object.values(s.dayPnl || {}), 0);
      if (st.program.bestDay > 0 && s.phase !== 'funded' && s.balance > s.capital) lines.push(`Best day ${usd(best)} = ${Math.round((best / (s.balance - s.capital)) * 100)}% of the gain (rule: ≤ ${st.program.bestDay}%)`);
    }
  }
  for (const v of require('./votes').rows(cfg, store, prices.nas100)) { // comptes « vote » : moteur à part
    if (which !== 'tous' && which !== (v.a.futures ? 'lucid' : 'ftmo')) continue;
    lines.push('', `${v.a.futures ? 'Lucid' : 'FTMO'} 🗳 <b>${esc(v.a.label)}</b> · ${v.phase === 'funded' ? 'funded account' : `evaluation #${v.attempt}`} · details: /vote`,
      `${dot(v.total)} <b>${usd(v.total)}</b> (${pct(v.total, v.capital)}) · realized ${usd(v.realized)} · unrealized ${usd(v.unrealized)}${v.open ? ' (1 position)' : ''}`, `Trades closed today: ${v.trades}${v.trades ? ` (${v.wins} winner(s))` : ''}`);
  }
  lines.push('', '<i>Simulation, fake money. /pnl lucid · /pnl ftmo · /pnl 30 (days)</i>');
  return lines.join('\n');
}

// Tous les fichiers de comptes simulés (positions recalées au changement de source des cours) : vérifié par un test
// contre accountOf() pour chaque compte, pour qu'aucun nouveau compte ne soit oublié
const ACCOUNT_FILES = ['ftmo.json', 'ftmo-nas.json', 'ftmo6.json', 'ftmo1.json', 'prime26.json', 'prime27.json', 'blitz.json', 'the5ers1.json', 'lucid.json', 'lucid2.json', 'lucid3.json', 'lucid4.json', 'lucid5.json', 'lucid6.json',
  'lucid-funded.json', ...PROP_IDS.map((id) => `pf-${id}.json`)];
/** Positions ouvertes sur ce marché dans un des comptes FTMO / Lucid ? */
function openOn(store, marketId) {
  return (marketId === 'nas100' && require('./votes').isOpen(store)) || ACCOUNT_FILES.some((f) => Object.values(store.loadJson(f, null)?.open || {}).some((p) => p.market === marketId));
}
/** Décale entrée / stop / prix du signal des positions ouvertes d'un marché (changement de source des cours). */
function shiftOpen(store, marketId, shift) {
  if (marketId === 'nas100') require('./votes').shift(store, shift);
  for (const f of ACCOUNT_FILES) {
    const s = store.loadJson(f, null);
    if (!s?.open) continue;
    let n = 0;
    for (const p of Object.values(s.open)) {
      if (p.market !== marketId) continue;
      for (const k of ['entry', 'sl', 'signal']) if (Number.isFinite(p[k])) p[k] += shift;
      n++;
    }
    if (n) store.saveJson(f, s);
  }
}

module.exports = { botsOf, ONE_DAY_BASE, ONE_DAY_50K, DERIVED_IDS, ULTRA_IDS, ULTRA_BASE, SELECT_IDS, SELECT_BASE, PROP_IDS, ACCOUNT_FILES, lucidAfterPayoutMul, shiftOpen, openOn, createFtmo, accountOf, ftmoAccounts, TARGET, PROGRAMS, programOf, MICRO, lucidProgram, THE5ERS_PROGRAM, BLITZ_PROGRAM, FTMO_PAYOUT, financerReport, resetReport, dailyReport, FIRM_RULES, FIRM_IDS, firmProgram };
