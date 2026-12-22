/**
 * News du marché sur Discord (DISCORD_WEBHOOK_NEWS, salon market-news, 22/12/2026). Trois sortes de messages, en anglais :
 *   1. programme du jour : annonces économiques US du jour, impact moyen ou fort (jours ouvrés, dès 7 h à New York) ;
 *   2. alerte 15 min avant chaque annonce US à fort impact ;
 *   3. titres qui comptent pour les marchés du serveur (Nasdaq, indices, or, argent, Fed, inflation, pétrole), filtrés.
 *
 * Sources publiques, sans clé : calendrier ForexFactory (src/newsCal.js, une seule lecture partagée) et flux RSS (FEEDS).
 * Un titre est repris tel quel, avec sa source et son lien : le bot ne résume rien, n'invente rien et ne vérifie rien (le
 * message le dit). Le calendrier ne donne PAS le chiffre publié : seulement l'attendu et le précédent.
 * Rien ne part sans webhook réglé. L'adresse du webhook est un secret : .env seulement, jamais dans un journal.
 */
const NC = require('./newsCal');
const { nyParts } = require('./nytime');

/** [source, adresse du flux, domaine des liens accepté]. */
const FEEDS = [
  ['Federal Reserve', 'https://www.federalreserve.gov/feeds/press_monetary.xml', 'federalreserve.gov'],
  ['CNBC', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114', 'cnbc.com'],
  ['CNBC', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', 'cnbc.com'],
  ['Investing.com', 'https://www.investing.com/rss/news_14.rss', 'investing.com'],
  ['Investing.com', 'https://www.investing.com/rss/news_11.rss', 'investing.com'],
  ['FXStreet', 'https://www.fxstreet.com/rss/news', 'fxstreet.com'],
  ['MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_topstories', 'marketwatch.com'],
];
const EVERY = 300; // s entre deux lectures des flux
const MAX_AGE = 90 * 60; // s : un titre plus vieux n'est plus une news
const ALERT_BEFORE = 15 * 60; // s avant une annonce à fort impact
const BRIEF_FROM = 7 * 60, BRIEF_TO = 12 * 60; // min depuis minuit, New York
const CAL_STALE = 24 * 3600; // s : calendrier plus vieux = pas de message (une heure fausse serait pire que rien)
const FOOT = { text: 'Economic calendar: ForexFactory · not financial advice' };

/** Sujets : [étiquette, motif]. Un titre sans aucun sujet n'est pas envoyé. */
const TOPICS = [
  ['Fed', /\b(fed|fomc|powell|federal reserve)\b/i],
  ['Inflation', /\b(inflation|cpi|pce|ppi|(consumer|wholesale|producer) prices)\b/i],
  ['US economy', /\b(payrolls?|nfp|jobless claims|unemployment|us adp|u\.?s\.? (economy|gdp|retail sales|jobs)|recession)\b/i],
  ['Nasdaq', /\b(nasdaq|chip ?stocks?|chipmakers?|semiconductors?|tech stocks?|nvidia)\b/i],
  ['US stocks', /\b(wall street|s&p ?500|dow( jones)?|stock futures|u\.?s\.? (stocks?|futures|equities)|stock market)\b/i],
  ['Gold', /\b(gold|xau|bullion)\b(?! (cup|medal|coast|card))/i],
  ['Silver', /\b(silver|xag)\b(?! (lake|medal|lining))/i],
  ['Oil', /\b(oil|crude|opec\+?|brent|wti)\b/i],
  ['Dollar & yields', /\b(dollar|treasury yields?|treasur(y|ies)|10-year yield)\b/i],
  ['Trade', /\b(tariffs?|export (controls?|curbs?)|trade (war|deal))\b/i],
];
/** Quelque chose s'est passé (verbe d'action) : sinon c'est un dossier ou un avis. */
const ACTION = /\b(falls?|fell|dips?|dipped|jumped|remains?|slips?|slides?|sinks?|drops?|tumbles?|plunges?|plummets?|crash(es)?|dives?|declines?|loses?|weakens?|rises?|rose|gains?|jumps?|surges?|soars?|climbs?|rall(y|ies)|rebounds?|recovers?|advances?|edges?|steadies|holds?|hits?|breaks?|tops?|settles?|opens?|closes?|raises?|cuts?|hikes?|lifts?|lowers?|pauses?|keeps?|leaves?|announces?|imposes?|passes|bans?|says?|warns?|signals?|increases?|decreases?|misses|beats?|slows?|accelerates?|cools?|eases?|retreats?|struggles?|set to)\b/i;
/** Avis, conseils, listes, communiqués : jamais envoyés. */
const NOISE = /\?|\b(how to|reasons?|why|here'?s|what to|should you|you|your|i|i'm|we|my|best|great time|buy(ing)? (now|these)|insiders?|premarket|opinion|cramer|usually|could|according to|yen|rupee|brazilian|ringgit|yuan|(zealand|canadian|australian|singapore) dollar|forecast|outlook 20\d\d|key (economic )?risks|to watch|price target|(up|down)grades?|explained|podcast|sponsored|elliott wave|technical analysis)\b/i;
/** Note d'une banque reprise par FXStreet (« … - Rabobank ») : un avis, pas une nouvelle. */
const BANK_NOTE = / - [A-Z][\w.& ]{1,30}$/;
/** Autres pays, sans rien d'américain dans le titre : trop loin des marchés du serveur. */
const ELSEWHERE = /\b(uk|british|britain|sterling|boe|ecb|euro(zone)?|european?|german[y]?|france|french|ital(y|ian)|spain|swiss|snb|swed(en|ish)|norw(ay|egian)|poland|hungary|czech|turk(ey|ish)|russian?|india[n]?|japan(ese)?|yen|boj|austral(ia|ian)|aussie|rba|zealand|kiwi|rbnz|canad(a|ian)|boc|tsx|brazil(ian)?|mexic(o|an)|argentin(a|e)|singapore|korean?|taiwan|indonesian?|malaysian?|thai(land)?|philippines?|south africa[n]?|nigerian?|libyan?|senegal|chinese|china|pboc)\b/i;
const AMERICAN = /\b(fed|fomc|powell|u\.?s\.?a?|america[n]?|trump|white house|congress|senate|house|wall street|nasdaq|s&p|dow|treasury|opec\+?|gold|silver)\b/i;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };
const code = (n, raw) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : raw);
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] !== '#' ? NAMED[e.toLowerCase()] ?? m : code(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)), m)));
const clean = (s) => decode(String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
/** Contenu d'une balise, par recherche simple (pas d'expression régulière sur tout le flux : jamais de blocage). */
function tag(xml, name) {
  const a = xml.indexOf(`<${name}`); if (a < 0) return '';
  const b = xml.indexOf('>', a) + 1, c = xml.indexOf(`</${name}>`, b);
  return b > 0 && c >= 0 ? xml.slice(b, c) : '';
}
/** Date d'un flux en secondes. Investing.com n'écrit pas le fuseau (c'est UTC) : sans lui, Node lirait l'heure locale. */
function feedTime(s) {
  const d = clean(s), m = d.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/);
  const t = Date.parse(m ? `${m[1]}T${m[2]}Z` : d);
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}
/** Lien https du domaine attendu, sans paramètres de suivi, ou null. */
function safeLink(s, domain) {
  try {
    const u = new URL(clean(s));
    if (u.protocol !== 'https:' || !(u.hostname === domain || u.hostname.endsWith(`.${domain}`))) return null;
    return `${u.origin}${u.pathname}`;
  } catch { return null; }
}
/** Titres d'un flux RSS : [{ t, source, title, link }]. */
function parseFeed(xml, source, domain) {
  return String(xml || '').split(/<item[\s>]/).slice(1).map((x) => ({ t: feedTime(tag(x, 'pubDate')), source, title: clean(tag(x, 'title')), link: safeLink(tag(x, 'link'), domain) }))
    .filter((x) => x.t && x.title && x.link);
}

