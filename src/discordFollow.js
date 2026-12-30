/**
 * Suivi des calls postés sur Discord (22/12/2026, demande de zig). Cinq choses, en anglais :
 *   1. clôture : « TP hit », « SL hit » ou « Closed », avec le prix de sortie et un lien vers le call (jamais de gain en dollars) ;
 *      un webhook ne peut pas répondre à un message, d'où le lien ;
 *   2. jour sans call : un mot dans chaque salon de signaux après la séance de New York (jours ouvrés, hors jour férié) ;
 *   3. bilan de la semaine dans le salon pnl (DISCORD_WEBHOOK_PNL), le vendredi après la clôture : gagnants ET perdants, en R ;
 *   4. palmarès dans le salon pnl (22/12/2026) : UN message, modifié à chaque call terminé, gagnants ET perdants depuis le début ;
 *   5. le journal des calls (meta discordCalls) sur lequel tout repose : un call n'y est « ok » que si Discord l'a accepté.
 * Rien ne part sans webhook. L'adresse d'un webhook est un secret : .env seulement, jamais dans un journal.
 */
const { nyParts, offsetSec } = require('./nytime');

const KEEP = 1500; // calls gardés dans le journal ; le palmarès compte dessus : à 2 calls par jour, plus de deux ans
const LATE = 12 * 3600; // s : une clôture plus vieille n'est plus annoncée (panne longue), elle compte quand même dans le bilan
const QUIET_FROM = 16 * 60 + 15, QUIET_TO = 20 * 60; // min, New York : « pas de call aujourd'hui »
const SEEN_BY = 10 * 60; // min, New York : le bot doit tourner depuis cette heure-là pour pouvoir dire qu'il n'y a rien eu
const RECAP_FROM = 16 * 60 + 30; // min, New York, vendredi (puis samedi et dimanche si le bot était arrêté)
const FOOT = { text: 'Simulated accounts · no real money · not financial advice' };
const px = (v) => (Math.abs(v) < 10 ? Number(v).toFixed(4) : Number(v).toFixed(2));
const rTxt = (r) => `${r < 0 ? '-' : '+'}${Math.abs(r).toFixed(2)}R`;
const keyOf = (p) => `${p.market}:${p.sid}:${p.entryT}`;
const load = (store) => (store.getMeta('discordCalls') || []).map((c) => ({ ...c }));
const save = (store, list) => store.setMeta('discordCalls', list.slice(-KEEP));
/**
 * Clôture propre à UN compte (toutes celles de closeAll dans src/ftmoAccount.js, plus la stratégie retirée) : le trade continue
 * peut-être sur les autres. 30/12/2026 : « daily loss limit … day over » manquait, et deux calls Silver finis au TP (23 et 29/12)
 * ont été annoncés « Closed » en perte. Tout nouveau motif de closeAll doit être reconnu ici (test/discordFollow.test.js le vérifie).
 */
const OWN_RULE = / rule$|daily loss limit|^day locked at|^step target reached|^reset|^flat for US news|^strategy removed/;

/** Note un call qui part (avant l'envoi). accounts : comptes qui ont pris ce trade. */
function noteOpen(store, p, accounts) {
  const list = load(store);
  if (list.some((c) => c.k === keyOf(p))) return;
  if (!store.getMeta('discordLogStart')) store.setMeta('discordLogStart', p.entryT);
  const tp = Number.isFinite(p.tp0) ? p.tp0 : Number.isFinite(p.tp) ? p.tp : null;
  list.push({ k: keyOf(p), market: p.market, side: p.side, entry: p.entry, sl: p.sl, tp, t: p.entryT, acc: accounts, ok: false });
  save(store, list);
}

/** Discord a accepté le call : numéro du message et du salon, pour le lien. */
function noteSent(store, p, msg) {
  const list = load(store), c = list.find((x) => x.k === keyOf(p));
  if (!c) return;
  c.ok = true;
  if (msg && msg.id) { c.id = msg.id; c.ch = msg.channel_id; }
  save(store, list);
}

/** Ce call est aussi parti dans le salon gratuit : sa clôture y sera annoncée. */
function noteFree(store, p, msg) {
  const list = load(store), c = list.find((x) => x.k === keyOf(p));
  if (!c) return;
  c.free = { id: msg?.id || '', ch: msg?.channel_id || '' };
  save(store, list);
}

