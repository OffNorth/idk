/**
 * Calls Discord (DISCORD_WEBHOOK_URL) : un message par signal pris par les comptes simulés, à l'ouverture : sens, entrée, SL, TP.
 * Les résultats (clôtures) ne partent plus depuis le 22/12/2026 (demande de zig) : DISCORD_RESULTS=1 les remet, DISCORD_REELS=1
 * remet la vidéo des trades gagnants. La suite d'un call (clôture, bilan de la semaine) est dans src/discordFollow.js. Un même signal copié sur plusieurs comptes n'est posté qu'une fois
 * (meta discordSent). Un salon par marché : DISCORD_WEBHOOK_NDX / _XAU / _XAG / _INDEX (cfg.discordWebhooks) ; un marché sans
 * webhook à lui part dans DISCORD_WEBHOOK_URL, ou nulle part s'il est vide. L'adresse du webhook est un secret : elle reste dans le .env du serveur, jamais dans le code.
 */
const NAMES = { nas100: 'Nasdaq 100', gold: 'Gold', silver: 'Silver', spx: 'S&P 500', dow: 'Dow Jones', russell: 'Russell 2000', oil: 'Crude oil', eurusd: 'EUR/USD' };
const FOOT = { text: 'Simulated accounts · no real money · not financial advice' };
const px = (v) => (v == null ? '—' : Math.abs(v) < 10 ? Number(v).toFixed(4) : Number(v).toFixed(2));
const usd = (v) => `${v < 0 ? '-' : '+'}$${Math.round(Math.abs(v)).toLocaleString('en-US')}`;
const mname = (cfg, id) => {
  try { const m = require('./markets').marketById(cfg, id); if (m) return `${m.emoji || ''} ${id === 'nas100' ? 'Nasdaq 100' : m.name}`.trim(); } catch { /* marché inconnu */ }
  return NAMES[id] || id;
};

/** Webhook du salon d'un marché ('' : rien à envoyer pour ce marché). */
const webhookFor = (cfg, market) => (cfg.discordWebhooks || {})[market] || cfg.discordWebhook || '';
/** Discord est-il réglé pour au moins un marché ? */
const enabled = (cfg) => !!(cfg.discordWebhook || Object.values(cfg.discordWebhooks || {}).some(Boolean));

/** Mention du rôle « Signals » (DISCORD_PING_ROLE) ; allowed_mentions : seul ce rôle peut sonner. Rien si le rôle n'est pas réglé. */
const ping = (cfg) => (cfg.discordPingRole ? { content: `<@&${cfg.discordPingRole}>`, allowed_mentions: { roles: [cfg.discordPingRole] } } : {});

