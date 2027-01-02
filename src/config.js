require('dotenv').config();
const path = require('path');

function num(name, def) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return def;
  const v = Number(raw);
  if (!Number.isFinite(v)) throw new Error(`${name} doit être un nombre (reçu "${raw}")`);
  return v;
}

// Anciennes listes par défaut (copiées depuis .env.example) : remplacées par la sélection actuelle
const OLD_DEFAULTS = [
  'gold:down3,gold:pctb,gold:ema_long,gold:g_yieldfall,eurusd:ibs,spx:down3,spx:n_goldfall',
  'nas100:rsi2,nas100:ibs,nas100:down3,nas100:dip5,nas100:n_low10,nas100:n_drop,nas100:n_2down,nas100:n_dollarfall,nas100:rates,nas100:g_yieldfall',
  'nas100:n_noise,eurusd:ibs,gold:g_orb30',
  'gold:down3,gold:pctb,gold:ema_long,gold:g_yieldfall,eurusd:ibs',
  'nas100:n_noise,eurusd:ibs',
  'gold:x_rsi2,gold:m_bb@5m,gold:m_ibs,gold:m_rsi2x,gold:m_keltner@5m,gold:g_asia,gold:m_down3',
  'nas100:ibs,nas100:cumrsi,nas100:n_dollarfall,nas100:tom,nas100:ema_long,nas100:rsi2,nas100:n_low10,nas100:n_rsi4,nas100:vixspike',
  'nas100:n_noise',
  'gold:x_rsi2,gold:m_bb@5m,gold:m_ibs,gold:m_rsi2x,gold:m_keltner@5m',
  'golden,mom12_1,trendmix,mom12,sma200,lowvol,rates,n_weekrev,n_low10,n_drop,n_dollarfall,n_rsspx,n_2down,n_goldfall,n_rsi4,tom,rsi2,ibs,double7,down3,vixspike,vixcalm,halloween,cumrsi,dip5,dualmom,macro,sox,macd_long,ema_long,x_orb5,x_lasthalf,m_down3,m_vwap,n_overnight,n_preholiday,n_opex,n_yieldfall,sweep,hold',
  'nas100:n_weekrev,nas100:n_low10,nas100:n_drop,nas100:n_dollarfall,nas100:n_rsspx,nas100:n_2down,nas100:n_goldfall,nas100:n_rsi4,nas100:tom',
  'golden,mom12_1,trendmix,mom12,sma200,lowvol,rates,n_weekrev,n_low10,n_drop,n_dollarfall,n_rsspx,n_2down,n_goldfall,n_rsi4,tom,hold',
  'season,golden,trendmix,sma200,mom12_1,mom12,tsmom,high52,macd@1d,x_rsi2,m_bb@5m,m_ibs,m_rsi2x,m_wr@5m,m_keltner@5m,g_ibsh@5m,g_weekrev,g_low10,g_yieldfall,g_asia,g_oilfall,hold',
  'season,golden,trendmix,sma200,mom12_1,mom12,tsmom,high52,macd@1d,x_rsi2,m_bb@5m,m_ibs,m_rsi2x,m_wr@5m,m_keltner@5m,g_weekrev,g_low10,g_yieldfall,g_asia,hold',
  'nas100:n_weekrev,nas100:n_low10,nas100:n_drop,nas100:n_dollarfall,nas100:n_rsspx,nas100:n_2down,nas100:n_goldfall',
  'golden,mom12_1,trendmix,mom12,sma200,lowvol,rates,n_weekrev,n_low10,n_drop,n_dollarfall,n_rsspx,n_2down,n_goldfall,hold',
  'season,seasonplus,golden,trendmix,sma200,mom12_1,mom12,tsmom,high52,macd@1d,x_rsi2,m_bb@5m,m_ibs,m_rsi2x,m_wr@5m,m_keltner@5m,g_weekrev,g_low10,g_yieldfall,g_silverlead,g_asia,hold',
  'golden,mom12_1,macro,trendmix,mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,m_down3,x_lasthalf,x_orb5,n_overnight,n_weekrev,n_low10,n_drop,n_dollarfall,n_rsspx,n_2down,n_goldfall,hold',
  'nas100:m_down3,nas100:x_lasthalf,nas100:x_orb5,nas100:sweep,nas100:n_overnight,nas100:n_weekrev,nas100:n_low10,nas100:n_drop,nas100:n_dollarfall,nas100:n_rsspx,nas100:n_2down,nas100:n_goldfall',
  'golden,mom12_1,macro,trendmix,mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,m_down3,x_lasthalf,x_orb5,n_overnight,n_preholiday,n_weekrev,n_opex,n_low10,n_drop,n_yieldfall,n_dollarfall,n_rsspx,n_2down,n_goldfall,hold',
  'nas100:m_down3,nas100:x_lasthalf,nas100:x_orb5,nas100:sweep,nas100:n_overnight,nas100:n_weekrev,nas100:n_opex,nas100:n_low10,nas100:n_drop,nas100:n_yieldfall,nas100:n_dollarfall,nas100:n_rsspx,nas100:n_2down,nas100:n_goldfall',
  'golden,mom12_1,macro,trendmix,mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,m_down3,x_lasthalf,x_orb5,n_overnight,n_preholiday,n_weekrev,n_opex,n_low10,n_drop,n_yieldfall,n_dollarfall,hold',
  'nas100:m_down3,nas100:x_lasthalf,nas100:x_orb5,nas100:sweep,nas100:n_overnight,nas100:n_weekrev,nas100:n_opex,nas100:n_low10,nas100:n_drop,nas100:n_yieldfall,nas100:n_dollarfall',
  'season,seasonplus,golden,trendmix,sma200,mom12_1,mom12,tsmom,high52,macd@1d,x_rsi2,m_bb@5m,m_ibs,m_rsi2x,m_wr@5m,m_keltner@5m,hold',
  'golden,mom12_1,macro,trendmix,mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,m_down3,x_lasthalf,x_orb5,n_overnight,n_preholiday,n_weekrev,n_opex,n_low10,n_drop,n_yieldfall,hold',
  'nas100:m_down3,nas100:x_lasthalf,nas100:x_orb5,nas100:sweep,nas100:n_overnight,nas100:n_weekrev,nas100:n_opex,nas100:n_low10,nas100:n_drop,nas100:n_yieldfall',
  'golden,mom12_1,macro,trendmix,mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,m_down3,x_lasthalf,x_orb5,n_overnight,n_preholiday,n_weekrev,n_opex,hold',
  'nas100:m_down3,nas100:x_lasthalf,nas100:x_orb5,nas100:sweep,nas100:n_overnight,nas100:n_weekrev,nas100:n_opex',
  'golden,mom12_1,macro,trendmix,mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,m_down3,x_lasthalf,x_orb5,n_overnight,n_preholiday,hold',
  'nas100:m_down3,nas100:x_lasthalf,nas100:x_orb5,nas100:sweep,nas100:n_overnight',
  'golden,mom12_1,macro,trendmix,mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,m_down3,x_lasthalf,x_orb5,hold',
  'season,seasonplus,golden,trendmix,sma200,mom12_1,mom12,tsmom,high52,macd@1d,x_rsi2,m_bb@5m,m_ibs,m_rsi2x,hold',
  'gold:x_rsi2,gold:m_bb@5m,gold:m_ibs,gold:m_rsi2x',
  'golden,mom12_1,macro,trendmix,mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,hold',
  'gold:x_rsi2',
  'season,sma200,mom12,tsmom,high52,macd@1d,hold',
  'mom12,sma200,lowvol,vixcalm,halloween,rates,tsmom,macd_long,sweep,hold',
  'season,seasonplus,golden,trendmix,sma200,mom12_1,mom12,tsmom,high52,macd@1d,hold',
  'season,seasonplus,golden,trendmix,sma200,mom12_1,mom12,tsmom,high52,macd@1d,x_rsi2,hold',
];

function list(name, def) {
  const raw = (process.env[name] || '').replace(/\s+/g, '');
  const src = raw === '' || OLD_DEFAULTS.includes(raw) ? def : raw;
  return src.split(',').map((s) => s.trim()).filter(Boolean);
}

// Formule du challenge FTMO : 1step (défaut), 2step, swing — voir PROGRAMS dans src/ftmoAccount.js (npm run ftmo-formulas).
// Les risques par défaut en dépendent (1 étape : perte du jour limitée à 3 %, donc moins de risque).
const FTMO_PROGRAM = process.env.FTMO_PROGRAM || '1step';
const ONE = FTMO_PROGRAM === '1step';
/** Réglage dont l'ancienne valeur par défaut (copiée de .env.example) suit désormais la formule du challenge. */
const upgraded = (name, oldDefault, def) => ([].concat(oldDefault).includes((process.env[name] || '').trim()) ? def : num(name, def));