/** Note les clôtures parmi les événements des comptes ([{ type, p, account }]). Appelé même quand les messages sont en pause. */
function noteCloses(store, items) {
  const list = load(store);
  let n = 0;
  for (const { type, p, account } of items) {
    if (type !== 'trade' || !p || /^partial/.test(p.reason || '')) continue;
    const c = list.find((x) => x.k === keyOf(p));
    if (!c || c.end || !(c.acc || []).includes(account)) continue;
    if (OWN_RULE.test(p.reason || '')) {
      c.acc = c.acc.filter((a) => a !== account); n++;
      if (c.acc.length) continue;
    }
    // Position recalée quand la source des cours change : la sortie est ramenée à l'échelle du prix annoncé dans le call
    const move = p.exit - p.entry, dir = c.side === 'long' ? 1 : -1, risk = Math.abs(c.entry - c.sl);
    c.exit = c.entry + move;
    c.r = risk > 0 ? Math.round((dir * move / risk) * 100) / 100 : 0;
    c.why = /^take profit/.test(p.reason || '') ? 'tp' : /^(stop loss|trailing stop)/.test(p.reason || '') && c.r <= -0.9 ? 'sl' : 'closed';
    c.end = p.exitT || Math.floor(Date.now() / 1000);
    n++;
  }
  if (n) save(store, list);
}

/**
 * Corrige UNE fois les calls notés « closed » à cause de la limite d'un seul compte (avant la v6.108) : la vraie fin du trade est
 * dans l'historique des comptes qui l'ont gardé. trades : [{ acct, t }] de buildTrades (src/livePush.js). Le palmarès de pnl se met
 * à jour ensuite tout seul ; rien n'est renvoyé dans les salons. Retourne le nombre de calls corrigés.
 */
function repairCloses(store, trades) {
  if (store.getMeta('discordRepair108')) return 0;
  const list = load(store);
  let n = 0;
  for (const c of list) {
    if (c.why !== 'closed') continue;
    const t = trades.map((x) => x.t).find((x) => keyOf(x) === c.k && /^(take profit|stop loss)/.test(x.reason || ''));
    if (!t) continue;
    const move = t.exit - t.entry, risk = Math.abs(c.entry - c.sl); // écart entrée → sortie : le même à l'échelle du site et à celle du call
    if (!(risk > 0) || !Number.isFinite(move)) continue;
    c.exit = c.entry + move;
    c.r = Math.round(((c.side === 'long' ? 1 : -1) * move / risk) * 100) / 100;
    c.why = /^take profit/.test(t.reason) ? 'tp' : 'sl';
    c.end = t.exitT;
    n++;
  }
  if (n) save(store, list);
  store.setMeta('discordRepair108', Math.floor(Date.now() / 1000));
  return n;
}

const label = (cfg, c) => `${c.side === 'long' ? 'BUY' : 'SELL'} · ${require('./discord').mname(cfg, c.market)}`;
const WHY = { tp: ['✅ TP hit', 0x22c55e], sl: ['🛑 SL hit', 0xef4444], closed: ['🔔 Closed', 0x64748b] };

/** Message de clôture. Mention du rôle seulement pour une sortie avant TP / SL : là, un membre doit agir lui-même. */
function closeMessage(cfg, c, at = c, free = false) {
  const [title, color] = WHY[c.why], link = at.id && at.ch && cfg.discordGuild ? `https://discord.com/channels/${cfg.discordGuild}/${at.ch}/${at.id}` : '';
  return {
    ...(c.why === 'closed' && !free ? require('./discord').ping(cfg) : { allowed_mentions: { parse: [] } }),
    embeds: [{
      title: `${title} · ${label(cfg, c)}`, color,
      description: `${c.why === 'closed' ? 'We are out of this trade at' : 'Exit'} **$${px(c.exit)}** (entry $${px(c.entry)})${link ? `\n[See the call](${link})` : ''}`,
    }],
  };
}

/** Un call est-il parti ce jour-là (New York) ? discordSent couvre aussi les calls d'avant ce journal. */
function calledOn(store, day) {
  const sent = (store.getMeta('discordSent') || []).filter((k) => k[0] === 'o').map((k) => Number(k.split(':').pop()));
  return [...sent, ...load(store).map((c) => c.t)].some((t) => Number.isFinite(t) && t > 0 && nyParts(t).day === day);
}