/** Envoie un message. wait : Discord rend le message créé (son numéro sert au lien dans l'alerte de clôture). edit : numéro d'un message de ce webhook à modifier. */
async function post(url, body, file = null, { fetchFn = fetch, wait = false, edit = '' } = {}) {
  if (edit) url += `/messages/${edit}`;
  if (wait) url += '?wait=true';
  for (let i = 0; i < 3; i++) {
    let init;
    if (file) {
      const fd = new FormData();
      fd.append('payload_json', JSON.stringify(body));
      fd.append('files[0]', new Blob([file.data], { type: file.type }), file.name);
      init = { method: 'POST', body: fd };
    } else init = { method: edit ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    const r = await fetchFn(url, init);
    if (r.status === 429) { // limite de débit : on attend ce que Discord demande
      const j = await r.json().catch(() => ({}));
      await new Promise((ok) => setTimeout(ok, Math.min(10, j.retry_after || 2) * 1000));
      continue;
    }
    if (!r.ok) throw new Error(`Discord ${r.status}: ${(await r.text().catch(() => '')).slice(0, 160)}`);
    return wait ? r.json().catch(() => true) : true;
  }
  throw new Error('Discord: rate limited');
}

/** Écart d'un niveau avec l'entrée, en % signé : « -0.49% ». */
const gap = (entry, v) => `${v < entry ? '-' : '+'}${Math.abs((v / entry - 1) * 100).toFixed(2)}%`;
/** Entrée, SL, TP et ratio d'un call. L'objectif d'un compte est dans tp0 (src/ftmoAccount.js) ; sans objectif fixe, on le dit. */
// Pas de nom de stratégie dans un call (22/12/2026, zig) : « Nasdaq: … » s'affichait sous un call Silver, la stratégie étant réutilisée
function levels(p) {
  const tp = Number.isFinite(p.tp0) ? p.tp0 : Number.isFinite(p.tp) ? p.tp : null;
  const dir = p.side === 'long' ? 1 : -1, risk = (p.entry - p.sl) * dir, gain = tp === null ? 0 : (tp - p.entry) * dir;
  return [
    { name: '🎯 Entry', value: `**$${px(p.entry)}**`, inline: true },
    { name: '🛑 SL', value: `**$${px(p.sl)}**\n${gap(p.entry, p.sl)}`, inline: true },
    { name: '✅ TP', value: tp === null ? 'No fixed target\n(exit on signal)' : `**$${px(tp)}**\n${gap(p.entry, tp)}`, inline: true },
    ...(risk > 0 && gain > 0 ? [{ name: '⚖️ Risk / reward', value: `1 : ${(gain / risk).toFixed(1)}`, inline: false }] : []),
  ];
}

/**
 * Un seul call quand deux trades se ressemblent : même marché, même sens, à moins de cfg.discordMergeMin minutes d'écart
 * (ex. 17/12/2026 : le même achat Nasdaq avec deux objectifs selon le compte). Garde le TP le plus proche de l'entrée, celui
 * que le prix atteint en premier ; un call déjà parti n'est pas remplacé (meta discordRecent : dernier call par marché et sens).
 */
function mergeSimilar(cfg, store, items) {
  const win = (cfg.discordMergeMin || 0) * 60;
  if (!(win > 0)) return items;
  const recent = { ...(store.getMeta('discordRecent') || {}) }, kept = [];
  const dist = (p) => { const tp = Number.isFinite(p.tp0) ? p.tp0 : p.tp; return Number.isFinite(tp) ? Math.abs(tp - p.entry) : Infinity; };
  const opens = items.filter((x) => x.type === 'open' && webhookFor(cfg, x.p.market)).sort((a, b) => dist(a.p) - dist(b.p));
  for (const x of opens) {
    const k = `${x.p.market}:${x.p.side}`, last = recent[k];
    if (Number.isFinite(last) && Math.abs(x.p.entryT - last) < win) continue;
    recent[k] = x.p.entryT;
    kept.push(x);
  }
  if (kept.length) store.setMeta('discordRecent', recent);
  return [...kept, ...items.filter((x) => x.type !== 'open')];
}

/** Messages Discord pour une liste d'événements [{ type: 'open'|'trade', p, account }], un par signal : [clé, message, marché]. */
function buildCalls(cfg, items) {
  const groups = new Map();
  for (const it of items) {
    const p = it.p;
    if (!p || (it.type !== 'open' && it.type !== 'trade')) continue;
    const k = `${it.type === 'open' ? 'o' : 'c'}:${p.market}:${p.sid}:${p.entryT}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  const out = [];
  for (const [k, list] of groups) {
    const p = list[0].p;
    const long = p.side === 'long';
    const accts = [...new Set(list.map((x) => x.account).filter(Boolean))];
    const strat = `**${p.name || p.sid}** \`${p.sid}\``;
    if (k[0] === 'o') {
      out.push([k, { ...ping(cfg), embeds: [{
        title: `${long ? '📈 BUY' : '📉 SELL'} · ${mname(cfg, p.market)}`,
        color: long ? 0x22c55e : 0xef4444,
        fields: levels(p), // ni phrase ni date en bas du call (22/12/2026, zig) ; les résultats (DISCORD_RESULTS=1) gardent la mention « Simulated »
      }] }, p.market]);
    } else {
      const best = list.reduce((a, b) => ((b.p.pnl || 0) > (a.p.pnl || 0) ? b : a));
      const win = (best.p.pnl || 0) >= 0;
      const why = p.reason === 'take profit' ? 'Take profit' : p.reason === 'stop loss' ? 'Stop loss' : 'Closed';
      out.push([k, { embeds: [{
        title: `${win ? '🟢' : '🔴'} ${why} · ${mname(cfg, p.market)}`,
        color: win ? 0x22c55e : 0xef4444,
        description: strat,
        fields: [
          { name: long ? 'Long' : 'Short', value: `$${px(p.entry)} → $${px(p.exit)}`, inline: true },
          { name: 'Result', value: `**${usd(best.p.pnl || 0)}**${accts.length > 1 ? ` (best of ${accts.length} accounts)` : ''}`, inline: true },
        ],
        timestamp: new Date((p.exitT || Date.now() / 1000) * 1000).toISOString(),
        footer: FOOT,
      }] }, p.market]);
    }
  }
  return out;
}

/** Famille d'un marché : les indices américains montent et baissent ensemble, ce ne sont pas des marchés différents. */
const family = (m) => (['nas100', 'spx', 'dow', 'russell'].includes(m) ? 'index' : m);

/**
 * 2e call du jour (DISCORD_SECOND_CALL, 22/12/2026, zig) : les comptes « 1 trade/jour » prennent presque toujours le même trade.
 * Quand un seul call est parti ce jour-là (New York), le premier trade des autres comptes sur une autre famille de marché part aussi.
 * Jamais avant le call des comptes « 1 trade/jour », jamais plus d'un. Rend tous les comptes qui ont pris ce trade (pour sa clôture).
 */
function secondCall(cfg, store, items, first) {
  if (!cfg.discordSecondCall || !cfg.discordOneDay) return [];
  const { nyParts } = require('./nytime'), key = (p) => `o:${p.market}:${p.sid}:${p.entryT}`;
  const known = [...(store.getMeta('discordSent') || []).filter((k) => k[0] === 'o'), ...first.filter((x) => x.type === 'open').map((x) => key(x.p))];
  for (const x of items) {
    if (x.type !== 'open' || x.oneDay || !webhookFor(cfg, x.p.market) || !Number.isFinite(x.p.entryT)) continue;
    const day = nyParts(x.p.entryT).day;
    const today = [...new Set(known)].filter((k) => { const t = Number(k.split(':').pop()); return t > 0 && nyParts(t).day === day; });
    if (today.length !== 1 || family(today[0].split(':')[1]) === family(x.p.market)) continue;
    return items.filter((y) => y.type === 'open' && !y.oneDay && key(y.p) === key(x.p));
  }
  return [];
}

/** Envoie un call avec son image ; si Discord refuse l'image, sans. */
async function postCall(postFn, url, body, png) {
  if (png) {
    const withImage = { ...body, embeds: [{ ...body.embeds[0], image: { url: 'attachment://call.png' } }] };
    try { return await postFn(url, withImage, { data: png, name: 'call.png', type: 'image/png' }, { wait: true }); } catch (err) {
      if (!/^Discord 4\d\d/.test(err.message)) throw err; // refus net de Discord seulement : sinon le call pourrait partir deux fois
      console.warn(`[discord] image refusée, call envoyé sans : ${err.message}`);
    }
  }
  return postFn(url, body, null, { wait: true });
}

/**
 * Call gratuit du jour (DISCORD_WEBHOOK_FREE, 22/12/2026, zig) : le premier call du jour (New York) part aussi, au même moment,
 * dans un salon public. Pas de mention du rôle (elle sonne déjà dans le salon du marché). Un raté ne touche pas le vrai call.
 */
async function sendFree(cfg, store, p, body, png, postFn) {
  const day = require('./nytime').nyParts(p.entryT).day;
  if (!cfg.discordFreeWebhook || store.getMeta('discordFree') === day) return;
  const free = { allowed_mentions: { parse: [] }, embeds: [{ ...body.embeds[0], title: `🆓 Free call of the day · ${body.embeds[0].title}`,
    description: `One call a day is free here.${cfg.discordPremiumChannel ? ` Premium gets every call: <#${cfg.discordPremiumChannel}>` : ''}` }] };
  try {
    const msg = await postCall(postFn, cfg.discordFreeWebhook, free, png);
    store.setMeta('discordFree', day);
    require('./discordFollow').noteFree(store, p, msg);
  } catch (err) { console.warn(`[discord] call gratuit : ${String(err.message).split(cfg.discordFreeWebhook).join('[webhook]').slice(0, 200)}`); }
}

let chain = Promise.resolve();
/** Envoie les calls en arrière-plan, dans l'ordre, sans doublon. Retourne la promesse (tests). */
function sendCalls(cfg, store, items, { postFn = post, imageFn = require('./discordImage').callImage } = {}) {
  if (!enabled(cfg)) return chain;
  const sent = store.getMeta('discordSent') || [];
  // Seulement les comptes « 1 trade/jour » (DISCORD_ONE_DAY, 22/12/2026, demande de zig) ; résultats coupés par défaut
  const kept = items.filter((x) => (x.oneDay || !cfg.discordOneDay) && (x.type === 'open' || cfg.discordResults));
  const first = mergeSimilar(cfg, store, kept), second = secondCall(cfg, store, items, first);
  kept.push(...second);
  const todo = buildCalls(cfg, [...first, ...second]).filter(([k, , market]) => webhookFor(cfg, market) && !sent.includes(k));
  if (!todo.length) return chain;
  store.setMeta('discordSent', [...sent, ...todo.map(([k]) => k)].slice(-500));
  const follow = require('./discordFollow');
  for (const [k, body, market] of todo) {
    // Journal des calls : tous les comptes qui ont pris ce trade, pas seulement celui gardé par mergeSimilar
    const mine = kept.filter((x) => x.type === 'open' && `o:${x.p.market}:${x.p.sid}:${x.p.entryT}` === k);
    // … y compris les comptes hors « 1 trade/jour » : si ceux du call sautent sur leur limite, un autre donne la vraie fin (TP ou SL)
    const holders = items.filter((x) => x.type === 'open' && `o:${x.p.market}:${x.p.sid}:${x.p.entryT}` === k);
    if (mine.length) follow.noteOpen(store, mine[0].p, [...new Set([...mine, ...holders].map((x) => x.account))]);
    chain = chain.then(async () => {
      const png = cfg.discordImage && mine.length ? await imageFn(cfg, mine[0].p) : null;
      return [await postCall(postFn, webhookFor(cfg, market), body, png), png];
    })
      .then(async ([msg, png]) => {
        if (mine.length) follow.noteSent(store, mine[0].p, msg);
        if (mine.length) await sendFree(cfg, store, mine[0].p, body, png, postFn);
        if (cfg.discordPingRole && mine.length && Array.isArray(msg?.mention_roles) && !msg.mention_roles.includes(cfg.discordPingRole)) console.warn('[discord] rôle des signaux non mentionné : rôle supprimé, ou mention refusée');
        store.setMeta('discordLast', { at: Date.now(), key: k, ok: true });
      })
      .catch((err) => { store.setMeta('discordLast', { at: Date.now(), key: k, ok: false, error: String(err.message).slice(0, 200) }); console.warn(`[discord] ${k} : ${err.message}`); });
  }
  return chain;
}

/** Vidéo d'un trade gagnant, dans le salon de son marché (même vidéo que Telegram). Discord refuse les fichiers de plus de 10 Mo : on saute. */
function sendReel(cfg, store, mp4, text, market, { postFn = post } = {}) {
  const url = webhookFor(cfg, market);
  if (!url || !cfg.discordReels) return chain;
  if (mp4.length > 10 * 1024 * 1024) { console.warn('[discord] vidéo trop lourde (> 10 Mo), non envoyée'); return chain; }
  chain = chain.then(() => postFn(url, { content: text }, { data: mp4, name: 'trade.mp4', type: 'video/mp4' }))
    .catch((err) => { store.setMeta('discordLast', { at: Date.now(), key: 'reel', ok: false, error: String(err.message).slice(0, 200) }); console.warn(`[discord] vidéo : ${err.message}`); });
  return chain;
}

module.exports = { NAMES, post, ping, mname, webhookFor, enabled, buildCalls, sendCalls, sendReel };
