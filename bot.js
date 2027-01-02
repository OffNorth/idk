/**
 * bot.js — Bot Telegram de paper trading (or + Nasdaq 100, plusieurs stratégies, simulation uniquement)
 *
 * Pour tout le groupe :
 *   /menu            — panneau interactif : une image qui change avec les boutons
 *                      (portefeuille, classement, positions, cours, historique, fiches des stratégies)
 *   /graphique [or|nasdaq] — cours en bougies
 *   /jeu, /classement — pronostic du jour (hausse / baisse) et classement des joueurs
 *   /gold, /nasdaq   — bilan texte · /portfolio · /historique [or|nasdaq|ftmo] (trades) · /simulation [marché] [année] · /strategies
 *   Boutons sous chaque trade (carte du trade, cours avec entrée / stop / objectif, fiche) et sous le bilan.
 *
 * Réservé aux ALLOWED_TELEGRAM_USER_IDS (si la liste est remplie) :
 *   /bilan, /testcanal, /settings, /pause, /resume, /backtest, /pronostic (lance un tour du jeu)
 */
// Lancé directement : ce processus surveille seulement (src/supervisor.js). Il prend la dernière version de main (src/autoUpdate.js), lance le vrai
// bot à côté et le relance s'il tombe ou se bloque. SUPERVISOR=0 : tout dans un seul processus (fichier rechargé depuis le disque si le code a changé).
// Rechargé par une version d'avant la v6.111, qui vient de se mettre à jour : la surveillance prend la suite aussi.
if ((require.main === module || global.botReloaded) && !process.env.BOT_CHILD) {
  const { update, early } = require('./src/autoUpdate');
  if (early('SUPERVISOR') !== '0') {
    require('./src/supervisor').supervise(__filename, { args: process.argv.slice(2), before: () => update() });
    return;
  }
  if (!global.botReloaded && update()) {
    global.botReloaded = true;
    for (const k of Object.keys(require.cache)) delete require.cache[k];
    require(__filename);
    return;
  }
}

const cfg = require('./src/config');
const { Bot, InputFile } = require('grammy');
const { Store } = require('./src/store');
const { backtest, fetchBacktestData } = require('./src/gold');
const { selectStrategies } = require('./src/strategies');
const { backtestMessage, esc } = require('./src/format');
const { createChannel, explainTelegramError, HTML } = require('./src/channel');
const { runCycle, portfolio } = require('./src/cycle');
const { liveChart, historyChart } = require('./src/portfolio');
const { activeMarkets, marketById } = require('./src/markets');
const { attachInteractive, sendPanel, summaryKeyboard } = require('./src/interactive');
const { createGame } = require('./src/game');

const life = require('./src/life');
const { FATAL } = require('./src/supervisor');

if (!cfg.telegramToken) {
  if (!process.env.BOT_CHILD) throw new Error('TELEGRAM_BOT_TOKEN manquant (voir .env.example)');
  console.error('❌ TELEGRAM_BOT_TOKEN manquant (voir .env.example)');
  process.exit(FATAL);
}

// Une réponse de Telegram qui n'arrive jamais bloquait un passage jusqu'à 500 s (réglage de la librairie)
const bot = new Bot(cfg.telegramToken, { client: { timeoutSeconds: 120 } });
const store = new Store(cfg.dataDir);
// Échec d'envoi au groupe : message privé aux administrateurs (ALLOWED_USER_IDS), au plus une fois par heure
let lastAlert = 0;
/** Admins qui reçoivent les copies en privé : ALLOWED_TELEGRAM_USER_IDS, sinon la 1re personne qui a écrit /start en privé. */
const dmTargets = () => (cfg.allowedUserIds.size ? [...cfg.allowedUserIds] : store.getMeta('firstPrivateUser') ? [String(store.getMeta('firstPrivateUser'))] : []);
const channel = createChannel(bot.api, cfg, store, {
  dm: async ({ text, png, caption, extra = {} }) => {
    for (const id of dmTargets()) {
      if (png) await bot.api.sendPhoto(id, new InputFile(png, 'image.png'), { caption, parse_mode: 'HTML', ...extra });
      else await bot.api.sendMessage(id, text, { parse_mode: 'HTML', ...extra });
    }
    store.setMeta('dmLastOk', Date.now());
  },
  onError: async (err) => {
    if (Date.now() - lastAlert < 3_600_000) return;
    lastAlert = Date.now();
    for (const id of dmTargets()) {
      await bot.api.sendMessage(id, `⚠️ <b>The bot can’t post in the group</b>\n${esc(explainTelegramError(err))}\nTest with /testcanal.`, { parse_mode: 'HTML' }).catch(() => {});
    }
  },
});
const game = createGame({ cfg, store, api: bot.api });

let paused = false;
let running = null; // évite deux passages simultanés

/* ------------------------------------------------------------------ */
/* Passage périodique                                                  */
/* ------------------------------------------------------------------ */

let llmBusy = false;
/** IA bourse : LLM_STOCKS (défaut 1), et /llmstocks off|on (llm-stocks-on.json) l'emporte. */
const stocksOn = () => { const f = store.loadJson('llm-stocks-on.json', null); return f && typeof f.on === 'boolean' ? f.on : cfg.llmStocks; };
function tick() {
  if (!running) {
    life.begin();
    running = runCycle({ cfg, store, channel, publish: !paused, buttons: true })
      .then(async (out) => {
        console.log(`[${new Date().toISOString()}] événements : ${Object.entries(out.byMarket).map(([m, n]) => `${m} ${n}`).join(' · ') || 'aucun marché actif'}`);
        life.step('game');
        if (!paused) await game.tick();
        life.step('crypto account');
        // Compte crypto à part (100 €, 24 h/24, son propre feu vert) : src/cryptoAcct.js
        await require('./src/cryptoAcct').run({ cfg, store, channel, publish: !paused }).catch((err) => console.error('[crypto] échec du passage :', err.message));
        if (!llmBusy) { // en arrière-plan : un modèle lent ne retarde ni les comptes simulés ni la mise à jour du site
          llmBusy = true;
          const L = require('./src/llmTrader');
          L.runLlmTrader({ cfg, store, channel, publish: !paused }).catch((err) => console.error('[llm] échec :', err.message))
            .then(() => (stocksOn() ? L.runLlmTrader({ cfg: require('./src/llmStocks').stocksCfg(cfg), store, channel, publish: !paused }) : null)).catch((err) => console.error('[llm bourse] échec :', err.message)) // IA bourse juste après (même clé NVIDIA)
            .finally(() => { llmBusy = false; });
        }
        return out;
      })
      .catch((err) => {
        console.error('[bot] échec du passage :', err.message);
        return null;
      })
      .finally(() => {
        running = null;
        life.end();
      });
  }
  return running;
}