/** Minuit (New York) du lundi de la semaine de t. */
function mondayOf(t) {
  const back = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[nyParts(t).weekday];
  const local = t + offsetSec(t);
  return local - (local % 86400) - back * 86400 - offsetSec(t);
}
const dateTxt = (t) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });

/** Bilan : calls TERMINÉS depuis le bilan précédent (chaque call compté une seule fois), et ceux encore ouverts. null si rien. */
function recapMessage(cfg, store, now) {
  const from = Math.max(store.getMeta('discordRecapAt') || mondayOf(now), store.getMeta('discordLogStart') || 0);
  const list = load(store).filter((c) => c.ok), done = list.filter((c) => c.end > from && c.end <= now).sort((a, b) => a.t - b.t);
  const open = list.filter((c) => !c.end).length;
  if (!done.length) return null;
  const n = (w) => done.filter((c) => c.why === w).length, total = done.reduce((a, c) => a + c.r, 0);
  const lines = done.slice(-25).map((c) => `${{ tp: '✅', sl: '🛑', closed: '🔔' }[c.why]} ${dateTxt(c.t)} · ${label(cfg, c)} · **${rTxt(c.r)}**`);
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      title: `📊 Weekly recap · ${dateTxt(from)} – ${dateTxt(now)}`,
      color: total >= 0 ? 0x22c55e : 0xef4444,
      description: lines.join('\n'),
      fields: [
        { name: 'Finished calls', value: `${done.length}`, inline: true },
        { name: 'TP / SL / closed early', value: `${n('tp')} / ${n('sl')} / ${n('closed')}`, inline: true },
        { name: 'Total', value: `**${rTxt(total)}**`, inline: true },
        ...(open ? [{ name: 'Still open', value: `${open} (counted when finished)`, inline: true }] : []),
        { name: 'What is R?', value: '1R = the distance from entry to SL. Before fees and slippage.', inline: false },
      ],
      footer: FOOT,
    }],
  };
}

/** Palmarès : tous les calls terminés depuis le début du journal, pertes comprises. */
function boardMessage(cfg, store) {
  const list = load(store).filter((c) => c.ok), done = list.filter((c) => c.end).sort((a, b) => a.end - b.end);
  const wins = done.filter((c) => c.r > 0).length, losses = done.filter((c) => c.r < 0).length, flat = done.length - wins - losses;
  const total = done.reduce((a, c) => a + c.r, 0), open = list.length - done.length;
  const lines = done.slice(-10).reverse().map((c) => `${{ tp: '✅', sl: '🛑', closed: '🔔' }[c.why]} ${dateTxt(c.t)} · ${label(cfg, c)} · **${rTxt(c.r)}**`);
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      title: '🏆 Track record', color: !done.length ? 0x64748b : total >= 0 ? 0x22c55e : 0xef4444,
      description: done.length ? `Every finished call since ${dateTxt(Math.min(...done.map((c) => c.t)))}, winners and losers.\n\n**Last calls**\n${lines.join('\n')}`
        : 'Every finished call will be counted here, winners and losers. No finished call yet.',
      fields: done.length ? [
        { name: 'Finished calls', value: `${done.length}`, inline: true },
        { name: 'Won / lost', value: `${wins} / ${losses}${flat ? ` (${flat} flat)` : ''}`, inline: true },
        { name: 'Win rate', value: `${Math.round((wins / done.length) * 100)}%`, inline: true },
        { name: 'Total', value: `**${rTxt(total)}**`, inline: true },
        ...(open ? [{ name: 'Still open', value: `${open}`, inline: true }] : []),
        { name: 'What is R?', value: '1R = the distance from entry to SL. Before fees and slippage. Past results do not predict future ones.', inline: false },
      ] : [],
      footer: FOOT,
    }],
  };
}