module.exports = {
  telegramToken: process.env.TELEGRAM_BOT_TOKEN || '',
  channelId: process.env.TELEGRAM_CHANNEL_ID || '',
  allowedUserIds: new Set(list('ALLOWED_TELEGRAM_USER_IDS', '')),
  // Copie en privé des messages de trade (achat, vente, réussite, échec, retrait) : « fallback » (défaut) = seulement
  // quand le groupe ne les reçoit pas (pas de TELEGRAM_CHANNEL_ID, erreur Telegram) ; « always » = toujours ; « off »
  tradeDm: ['always', 'off'].includes((process.env.TRADE_DM || '').trim()) ? process.env.TRADE_DM.trim() : 'fallback',

  // Paper trading de l'or (PAXG/USD) — simulation, aucun argent réel
  goldEnabled: num('GOLD_TRADING', 1) === 1,
  // Capital de départ de chaque stratégie ; chaque trade mise GOLD_POSITION_PCT % du capital du moment
  // (les gains sont réinvestis). GOLD_SIZE_USD reste accepté pour compatibilité.
  goldStartCapital: num('GOLD_START_CAPITAL', num('GOLD_SIZE_USD', 1000)),
  goldPositionPct: num('GOLD_POSITION_PCT', 100),
  get goldSizeUsd() {
    return this.goldStartCapital;
  },
  // Source des cours de l'or : future (GC=F Yahoo, comme l'or au comptant d'un compte FTMO, défaut) ou paxg (ancien)
  goldFeed: process.env.GOLD_FEED || 'future',
  // Bougies intraday (1 / 5 / 15 min) en temps réel via OANDA (compte démo gratuit) : OANDA_TOKEN dans le .env ;
  // sans jeton, Yahoo (or GC=F retardé d'environ 10 min). INTRADAY_FEED=yahoo pour forcer Yahoo.
  oandaToken: (process.env.OANDA_TOKEN || '').trim(),
  oandaEnv: process.env.OANDA_ENV === 'live' ? 'live' : 'practice',
  intradayFeed: (process.env.INTRADAY_FEED || '').trim() === 'yahoo' ? 'yahoo' : 'auto',
  // Bougies en direct de MetaTrader 5 (PC de l'utilisateur → relais, src/mt5.js) : MT5_KEY = la clé créée sur le PC ; vide = coupé
  mt5Key: process.env.NODE_TEST_CONTEXT ? '' : (process.env.MT5_KEY || '').trim(),
  mt5Url: (process.env.MT5_URL || '').trim(),
  mt5Markets: (process.env.MT5_MARKETS || 'nas100,spx,dow,russell,eurusd').split(',').map((x) => x.trim()).filter(Boolean),
  // Bougies Yahoo figées alors que le cours avance (jours fériés US) : bougies maison 1 min (src/staleFeed.js) ; 0 pour couper
  staleFeedFallback: num('STALE_FEED_FALLBACK', 1) === 1,
  // Or / argent sans jeton OANDA : bougies temps réel des contrats publics Binance XAUUSDT / XAGUSDT (sans compte) ; 0 pour couper
  binanceFeed: num('BINANCE_FEED', 1) === 1,
  goldFeePct: num('GOLD_FEE_PCT', 0.05),
  goldScalpFeePct: num('GOLD_SCALP_FEE_PCT', 0.005), // stratégies 1 / 5 / 15 min (CFD)
  // Par défaut : les combinaisons retenues par le banc d'essai (npm run research) + la référence
  // Retenues par le banc d'essai sur 25 ans d'or (npm run research -- goldlong) + référence
  goldStrategies: list('GOLD_STRATEGIES', 'season,golden,trendmix,sma200,mom12_1,mom12,tsmom,high52,macd@1d,x_rsi2,m_bb@5m,m_ibs,m_rsi2x,m_wr@5m,m_keltner@5m,g_ibsh@5m,g_weekrev,g_low10,g_yieldfall,g_asia,g_asiabrk,g_oilfall,rsi2,ibs,double7,down3,vixspike,vixcalm,dualmom,season200,seasonplus,silver,macd_long,ema_long,x_orb5,x_lasthalf,m_down3,m_vwap,g_silverlead,hold'),

  // Financement de nuit annuel (%) — 0 pour le PAXG (pas de levier)
  goldFinancingPct: num('GOLD_FINANCING_PCT', 0),

  // Paper trading du Nasdaq 100 (indice ^NDX, Yahoo Finance) — CFD NAS100 simulé
  // EUR/USD (journalier, Yahoo EURUSD=X) — marché à l'essai (npm run ftmo-markets : ibs +68 % · +85 % · +84 %, 2003–2026)
  // S&P 500 (journalier, Yahoo ^GSPC ; CFD « US500 » chez FTMO) — stratégies choisies par npm run ftmo-real (EXTRA=1)
  spxEnabled: num('SPX_TRADING', 1) === 1,
  spxStrategies: list('SPX_STRATEGIES', 'rsi2,ibs,double7,down3,cumrsi,n_low10,hold'),
  spxStartCapital: num('SPX_START_CAPITAL', 1000),
  spxPositionPct: num('SPX_POSITION_PCT', 100),
  spxFeePct: num('SPX_FEE_PCT', 0.003),
  spxFinancingPct: num('SPX_FINANCING_PCT', 6),
  // Argent (future SI=F) et Dow Jones (^DJI) : marchés du compte Lucid (npm run markets-research, 25/11/2026), seulement
  // des stratégies intraday de la séance de New York (LUCID_INTRADAY_STRATEGIES) ; 0 = marché coupé
  // Compte FTMO 100K « 1 trade par jour » (24/12/2026) : FTMO_ONE_DAY=0 pour le couper, risque par trade en % (évaluation et financé)
  ftmoOneDay: num('FTMO_ONE_DAY', 1) === 1,
  ftmoOneDayRisk: num('FTMO_ONE_DAY_RISK_PCT', 1.5),
  // Compte FTMO 100K « Prime 2026 » (28/12/2026, paper) : meilleures stratégies de 2026 choisies après coup ; PRIME26=0 pour le couper
  prime26: num('PRIME26', 1) === 1,
  prime26RiskPct: num('PRIME26_RISK_PCT', 0.75),
  prime26Strategies: list('PRIME26_STRATEGIES', 'silver:n_crabel7_30_k05,silver:n_crabel4_30_k05,tsla:n_crabel7_30_k075,gold:g_asiabrk_k1,silver:x_pdsweep_k2,russell:n_orb5s_k05,nas100:n_wvb05_k1,silver:n_orb5s_k1,ba:n_orbdir,lly:n_orb5s_k15,silver:n_pdlbrk_k075,tsla:n_orb15_k1'),
  // Compte FTMO 100K « Prime 2027 » (28/12/2026, paper) : 4 stratégies solides sur 16 ans d'indices ; PRIME27=0 pour le couper
  prime27: num('PRIME27', 1) === 1,
  prime27RiskPct: num('PRIME27_RISK_PCT', 1),
  prime27Strategies: list('PRIME27_STRATEGIES', 'nas100:n_noise_k2,nas100:n_firsthour_k2,spx:n_noise_k2,spx:n_wvb05_k2'),
  // Compte FTMO 200K « Blitz » en 2 étapes (30/12/2026, paper, carte blanche de l'utilisateur) : 3 cassures × Nasdaq et S&P 500 (src/blitz.js) ;
  // risque par trade en % du capital de départ (évaluation, financé), plafond de risque ouvert et de perte par jour ; BLITZ=0 pour le couper
  blitz: num('BLITZ', 1) === 1,
  blitzRiskPct: num('BLITZ_RISK_PCT', 2),
  blitzFundedRiskPct: num('BLITZ_FUNDED_RISK_PCT', 1.5),
  blitzOpenRiskPct: num('BLITZ_OPEN_RISK_PCT', 3),
  blitzDayRiskPct: num('BLITZ_DAY_RISK_PCT', 3),
  blitzStrategies: list('BLITZ_STRATEGIES', 'nas100:z_noise,nas100:z_orb60,nas100:z_vb,spx:z_noise15,spx:z_orb15,spx:z_vbl'),
  // Compte LucidDaily 50K « vote » (31/12/2026, paper) : 12 stratégies Nasdaq qui votent, petites évaluations rachetées (src/lucidVote.js) ; 0 pour le couper
  lucidVote: num('LUCID_VOTE', 1) === 1,
  // Compte FTMO 200K « vote » (01/01/2027, paper) : les mêmes votes, règles FTMO (src/ftmoVote.js) ; 0 pour le couper
  ftmoVote: num('FTMO_VOTE', 1) === 1,
  // The5ers High Stakes 100K et LucidDaily 150K « 1 trade par jour » (25/12/2026) : 0 pour les couper, risque par trade en dollars
  the5ersOneDay: num('THE5ERS_ONE_DAY', 1) === 1,
  the5ersRiskUsd: num('THE5ERS_RISK_USD', 2000),
  lucid150: num('LUCID150_ONE_DAY', 1) === 1,
  lucid150RiskUsd: num('LUCID150_RISK_USD', 5000), // évaluation
  lucid150FundedRiskUsd: num('LUCID150_FUNDED_RISK_USD', 5500), // une fois financé
  silverEnabled: num('SILVER_TRADING', 1) === 1,
  silverStrategies: list('SILVER_STRATEGIES', 'n_wvb05_t075,hold'),
  silverStartCapital: num('SILVER_START_CAPITAL', 1000),
  silverFeePct: num('SILVER_FEE_PCT', 0.003),
  dowEnabled: num('DOW_TRADING', 1) === 1,
  dowStrategies: list('DOW_STRATEGIES', 'n_mom10_t1be,hold'),
  dowStartCapital: num('DOW_START_CAPITAL', 1000),
  dowFeePct: num('DOW_FEE_PCT', 0.003),
  // Russell 2000 (^RUT, micro M2K) : journalières du compte Lucid seulement
  russellEnabled: num('RUSSELL_TRADING', 1) === 1,
  russellStrategies: list('RUSSELL_STRATEGIES', 'n_low10,hold'),
  russellStartCapital: num('RUSSELL_START_CAPITAL', 1000),
  russellFeePct: num('RUSSELL_FEE_PCT', 0.003),
  // Actions / ETF du compte FTMO (src/stocks.js) : STOCKS_TRADING=0 pour les couper
  stocksEnabled: num('STOCKS_TRADING', 1) === 1,
  eurusdEnabled: num('EURUSD_TRADING', 1) === 1,
  eurusdStrategies: list('EURUSD_STRATEGIES', 'ibs,hold'),
  eurusdStartCapital: num('EURUSD_START_CAPITAL', 1000),
  eurusdPositionPct: num('EURUSD_POSITION_PCT', 100),
  eurusdFeePct: num('EURUSD_FEE_PCT', 0.002),
  eurusdFinancingPct: num('EURUSD_FINANCING_PCT', 3),
  nasEnabled: num('NAS_TRADING', 1) === 1,
  // Retenues par le banc d'essai (npm run research -- nas100), en version achat seul + référence
  nasStrategies: list('NAS_STRATEGIES', 'golden,mom12_1,trendmix,mom12,sma200,lowvol,rates,n_weekrev,n_low10,n_drop,n_dollarfall,n_rsspx,n_2down,n_goldfall,n_rsi4,tom,rsi2,ibs,double7,down3,vixspike,vixcalm,halloween,cumrsi,dip5,dualmom,macro,sox,macd_long,ema_long,x_orb5,x_lasthalf,m_down3,m_vwap,n_overnight,n_preholiday,n_opex,n_yieldfall,sweep,n_mom10,n_orb15,n_orb5s,hold'),
  nasStartCapital: num('NAS_START_CAPITAL', num('GOLD_START_CAPITAL', num('GOLD_SIZE_USD', 1000))),
  nasPositionPct: num('NAS_POSITION_PCT', 100),
  nasFeePct: num('NAS_FEE_PCT', 0.01),
  // Coût de financement d'un CFD gardé la nuit (%/an), appliqué au prorata des jours en position
  nasFinancingPct: num('NAS_FINANCING_PCT', 6),

  // Fréquence des passages (minutes) et du bilan publié sur le canal (heures, 0 = jamais)
  checkIntervalMin: num('CHECK_INTERVAL_MINUTES', 3),
  summaryHours: num('SUMMARY_HOURS', 4),
  // Graphique du portefeuille publié sur le canal toutes les X heures (0 = jamais)
  chartHours: num('CHART_HOURS', 24),

  // Trades de scalp (bougies 1 / 5 / 15 min) : 1 = un seul résumé par jour à DIGEST_HOUR_UTC, 0 = un message par trade
  // Le groupe ne voit QUE le compte FTMO (trades, réussite / échec, image du jour) ; les trades paper de chaque
  // stratégie sont toujours calculés et gardés (panneau, /historique, /verif) mais plus publiés. 0 = tout publier.
  publishFtmoOnly: num('PUBLISH_FTMO_ONLY', 1) === 1,
  tradeMessages: num('TRADE_MESSAGES', 1) === 1, // un message par trade (ouverture et clôture), en plus du résumé du jour
  scalpDigest: num('SCALP_DIGEST', 1) === 1,
  digestHourUtc: Math.min(23, Math.max(0, num('DIGEST_HOUR_UTC', 21))),
  // 1 = toutes les stratégies dans le résumé (aussi les journalières), 0 = seulement le scalp
  digestAll: num('DIGEST_ALL', 1) === 1,
  dailySummary: num('DAILY_SUMMARY', 1) === 1, // résumé du soir (image + texte, comme /today) à DIGEST_HOUR_UTC, jours ouvrés

  // Compte FTMO simulé : suit les trades des stratégies listées (marché:id) avec une taille au risque
  ftmoEnabled: num('FTMO', 1) === 1,
  // Or réel (npm run ftmo-real, XAU/USD 2009–2026) : les scalps choisis sur PAXG perdent sur l'or au comptant ; restent des
  // stratégies JOURNALIÈRES sur l'or (GC=F), le Nasdaq et l'EUR/USD (les « gold:… » de cette liste peuvent viser un autre marché)
  // + stratégies INTRADAY (≈ 5 trades par jour demandés) : momentum or sur l'or réel et Nasdaq, à FTMO_INTRADAY_RISK_PCT
  ftmoStrategies: list('FTMO_STRATEGIES', 'gold:down3,gold:pctb,gold:ema_long,gold:g_yieldfall,eurusd:ibs,spx:down3,spx:n_goldfall,gold:g_orb30,gold:g_orb60,gold:g_gap,gold:g_asiabrk,gold:g_nypdl,spx:s_crabel7_30,tlt:n_crabel7_15,googl:n_crabel7_30,pltr:n_orb15,pltr:n_crabel7_15,pltr:n_wvb05,lly:n_orb5s,ba:n_crabel7_15'),
  // npm run lucid-tune : intraday 0,15 % + journalières 2 % → réussite < 1 an 64 % / 67 % / 83 % (2009–19 / 2020–26 / nov. 24–26)
  // contre 37 % / 46 % / 44 % avec 0,5 % + 1,5 % (l'intraday ajoute surtout de la variance : on le garde, en petit)
  ftmoIntradayRisk: upgraded('FTMO_INTRADAY_RISK_PCT', ['0.5'], 0.15),
  // Un message dans le groupe à chaque ouverture et clôture du compte FTMO simulé (0 = seulement réussite / échec)
  ftmoTradeMessages: num('FTMO_TRADE_MESSAGES', 1) === 1,
  reelAuto: num('REEL_AUTO', 1) === 1, // 20/12/2026 : vidéo verticale envoyée au groupe après chaque objectif touché (src/tradeReel.js)
  // Calls Discord : webhook du salon (secret, .env du serveur)
  discordWebhook: process.env.DISCORD_WEBHOOK_URL || '',
  // Un salon par marché (22/12/2026) : chaque marché listé part dans son webhook. Un marché sans webhook à lui part dans
  // DISCORD_WEBHOOK_URL ; si celui-ci est vide aussi, il n'est pas envoyé sur Discord
  discordWebhooks: {
    nas100: process.env.DISCORD_WEBHOOK_NDX || '',
    gold: process.env.DISCORD_WEBHOOK_XAU || '',
    silver: process.env.DISCORD_WEBHOOK_XAG || '',
    spx: process.env.DISCORD_WEBHOOK_INDEX || '',
    dow: process.env.DISCORD_WEBHOOK_INDEX || '',
    russell: process.env.DISCORD_WEBHOOK_INDEX || '',
  },
  // Salons de signaux : seulement le call (entrée, SL, TP) depuis le 22/12/2026 ; 1 = résultats / vidéos des gains en plus
  discordOneDay: num('DISCORD_ONE_DAY', 1) === 1, // 1 = seulement les calls des comptes « 1 trade/jour » ; 0 = ceux de tous les comptes
  discordMergeMin: num('DISCORD_MERGE_MIN', 60), // minutes : deux calls du même marché dans le même sens à moins de cet écart = un seul message ; 0 = tous
  // Suivi des calls (src/discordFollow.js) : serveur (pour le lien vers le call), rôle mentionné à chaque call (identifiants, pas
  // des secrets ; vide = pas de mention), message les jours sans call, webhook du salon pnl pour le bilan (secret, vide = pas de bilan)
  discordGuild: process.env.DISCORD_GUILD || '1583583695154061334',
  discordPingRole: process.env.DISCORD_PING_ROLE ?? '1584962314916987033', // rôle « Signals », donné par le bouton du bot Premium
  discordImage: num('DISCORD_IMAGE', 1) === 1, // image du graphique (entrée, SL, TP) avec chaque call (src/discordImage.js) ; 0 = texte seul
  discordQuietDay: num('DISCORD_QUIET_DAY', 1) === 1,
  discordPnlWebhook: process.env.DISCORD_WEBHOOK_PNL || '',
  discordBoard: num('DISCORD_BOARD', 1) === 1, // palmarès dans le salon pnl : un message modifié à chaque call terminé ; 0 = seulement le bilan du vendredi
  // Call gratuit : le premier call du jour part aussi dans ce salon public (webhook secret, vide = rien) ; salon Premium cité dessous (identifiant)
  discordFreeWebhook: process.env.DISCORD_WEBHOOK_FREE || '',
  discordPremiumChannel: process.env.DISCORD_PREMIUM_CHANNEL ?? '1583587911692198041',
  discordSecondCall: num('DISCORD_SECOND_CALL', 1) === 1, // 2e call du jour, pris sur les autres comptes et un autre marché ; 0 = comptes « 1 trade/jour » seuls
  discordResults: num('DISCORD_RESULTS', 0) === 1,
  discordReels: num('DISCORD_REELS', 0) === 1,
  // News du marché (src/discordNews.js, 22/12/2026) : webhook du salon market-news (secret), vide = rien n'est envoyé ;
  // titres : au plus DISCORD_NEWS_MAX par jour de New York, espacés d'au moins DISCORD_NEWS_GAP_MIN minutes
  discordNewsWebhook: process.env.DISCORD_WEBHOOK_NEWS || '',
  discordNewsMax: num('DISCORD_NEWS_MAX', 12),
  discordNewsGapMin: num('DISCORD_NEWS_GAP_MIN', 20),
  // Stop suiveur du compte FTMO (npm run ftmo-tsl, 26/11/2026) : dès +2 R, stop à 1 R du meilleur cours (toutes les
  // stratégies) → réussite < 1 an 50 / 51 / 67 % → 55 / 57 / 73 % (2009–19 / 2020–26 / nov. 24–26), délai médian
  // un peu plus long (55 → 76 j récent). FTMO_TRAIL_ACT_R=0 pour le couper.
  ftmoTrailActR: num('FTMO_TRAIL_ACT_R', 2),
  ftmoTrailDistR: num('FTMO_TRAIL_DIST_R', 1),
  // Réglage « comme Lucid » (npm run ftmo-lucidlike, 26/11/2026, plan de l'utilisateur : Lucid finance un compte FTMO qui
  // doit durer) — ÉVALUATION : intraday × 2 + journée finie à +25 % de l'objectif (2 500 $) ou après 1 trade perdant →
  // réussite 55 / 57 / 73 % → 53 / 58 / 76 %, ≈ 25 j plus rapide (76 → 51 j récent) ; COMPTE FINANCÉ : tout le risque
  // × 0,75 (choix de l'utilisateur, 26/11/2026 ; npm run ftmo-scaling, scaling officiel) : vie moyenne ≈ 10 mois, ≈ 1 800 $ / mois
  // en moyenne en rachetant un challenge après chaque perte, 42 % des comptes ont au moins une hausse de capital ; × 0,25 : jamais
  // perdu en 3 ans mais pas de scaling (≈ 486 $ / mois) ; × 0,5 : ≈ 21 mois, ≈ 1 100 $ / mois
  ftmoEvalIntradayMul: num('FTMO_EVAL_INTRADAY_MUL', 2),
  ftmoDayProfitCapPct: num('FTMO_DAY_PROFIT_CAP_PCT', 25),
  ftmoMaxLossesDay: num('FTMO_MAX_LOSSES_DAY', 1),
  ftmoFundedRiskMul: upgraded('FTMO_FUNDED_RISK_MUL', ['0.25'], 0.75), // un ancien .env à 0,25 passe à 0,75
  // Compte « Portefeuille perso » simulé (src/personalPortfolio.js, npm run portfolio) : 50 % monde, 10 % or, 40 % bot
  portfolioEnabled: num('PORTFOLIO', process.env.NODE_TEST_CONTEXT ? 0 : 1) === 1, // coupé pendant les tests (réseau)
  portfolioCapital: num('PORTFOLIO_CAPITAL', 10000),
  // Compte FTMO FINANCÉ : sorties partielles (npm run ftmo-partial, 26/11/2026) — ⅓ fermé à +1 R, ⅓ à +2 R, le reste au
  // stop suiveur : comptes perdus en 12 mois 95 → 87 %, retraits un peu plus élevés ; rien en évaluation (aucun gain).
  // Vide = désactivé.
  ftmoFundedPartials: list('FTMO_FUNDED_PARTIALS', '1,2'),
  // Le compte FTMO n'est jamais acheteur et vendeur du même marché en même temps (le 2e signal, opposé, est ignoré)
  ftmoNoHedge: num('FTMO_NO_HEDGE', 1) === 1,
  // 10/12/2026 : une seule position à la fois par marché sur chaque compte FTMO / prop firm (ONE_POS_PER_MARKET=0 pour revenir
  // en arrière) : le 2e signal sur un marché déjà en position est ignoré (docs/one-pos-2026-12-10.txt)
  onePosPerMarket: num('ONE_POS_PER_MARKET', 1) === 1,
  roomRiskFrac: num('ROOM_RISK_FRAC', 0),
  // 10/12/2026 : pendant l'évaluation, risque × la part de la perte max qui reste (entre 0,25 et 1) sur tous les comptes FTMO / prop firm
  // (ROOM_RISK_SCALE=0 pour revenir en arrière ; docs/room-risk-2026-12-10.txt). ROOM_RISK_FUNDED=1 : aussi en compte financé.
  roomRiskScale: num('ROOM_RISK_SCALE', 1) === 1,
  roomRiskFunded: num('ROOM_RISK_FUNDED', 0) === 1,
  // 2e compte FTMO simulé, 100 % Nasdaq (npm run ftmo-nas-port)
  // Compte FTMO UNIQUE or + Nasdaq (par défaut) : or au risque FTMO_RISK_PCT, Nasdaq au risque FTMO_COMBO_NAS_RISK_PCT.
  // npm run ftmo-combo : 74 % de réussite en < 6 mois (récent 45 %) contre 74 % / 39 % pour l'or seul.
  ftmoCombined: num('FTMO_COMBINED', 1) === 1,
  ftmoComboNasRisk: upgraded('FTMO_COMBO_NAS_RISK_PCT', ['1', '0.5', '1.5'], 2),
  ftmoEurRisk: upgraded('FTMO_EUR_RISK_PCT', ['1.5'], 2),
  ftmoSpxRisk: upgraded('FTMO_SPX_RISK_PCT', ['1.5'], 2),
  ftmoNasEnabled: num('FTMO_NAS', 1) === 1,
  ftmoNasStrategies: list('FTMO_NAS_STRATEGIES', 'nas100:rsi2,nas100:ibs,nas100:down3,nas100:dip5,nas100:n_low10,nas100:n_drop,nas100:n_2down,nas100:n_dollarfall,nas100:rates,nas100:g_yieldfall,nas100:n_noise,nas100:n_orb5s,nas100:n_mom10,nas100:n_orb15'),
  ftmoNasRisk: process.env.FTMO_NAS_RISK_PCT === '0.5' ? 3 : num('FTMO_NAS_RISK_PCT', 3), // 0,5 = ancienne valeur par défaut, mise à jour ; // npm run ftmo-nas-port : 3 % → 42 % · 43 % · 39 % de challenges réussis
  ftmoCapital: num('FTMO_CAPITAL', 100000),
  // Compte Lucid simulé (LucidFlex, micro-futures) à côté du compte FTMO : mêmes signaux, règles Lucid (/lucid)
  lucidEnabled: num('LUCID', 1) === 1,
  lucidCapital: num('LUCID_CAPITAL', 50000), // 50000 ou 100000
  // Évaluation Lucid réussie → le compte financé tourne À PART (lucid-funded.json, 1 à la fois) et une nouvelle
  // évaluation repart en parallèle (LUCID_PARALLEL=0 : l'évaluation devient le compte financé, comme avant)
  lucidParallel: num('LUCID_PARALLEL', 1) === 1,
  // Deux évaluations Lucid en même temps : intraday seulement (lucid.json) et journalières seulement (lucid2.json),
  // npm run optimize2 : au moins une réussie < 1 an 92 % contre 49 %, coût par compte financé 198 $ contre 279 $ ; 0 = une seule
  lucidSplit: num('LUCID_SPLIT', 1) === 1,
  // 3e évaluation Lucid « combined » (lucid3.json) : intraday + journalières sur le même compte, à côté des deux autres
  // (demande de l'utilisateur 27/11/2026) ; 0 = seulement les deux évaluations séparées
  lucidCombined: num('LUCID_COMBINED', 0) === 1, // arrêtée le 01/12/2026 (sautée le 30/11)
  // Vitesse jusqu'au 1er compte financé (npm run lucid-ideas3, idées 27–28, 30/11/2026, évaluations rachetées après chaque
  // échec) : l'évaluation journalière n'apporte rien (médiane 14 j avec ou sans) → coupée (LUCID_DAILY_EVAL=1 pour la
  // remettre) ; à sa place une 2e évaluation intraday au risque × 5 au lieu de × 3 : médiane 14 → 11 j, financé ≤ 14 j
  // 46 → 58 %, ≤ 30 j 87 → 90 % (au-delà de × 5 : pas plus rapide, plus d'évaluations rachetées)
  lucidDailyEval: num('LUCID_DAILY_EVAL', 0) === 1,
  // 01/12/2026 (demande de l'utilisateur) : l'évaluation intraday, l'intraday ×5 et la combinée ont sauté le 30/11 (5 achats
  // Nasdaq ouverts en même temps) → arrêtées ; restent l'évaluation « sûre », le compte financé et les comptes « Top 6 »
  lucidIntradayEval: num('LUCID_INTRADAY_EVAL', 0) === 1,
  // « Top 6 » : un compte FTMO et une évaluation Lucid avec seulement les 6 stratégies qui ont le plus rapporté en paper
  // du 19/11 au 30/11/2026 (1 000 $ par trade). TOP6=0 pour couper
  top6: num('TOP6', 1) === 1,
  // Comptes « Ultra Prime » (13/12/2026) : un par prop firm (id = base + « u »), stratégies retirées par base ; risques dans ACCOUNT_EVAL_MUL / ACCOUNT_FUNDED_MUL
  ultraAccounts: list('ULTRA_ACCOUNTS', 'bulenox,topstep,apex,tradeify,mffu,mffur,mffup,lucidpro,luciddaily,lucid'),
  ultra: JSON.parse(process.env.ULTRA_DROP || JSON.stringify({
    bulenox: { drop: ['nas100:n_orb15_t05', 'nas100:n_wvb07_t05', 'gold:g_yieldfall'] },
    topstep: { drop: ['nas100:n_or60_t05', 'nas100:n_orb15_t05', 'gold:g_nypdl', 'nas100:n_crabel7_15_t075_k15', 'eurusd:ibs'] },
    apex: { drop: ['nas100:n_orb15_t05', 'gold:g_nypdl', 'nas100:n_crabel4_t05', 'spx:double7'] },
    tradeify: { drop: ['nas100:n_orb15_t05', 'eurusd:ibs', 'spx:n_goldfall'] },
    mffu: { drop: ['nas100:n_orb15_t05', 'gold:g_nypdl', 'spx:double7'] },
    mffur: { drop: ['gold:g_nypdl', 'nas100:n_crabel7_15_t075_k15', 'spx:n_goldfall'] },
    mffup: { drop: ['gold:g_nypdl', 'spx:down3'] },
    lucidpro: { drop: ['nas100:n_wvb07_t05', 'nas100:n_orb15_t05', 'gold:g_nypdl', 'nas100:n_crabel4_t05'] },
    luciddaily: { drop: ['gold:g_nypdl'] },
    lucid: { drop: ['nas100:n_orb15_t05', 'nas100:n_crabel4_t05'] },
  })),
  bulenoxTop6: num('BULENOX_TOP6', 1) === 1, // compte Bulenox « top 6 » (règles Bulenox, 6 meilleures stratégies)
  // Autres prop firms futures 50K simulées (01/12/2026) : PROP_FIRMS=bulenox,topstep,apex,tradeify,mffu (vide pour couper)
  propFirms: list('PROP_FIRMS', 'bulenox,topstep,apex,tradeify,mffu,mffur,mffup,lucidpro,luciddaily'),
  // 06/12/2026 : risque par trade intraday des comptes Lucid top 6 et Bulenox top 6 (% de 50 000 $) : Nasdaq 1 % = 500 $, or 0,4 % = 200 $ ; 0 = anciens risques
  top6RiskNasPct: num('TOP6_RISK_NAS_PCT', 1) > 0 ? num('TOP6_RISK_NAS_PCT', 1) : null,
  top6RiskGoldPct: num('TOP6_RISK_GOLD_PCT', 0.6) > 0 ? num('TOP6_RISK_GOLD_PCT', 0.6) : null, // 08/12/2026 : or 300 $ par trade (0,6 % de 50 000 $), demande de l utilisateur (avant 200 $)
  top6FundedMul: num('TOP6_FUNDED_MUL', 1), // 08/12/2026 : × le risque des comptes top 6 (Lucid, Bulenox) une fois financés ; 1 = inchangé (Monte Carlo : × 0,5 → survie à 12 mois 10 → 16 % Lucid, 13 → 21 % Bulenox)
  top6EvalRisk: num('TOP6_EVAL_RISK_PCT', 1.5), // % du compte par trade Nasdaq en évaluation, Lucid top 6 et Bulenox top 6
  top6FtmoExtra: list('TOP6_FTMO_EXTRA', 'tsla:n_gapgo'), // en plus pour le compte FTMO Top 6 seulement
  top6Strategies: list('TOP6_STRATEGIES', 'nas100:n_noise,gold:g_mom8,gold:g_orb30,nas100:n_or60_t05,nas100:n_orb15,nas100:n_crabel4_t05'),
  lucidAggressive: num('LUCID_AGGRESSIVE', 0) === 1, // arrêtée le 01/12/2026 (sautée le 30/11)
  lucidAggressiveEvalMul: num('LUCID_AGGRESSIVE_EVAL_MUL', 5),
  // Évaluation « sûre » (idée 30, 30/11/2026, une seule évaluation achetée, sans rachat) : intraday au risque × 1,5 au lieu
  // de × 3, journée finie dès la 1re perte → réussite < 1 an nov. 24–26 98 % en 62 j médians (actuelle : 53 % en 8 j) ;
  // 2 ans de données seulement, période favorable : compter plutôt 70–85 %
  lucidSafe: num('LUCID_SAFE', 1) === 1,
  lucidSafeEvalMul: num('LUCID_SAFE_EVAL_MUL', 1.5),
  lucidSafeMaxLossesDay: num('LUCID_SAFE_MAX_LOSSES_DAY', 1),
  // jours d'annonces sans intraday sur l'évaluation sûre : fomc, cpi, nfp (vide pour couper) ; idée 40, 01/12/2026
  lucidSafeSkipEvents: list('LUCID_SAFE_SKIP_EVENTS', 'fomc'),
  // Pas de position inverse d'un compte Lucid à l'autre (Lucid interdit le hedging entre comptes, 27/11/2026) ; 0 = libre
  lucidNoCrossHedge: num('LUCID_NO_CROSS_HEDGE', 1) === 1,
  // IA : apprend de tous les signaux paper, pas seulement de ceux du compte FTMO (0 = seulement les signaux des comptes)
  aiLearnAll: num('AI_LEARN_ALL', 1) === 1,
  // Idées « moins de dépendance aux gros jours » (npm run lucid-ideas3, idées 16–17, 28/11/2026) : FTMO 42/47/69 % →
  // 51/53/84 % de réussite < 1 an (2009–19 | 2020–26 | nov. 24–26). Intraday seulement dans le sens de la tendance
  // journalière (rien si neutre) ; journée verrouillée à +5 % pendant le challenge (positions fermées). FTMO seulement.
  ftmoTrendFilter: num('FTMO_TREND_FILTER', 1) === 1,
  // Crypto (BTC, ETH, Binance) : cassure 4 h + volume + delta, achats seuls, compte FTMO seulement (npm run crypto4h,
  // lucid-ideas3 idée 19, 28/11/2026 : réussite FTMO 51/53/84 % → 50/66/84 %) ; CRYPTO=0 pour couper
  cryptoEnabled: num('CRYPTO', 1) === 1,
  // Enregistrement du carnet d'ordres Binance (résumé chaque minute, data/orderbook/), pour des recherches futures
  orderbook: num('ORDERBOOK', 1) === 1 && !process.env.NODE_TEST_CONTEXT,
  ftmoCryptoStrategies: list('FTMO_CRYPTO_STRATEGIES', 'btc:x_brk4h,eth:x_brk4h'),
  ftmoCryptoRisk: num('FTMO_CRYPTO_RISK_PCT', 0.25),
  ftmoDayLockPct: num('FTMO_DAY_LOCK_PCT', 5),
  // Compte FTMO : pas plus de FTMO_MAX_SAME_DIR position(s) ouverte(s) dans le même sens par groupe de marchés (indices
  // ensemble, or à part…), g_mom8 retirée (idées 42–43) ; 0 pour couper
  ftmoMaxSameDir: num('FTMO_MAX_SAME_DIR', process.env.NODE_TEST_CONTEXT ? 0 : 2), // tests : réglages de base
  // Compte FTMO réglé pour la VITESSE (demande de l'utilisateur, idée 44, 01/12/2026, rachat après chaque échec,
  // nov. 24–26) : risque × FTMO_SPEED_MUL pendant le challenge (tous les marchés), 2 positions au plus par groupe et par
  // sens → 1er compte financé médiane 75 → 43 j, ≤ 30 j 14 → 36 %, ≤ 60 j 38 → 63 %, 1,1 → 2,3 challenges achetés.
  // Compte financé : risque normal
  ftmoSpeedMul: num('FTMO_SPEED_MUL', process.env.NODE_TEST_CONTEXT ? 1 : 2.5),
  // Nasdaq 24 h (futures NQ=F) : accumulation de volume de Trader Dale HORS séance de New York, compte FTMO seulement
  // (npm run dale, lucid-ideas3 idée 23, 29/11/2026 : QQQ +0,66 R sur 79 trades ; réussite FTMO 42/47/69 % → 43/47/73 %) ;
  // NASX=0 pour couper
  nasxEnabled: num('NASX', 1) === 1,
  ftmoNasxStrategies: list('FTMO_NASX_STRATEGIES', 'nasx:x_vp1x'),
  ftmoNasxRisk: num('FTMO_NASX_RISK_PCT', 0.3),
  // Solana : compte paper à part de 100 € (cassure du range d'ouverture, stop serré / objectif lointain, npm run rr) ;
  // aucun compte FTMO / Lucid ne le suit. SOL=0 pour couper
  solEnabled: num('SOL', 1) === 1,
  // Compte crypto à part (12/12/2026) : 100 € en paper, 11 cryptos 24 h/24, cassure 4 h + tendance 20 jours, son propre feu vert
  // (src/cryptoAcct.js, docs/crypto-acct-2026-12-12.txt). CRYPTO_ACCT=0 pour le couper ; CRYPTO_ACCT_AI=record pour noter sans bloquer
  cryptoAcct: num('CRYPTO_ACCT', 1) === 1,
  cryptoAcctRisk: num('CRYPTO_ACCT_RISK', 0.25), // % du compte risqué par trade
  cryptoAcctLev: num('CRYPTO_ACCT_LEV', 5), // levier total maximum
  // Comptes Crypto Fund Trader « Break » 50K (évaluation + financé) sur les mêmes signaux (12/12/2026, demande de l'utilisateur ;
  // docs/crypto-prop-2026-12-12.txt). CRYPTO_PROP=0 pour les couper ; CRYPTO_PROP_RISK = % du capital risqué par trade
  cryptoProp: num('CRYPTO_PROP', 1) === 1,
  cryptoPropRisk: num('CRYPTO_PROP_RISK', 1),
  cryptoAcctAi: ['block', 'record'].includes(String(process.env.CRYPTO_ACCT_AI || 'block').toLowerCase()) ? String(process.env.CRYPTO_ACCT_AI || 'block').toLowerCase() : 'block',
  // Trader LLM (test paper BTC / ETH / SOL, modèle NVIDIA) : désactivé par défaut ; la clé reste dans le .env du serveur (src/llmTrader.js)
  llmTrader: num('LLM_TRADER', 0) === 1,
  nvidiaKey: (process.env.NVIDIA_API_KEY || '').trim(),
  llmModel: (process.env.LLM_MODEL || 'mistralai/mistral-large-4-1t-a52b').trim(),
  llmCoins: list('LLM_COINS', 'BTC,ETH,SOL').map((x) => x.toUpperCase()),
  llmEveryMin: Math.max(5, num('LLM_EVERY_MIN', 15)),
  llmRiskPct: num('LLM_RISK_PCT', 0.4), // 06/12/2026 : 200 $ par trade sur 50 000 $ (avant 1 % = 500 $)
  llmCapital: num('LLM_CAPITAL', 50000),
  llmTpR: num('LLM_TP_R', 1), // 06/12/2026 : objectif des trades de l'IA fixé à 1 × le risque (0 = objectif choisi par le modèle, 1 à 3 R)
  llmMinConf: num('LLM_MIN_CONF', 0.55),
  llmUntil: (process.env.LLM_UNTIL || '').trim(),
  llmFallbackModel: process.env.LLM_FALLBACK_MODEL ?? 'mistralai/mistral-large-4-1t-a52b', // modèle de secours si le principal est surchargé (503 / 429) ; vide = aucun
  llmTimeoutSec: num('LLM_TIMEOUT_SEC', 240),
  llmReviewHours: num('LLM_REVIEW_HOURS', 6),
  llmNotify: ['all', 'trades', 'off'].includes(String(process.env.LLM_NOTIFY || 'all').toLowerCase()) ? String(process.env.LLM_NOTIFY || 'all').toLowerCase() : 'all', // messages de l'IA : all = chaque décision avec sa raison, trades = ouvertures et fermetures seulement, off
  // IA bourse (src/llmStocks.js) : même modèle et mêmes réglages que l'IA crypto, sur l'or, les indices et 3 actions (contrats Hyperliquid « xyz »)
  llmStocks: num('LLM_STOCKS', 1) === 1,
  llmStocksMarkets: list('LLM_STOCKS_MARKETS', 'xyz:GOLD,xyz:XYZ100,xyz:SP500,xyz:NVDA,xyz:TSLA,xyz:AAPL').map((x) => (/^xyz:/i.test(x) ? 'xyz:' + x.slice(4).toUpperCase() : 'xyz:' + x.toUpperCase())),
  llmStocksFee: num('LLM_STOCKS_FEE', NaN), // v6.111 : par défaut, les vrais frais de chaque contrat (src/hyperliquid.js)
  llmStocksRoom: num('LLM_STOCKS_ROOM', 0.9), // 15/12/2026 : IA bourse, risque ouvert total ≤ 90 % de la marge avant la perte max (0 = sans limite)
  llmStocksMinConf: num('LLM_STOCKS_MIN_CONF', 0.45), // 09/12/2026 : IA bourse, confiance minimum 45 % (crypto : LLM_MIN_CONF, 55 %)
  llmCompare: list('LLM_COMPARE', '').filter(Boolean), // modèles comparés au principal (chacun son compte fictif), aussi réglable par /llmkey compare
  llmDailyHourUtc: num('LLM_DAILY_HOUR_UTC', 21), // rapport du soir de l'IA (heure UTC ; -1 = aucun)
  llmSafety: num('LLM_SAFETY', 1) === 1, // arrêt de sécurité : pas de nouveau trade jusqu'à 00:00 UTC après une grosse perte du jour ou une série de pertes (aussi /llmkey safety on|off|resume)
  llmDayLossPct: num('LLM_DAY_LOSS_PCT', 3), llmMaxLosses: Math.max(2, num('LLM_MAX_LOSSES', 4)),
  llmVolSizing: num('LLM_VOL_SIZING', 1) === 1, // risque réduit quand la volatilité explose (jamais augmenté)
  llmGuard: ['off', 'record', 'block'].includes(String(process.env.LLM_GUARD || 'record').toLowerCase()) ? String(process.env.LLM_GUARD || 'record').toLowerCase() : 'record', // contrôle de cohérence avant d'ouvrir : record = noté, block = refuse
  llmSizeByConf: num('LLM_SIZE_BY_CONF', 0) === 1, // risque ajusté selon la confiance mesurée (désactivé par défaut)
  volAlerts: num('VOL_ALERTS', 1) === 1, volAlertPct: num('VOL_ALERT_PCT', 8),
  llmSecond: ['off', 'record', 'veto'].includes(String(process.env.LLM_SECOND || 'off').toLowerCase()) ? String(process.env.LLM_SECOND || 'off').toLowerCase() : 'off', // 09/12/2026 : coupé par défaut (il a dit « disagree » aux 67 trades de l'IA crypto : aucune information, un appel NVIDIA de plus par trade). 2e avis du modèle (avocat du diable) avant d'ouvrir : record = noté seulement, veto = peut refuser
  smartAlerts: num('SMART_ALERTS', 1) === 1, // alertes seulement quand une décision est utile (objectif proche, perte max proche, trader LLM en baisse)
  morningBrief: num('MORNING_BRIEF', 1) === 1,
  morningHourUtc: num('MORNING_HOUR_UTC', 6),
  // Sauvegarde quotidienne des données (comptes, trades, IA, jeu) sur le serveur du site, privée (clé dérivée du token du
  // bot) ; restauration automatique au démarrage si le dossier de données est vide (BACKUP_RESTORE)
  backup: num('BACKUP', 1) === 1 && !process.env.NODE_TEST_CONTEXT,
  backupRestore: num('BACKUP_RESTORE', 1) === 1,
  // Pas de Nasdaq journalier sur Lucid (choix de l'utilisateur « passer vite », 27/11/2026, npm run lucid-ideas3 idée 13) : les
  // achats Nasdaq de plusieurs jours bloquaient l'évaluation intraday (anti-hedging). Au moins une évaluation réussie en
  // ≤ 30 j 23 → 37 %, délai médian 125 → 42 j, coût par compte financé 222 → 190 $ ; retraits du financé 5 159 → 4 406 $
  lucidNoNasDaily: num('LUCID_NO_NAS_DAILY', 1) === 1,
  // Compte Lucid financé : risque × ce nombre (2, demande de l'utilisateur 27/11/2026 : retraits 12 mois 2 054 → 2 611 $,
  // 2020–24 1 841 → 2 749 $ ; 1er retrait en ≤ 60 j 85 → 67 % sur nov. 24–26) ; 1 = risque d'évaluation sans le × intraday
  // npm run lucid-ideas3 (27/11/2026) : × 3 jusqu'au 1er retrait, puis × LUCID_FUNDED_RISK_MUL_AFTER (1) : la perte max se
  // bloque dès le 1er retrait, on protège ensuite le compte. Journalières seulement : retraits 12 mois 3 021 → 5 159 $
  // (nov. 24–26) et 2 888 → 3 467 $ (2020–24), comptes perdus 78 → 32 % / 59 %, 1er retrait en ≤ 60 j inchangé
  lucidFundedRiskMul: upgraded('LUCID_FUNDED_RISK_MUL', ['2'], 3),
  lucidFundedRiskMulAfter: num('LUCID_FUNDED_RISK_MUL_AFTER', 1),
  // npm run lucid-improve (27/11/2026) : compte financé en journalières seulement (retraits 12 mois nov. 24–26 2 253 →
  // 3 021 $, 2020–24 égal, comptes perdus 91 → 78 %) ; 0 = toutes les stratégies
  lucidFundedDailyOnly: num('LUCID_FUNDED_DAILY_ONLY', 1) === 1,
  // Gestion de la journée sur l'évaluation journalières (lucid2) : 0 (défaut, npm run lucid-improve : réussie 46 → 49 %)
  lucidDailyDayMgmt: num('LUCID_DAILY_DAY_MGMT', 0) === 1,
  // Compte Lucid financé à part démarré directement, sans attendre une évaluation réussie (s'il n'existe pas encore)
  lucidFundedDirect: num('LUCID_FUNDED_DIRECT', 1) === 1,
  // npm run lucid-tune : Lucid sans intraday, journalières à 2,5 % → 62 % / 67 % / 73 % (contre 13 % / 11 % / 21 %)
  lucidRiskMul: upgraded('LUCID_RISK_MUL', ['1'], 1.25), // × le risque des journalières du compte FTMO (2 % → 2,5 %)
  // Intraday sur Lucid : seulement l'intraday Nasdaq (LUCID_INTRADAY_STRATEGIES) à LUCID_INTRADAY_RISK_PCT (0 = aucun).
  // Recherche (nov. 2026, 40 % de régularité) : Nasdaq noise + orb5s + mom10 à 0,2 % → 88 % de réussite < 1 an sur
  // nov. 24–26 (71 % sans) ; l'intraday or (cassures de Londres) fait chuter la réussite (perte max 2 000 $ trop serrée)
  // 0,45 % (24/11/2026, choix de l'utilisateur) : à 0,2 %, 1 micro MNQ dépassait presque toujours le risque prévu
  // (n_orb5s 237 $, n_mom10 507 $ pour 107 $ prévus) → Lucid ne tradait plus. Nov. 24–26 : 67 % de réussite < 1 an
  // (79 j médians) contre 88 % à 0,2 %.
  lucidIntradayRisk: upgraded('LUCID_INTRADAY_RISK_PCT', ['0.2'], 0.45),
  // Objectif « réussir en 2 semaines » (npm run twoweeks, 25/11/2026, choix de l'utilisateur : × 3) : PENDANT
  // L'ÉVALUATION, risque intraday Lucid × LUCID_EVAL_INTRADAY_MUL (0,45 → 1,35 %) ; retour à LUCID_INTRADAY_RISK_PCT une
  // fois le compte financé. Nov. 24–26 (départ chaque jour) : réussie en ≤ 14 j 1 % → 22 %, en ≤ 30 j 24 % → 38 %, mais
  // 48 % des évaluations échouent dans les 14 jours (≈ 2,3 évaluations achetées par compte financé, contre 1,1).
  // 1 = désactivé ; × 2 : 19 % en ≤ 14 j, 52 % en ≤ 30 j, 23 % d'échecs en 14 j (1,6 évaluation)
  lucidEvalIntradayMul: num('LUCID_EVAL_INTRADAY_MUL', 3),
  // Gestion de la journée Lucid PENDANT L'ÉVALUATION (npm run lucid-research5, 26/11/2026) : plus de nouveau trade quand le
  // gain du jour atteint 25 % de l'objectif (750 $ sur 3 000 $ : règle du meilleur jour ≤ 40 %) ou après 1 trade perdant
  // dans la journée. Nov. 24–26 : réussie en ≤ 14 j 20 → 25 %, en ≤ 30 j 34 → 42 %, échecs en ≤ 14 j 51 → 47 %,
  // 2,6 → 2,2 évaluations achetées par compte financé (0 = désactivé)
  lucidDayProfitCapPct: num('LUCID_DAY_PROFIT_CAP_PCT', 25),
  lucidMaxLossesDay: num('LUCID_MAX_LOSSES_DAY', 1),
  // Évaluation intraday seule (quand elle est séparée) : 2 pertes par jour (npm run lucid-ideas3, idée 26 : plus rapide)
  lucidIntradayMaxLossesDay: num('LUCID_INTRADAY_MAX_LOSSES_DAY', 2),
  // Variantes « objectif 0,5 R » (npm run lucid-research, 24/11/2026) : 66 % de gagnants, ≤ 6 pertes de suite →
  // évaluation réussie 49 / 49 départs sur nov. 24–26 (contre 49 % avec les originales + n_pdlbrk). Pas d'intraday or
  // (1 micro MGC trop gros pour la perte max de 2 000 $), pas de n_pdlbrk (négative sur la séance seule).
  // 25/11/2026 (npm run speed, choix de l'utilisateur) : sans les variantes à faible avantage (n_noise_t05, n_orb5s_t05 :
  // < +0,03 R par trade) → évaluation ≈ 3 semaines plus rapide sur nov. 24–26 (71 j contre 90 j médians), réussite égale
  // + n_orb10l_t075, n_orb30l_t075, n_or60_t05 (npm run lucid-research2, 25/11/2026) : 3 trades intraday / jour au lieu
  // de 0,9, évaluation ≈ 55 j au lieu de 70 j, réussite 96 % (pire série 9 pertes)
  // + n_crabel4_t05 (Toby Crabel, npm run traders, 25/11/2026) : réussite 100 % en 50 j (contre 98 % en 54 j)
  // + n_crabel7_15_t075, n_wvb05_t075, n_wvb07_t05 (Crabel NR7, Williams 0,5 / 0,7, npm run traders, 25/11/2026) :
  // Lucid ≈ 2 semaines plus rapide (37 j au lieu de 50 j sur nov. 24–26), réussite 94 % au lieu de 100 % ; pas sur FTMO
  // (réussite récente 67 → 57 %)
  // + argent (silver:n_wvb05_t075, micro SIL) et Dow Jones (dow:n_mom10_t05, micro MYM) (npm run markets-research,
  // 25/11/2026) : réussite inchangée (55 / 72 / 94 % sur 2009–19 / 2020–26 / nov. 24–26), 34 j au lieu de 37 j ; pétrole,
  // Bitcoin, Russell et EUR/USD intraday font baisser Lucid, et chaque nouveau marché fait baisser FTMO
  // + silver:n_crabel7_15_t075 (npm run lucid-ideas3, idée 14, 27/11/2026 : seule nouvelle stratégie qui améliore le système
  // Lucid avec l'anti-hedging : évaluation intraday 51 → 55 %, au moins une réussie en ≤ 30 j 37 → 41 %, médiane 39 → 35 j,
  // 195 → 192 $ par compte financé ; argent intraday +0,06 / +0,19 R par trade sur les deux années)
  lucidIntradayStrategies: list('LUCID_INTRADAY_STRATEGIES', 'nas100:n_mom10_t05,nas100:n_orb15_t05,nas100:n_orb10l_t075,nas100:n_orb30l_t075,nas100:n_or60_t05,nas100:n_crabel4_t05,nas100:n_crabel7_15_t075,nas100:n_wvb05_t075,nas100:n_wvb07_t05,silver:n_wvb05_t075,silver:n_crabel7_15_t075,dow:n_mom10_t1be,spx:n_mom10_t1be,nasx:x_vp1x'),
  // + spx:n_mom10_t1be (micro MES, npm run lucid-research6, 26/11/2026) : nov. 24–26 51 → 53 %, ≤ 30 j 42 → 43 %, rien ne baisse
  // Journalières propres au compte Lucid (npm run lucid-research4, 25/11/2026) : Double 7 et RSI 2 sur le S&P 500
  // (micro MES), au risque des journalières Lucid ; avec le Dow en break-even (dow:n_mom10_t1be, objectif 1 R) : réussite
  // 56 / 76 / 100 % (74 / 85 / 37 j) contre 55 / 72 / 94 % (85 / 110 / 34 j) sur 2009–19 / 2020–26 / nov. 24–26
  // 26/11/2026 : Lucid n'a pas de micro-devises (M6E) → l'IBS EUR/USD (gros contributeur) ne passe plus en 6E standard
  // (137 000 $ le contrat) : réussite réelle 45 / 46 / 76 %. Remplacée par 3 journalières sur des micros Lucid (npm run
  // lucid-research4) : plus bas de 10 j sur le Russell (M2K), Double 7 Nasdaq (MNQ) et argent (SIL) → 50 / 62 / 78 %
  // Intraday or sur les ÉVALUATIONS Lucid seulement (demande de l'utilisateur, 27/11/2026), jamais sur le compte financé.
  // npm run lucid-ideas3 (idée 12), évaluation intraday nov. 24–26 : les 6 stratégies or au risque intraday Lucid (1,35 %)
  // → réussite 47 → 2 % ; g_nypdl seule à 0,2 % → 65 % (échecs ≤ 14 j 51 → 29 %, mais réussie ≤ 14 j 32 → 11 %).
  // Vide = pas d'or
  lucidEvalGold: list('LUCID_EVAL_GOLD', 'gold:g_nypdl'),
  lucidEvalGoldRisk: num('LUCID_EVAL_GOLD_RISK_PCT', 0.2),
  // Journalières du compte Lucid FINANCÉ seulement (pas les évaluations) : russell:rsi2 (npm run lucid-ideas3, idée 14,
  // FONLY=1, 27/11/2026) : retraits 12 mois 4 406 → 5 346 $ (nov. 24–26), 3 117 → 3 158 $ (2020–24), évaluations inchangées
  lucidFundedStrategies: list('LUCID_FUNDED_STRATEGIES', 'russell:rsi2'),
  lucidDailyStrategies: list('LUCID_DAILY_STRATEGIES', 'spx:double7,spx:rsi2,russell:n_low10,nas100:double7,silver:double7'),
  // Stratégies du compte FTMO que Lucid ne prend pas (avantage < +0,03 R)
  lucidExclude: list('LUCID_EXCLUDE', 'nas100:ibs'),
  // Multiplicateur du risque du compte FTMO (pas de Lucid) : 1,25 = challenge ≈ 2–3 semaines plus rapide (npm run speed),
  // réussite < 1 an 50 / 51 / 65 % contre 56 / 47 / 69 % (2009–19 / 2020–26 / nov. 24–26)
  ftmoRiskMul: num('FTMO_RISK_MUL', 1.25),
  // Règle de régularité de l'évaluation LucidFlex : meilleur jour ≤ 40 % du gain (40 % depuis le 19/10/2026, 50 % en option payante)
  lucidConsistency: num('LUCID_CONSISTENCY_PCT', 40),
  // Retraits LucidFlex (compte financé) : après 5 jours gagnants ≥ LUCID_PAYOUT_MIN_DAY $, ≤ 50 % du gain, 2 000 $ (50K) /
  // 3 000 $ (100K) au plus, 500 $ au moins ; partage 90 %
  lucidPayoutMinDay: num('LUCID_PAYOUT_MIN_DAY', 150),
  // Délai entre le signal et l'exécution sur les comptes FTMO / Lucid (comme un vrai ordre) : l'entrée et les sorties sur
  // signal se font au cours FILL_DELAY_SEC secondes plus tard ; stops et objectifs (ordres posés à l'avance) restent au niveau
  // Time Machine (src/timeMachine.js) : chances du compte en cours dans /ftmo et /lucid (coupé pendant les tests)
  timeMachine: num('TIME_MACHINE', 1) === 1 && !process.env.NODE_TEST_CONTEXT,
  fillDelaySec: process.env.NODE_TEST_CONTEXT && !process.env.FILL_DELAY_SEC ? 0 : Math.max(0, num('FILL_DELAY_SEC', 30)),
  ftmoRisk: upgraded('FTMO_RISK_PCT', ['0.5', '0.35', '1.5'], 2), // % du solde risqué par trade (distance au stop)
  ftmoLeverage: num('FTMO_LEVERAGE', 30),
  // Levier dynamique (src/sizing.js) : « plusieurs positions → moins » = risque ÷ 2 dès 2 positions déjà ouvertes
  // (npm run ftmo-sizing : supprime les échecs sur la perte du jour, réussite égale) ; « fixe » = risque constant
  // « objectif : dégressif doux » (défaut) : en plus, risque × (1 − 0,75 × avance vers l'objectif), au moins × 0,4
  // (npm run ftmo-protect : réussite < 1 an 26 → 37 % sur 2009–2019, 30 → 46 % sur 2020–2026, au prix d'une durée plus longue)
  // Défaut (nov. 2026, demande de l'utilisateur) : « plusieurs positions → moins », sans réduction à l'approche de
  // l'objectif — challenges ≈ 1 mois plus rapides ; réussite FTMO 58 / 54 / 71 % contre 64 / 68 / 82 % avec le
  // dégressif doux, Lucid 57 / 71 / 100 % contre 63 / 66 / 71 % (FTMO_SIZING=objectif : dégressif doux pour le remettre)
  ftmoSizing: (process.env.FTMO_SIZING || '').trim() || 'plusieurs positions → moins',
  // Compte FTMO : réduction selon la corrélation (même groupe de marchés déjà ouvert, ou 3 positions) au lieu de
  // « 2 positions ouvertes » (npm run optimize : 34 / 43 / 67 % → 42 / 47 / 69 %) ; 0 pour revenir à l'ancienne règle
  ftmoGroupSizing: num('FTMO_GROUP_SIZING', 1) === 1,
  // Compte FTMO financé : risque × marge restante avant la perte max (× 0,25 à × 1) ; 0 pour le couper (pas sur Lucid :
  // avec la perte max bloquée dès le 1er retrait, elle fait chuter les retraits)
  fundedCushion: num('FUNDED_CUSHION', 1) === 1,
  // IA validatrice (src/aiFilter.js, npm run ai-train) : block (défaut, refuse les signaux sous le seuil), observe
  // (avis seulement) ou off ; FTMO_AI_MIN : seuil de probabilité (défaut : celui du modèle, ≈ 20 % des signaux refusés)
  ftmoAi: ['observe', 'block', 'off'].includes((process.env.FTMO_AI || '').trim()) ? process.env.FTMO_AI.trim() : 'block',
  ftmoAiMin: process.env.FTMO_AI_MIN ? Number(process.env.FTMO_AI_MIN) : NaN,
  // IA sur le compte Lucid : observe par défaut (avis affiché, rien de refusé). npm run ai-research (nov. 2026) : refuser
  // 20 % des signaux fait passer la réussite Lucid nov. 24–26 de 53 à 33 % et la réussite en ≤ 14 j de 25 à 11 % (le modèle
  // ne distingue pas les bons trades Lucid : AUC 0,53) ; sur FTMO elle aide (34 → 37, 43 → 48, 69 → 76 %), elle y reste.
  // LUCID_AI=block pour refuser comme sur FTMO, off pour ne rien calculer.
  // 10/12/2026 (v6.57, validé par l'utilisateur) : IA « boosting » (src/aiGbm.js) à la place de la logistique, seuil = 20 % refusés
  // (AI_GBM_MIN pour le changer), et elle REFUSE aussi sur les comptes Lucid / prop firms (LUCID_AI=block par défaut avec elle), sauf
  // AI_OBSERVE_ACCOUNTS (top 6 Lucid / Bulenox : moins bien avec elle). Monte Carlo 1 an, 12 comptes : 1re évaluation réussie 42,9 → 46,4 %,
  // somme des gains médians 46 392 → 49 154 $ (refus au hasard : 41–43 %, 34–41 k$) ; docs/ai-gbm-2026-12-10.txt. AI_GBM=0 : ancienne IA.
  aiGbm: num('AI_GBM', 1) === 1,
  // 02/01/2027 (v6.112) : IA « marché » (src/aiMarket.js) à la place des deux précédentes : elle regarde la veille, la tendance et la journée en cours
  // (19 mesures) et note chaque signal de 0 à 100 ; les 30 % les moins bien notés sont refusés (AI_MARKET_MIN=0.3). docs/ia-marche-2027-01-02.txt.
  // AI_MARKET=0 : IA précédente (AI_GBM). Journalier, marchés et stratégies hors apprentissage : pas d'avis, jamais refusés.
  // AI_MARKET_ACCOUNTS : comptes où elle refuse pour de bon, les 8 comptes futures à 1 trade par jour (vraies années depuis 2015, somme par an :
  // 31 400 $ sans elle, 41 400 $ avec) ; ailleurs, avis seulement : plusieurs trades par jour, FTMO et The5ers ne gagnaient pas plus.
  aiMarket: num('AI_MARKET', 1) === 1,
  aiMarketMin: process.env.AI_MARKET_MIN ? Number(process.env.AI_MARKET_MIN) : NaN,
  aiMarketAccounts: list('AI_MARKET_ACCOUNTS', 'luciddaily1,luciddaily150,luciddailyu1,lucidprou1,mffuu1,apexu1,bulenox1,topstep1'),
  aiObserveAccounts: (process.env.AI_OBSERVE_ACCOUNTS ?? 'lucid6,bulenox6,lucid1,prime26,prime27,blitz').split(',').map((x) => x.trim()).filter(Boolean),
  aiGbmMin: process.env.AI_GBM_MIN ? Number(process.env.AI_GBM_MIN) : NaN,
  lucidAi: ['observe', 'block', 'off'].includes((process.env.LUCID_AI || '').trim()) ? process.env.LUCID_AI.trim() : num('AI_GBM', 1) === 1 ? 'block' : 'observe',
  // Adaptation automatique (src/adapt.js) : revue chaque dimanche — IA ré-apprise sur les signaux live, poids des
  // stratégies selon leurs trades live, candidates suivies en paper et promues si elles font mieux
  // Catégorie « Bot » du site : état en direct envoyé à la fonction Supabase « bot » (désactivé pendant les tests)
  livePush: num('LIVE_PUSH', 1) === 1 && !process.env.NODE_TEST_CONTEXT,
  livePushUrl: process.env.LIVE_PUSH_URL || '',
  siteUrl: process.env.SITE_URL || 'https://marches-eight.vercel.app',
  driftGuard: num('DRIFT_GUARD', 0) === 1, // frein de dérive : risque ÷ 2 pendant 14 jours pour une stratégie qui perd nettement (12 trades ou plus, R moyen ≤ -0,5 sur 7 jours) ; désactivé par défaut
  autoAdapt: num('AUTO_ADAPT', 1) === 1,
  // Poids des stratégies et candidates : coupé par défaut (npm run adapt-sim : n'améliore pas la réussite sur 2015–2026)
  adaptStrategies: num('ADAPT_STRATEGIES', 0) === 1,
  adaptCandidates: list('ADAPT_CANDIDATES', 'gold:g_low10,gold:g_weekrev,gold:g_oilfall,nas100:n_weekrev,nas100:n_rsi4,nas100:n_rsspx,nas100:tom,spx:ibs,spx:rsi2'),
  ftmoProgram: FTMO_PROGRAM,
  ftmoDayStop: upgraded('FTMO_DAY_STOP_PCT', '2', ONE ? 1 : 2), // plus de nouveau trade dans la journée après −2 % (0 = jamais)
  ftmoFeeGold: num('FTMO_FEE_GOLD_PCT', 0.005),
  ftmoFeeNas: num('FTMO_FEE_NAS_PCT', 0.003),

  // Jeu du groupe « Pronostic du jour » : hausse ou baisse, chaque jour de semaine à GAME_HOUR_UTC
  gameEnabled: num('GAME', 1) === 1,
  gameHourUtc: Math.min(23, Math.max(0, num('GAME_HOUR_UTC', 13))),
  gameVoteHours: Math.max(0.5, num('GAME_VOTE_HOURS', 3)),

  dataDir: path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data')),
};