/* ------------------------------------------------------------------ */
/* Accès                                                               */
/* ------------------------------------------------------------------ */

const ADMIN = new Set(['llmkey', 'llmclose', 'llmstrat', 'llmreplay', 'ask', 'backup', 'bilan', 'testcanal', 'settings', 'pause', 'resume', 'backtest', 'pronostic', 'verif', 'adapt', 'video', 'fonds', 'signature', 'financer', 'fund', 'reset']);
const isAdmin = (ctx) => !cfg.allowedUserIds.size || (ctx.from && cfg.allowedUserIds.has(String(ctx.from.id)));

// Les boutons et les commandes de consultation sont ouverts à tout le groupe ; les réglages sont réservés.
bot.use(async (ctx, next) => {
  // 1re personne qui écrit au bot en privé : reçoit les copies des trades si ALLOWED_TELEGRAM_USER_IDS est vide
  if (ctx.chat?.type === 'private' && ctx.from && !store.getMeta('firstPrivateUser')) store.setMeta('firstPrivateUser', ctx.from.id);
  const cmd = (ctx.message?.text ?? ctx.channelPost?.text)?.match(/^\/([a-z_]+)/i)?.[1]?.toLowerCase();
  if (cmd && ADMIN.has(cmd) && !isAdmin(ctx)) return ctx.reply('Command reserved for the bot admin.');
  return next();
});

// Vidéos PnL (/video, /fond, /fonds) : boutons « v:… », enregistrés avant le panneau interactif
require('./src/videoBot').attachVideo(bot, { cfg, store, isAdmin });
attachInteractive(bot, { cfg, store, gameHandler: (ctx, parts) => game.onVote(ctx, parts) });

/* ------------------------------------------------------------------ */
/* Commandes                                                           */
/* ------------------------------------------------------------------ */

// Nasdaq par défaut ; « or » / « gold » pour l'or
const marketArg = (text) => (/\b(argent|silver|xag)\b/i.test(text || '') ? 'silver' : /\b(dow|dji|us30)\b/i.test(text || '') ? 'dow' : /\b(russell|rut|us2000|m2k)\b/i.test(text || '') ? 'russell' : /\b(or|gold|xau)\b/i.test(text || '') ? 'gold' : /\b(eur|eurusd|euro)\b/i.test(text || '') ? 'eurusd' : /\b(sp500|spx|s&p|us500)\b/i.test(text || '') ? 'spx' : 'nas100');

bot.command(['start', 'aide', 'help'], (ctx) =>
  ctx.reply(
    [
      '<b>📊 Paper trading: 🇺🇸 Nasdaq 100 (+ 🥇 gold)</b>',
      ...activeMarkets(cfg).map((m) => `${m.emoji} ${m.name}: ${selectStrategies(m.strategies).length} strategies, $${m.startCapital} each at the start, gains reinvested`),
      'Trades are grouped in a summary every evening; /menu to see everything (portfolio, positions, strategy cards…).',
      '',
      '/menu — 🎛 interactive panel (images that change with the buttons)',
      '/chart [nasdaq|gold] — 🕯 candlestick chart (Nasdaq by default)',
      '/ftmo [nasdaq|gold] — 🏦 simulated FTMO accounts',
      '/lucid — 🟣 simulated Lucid account (LucidFlex: +6%, no daily loss limit, micro futures)',
      '/vote — 🗳 LucidDaily 50K vote account: votes of the 12 strategies, position, money of the plan',
      '/today — 📊 today\'s stats of every simulated account in one image (also /stats)',
      '/pnl [ftmo|lucid] [days] — 📅 daily PnL of the simulated accounts (realized, unrealized, trades, daily limit, previous days)',
      '/interface — 🖥 live interface on the website (charts, SL / TP, FTMO and Lucid accounts)',
      '/version — bot version in service (check it after a restart)',
      '/export — 📦 bot statistics file (everyone), to send to Claude for analysis',
      '🎬 Send a video to the bot (in private): it asks you for the trade and sends it back with the transparent PnL card on top (admin) · /video: built-in background · /fond, /fonds · /signature @name',
      '/game — 🎯 daily prediction · /leaderboard — player points',
      '/nasdaq · /gold — text report',
      '/portfolio — portfolio charts',
      '/history [nasdaq|gold|sp500|eur|ftmo] — history of the trades taken by the bot',
      '/simulation [nasdaq|gold] [year] — strategy simulation over the price history',
      '/strategies — how each strategy works',
      '',
      '<i>⚠️ Simulation only, no real money. Not financial advice.</i>',
    ].join('\n'),
    HTML,
  ),
);

/** Envoie une image construite à la demande, avec un message d'attente. */
async function replyImage(ctx, build, waitText) {
  const wait = await ctx.reply(waitText);
  try {
    const out = await build();
    await ctx.replyWithPhoto(new InputFile(out.png, 'image.png'), { caption: out.caption, parse_mode: 'HTML', ...(out.keyboard ? { reply_markup: out.keyboard } : {}) });
    if (out.details) await ctx.reply(require('./src/htmlSplit').truncHtml(out.details, 4096), HTML);
    await ctx.api.deleteMessage(ctx.chat.id, wait.message_id).catch(() => {});
  } catch (err) {
    await ctx.api.editMessageText(ctx.chat.id, wait.message_id, `❌ Image failed: ${esc(err.message)}`).catch(() => {});
  }
}