/** Intérêt d'un titre : { score, topics } ; score 0 = pas envoyé. */
function rate(item) {
  const title = item.title;
  if (item.source === 'Federal Reserve') return { score: 10, topics: ['Fed'] }; // communiqués de politique monétaire : toujours
  const topics = TOPICS.filter(([, re]) => re.test(title)).map(([n]) => n);
  if (!topics.length || NOISE.test(title) || BANK_NOTE.test(title) || !ACTION.test(title)) return { score: 0, topics };
  if (ELSEWHERE.test(title) && !AMERICAN.test(title)) return { score: 0, topics };
  return { score: 2 + topics.length, topics };
}

const STOP = new Set('the a an of to in on as at for and or by from with after before amid over its is are be new us u s this that more than'.split(' '));
const words = (s) => new Set(s.toLowerCase().replace(/[^a-z0-9% ]+/g, ' ').split(' ').filter((w) => w && !STOP.has(w)).map((w) => w.replace(/(?<=\w{3})s$/, '')));
/** Même histoire déjà envoyée (autre source ou titre retouché) : la moitié des mots en commun. */
function same(a, b) {
  const A = words(a), B = words(b); let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.max(1, Math.min(A.size, B.size)) >= 0.5;
}

/** Texte venu d'ailleurs : la mise en forme Discord est neutralisée. */
const plain = (s) => s.replace(/([\\*_~`|>[\]])/g, '\\$1');
const numbers = (e) => [e.forecast && `forecast **${plain(e.forecast)}**`, e.previous && `previous ${plain(e.previous)}`].filter(Boolean).join(' · ');
const DOT = { High: '🔴', Medium: '🟠', Holiday: '⚪' };

function briefMessage(events) {
  return { embeds: [{ title: '🗓️ Today\'s US economic calendar', color: 0x5865f2,
    description: events.slice(0, 20).map((e) => (e.impact === 'Holiday' ? `⚪ ${plain(e.title)} (US)` : `${DOT[e.impact]} <t:${e.t}:t> **${plain(e.title)}**${numbers(e) ? `\n└ ${numbers(e)}` : ''}`)).join('\n'),
    fields: [{ name: 'Impact', value: '🔴 high · 🟠 medium · times shown in your time zone' }], footer: FOOT }] };
}
function alertMessage(events) {
  return { embeds: [{ title: `⚠️ High-impact US ${events.length > 1 ? 'releases' : 'release'} coming up`, color: 0xef4444,
    description: `<t:${events[0].t}:t> (<t:${events[0].t}:R>)\n${events.map((e) => `🔴 **${plain(e.title)}**${numbers(e) ? `\n└ ${numbers(e)}` : ''}`).join('\n')}\n\nPrices can move fast around the release.`, footer: FOOT }] };
}
function headlineMessage(item, topics) {
  return { embeds: [{ title: `📰 ${plain(item.title)}`.slice(0, 250), url: item.link, color: topics[0] === 'Fed' ? 0xf59e0b : 0x3b82f6,
    description: `${topics.slice(0, 3).join(' · ')}\n${item.source} · <t:${item.t}:R>`,
    footer: { text: 'Headline from the source, not checked by us · not financial advice' } }] };
}

/** Messages du calendrier à envoyer maintenant : [[clé, message]]. */
function calendarPosts(cal, now, sent) {
  if (!cal || !cal.at || now - cal.at > CAL_STALE) return [];
  const week = cal.week || [], ny = nyParts(now), out = [];
  if (!['Sat', 'Sun'].includes(ny.weekday) && ny.min >= BRIEF_FROM && ny.min < BRIEF_TO && !sent.includes(`b:${ny.day}`)) {
    const today = week.filter((e) => nyParts(e.t).day === ny.day && (e.impact === 'Holiday' || e.t > now)).sort((a, b) => a.t - b.t);
    if (today.length) out.push([`b:${ny.day}`, briefMessage(today)]);
  }
  const soon = new Map();
  for (const e of week) if (e.impact === 'High' && e.t > now && e.t - now <= ALERT_BEFORE && !sent.includes(`a:${e.t}`)) soon.set(e.t, [...(soon.get(e.t) || []), e]);
  for (const [t, list] of soon) out.push([`a:${t}`, alertMessage(list)]);
  return out;
}

/** Meilleur titre à envoyer maintenant, ou null (le mieux noté, puis le plus récent). */
function pickHeadline(items, now, titles) {
  return items.map((x) => ({ ...x, ...rate(x) }))
    .filter((x) => x.score > 0 && now - x.t <= MAX_AGE && x.t - now < 600 && !titles.some((y) => same(x.title, y.title)))
    .sort((a, b) => b.score - a.score || b.t - a.t)[0] || null;
}

async function readFeeds(fetcher) {
  const all = await Promise.all(FEEDS.map(async ([source, url, domain]) => {
    try {
      const r = await fetcher(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; paper-bot)' }, signal: AbortSignal.timeout(10_000) });
      return r.ok ? parseFeed(await r.text(), source, domain) : [];
    } catch { return []; } // un flux en panne ne bloque pas les autres
  }));
  return all.flat();
}

let running = false;
/** Un passage : lit les sources si c'est l'heure et envoie ce qui est dû. Appelé à chaque cycle, sans l'attendre. */
async function tick(cfg, store, { now = Math.floor(Date.now() / 1000), fetcher = fetch, postFn } = {}) {
  const hook = cfg.discordNewsWebhook;
  if (!hook || running) return 0;
  running = true;
  let n = 0;
  try {
    const post = postFn || ((url, body) => require('./discord').post(url, body, null, { fetchFn: (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(15_000) }) }));
    // Un titre vient d'ailleurs : aucune mention (@everyone…) ne doit pouvoir sonner
    const send = async (body) => { await post(hook, { ...body, allowed_mentions: { parse: [] } }); n++; };
    const st = { sent: [], titles: [], last: 0, read: 0, ...(store.getMeta('discordNews') || {}) };
    const save = () => store.setMeta('discordNews', { ...st, sent: st.sent.slice(-60), titles: st.titles.filter((x) => now - x.at < 48 * 3600) });

    const cal = await NC.refresh(store, { fetcher, now });
    for (const [key, body] of calendarPosts(cal, now, st.sent)) { await send(body); st.sent.push(key); save(); }

    if (now - st.read >= EVERY) {
      st.read = now; save();
      const today = nyParts(now).day, count = st.titles.filter((x) => nyParts(x.at).day === today).length;
      if (now - st.last >= cfg.discordNewsGapMin * 60 && count < cfg.discordNewsMax) {
        const best = pickHeadline(await readFeeds(fetcher), now, st.titles);
        if (best) { await send(headlineMessage(best, best.topics)); st.titles.push({ title: best.title, at: now }); st.last = now; save(); }
      }
    }
  } catch (err) {
    console.warn(`[news] ${String(err.message).split(hook).join('[webhook]').slice(0, 200)}`);
  } finally { running = false; }
  return n;
}

module.exports = { FEEDS, parseFeed, rate, same, calendarPosts, pickHeadline, headlineMessage, readFeeds, tick };