/** Met le palmarès à jour s'il a changé ; le recrée s'il a été supprimé. */
async function updateBoard(cfg, store, postFn) {
  const body = boardMessage(cfg, store), h = JSON.stringify(body), last = store.getMeta('discordBoard') || {};
  if (last.h === h) return 0;
  let id = last.id;
  if (id) {
    try { await postFn(cfg.discordPnlWebhook, body, null, { edit: id }); } catch (err) {
      if (!/^Discord 404/.test(err.message)) throw err;
      id = '';
    }
  }
  if (!id) id = (await postFn(cfg.discordPnlWebhook, body, null, { wait: true }))?.id || '';
  store.setMeta('discordBoard', { id, h });
  return 1;
}

const QUIET = { allowed_mentions: { parse: [] }, embeds: [{ title: '💤 No setup today', color: 0x64748b, description: 'No signal matched our rules in today\'s US session. No trade is better than a forced trade.' }] };

let running = false;
/** Un passage : clôtures à annoncer, jour sans call, bilan. Retourne le nombre de messages envoyés. */
async function tick(cfg, store, { now = Math.floor(Date.now() / 1000), postFn } = {}) {
  const D = require('./discord');
  if (running || !D.enabled(cfg)) return 0;
  running = true;
  let n = 0;
  const hooks = [...new Set([...Object.values(cfg.discordWebhooks || {}), cfg.discordWebhook, cfg.discordFreeWebhook, cfg.discordPnlWebhook].filter(Boolean))];
  const send = async (url, body) => { await (postFn || D.post)(url, body); n++; };
  const step = async (name, fn) => { // une étape en panne n'empêche pas les autres ; l'adresse d'un webhook n'est jamais écrite
    try { await fn(); } catch (err) { console.warn(`[discord] ${name} : ${hooks.reduce((s, h) => s.split(h).join('[webhook]'), String(err.message)).slice(0, 200)}`); }
  };
  try {
    const ny = nyParts(now), work = !['Sat', 'Sun'].includes(ny.weekday);
    if ((store.getMeta('discordDay') || {}).day !== ny.day) store.setMeta('discordDay', { day: ny.day, first: ny.min });

    for (const c of load(store).filter((x) => x.ok && x.end && !x.told && now - x.end < LATE)) {
      await step('clôture', async () => {
        const url = D.webhookFor(cfg, c.market);
        if (!url) return;
        await send(url, closeMessage(cfg, c));
        const list = load(store); list.find((x) => x.k === c.k).told = now; save(store, list);
      });
    }

    for (const c of load(store).filter((x) => x.free && x.end && !x.free.told && now - x.end < LATE)) {
      if (cfg.discordFreeWebhook) await step('clôture du call gratuit', async () => {
        await send(cfg.discordFreeWebhook, closeMessage(cfg, c, c.free, true));
        const list = load(store); list.find((x) => x.k === c.k).free.told = now; save(store, list);
      });
    }

    if (cfg.discordBoard && cfg.discordPnlWebhook) await step('palmarès', async () => { n += await updateBoard(cfg, store, postFn || D.post); });

    if (cfg.discordQuietDay && work && ny.min >= QUIET_FROM && ny.min < QUIET_TO && store.getMeta('discordQuiet') !== ny.day
      && store.getMeta('discordDay').first <= SEEN_BY && !calledOn(store, ny.day)) {
      const week = (store.loadJson('news-calendar.json', {}) || {}).week || [];
      const holiday = week.some((e) => e.impact === 'Holiday' && nyParts(e.t).day === ny.day);
      store.setMeta('discordQuiet', ny.day);
      if (!holiday) for (const url of hooks.filter((h) => h !== cfg.discordPnlWebhook)) await step('jour sans call', () => send(url, QUIET));
    }

    const recapTime = ny.weekday === 'Fri' ? ny.min >= RECAP_FROM : !work, week = nyParts(mondayOf(now)).day;
    if (cfg.discordPnlWebhook && recapTime && store.getMeta('discordRecap') !== week) {
      await step('bilan', async () => {
        const body = recapMessage(cfg, store, now);
        if (body) await send(cfg.discordPnlWebhook, body);
        if (body) { store.setMeta('discordRecap', week); store.setMeta('discordRecapAt', now); }
      });
    }
  } finally { running = false; }
  return n;
}

module.exports = { OWN_RULE, noteOpen, noteSent, noteFree, noteCloses, repairCloses, closeMessage, recapMessage, boardMessage, calledOn, mondayOf, tick };