bot.command(['menu', 'panneau'], async (ctx) => {
  try {
    await sendPanel(ctx.api, ctx.chat.id, cfg, store, {
      // Mode « FTMO seul » : le panneau s'ouvre sur le compte FTMO (les autres vues restent dans les boutons)
      ...(cfg.publishFtmoOnly && cfg.ftmoEnabled && !ctx.match.trim() ? { view: 'f', marketId: 'gold' } : { marketId: marketArg(ctx.match) }),
      extra: ctx.message?.message_thread_id ? { message_thread_id: ctx.message.message_thread_id } : {},
    });
  } catch (err) {
    await ctx.reply(`❌ ${esc(err.message)}`);
  }
});

bot.command(['graphique', 'cours', 'chart'], async (ctx) => {
  try {
    await sendPanel(ctx.api, ctx.chat.id, cfg, store, { view: 'c', marketId: marketArg(ctx.match), args: ['1d'] });
  } catch (err) {
    await ctx.reply(`❌ ${esc(err.message)}`);
  }
});

bot.command(['gold', 'paper', 'or'], (ctx) => ctx.reply(portfolio(cfg, store, 'gold'), { ...HTML, reply_markup: summaryKeyboard('gold') }));
bot.command(['nasdaq', 'nas100', 'nas'], (ctx) => ctx.reply(portfolio(cfg, store, 'nas100'), { ...HTML, reply_markup: summaryKeyboard('nas100') }));
bot.command(['sp500', 'spx', 'us500'], (ctx) => ctx.reply(portfolio(cfg, store, 'spx'), { ...HTML, reply_markup: summaryKeyboard('spx') }));
bot.command(['eurusd', 'eur', 'euro'], (ctx) => ctx.reply(portfolio(cfg, store, 'eurusd'), { ...HTML, reply_markup: summaryKeyboard('eurusd') }));

bot.command('portfolio', async (ctx) => {
  for (const m of activeMarkets(cfg)) await replyImage(ctx, async () => liveChart(store, cfg, m.id), `⏳ Chart ${m.emoji} ${m.name}…`);
});

// Historique des trades réellement pris (paper trading en direct) ; « /historique ftmo » : trades du compte FTMO
bot.command(['historique', 'history', 'trades'], async (ctx) => {
  try {
    const ftmo = /\bftmo\b/i.test(ctx.match || '');
    await sendPanel(ctx.api, ctx.chat.id, cfg, store, {
      view: ftmo ? 'z' : 'y',
      marketId: ftmo ? 'gold' : marketArg(ctx.match),
      args: ['0'],
      extra: ctx.message?.message_thread_id ? { message_thread_id: ctx.message.message_thread_id } : {},
    });
  } catch (err) {
    await ctx.reply(`❌ ${esc(err.message)}`);
  }
});