// FTMO_ONLY=1 (par défaut) : le bot ne fait tourner QUE les stratégies des comptes FTMO simulés (or et Nasdaq),
// plus la référence « garder le marché » ; GOLD_STRATEGIES et NAS_STRATEGIES sont alors ignorées.
{
  const cfg = module.exports;
  cfg.ftmoOnly = num('FTMO_ONLY', 1) === 1;
  // Stratégies à l'essai : suivies en paper trading (et publiées) mais PAS par le compte FTMO
  // (n_noise et g_orb30, d'abord à l'essai, sont passées sur le compte FTMO avec les autres stratégies intraday)
  // (g_asiabrk et g_nypdl, d'abord à l'essai, sont passées sur le compte FTMO le 24/11/2026 ; n_pdlbrk retirée le 25/11 :
  // négative sur la séance seule de New York, comme en direct)
  // Top 6 Lucid / Bulenox : n_noise avec objectif 1 R (TOP6_TP1=0 : originale ; TOP6_LUCID_STRATEGIES : liste complète).
  // 06/12/2026 : g_orb30 retirée de ces deux comptes (TOP6_GORB30=1 la remet, avec objectif 1 R). Balayage de 105 réglages sur l'or
  // 2009-2026 : aucun gain durable (≈ 0 R par trade aux deux moitiés) ; Monte Carlo : réussite de l'évaluation Lucid 23,6 → 27,7 %,
  // Bulenox 34,8 → 37,9 % sans elle. Le compte FTMO Top 6 la garde.
  cfg.top6LucidStrategies = process.env.TOP6_LUCID_STRATEGIES ? list('TOP6_LUCID_STRATEGIES', '') : cfg.top6Strategies.filter((k) => num('TOP6_GORB30', 0) === 1 || !/:g_orb30$/.test(k)).map((k) => (num('TOP6_TP1', 1) === 1 && /:(n_noise|g_orb30)$/.test(k) ? `${k}_t1` : k));
  // 09/12/2026 : + le dollar et l'argent mènent l'or (or à 0,6 %) sur les top 6 Lucid / Bulenox (Monte Carlo 2000 trajectoires, réussite ≤ 30 j
  // Lucid 20,4 → 28,6 %, Bulenox 29,2 → 41,1 % ; docs/aglead-accounts-2026-12-09.txt). TOP6_LEADS='' pour les retirer.
  // 10/12/2026 : RETIRÉES. Le fichier de l'or 5 min était en avance d'1 h l'été : une fois l'heure corrigée, ni le dollar ni l'argent
  // n'annoncent l'or (docs/goldml-2026-12-10.txt, confirmé avec l'or PAXG de Binance). TOP6_LEADS='gold:g_usdlead,gold:g_aglead' pour les remettre.
  cfg.lucid6Orb15T075 = num('LUCID6_ORB15_T075', 1) === 1; // compte Lucid top 6 seulement : n_orb15 → n_orb15_t075 (src/ftmoAccount.js)
  if (!process.env.TOP6_LUCID_STRATEGIES) cfg.top6LucidStrategies = [...new Set([...cfg.top6LucidStrategies, ...list('TOP6_LEADS', '')])];
  // top 6+4 : l'argent seulement (le dollar n'y change rien : Lucid 30,6 → 29,4 %, Bulenox 42,0 → 42,0 %) ; TOP10_DROP : stratégies du top 6 retirées du top 6+4
  cfg.top10Drop = list('TOP10_DROP', 'gold:g_usdlead');
  // 06/12/2026 : comptes de comparaison « top 10 » (Lucid et Bulenox) = top 6 + les 4 stratégies Nasdaq les plus rentables des autres (TOP10=0 pour les couper)
  cfg.top6Gorb30Tp3 = num('TOP6_GORB30_TP', 2) === 2; // 08/12/2026 : g_orb30 du compte FTMO Top 6 avec objectif 2 R (0 = originale)
  // 08/12/2026 : compte « Claude » (Lucid 50K, carte blanche, objectif : réussir l'évaluation en moins d'un mois) : n_orb10l_t075 et
  // n_wvb05_t075 à 1,75 %, spx:rsi2 et russell:rsi2 au risque des journalières Lucid (docs/claude-account-2026-12-08.txt)
  cfg.claudeAcct = num('CLAUDE_ACCT', 1) === 1;
  // Compte « extrême » (Lucid 50K, 10/12/2026) : risque × EXTREME_RISK_MUL, plafonné à EXTREME_MAX_TRADE_USD par trade (pas arraché par un trade)
  cfg.extremeAcct = num('EXTREME_ACCT', 1) === 1;
  cfg.oneDayAcct = num('ONE_DAY_ACCT', 1) === 1; // compte « 1 trade par jour » (lucid1, paper, 11/12/2026)
  cfg.oneDayRiskMul = num('ONE_DAY_RISK_MUL', 2.5);
  // Bulenox « sélectif » (bulenoxs, 15/12/2026) : ≈ 3 trades par semaine, avec le feu vert (docs/bulenox-selectif-2026-12-15.txt)
  // 15/12/2026 (soir) : coupés par défaut. eurusd:ibs et russell:rsi2 gardent la position 2 à 3 jours (nuit, week-end), or Bulenox,
  // Topstep, Apex, MFFU et les comptes simulés Lucid imposent d'être à plat chaque soir (règles officielles, docs/bulenox-selectif-2026-12-15.txt) ;
  // sans ces 2 stratégies, le compte ne rapporte presque rien (Bulenox 5 324 → 916 $ médian, 2e moitié −19 $). SELECT_ACCT=1 pour les remettre.
  cfg.selectAcct = num('SELECT_ACCT', 0) === 1;
  // Pas de position gardée la nuit sur les comptes futures (15/12/2026, docs/no-overnight-2026-12-15.txt) : NO_OVERNIGHT=0 pour l'ancien
  // fonctionnement (journalières une fois financé). FUNDED_INTRA_FK : une fois financé, risque intraday = risque d'évaluation × k
  // (Monte Carlo 1 an, INTRA=1, meilleur de 0,25 / 0,5 / 0,75 / 1 sur l'année entière).
  cfg.noOvernight = num('NO_OVERNIGHT', 1) === 1;
  cfg.fundedIntraFk = Object.fromEntries((process.env.FUNDED_INTRA_FK ?? 'bulenox=0.75,topstep=1,apex=1,tradeify=0.5,mffu=1,mffur=1,mffup=1,lucidpro=1,luciddaily=1,'
    + 'bulenoxu=0.5,topstepu=1,apexu=0.5,tradeifyu=0.25,mffuu=0.75,mffuru=0.5,mffupu=1,lucidprou=0.5,luciddailyu=1,lucidu=1,'
    + 'bulenox6=0.75,bulenox10=0.5,lucid6=0.5,lucid10=0.75,lucidc=1,lucidx=1,lucid1=1')
    .split(',').filter(Boolean).map((x) => x.split('=')).map(([k, v]) => [k.trim(), Number(v)]));
  // Comptes coupés (même jour, demande de l'utilisateur) : 10 % pires années négatives sur la 2e moitié des données en intraday seulement.
  // Gardés : bulenoxu, apexu, topstepu, luciddailyu, mffuu, lucidprou, topstep. lucidf (financé Lucid, journalières seulement) : plus rien à trader.
  cfg.lucidNewsFlat = num('LUCID_NEWS_FLAT', 1) === 1; // 15/12/2026 : LucidDaily financé à plat autour des annonces USD fortes (src/newsCal.js)
  cfg.lucidNewsPhases = list('LUCID_NEWS_PHASES', 'funded');
  // 15/12/2026 : comptes passés en 100K, « id=risque×:contrats max » (src/ftmoAccount.js) ; vide ou « none » pour revenir en 50K
  cfg.accounts100k = Object.fromEntries(list('ACCOUNTS_100K', 'topstepu=0.75:100,luciddailyu=0.75:60').filter((x) => x.includes('=')).map((x) => {
    const [id, v] = x.split('='), [mul, c] = v.split(':');
    return [id, { mul: Number(mul) || 1, contracts: Number(c) || 60, price: { topstepu: '99 $ / mois', luciddailyu: '≈ 200 $' }[id] }];
  }));
  // 15/12/2026 : comptes sans ROOM_RISK_SCALE (Monte Carlo 1 an : Topstep 4 786 → 6 723 $ de gain net médian, Topstep Ultra 100K
  // 35 324 → 36 352 $, 10 % pires de la 2e moitié 52 → 1 142 $ et 1 011 → 2 169 $) ; « none » pour la remettre partout
  cfg.roomRiskOff = list('ROOM_RISK_OFF', 'topstep,topstepu');
  // 16/12/2026 : Alpha Standard 50K (alphas) : stratégies et risques de ALPHA_BASE, × ALPHA_EVAL_MUL / × ALPHA_FUNDED_MUL ;
  // Réglage (Monte Carlo 1 an, grille 3 bases × éval 0,5 / 0,75 / 1 / 1,25 × financé 0,5 / 0,75 / 1, choisi sur la 1re moitié des données) :
  // Bulenox Ultra × 0,75 / × 1 : 1re moitié 15 765 / 6 294 $ (gain net médian / 10 % pires), 2e moitié 11 884 / 2 245 $ (LucidPro Ultra × 1 : 9 488 / 1 714 $)
  // Versions 1 trade par jour (bulenox1, topstep1…, src/ftmoAccount.js ONE_DAY_BASE) : risque du compte de base × ONE_DAY_MULS
  cfg.alphaBase = process.env.ALPHA_BASE || 'bulenoxu';
  cfg.alphaEvalMul = num('ALPHA_EVAL_MUL', 0.75);
  cfg.alphaFundedMul = num('ALPHA_FUNDED_MUL', 1);
  // Versions « 1 trade par jour » : « id=risque éval:risque financé » (× le compte de base), Monte Carlo 1 an (docs/one-trade-all-2026-12-16.txt)
  cfg.oneDayMuls = Object.fromEntries(list('ONE_DAY_MULS', 'bulenox1=1.5:1,topstep1=2:1.5,apexu1=2:1.5,mffuu1=2:1.5,lucidprou1=2:1.5,luciddailyu1=1:1.5,luciddaily1=1:1.5,topstepu1=1:1.5,alphas1=1:1.5').filter((x) => x.includes('=')).map((x) => {
    const [id, v] = x.split('='), [e, f] = v.split(':').map(Number);
    return [id, { eval: e > 0 ? e : 1, funded: f > 0 ? f : 1 }];
  }));
  // Stratégies retirées de ces comptes (« id=marché:stratégie ») : gold:g_nypdl prenait le seul trade du jour plus d'une fois sur deux, avec un risque
  // 7 fois plus petit que les autres (déjà absente des 6 autres comptes à 1 trade par jour). Vraies années depuis 2015, avec l'IA « marché » :
  // Bulenox +1 800 → +4 300 $ par an, Topstep +1 800 → +3 000 $. docs/ia-marche-2027-01-02.txt
  cfg.oneDayDrop = {};
  for (const x of list('ONE_DAY_DROP', 'bulenox1=gold:g_nypdl,topstep1=gold:g_nypdl')) { const [id, k] = x.split('='); if (k) (cfg.oneDayDrop[id] ||= []).push(k); }
  cfg.disabledAccounts = list('DISABLED_ACCOUNTS', 'lucidf,bulenox,apex,tradeify,mffu,mffur,mffup,lucidpro,luciddaily,tradeifyu,mffuru,mffupu,lucidu,bulenox6,bulenox10,lucid6,lucid10,lucidc,lucidx,lucid1,topstepu1,alphas1');
  cfg.selectStrategies = list('SELECT_STRATEGIES', 'nas100:n_crabel7_15_t075_k15,eurusd:ibs_k05,russell:rsi2,nas100:n_orb15_t075');
  cfg.selectRiskPct = num('SELECT_RISK_PCT', 0.75);
  // autres firmes (même jour) : risque intraday par compte (Monte Carlo 1 an, le meilleur sur la 2e moitié ; Tradeify écarté)
  cfg.selectAccounts = list('SELECT_ACCOUNTS', 'bulenoxs,topsteps,apexs,mffus,mffurs,mffups,lucidpros,luciddailys,luciddaily100s');
  cfg.selectRisk = Object.fromEntries((process.env.SELECT_RISK ?? 'bulenoxs=0.75,topsteps=1,apexs=1,mffus=1,mffurs=1,mffups=1,lucidpros=1,luciddailys=1,luciddaily100s=0.75')
    .split(',').filter(Boolean).map((x) => x.split('=')).map(([k, v]) => [k.trim(), Number(v)]));
  cfg.selectDailyMul = num('SELECT_DAILY_MUL', 15);
  cfg.extremeStrategies = list('EXTREME_STRATEGIES', 'nas100:n_orb10l_t075,nas100:n_wvb05_t075,russell:rsi2,spx:rsi2,nas100:n_orb30l_t075,nas100:n_wvb07_t05'); // Claude + 2 Nasdaq du top 6+4
  cfg.extremeRiskMul = num('EXTREME_RISK_MUL', 4);
  cfg.extremeMaxTradeUsd = num('EXTREME_MAX_TRADE_USD', 1000);
  cfg.extremeMaxLossesDay = num('EXTREME_MAX_LOSSES_DAY', 1);
  // 09/12/2026 : + gold:g_usdlead à 0,4 % (Monte Carlo 2000 trajectoires : réussite ≤ 30 j 45,3 → 47,5 %, vérif 41,1 → 43,6 %)
  cfg.claudeStrategies = list('CLAUDE_STRATEGIES', 'nas100:n_orb10l_t075,nas100:n_wvb05_t075,russell:rsi2,spx:rsi2'); // 10/12/2026 : g_usdlead / g_aglead retirées (décalage d'heure de l'or)
  cfg.claudeRiskNasPct = num('CLAUDE_RISK_NAS_PCT', 1.75);
  cfg.claudeRiskGoldPct = num('CLAUDE_RISK_GOLD_PCT', 0.4);
  // Une fois financé, tout le risque × CLAUDE_FUNDED_MUL. 0,33 le 09/12/2026 (en vie après 12 mois 40 → 76 %), remis à 1 le même jour :
  // Monte Carlo sur 1 an avec rachats et retraits (scripts/year-mc.js) : gain net médian × 1 6 663 $, × 0,5 3 009 $, × 0,33 364 $.
  cfg.claudeFundedMul = num('CLAUDE_FUNDED_MUL', 1);
  // Risque × par compte en évaluation / une fois financé (09/12/2026, « version prudente » validée par l'utilisateur,
  // docs/optimize-year-2026-12-09.txt) : « id:× » séparés par des virgules ; ACCOUNT_EVAL_MUL= / ACCOUNT_FUNDED_MUL= (vide) pour revenir à × 1
  const kv = (name, def) => Object.fromEntries((process.env[name] ?? def).split(',').map((x) => x.trim()).filter(Boolean)
    .map((x) => { const [k, v] = x.split(':'); return [k.trim(), Number(v)]; }).filter(([, v]) => Number.isFinite(v) && v >= 0));
  cfg.accountEvalMul = kv('ACCOUNT_EVAL_MUL', 'bulenox:1.5,tradeify:1.5,bulenox6:1.5,bulenox10:1.5,lucidc:1.5,bulenoxu:3.75,topstepu:3,apexu:3,tradeifyu:2.25,mffuu:3,mffuru:3,mffupu:3,lucidprou:3,luciddailyu:3,lucidu:2');
  cfg.accountFundedMul = kv('ACCOUNT_FUNDED_MUL', 'bulenox:1.5,tradeify:1.5,bulenox6:1.5,bulenox10:1.5,lucidc:1.5,bulenoxu:1.875,topstepu:3,apexu:2.5,tradeifyu:1.5,mffuu:2.5,mffuru:2.5,mffupu:3,lucidprou:1.25,luciddailyu:1.5,lucidu:1.25,topstep:2,apex:2,mffu:2,mffur:2,mffup:2');
  // Objectif de gain par compte et par stratégie (12/12/2026, validé par l'utilisateur, docs/tp-sweep-2026-12-12.txt) : même entrée,
  // même stop, gain pris à K × le risque. « compte:marché:stratégie=K,… » séparés par « ; ». ACCOUNT_TP= (vide) pour revenir aux originales.
  // Monte Carlo 1 an (ordre du bot), gain net médian : Lucid 1 trade/jour 1 857 → 3 562 $, MFFU 5 308 → 6 832 $, Bulenox top 6 1 101 → 1 743 $,
  // Lucid intraday 1 563 → 1 990 $, Lucid top 6+4 783 → 976 $, Lucid top 6 −128 → −46 $, Topstep 13 173 → 13 353 $, Apex 5 580 → 5 640 $ (mieux sur les 2 moitiés).
  // Bulenox top 6+4 pas changé (2e moitié 2 136 → 2 077 $).
  cfg.accountTp = Object.fromEntries((process.env.ACCOUNT_TP ?? [
    'lucid6:nas100:n_crabel4_t05=1.5',
    'lucid1:nas100:n_orb15_t075=1,gold:g_mom8=2,nas100:n_crabel4_t05=1',
    'bulenox6:nas100:n_orb15=1,nas100:n_crabel4_t05=1.5',
    'lucid10:nas100:n_orb10l_t075=1,nas100:n_noise_t1=2,gold:g_mom8=1.5',
    'lucid:nas100:n_crabel7_15_t075=1.5',
    'mffu:eurusd:ibs=0.5,nas100:n_orb10l_t075=1,nas100:n_crabel7_15_t075=1.5',
    'mffur:eurusd:ibs=0.5,nas100:n_orb10l_t075=1,nas100:n_crabel7_15_t075=1.5',
    'mffup:eurusd:ibs=0.5,nas100:n_orb10l_t075=1,nas100:n_crabel7_15_t075=1.5',
    'topstep:nas100:n_orb10l_t075=1,nas100:n_crabel7_15_t075=1.5',
    'apex:nas100:n_orb10l_t075=1,nas100:n_crabel7_15_t075=1.5',
  ].join(';')).split(';').map((x) => x.trim()).filter(Boolean).map((x) => {
    const j = x.indexOf(':');
    return [x.slice(0, j), Object.fromEntries(x.slice(j + 1).split(',').map((y) => y.trim().split('=')).filter(([k, v]) => k && [0.5, 0.75, 1, 1.5, 2].includes(Number(v))).map(([k, v]) => [k, Number(v)]))];
  }));
  // « marché:stratégie » → « marché:stratégie_kK » (src/strategies.js tpVariant)
  cfg.accountTpSids = [...new Set(Object.values(cfg.accountTp).flatMap((o) => Object.entries(o).map(([k, v]) => `${k}_k${String(v).replace('.', '')}`)))];
  cfg.top10 = num('TOP10', 1) === 1;
  cfg.top10Extra = list('TOP10_EXTRA', 'nas100:n_orb10l_t075,nas100:n_wvb05_t075,nas100:n_orb30l_t075,nas100:n_wvb07_t05');
  cfg.trialStrategies = list('TRIAL_STRATEGIES', 'tsla:n_gapgo');
  if (cfg.ftmoOnly) {
    const all = [...(cfg.ftmoEnabled ? cfg.ftmoStrategies : []), ...(cfg.ftmoEnabled && (cfg.ftmoNasEnabled || cfg.ftmoCombined) ? cfg.ftmoNasStrategies : []),
      ...(cfg.ftmoEnabled && cfg.lucidEnabled ? [...cfg.lucidIntradayStrategies, ...cfg.lucidDailyStrategies, ...cfg.lucidFundedStrategies] : []), ...(cfg.cryptoEnabled ? cfg.ftmoCryptoStrategies : []), ...(cfg.nasxEnabled ? cfg.ftmoNasxStrategies : []), ...(cfg.top6 ? [...cfg.top6Strategies, ...(cfg.top6Gorb30Tp3 ? ['gold:g_orb30_t2'] : []), ...cfg.top6LucidStrategies, ...(cfg.lucid6Orb15T075 && cfg.top6LucidStrategies.includes('nas100:n_orb15') ? ['nas100:n_orb15_t075'] : []), ...(cfg.top10 ? cfg.top10Extra : [])] : []), ...(cfg.claudeAcct ? cfg.claudeStrategies : []), ...(cfg.extremeAcct ? cfg.extremeStrategies : []), ...(cfg.selectAcct ? cfg.selectStrategies : []), ...cfg.accountTpSids, ...(cfg.ftmoEnabled && cfg.prime26 ? cfg.prime26Strategies : []), ...(cfg.ftmoEnabled && cfg.prime27 ? cfg.prime27Strategies : []), ...(cfg.ftmoEnabled && cfg.blitz ? cfg.blitzStrategies : [])]; // stratégies propres au compte Lucid ; + variantes « objectif K R » par compte
    // + candidates de l'adaptation automatique (suivies en paper sans être publiées, promues si elles font mieux)
    const cand = cfg.autoAdapt && cfg.adaptStrategies ? cfg.adaptCandidates : [];
    const of = (m) => [...new Set([...all, ...cfg.trialStrategies, ...cand].filter((x) => x.startsWith(`${m}:`)).map((x) => x.slice(m.length + 1))), 'hold'];
    cfg.goldStrategies = of('gold');
    cfg.nasStrategies = of('nas100');
    cfg.eurusdStrategies = of('eurusd');
    cfg.spxStrategies = of('spx');
    cfg.silverStrategies = of('silver');
    cfg.dowStrategies = of('dow');
    cfg.russellStrategies = of('russell');
    cfg.btcStrategies = of('btc');
    cfg.ethStrategies = of('eth');
    cfg.btcEnabled = cfg.ethEnabled = cfg.cryptoEnabled;
    cfg.nasxStrategies = of('nasx');
    cfg.solStrategies = ['x_solorb15']; // compte Solana à part : suivi en paper seulement
    // Actions / ETF (FTMO) : un marché par titre, ses stratégies prises dans FTMO_STRATEGIES
    for (const id of require('./stocks').STOCK_IDS) {
      cfg[`${id}Enabled`] = cfg.stocksEnabled; cfg[`${id}Strategies`] = of(id); cfg[`${id}StartCapital`] = 1000; cfg[`${id}FeePct`] = 0.005;
    }
  }
}