// Vérification de cohérence des trades (paper + compte FTMO), réservée aux admins
// Export des statistiques (ouvert à tous depuis le 27/11/2026, sans secret) : un fichier JSON avec les comptes, trades, refus de l'IA, adaptation
// Sauvegarde des données (admin) : tout de suite, et état de la dernière sauvegarde
bot.command('backup', async (ctx) => {
  const r = await require('./src/backup').pushBackup(cfg, store, { force: true });
  const info = store.getMeta('lastBackupInfo') || {};
  await ctx.reply(r.ok
    ? `💾 Backup done: ${r.files} files (${(r.bytes / 1024).toFixed(0)} KB, ${(r.packed / 1024).toFixed(0)} KB compressed). Automatic backup every day; the previous one is kept. If the server loses its data, the bot restores the last backup by itself at startup.`
    : `❌ Backup failed: ${r.error || r.skipped}${info.at ? ` · last good backup ${new Date(info.at).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''}`);
});

bot.command('export', async (ctx) => {
  try {
    const data = JSON.stringify(require('./src/export').buildExport(cfg, store, version()));
    const name = `stats-bot-${new Date().toISOString().slice(0, 10)}.json`;
    await ctx.replyWithDocument(new InputFile(Buffer.from(data, 'utf8'), name), { caption: `📦 Bot statistics (version ${version()}, ${(data.length / 1024).toFixed(0)} KB) — send this file to Claude for analysis` });
  } catch (err) {
    await ctx.reply(`❌ Export failed: ${esc(err.message)}`);
  }
});

// Interface en direct sur le site (catégorie « Bot ») : graphiques avec entrée / SL / TP, comptes FTMO et Lucid
bot.command(['interface', 'site'], (ctx) => ctx.reply(`🖥 <b>Bot live interface</b>\n${cfg.siteUrl}/#bot\nTradingView charts with the current trades (entry, SL, TP), simulated FTMO and Lucid accounts, trade history.`, { ...HTML, reply_markup: { inline_keyboard: [[{ text: '🖥 Open the interface', url: `${cfg.siteUrl}/#bot` }]] } }));

// Version déployée et réglages clés : pour vérifier après un redémarrage que Bot-Hosting a pris la nouvelle version
bot.command('version', (ctx) => {
  const lucid = require('./src/ftmoAccount').accountOf(cfg, 'lucid');
  return ctx.reply([
    `🔖 Version <b>${version()}</b> (commit <code>${require('./src/version').commit()}</code>) · Node ${process.version}`,
    `🏦 FTMO account: ${cfg.ftmoEnabled ? 'on' : 'off'} · 🟣 Lucid account: ${lucid.enabled ? `on (${lucid.label})` : 'off (LUCID=0)'}`,
    `🤖 Validator AI: ${cfg.ftmoAi} · 🧠 adaptation: ${cfg.autoAdapt ? `learning AI${cfg.adaptStrategies ? ' + strategies' : ''}` : 'off'} · risk: ${esc(cfg.ftmoSizing)}`,
    esc(channel.status()),
    `📣 FTMO and Lucid buys / sells posted in the group: ${cfg.ftmoTradeMessages === false ? 'no (FTMO_TRADE_MESSAGES=0)' : paused ? 'paused (/resume)' : 'yes'}`,
  ].join('\n'), HTML);
});

bot.command('verif', (ctx) => ctx.reply(require('./src/verify').verifyReport(cfg, store), HTML));

// Passage forcé en compte financé (admin) : /financer (FTMO et Lucid), /financer ftmo, /financer lucid
bot.command('timemachine', async (ctx) => {
  await ctx.reply('🔮 Simulating 1,000 years…');
  return ctx.reply(require('./src/timeMachine').report(cfg, store), HTML);
});

// « Tiroir » des comptes : tous les comptes simulés, un bouton par compte
bot.command(['comptes', 'accounts', 'tiroir'], async (ctx) => {
  try {
    await sendPanel(ctx.api, ctx.chat.id, cfg, store, { view: 'a', marketId: 'gold', extra: ctx.message?.message_thread_id ? { message_thread_id: ctx.message.message_thread_id } : {} });
  } catch (err) {
    await ctx.reply(`❌ ${esc(err.message)}`);
  }
});

bot.command(['financer', 'fund'], (ctx) => ctx.reply(require('./src/ftmoAccount').financerReport(cfg, store, ctx.match), HTML));
// Portefeuille perso simulé (50 % monde, 10 % or, 40 % stratégies du bot)
bot.command(['portefeuille', 'myportfolio'], (ctx) => ctx.reply(require('./src/personalPortfolio').report(cfg, store), HTML));
// Bilan du matin à la demande : /brief
bot.command(['brief', 'matin'], (ctx) => ctx.reply(require('./src/weekly').morningBrief(cfg, store) || 'No active account.', HTML));
// Test paper du trader LLM (NVIDIA) : /llm
bot.command(['crypto', 'cx'], (ctx) => ctx.reply(cryptoReport(), HTML));
function cryptoReport() {
  const v = require('./src/cryptoAcct').view(store);
  if (!cfg.cryptoAcct) return 'Crypto account is off (CRYPTO_ACCT=0).';
  if (!v) return '🪙 Crypto account (€100): waiting for its first pass.';
  const s = (x) => `${x < 0 ? '−' : '+'}€${Math.abs(x).toFixed(2)}`;
  const last = v.closed.slice(-5).reverse().map((t) => `• ${t.coin} ${t.side} ${t.R >= 0 ? '+' : ''}${t.R.toFixed(2)} R (${s(t.pnl)}), ${t.reason}`);
  return [`🪙 <b>Crypto account</b> · €${v.value.toFixed(2)} (start €${v.start}, ${s(v.value - v.start)})`, '4h breakout (both ways) + 20-day trend (buys) on 11 coins, 24/7 · own green light',
    `Open (${v.open.length}): ${v.open.map((p) => `${p.coin} ${p.side} ${s(p.unrealized)}`).join(', ') || 'none'}`,
    `Closed: ${v.closed.length} · refused by the green light: ${v.refused.length}`, ...(last.length ? ['Last trades:', ...last] : []),
    ...(v.props || []).flatMap((x) => {
      const u = (n) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
      return ['', `🏦 <b>${x.label}</b> · ${u(x.value)} (floor ${u(x.floor)}${x.target ? `, target ${u(x.cap + x.target)}` : ''}) · ${x.open} open`,
        x.phase === 'eval' ? `attempt #${x.attempt} · passed ${x.passes} · lost ${x.fails} · fees ${u(x.cost)}` : `account #${x.attempt} · ${x.payouts} payouts (${u(x.paid)}) · lost ${x.fails} · fees ${u(x.cost)}`];
    })].join('\n');
}

// Comptes « vote » (src/votes.js) : votes du moment, positions, argent des plans
bot.command(['vote', 'votes'], (ctx) => ctx.reply(require('./src/votes').report(cfg, store, store.loadJson(marketById(cfg, 'nas100').file, {}).lastPrice || null), HTML));

bot.command('llm', (ctx) => ctx.reply(require('./src/llmTrader').report(cfg, store), HTML));
// /llmday : rapport du jour de l'IA (preuves chiffrées, modèles comparés)
bot.command('llmday', (ctx) => ctx.reply(require('./src/llmTrader').dayReportNow(cfg, store), HTML));
// /llmkey nvapi-… : enregistre la clé NVIDIA (message effacé aussitôt), /llmkey off|on|delete
bot.command('llmkey', async (ctx) => {
  const arg = (ctx.message?.text || '').replace(/^\/llmkey(@\w+)?\s*/i, '');
  let deleted = !arg;
  if (arg) { try { await ctx.deleteMessage(); deleted = true; } catch { /* pas le droit de supprimer dans ce groupe */ } }
  const extra = ctx.message?.message_thread_id ? { message_thread_id: ctx.message.message_thread_id } : {};
  if (/^(test|speed|speedtest|models?)$/i.test(arg.trim())) { // longs : réponse immédiate puis résultat en arrière-plan (ne bloque pas les autres commandes)
    ctx.api.sendMessage(ctx.chat.id, '⏳ Working on it… (up to about 40 seconds)', extra).catch(() => {});
    require('./src/llmTrader').setKey(cfg, store, arg).then((t) => ctx.api.sendMessage(ctx.chat.id, t, { parse_mode: 'HTML', ...extra })).catch((e) => ctx.api.sendMessage(ctx.chat.id, `❌ ${esc(String(e.message).slice(0, 150))}`, extra).catch(() => {}));
    return;
  }
  require('./src/llmTrader').setKey(cfg, store, arg).then((out) => ctx.api.sendMessage(ctx.chat.id, out + (deleted ? '' : '\n⚠️ I could not delete your message: delete it yourself.'), { parse_mode: 'HTML', ...extra })).catch(() => {});
});
// /llmclose [BTC|ETH|SOL] : ferme à la main les positions papier de l'IA, au cours du marché (admin)
bot.command('llmclose', async (ctx) => {
  if (llmBusy) return ctx.reply('⏳ The AI is in the middle of a pass: try again in a few seconds.');
  llmBusy = true;
  try { await ctx.reply(await require('./src/llmTrader').closeManual(cfg, store, ctx.match), HTML); }
  catch (e) { await ctx.reply(`❌ ${String(e.message || e)}`); }
  finally { llmBusy = false; }
});
// /llmreplay [jours] : rejoue l'IA sur le passé (admin, en arrière-plan)
bot.command('llmreplay', (ctx) => {
  const extra = ctx.message?.message_thread_id ? { message_thread_id: ctx.message.message_thread_id } : {};
  ctx.api.sendMessage(ctx.chat.id, '⏳ Replaying the AI on the past… this can take several minutes. I will post the result here.', extra).catch(() => {});
  require('./src/llmTrader').replay(cfg, store, parseInt(ctx.match, 10) || 2).then((t) => ctx.api.sendMessage(ctx.chat.id, t, { parse_mode: 'HTML', ...extra })).catch((e) => ctx.api.sendMessage(ctx.chat.id, `❌ ${esc(String(e.message).slice(0, 150))}`, extra).catch(() => {}));
});
// /plan : où en est chaque compte et quoi faire
bot.command('plan', (ctx) => ctx.reply(require('./src/weekly').planText(cfg, store), HTML));
// /ask <question> : l'IA répond avec les vraies données du bot
bot.command('ask', async (ctx) => {
  const q = (ctx.message?.text || '').replace(/^\/ask(@\w+)?\s*/i, '');
  const extra = ctx.message?.message_thread_id ? { message_thread_id: ctx.message.message_thread_id } : {};
  if (q) ctx.api.sendChatAction(ctx.chat.id, 'typing', extra).catch(() => {});
  // en arrière-plan : un modèle lent ne bloque pas les autres commandes du bot
  require('./src/llmTrader').askAbout(cfg, store, q).then((t) => ctx.api.sendMessage(ctx.chat.id, t, { parse_mode: 'HTML', ...extra })).catch(() => {});
});
// /llmstrat : stratégies données au trader LLM
// IA bourse (or, Nasdaq 100, S&P 500, NVDA, TSLA, AAPL) : /llmstocks (état), /llmstocks off|on, /llmstocks close [NVDA|all], /llmstocks day
bot.command('llmstocks', async (ctx) => {
  const L = require('./src/llmTrader'), S = require('./src/llmStocks'), arg = String(ctx.match || '').trim();
  const sc = { ...S.stocksCfg(cfg) }; sc.llmAfter = { ...sc.llmAfter, llmTrader: stocksOn() };
  if (/^(off|on)$/i.test(arg)) { store.saveJson('llm-stocks-on.json', { on: /^on$/i.test(arg) }); return ctx.reply(/^on$/i.test(arg) ? '📈 AI stocks <b>on</b> (asks the model only while the market is open).' : '📈 AI stocks <b>stopped</b> (open positions keep their stops and are still closed before the market close).', HTML); }
  if (/^close/i.test(arg)) { try { return ctx.reply(await L.closeManual(sc, store, arg.replace(/^close\s*/i, '')), HTML); } catch (e) { return ctx.reply(`❌ ${esc(String(e.message).slice(0, 150))}`); } }
  if (/^day$/i.test(arg)) return ctx.reply(L.dayReportNow(sc, store), HTML);
  return ctx.reply(L.report(sc, store), HTML);
});
bot.command('llmstrat', (ctx) => ctx.reply(require('./src/llmTrader').userStrat(cfg, store, (ctx.message?.text || '').replace(/^\/llmstrat(@\w+)?\s*/i, '')), HTML));
// Statistiques du jour en image : /today (/stats, /aujourdhui)
bot.command(['today', 'stats', 'aujourdhui'], (ctx) => { // en arrière-plan : le texte de l'IA peut être lent
  (async () => {
  try {
    const { todayReport } = require('./src/todayReport');
    const { fitCaption } = require('./src/interactive');
    const r = todayReport(cfg, store);
    const extra = ctx.message?.message_thread_id ? { message_thread_id: ctx.message.message_thread_id } : {};
    const plain = /^\s*plain\b/i.test(ctx.match || '');
    const caption = fitCaption((plain ? r.caption : await require('./src/todayReport').aiCaption(cfg, store, r)).split('\n'));
    const keyboard = { inline_keyboard: [[{ text: '🗂 All accounts', callback_data: 'm:a:g' }], ...(cfg.siteUrl ? [[{ text: '🖥 Live interface', url: `${cfg.siteUrl}/#bot` }]] : [])] };
    if (r.png) await ctx.api.sendPhoto(ctx.chat.id, new InputFile(r.png, 'today.png'), { caption, parse_mode: 'HTML', reply_markup: keyboard, ...extra });
    else await ctx.reply(caption, HTML);
  } catch (err) {
    await ctx.reply(`❌ ${esc(err.message)}`);
  }
  })().catch(() => {});
});

// PnL du jour des comptes simulés : /pnl [ftmo|lucid] [jours]
bot.command(['pnl', 'jour', 'daily'], (ctx) => ctx.reply(require('./src/ftmoAccount').dailyReport(cfg, store, ctx.match), HTML));
// Remise à zéro des comptes simulés en gardant les stats (admin) : /reset, /reset ftmo, /reset lucid (+ « ok » pour confirmer)
bot.command('reset', (ctx) => ctx.reply(require('./src/ftmoAccount').resetReport(cfg, store, ctx.match), HTML));

// Adaptation automatique (admin) : /adapt (état), /adapt now (revue tout de suite), /adapt reset (retour à l'origine)
bot.command('adapt', async (ctx) => {
  const ad = require('./src/adapt');
  if (!cfg.autoAdapt) return ctx.reply('Automatic adaptation is off (AUTO_ADAPT=0 in the .env).');
  const arg = (ctx.match || '').trim().toLowerCase();
  if (arg === 'reset') {
    ad.reset(cfg, store);
    return ctx.reply('🧠 Adaptation reset: original AI, all weights at × 1, no candidate promoted.');
  }
  if (arg === 'now') return ctx.reply(ad.weeklyReview(cfg, store).text, HTML);
  const st = ad.loadState(store);
  const w = Object.entries(st.weights || {}).filter(([, v]) => v !== 1).map(([k, v]) => `• <code>${esc(k)}</code> ${v === 0 ? 'suspended' : `× ${v}`}`);
  const sc = ad.aiScore(ad.labelSamples(store).length >= 0 ? store.loadJson('ai-samples.json', []) : [], require('./src/aiMarket').versionOf(cfg));
  const g = (x) => (x.n ? `${x.n} signals, ${x.winPct}% winners, ${x.avgR >= 0 ? '+' : ''}${x.avgR} R on average` : 'none yet');
  const scoreLines = [`Judged signals stored: ${sc.judged} (closed: ${sc.closed}${ad.fixedAI(cfg) ? '' : '; the AI retrains from 150 closed signals'})`,
    `AI accepted: ${g(sc.accepted)} · AI would refuse: ${g(sc.refused)}`,
    ...(sc.closed ? [`By AI ${require('./src/aiMarket').versionOf(cfg) ? 'score' : 'probability'}: ${sc.bands.filter((b) => b.n).map((b) => `${b.p} → ${b.winPct}% winners (${b.n})`).join(' · ')}`] : [])];
  return ctx.reply(require('./src/htmlSplit').truncHtml([ad.summary(cfg, store), ...scoreLines, ...(w.length ? ['Learned weights:', ...w] : ['No weight changed yet.']), (st.promoted || []).length ? `Promoted candidates: ${st.promoted.map((k) => `<code>${esc(k)}</code>`).join(', ')}` : '', `Candidates under observation: ${cfg.adaptCandidates.map((k) => `<code>${esc(k)}</code>`).join(', ')}`].filter(Boolean).join('\n'), 4000), HTML);
});

// Simulation des stratégies sur l'historique des cours (ex-« /historique »)
bot.command('simulation', (ctx) => {
  const args = ctx.match.trim().toLowerCase().split(/\s+/);
  const marketId = marketArg(ctx.match);
  const minYear = marketId === 'nas100' ? 1987 : 2001;
  const asked = Number(args.find((a) => /^\d{4}$/.test(a)));
  const year = Math.min(Math.max(asked || (marketId === 'nas100' ? 2010 : 2021), minYear), new Date().getUTCFullYear() - 1);
  const m = marketById(cfg, marketId);
  return replyImage(ctx, () => historyChart(cfg, { marketId, fromYear: year }), `⏳ ${m.emoji} ${m.name}: simulation since ${year} (the first call downloads the history, up to ~1 min)…`);
});

// Liste longue : plusieurs messages, coupés entre deux lignes (jamais au milieu d'une balise HTML)
bot.command('strategies', async (ctx) => {
  const text = activeMarkets(cfg)
    .map((m) => `<b>${m.emoji} ${esc(m.name)}</b>\n\n` + selectStrategies(m.strategies)
      .map((s) => `<b>${esc(s.name)}</b> (<code>${s.id}</code> · ${s.tf || '1h'} candles)\n${esc(s.desc)}`)
      .join('\n\n'))
    .join('\n\n———\n\n');
  const parts = require('./src/htmlSplit').splitHtml(text, 4000);
  for (const p of parts.slice(0, 8)) await ctx.reply(p, HTML);
});

/* ---------- Jeu ---------- */

bot.command('ftmo', async (ctx) => {
  try {
    await sendPanel(ctx.api, ctx.chat.id, cfg, store, { view: 'f', marketId: marketArg(ctx.match) });
  } catch (err) {
    await ctx.reply(`❌ ${esc(err.message)}`);
  }
});

// Compte Lucid simulé (LucidFlex, micro-futures) : mêmes signaux que le compte FTMO, règles Lucid
bot.command('lucid', async (ctx) => {
  try {
    if (!require('./src/ftmoAccount').accountOf(cfg, 'lucid').enabled) return ctx.reply('The simulated Lucid account is off (LUCID=0 in the .env).');
    await sendPanel(ctx.api, ctx.chat.id, cfg, store, { view: 'f', marketId: 'gold', args: [/fund|financ/i.test(ctx.match || '') ? 'lf' : /comb|fus|merge|3/i.test(ctx.match || '') && require('./src/ftmoAccount').accountOf(cfg, 'lucid3').enabled ? 'l3' : /daily|journ|2/i.test(ctx.match || '') && require('./src/ftmoAccount').accountOf(cfg, 'lucid2').enabled ? 'l2' : 'l'] });
  } catch (err) {
    await ctx.reply(`❌ ${esc(err.message)}`);
  }
  return null;
});

bot.command(['jeu', 'game'], (ctx) => ctx.reply(game.status(), HTML));

bot.command(['classement', 'leaderboard', 'scores'], async (ctx) => {
  await ctx.replyWithPhoto(new InputFile(game.scoreboardImage(), 'classement.png'), { caption: '🏆 <b>Prediction leaderboard</b> · 1 point per correct answer', parse_mode: 'HTML' });
});

bot.command('pronostic', async (ctx) => {
  if (!cfg.channelId) return ctx.reply('❌ TELEGRAM_CHANNEL_ID is not set in the .env.');
  if (game.load().round) return ctx.reply('A round is already running (/game).');
  const ok = await game.open(Date.now()).catch((err) => ctx.reply(`❌ ${explainTelegramError(err)}`));
  if (ok === false) return ctx.reply('❌ Prices unavailable right now, try again after the bot’s next pass.');
  return null;
});

/* ---------- Administration ---------- */

bot.command('backtest', async (ctx) => {
  const days = Math.min(Math.max(Number(ctx.match.trim()) || 90, 20), 365);
  const wait = await ctx.reply(`⏳ Backtesting the strategies over ${days} days…`);
  try {
    const { hourly: candles, daily } = await fetchBacktestData(days);
    if (candles.length < 250) throw new Error('not enough history');
    const from = candles[0].c;
    const to = candles[candles.length - 1].c;
    const results = selectStrategies(cfg.goldStrategies).map((strategy) => {
      const r = backtest(strategy, candles, { size: cfg.goldSizeUsd, feePct: cfg.goldFeePct, daily });
      if (strategy.id === 'hold' && r.open) r.pnlUsd = cfg.goldSizeUsd * (to / r.open.entry - 1);
      return { strategy, r };
    });
    const txt = backtestMessage(results, { days, from, to, buyHold: (to / from - 1) * 100 }, cfg);
    await ctx.api.editMessageText(ctx.chat.id, wait.message_id, txt, HTML);
  } catch (err) {
    await ctx.api.editMessageText(ctx.chat.id, wait.message_id, `❌ Backtest failed: ${esc(err.message)}`);
  }
});

bot.command('bilan', async (ctx) => {
  if (!cfg.channelId) return ctx.reply('❌ TELEGRAM_CHANNEL_ID is not set in the .env.');
  try {
    for (const m of activeMarkets(cfg)) await channel.sendText(portfolio(cfg, store, m.id), { reply_markup: summaryKeyboard(m.id) });
    channel.markSummary();
    await ctx.reply('✅ Report posted to the channel.');
  } catch (err) {
    await ctx.reply(`❌ ${explainTelegramError(err)}`);
  }
});

bot.command('testcanal', async (ctx) => {
  if (!cfg.channelId) return ctx.reply('❌ TELEGRAM_CHANNEL_ID is not set in the .env.');
  try {
    await channel.sendText('✅ <b>Test</b>: the bot can post here (FTMO and Lucid account buys / sells).');
    await ctx.reply(`✅ Test message posted to the group.\n${esc(channel.status())}${paused ? '\n⏸ Posts paused: /resume to restart them.' : ''}${cfg.ftmoTradeMessages === false ? '\n⚠️ FTMO_TRADE_MESSAGES=0: trades are not posted.' : ''}`);
  } catch (err) {
    await ctx.reply(`❌ ${esc(explainTelegramError(err))}\n${esc(channel.status())}`);
  }
});

bot.command('settings', (ctx) =>
  ctx.reply(
    [
      '<b>⚙️ Settings</b>',
      ...activeMarkets(cfg).map((m) =>
        `${m.emoji} ${esc(m.name)}: ${selectStrategies(m.strategies).map((s) => s.id).join(', ')} · $${m.startCapital} at the start, ${m.positionPct}% of capital per trade · fees ${m.feePct}%/side${m.financingPct ? ` · financing ${m.financingPct}%/yr` : ''}`),
      `Check every ${cfg.checkIntervalMin} min`,
      `Channel report: ${cfg.summaryHours > 0 ? `every ${cfg.summaryHours} h` : 'off'} · chart: ${cfg.chartHours > 0 ? `every ${cfg.chartHours} h` : 'off'}`,
      `Game: ${cfg.gameEnabled ? `every weekday at ${cfg.gameHourUtc}:00 UTC, ${cfg.gameVoteHours} h to vote` : 'off'}`,
      `Channel: ${cfg.channelId ? esc(cfg.channelId) : 'not set'} · posts ${paused ? '⏸ paused' : '▶️ on'}`,
    ].join('\n'),
    HTML,
  ),
);

bot.command('pause', (ctx) => {
  paused = true;
  store.setMeta("paused", true);
  return ctx.reply('⏸ Channel posts paused (paper trading continues).');
});

bot.command('resume', (ctx) => {
  paused = false;
  store.setMeta("paused", false);
  return ctx.reply('▶️ Channel posts resumed.');
});

bot.catch((err) => console.error('[bot] erreur :', err.error || err));

/* ------------------------------------------------------------------ */
/* Démarrage                                                           */
/* ------------------------------------------------------------------ */

/** Version déployée (commit git si le dossier .git est là). */
function version() {
  return require('./src/version').version();
}

/** Appel Telegram du démarrage, limité dans le temps (le bot ne reste jamais bloqué en silence). */
const step = (label, p, ms = 20_000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} : pas de réponse de Telegram après ${ms / 1000} s`)), ms))]);

// Chargé par la boucle de test (selftest.js) : rien ne démarre, le bot est seulement exporté
module.exports = { bot, store, channel, tick, cfg, game, setPaused: (v) => { paused = !!v; } };

if (require.main === module || global.botReloaded) start();

function start() {
// Erreur non rattrapée dans une tâche de fond : notée, le bot continue. Erreur qui casse tout : notée, arrêt, et la surveillance relance.
process.on('unhandledRejection', (err) => console.error('[bot] erreur non rattrapée :', life.error(err)));
process.on('uncaughtException', (err) => { console.error('[bot] erreur fatale :', life.error(err, true), err?.stack || ''); process.exit(1); });
if (process.env.BOT_CHILD) process.on('disconnect', () => { life.bye(); process.exit(0); }); // surveillance arrêtée : jamais deux bots en même temps
const down = life.start({ store, version: version(), secret: cfg.telegramToken });
const filming = require('./src/tradeReel').recover(store, version());
if (down) console.warn(`[bot] arrêt imprévu de ${down.min} min (${down.why}${down.doing ? `, pendant : ${down.doing}` : ''}${filming ? ', vidéo en préparation' : ''}${down.error ? `, ${down.error}` : ''})`);
console.log(`Démarrage du bot (version ${version()}, commit ${require('./src/version').commit()}, Node ${process.version}) · IA validatrice : ${cfg.ftmoAi} · risque : ${cfg.ftmoSizing}`);

(async () => {
  console.log('… connexion à Telegram');
  await step('commandes du menu', bot.api.setMyCommands([
    { command: 'menu', description: '🎛 Interactive panel (Nasdaq; /menu gold for gold)' },
    { command: 'chart', description: '🕯 Candlestick chart: /chart (Nasdaq) · /chart gold' },
    { command: 'crypto', description: '🪙 Crypto account (€100, 24/7, own green light)' },
    { command: 'accounts', description: '🗂 All simulated accounts at a glance (FTMO, Lucid, other prop firms)' },
    { command: 'ftmo', description: '🏦 Simulated FTMO accounts: /ftmo (Nasdaq) · /ftmo gold' },
    { command: 'lucid', description: '🟣 Lucid accounts: /lucid (intraday) · /lucid daily · /lucid combined · /lucid funded' },
    { command: 'vote', description: '🗳 Vote accounts (LucidDaily 50K, FTMO 200K): 12 strategies, positions' },
    { command: 'today', description: '📊 Today\'s stats of every account in one image' },
    { command: 'pnl', description: '📅 Daily PnL: /pnl · /pnl lucid · /pnl 30 (days)' },
    { command: 'myportfolio', description: '💼 Simulated personal portfolio (world, gold, bot strategies)' },
    { command: 'timemachine', description: '🔮 Odds of passing the current challenge (1,000 simulated years)' },
    { command: 'fund', description: '🏦 Switch the simulated accounts to funded (admin)' },
    { command: 'reset', description: '♻️ Reset the simulated accounts, stats kept (admin)' },
    { command: 'interface', description: '🖥 Live interface (charts, FTMO / Lucid accounts)' },
    { command: 'video', description: '🎬 PnL video of a trade (background of your choice)' },
    { command: 'brief', description: '☀️ Morning brief: accounts needing attention' },
    { command: 'llm', description: '🧠 LLM trader test (BTC/ETH/SOL, NVIDIA)' },
    { command: 'llmstocks', description: '📈 AI stocks test (gold, indices, NVDA/TSLA/AAPL)' },
    { command: 'llmday', description: '📋 AI daily report: results vs benchmarks, models' },
    { command: 'llmreplay', description: '⏪ Replay the AI on the past: /llmreplay 2' },
    { command: 'plan', description: '🧭 Plan: what to do with each account' },
    { command: 'ask', description: '🧠 Ask the AI about the bot: /ask why is Bulenox losing?' },
    { command: 'llmstrat', description: '🧠 Give the LLM trader a strategy to test' },
    { command: 'llmkey', description: '🔑 Set the NVIDIA API key: /llmkey nvapi-…' },
    { command: 'version', description: '🔖 Bot version in service' },
    { command: 'game', description: '🎯 Daily prediction' },
    { command: 'leaderboard', description: '🏆 Player leaderboard' },
    { command: 'nasdaq', description: 'Nasdaq 100 report' },
    { command: 'sp500', description: 'S&P 500 report' },
    { command: 'eurusd', description: 'EUR/USD report (trial)' },
    { command: 'gold', description: 'Gold report' },
    { command: 'portfolio', description: 'Portfolio evolution charts' },
    { command: 'history', description: 'Trade history: /history gold · /history ftmo' },
    { command: 'simulation', description: 'Simulation: /simulation 2010 (Nasdaq) · /simulation gold 2001' },
    { command: 'strategies', description: 'How each strategy works' },
  ])).catch((err) => {
    if (err.error_code === 401) throw err; // token invalide : inutile de continuer
    console.warn(`⚠️ ${err.message} (on continue)`);
  });
  // Bouton du menu Telegram : liste des commandes (remplace l'ancien bouton « 📊 App »)
  await step('bouton du menu', bot.api.setChatMenuButton({ menu_button: { type: 'commands' } })).catch(() => {});
  console.log('… vérification du groupe');
  await step('vérification du groupe', channel.check()).catch((err) => console.warn(`⚠️ ${err.message} (on continue)`));
  // Serveur réinitialisé (dossier de données vide) : restauration automatique de la dernière sauvegarde
  if (cfg.backupRestore !== false && require('./src/backup').looksEmpty(cfg)) {
    console.log('… dossier de données vide : restauration de la dernière sauvegarde');
    const r = await require('./src/backup').restoreBackup(cfg);
    if (r.ok) { store.meta = JSON.parse(require('fs').readFileSync(store.metaFile, 'utf8') || '{}'); console.log(`✅ Sauvegarde du ${new Date(r.at).toISOString().slice(0, 16)} restaurée (${r.restored} fichiers, ${r.version})`); }
    else console.log(`(pas de restauration : ${r.error})`);
  }
  const note = life.stopMessage(down, { video: !!filming });
  if (note) for (const id of dmTargets()) await step('message après un arrêt', bot.api.sendMessage(id, note, { parse_mode: 'HTML' })).catch((err) => console.warn(`⚠️ ${err.message} (on continue)`));
  console.log('… premier passage sur les marchés (20 à 60 s)');

  // Stratégies de scalp (bougies 1 / 5 min) actives : vérification chaque minute pour entrer à la clôture de la bougie
  const { tfOf } = require('./src/strategies');
  const scalp = activeMarkets(cfg).some((m) => selectStrategies(m.strategies).some((s) => ['1m', '5m', '15m'].includes(tfOf(s))));
  const every = scalp ? Math.min(cfg.checkIntervalMin, 1) : cfg.checkIntervalMin;
  require('./src/ticker').every(every * 60_000, tick);

  listen();
})().catch((err) => {
  console.error(`❌ Démarrage impossible : ${explainTelegramError(err)}`);
  life.error(err, true);
  process.exit(err.error_code === 401 ? FATAL : 1);
});

// Arrêt demandé : le passage en cours se termine (10 s au plus), pour ne pas couper entre un signal et les comptes qui le suivent
let leaving = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
  if (leaving) return;
  leaving = true;
  life.bye();
  setTimeout(() => process.exit(0), 12_000);
  Promise.race([running, new Promise((r) => setTimeout(r, 10_000))]).then(() => { life.bye(); return bot.stop(); }).catch(() => {}).finally(() => process.exit(0));
});

/** Commandes et boutons : un refus de Telegram (409 : ancienne copie du bot pas encore arrêtée) n'arrête plus le bot, nouvel essai un peu plus tard. */
async function listen() {
  while (!leaving) {
    try {
      await bot.start({ onStart: (me) => console.log(`Bot @${me.username} démarré.`) });
      return;
    } catch (err) {
      console.error(`[bot] écoute de Telegram arrêtée : ${life.error(err)}`);
      await bot.stop().catch(() => {}); // la librairie se croit encore en marche
      await new Promise((r) => setTimeout(r, err.error_code === 401 ? 300_000 : 15_000));
    }
  }
}
}
