/**
 * Bougies en direct de MetaTrader 5, envoyées par le PC de l'utilisateur au relais Supabase (fonction « mt5 »), lues ici.
 * Prix seulement : aucun ordre, aucun identifiant de courtier. Actif si MT5_KEY est dans le .env (la même clé que sur le PC).
 * PC éteint, en veille, ou MT5 déconnecté : le marché revient à sa source habituelle (Yahoo / Binance), sans rien faire.
 */
const crypto = require('crypto');
const { nySession } = require('./oanda');
const { nyParts } = require('./nytime');
const { aggregate } = require('./history');

const URL_DEFAULT = 'https://glvxxxoxcxsxdnbofgqf.supabase.co/functions/v1/mt5';
const KNOWN = ['nas100', 'spx', 'dow', 'russell', 'eurusd', 'gold', 'silver'];
const SEEN_MAX = 4 * 60; // s sans nouvelle du PC → source habituelle
const BACK_AFTER = 5 * 60; // s de présence continue avant de revenir sur MT5 après une coupure (évite les allers-retours)
const BAR_MAX = 20 * 60; // s : dernière bougie plus vieille alors que le marché est ouvert = MT5 déconnecté du courtier
const MIN_HISTORY = 20 * 86400; // s d'historique 5 min minimum (indicateurs, stratégies à plusieurs jours)
const DAYS = { 60: 2, 300: 60 };

const S = { bars: new Map(), seenAt: 0, readAt: 0, info: null, registered: false, error: '', downSince: 0, upSince: 0, active: new Map(), pending: null };
function reset() { S.bars.clear(); S.active.clear(); Object.assign(S, { seenAt: 0, readAt: 0, info: null, registered: false, error: '', downSince: 0, upSince: 0, pending: null }); }

const useMt5 = (cfg, id) => !!cfg.mt5Key && cfg.intradayFeed !== 'yahoo' && KNOWN.includes(id) && (cfg.mt5Markets || []).includes(id);

async function post(cfg, action, header, key, body, fetcher) {
  const res = await fetcher(`${cfg.mt5Url || URL_DEFAULT}?action=${action}`, {
    method: 'POST', headers: { 'content-type': 'application/json', [header]: key }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`relais MT5 : HTTP ${res.status}`);
  return res.json();
}

/** Au démarrage : enregistre l'empreinte de MT5_KEY sur le relais (autorisé par la clé du bot) ; le PC peut alors envoyer. */
async function register(cfg, store, fetcher = fetch) {
  if (!cfg.mt5Key || S.registered) return;
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(cfg.mt5Key)) {
    if (!S.error) console.warn('[mt5] MT5_KEY invalide : 32 à 128 lettres, chiffres, - ou _');
    S.error = 'MT5_KEY invalid (32 to 128 letters, digits, - or _)';
    return;
  }
  try {
    const hash = crypto.createHash('sha256').update(cfg.mt5Key).digest('hex');
    await post(cfg, 'register', 'x-bot-key', require('./livePush').keyOf(store), { hash }, fetcher);
    S.registered = true;
    S.error = '';
    console.log('[mt5] clé enregistrée sur le relais : le PC peut envoyer ses bougies');
  } catch (err) {
    S.error = err.message;
    console.warn(`[mt5] enregistrement impossible (${err.message}), nouvel essai au prochain passage`);
  }
}

/** Relit le relais (nouvelles bougies seulement) au plus toutes les maxAge secondes. Ne lève jamais d'erreur. */
async function refresh(cfg, { fetcher = fetch, now = Math.floor(Date.now() / 1000), maxAge = 40 } = {}) {
  if (now - S.readAt < maxAge) return;
  if (S.pending) return S.pending;
  S.pending = (async () => {
    try {
      const since = {};
      for (const id of cfg.mt5Markets.filter((m) => KNOWN.includes(m))) {
        for (const tf of [60, 300]) {
          const m = S.bars.get(`${id}:${tf}`);
          // 1 h de recouvrement : les dernières bougies ont pu être corrigées ou complétées
          since[`${id}:${tf}`] = m?.size ? Math.max(...m.keys()) - 3600 : now - DAYS[tf] * 86400;
        }
      }
      const r = await post(cfg, 'read', 'x-mt5-key', cfg.mt5Key, { since }, fetcher);
      for (const [k, rows] of Object.entries(r.bars || {})) {
        const m = S.bars.get(k) || new Map();
        for (const [t, o, h, l, c, v] of rows) m.set(t, { t, o, h, l, c, v: v || 0 });
        const min = now - DAYS[k.split(':')[1]] * 86400;
        for (const t of m.keys()) if (t < min) m.delete(t);
        S.bars.set(k, m);
      }
      // Âge du dernier signe de vie mesuré avec l'horloge du relais
      S.seenAt = r.seen_at ? now - Math.max(0, Math.round((r.now - Date.parse(r.seen_at)) / 1000)) : 0;
      S.info = r.info || null;
      S.readAt = now;
      S.error = '';
    } catch (err) {
      if (err.message !== S.error) console.warn(`[mt5] ${err.message}`);
      S.error = err.message;
    }
    if (now - S.seenAt > SEEN_MAX) { S.downSince ||= now; S.upSince = 0; } else S.upSince ||= now;
  })().finally(() => { S.pending = null; });
  return S.pending;
}

const barsOf = (id, tf) => [...(S.bars.get(`${id}:${tf}`)?.values() || [])].sort((a, b) => a.t - b.t);

/** Le marché devrait-il coter en ce moment ? (indices : séance de New York ; autres : dimanche 18 h → vendredi 17 h, hors pause de 17 h) */
function shouldTrade(id, session, now) {
  if (session) return nySession([{ t: now }]).length > 0 && nySession([{ t: now - BAR_MAX }]).length > 0;
  const { weekday, hour } = nyParts(now);
  if (weekday === 'Sat' || (weekday === 'Sun' && hour < 19) || (weekday === 'Fri' && hour >= 17)) return false;
  return hour !== 17 && hour !== 18;
}

/** Pourquoi MT5 n'est pas utilisable maintenant pour ce marché ('' = utilisable). */
function whyNot(cfg, id, session, now) {
  if (!S.seenAt || now - S.seenAt > SEEN_MAX) return 'PC off or MT5 closed';
  if (S.downSince && S.upSince && now - S.upSince < BACK_AFTER && !S.active.get(id)) return 'PC just came back';
  const m5 = barsOf(id, 300);
  if (!m5.length) return 'no candles';
  if (now - m5[0].t < MIN_HISTORY) return 'history too short';
  const last = m5[m5.length - 1].t;
  if (now - last > 4 * 86400 || (shouldTrade(id, session, now) && now - last > BAR_MAX)) return 'candles stopped';
  return '';
}

/** Séries intraday d'un marché depuis MT5 ({ m5, series, price }), ou null → source habituelle. */
async function mt5Intraday(cfg, id, tfs, { session = false, fetcher = fetch, now = Math.floor(Date.now() / 1000) } = {}) {
  if (!useMt5(cfg, id)) return null;
  await refresh(cfg, { fetcher, now });
  const why = whyNot(cfg, id, session, now);
  const was = S.active.get(id);
  if (why) {
    if (was) console.warn(`[${id}] MT5 indisponible (${why}) : source habituelle`);
    S.active.set(id, false);
    return null;
  }
  const keep = (c) => (session ? nySession(c) : c);
  const m5 = keep(barsOf(id, 300));
  if (!m5.length) return null;
  if (!was) console.log(`[${id}] bougies en temps réel : MetaTrader 5 (PC)`);
  S.active.set(id, true);
  const series = { '5m': m5, '15m': aggregate(m5, 900, 300) };
  if (tfs.includes('1m')) series['1m'] = keep(barsOf(id, 60));
  return { m5, series, price: m5[m5.length - 1].c };
}

const mt5Active = (cfg, id) => useMt5(cfg, id) && S.active.get(id) === true;

/** Dernier cours { price, t } (bougie 1 min en cours), relu à l'instant ; null si le PC ou le marché ne répond plus. */
async function mt5Quote(cfg, id, { fetcher = fetch, now = Math.floor(Date.now() / 1000) } = {}) {
  await refresh(cfg, { fetcher, now, maxAge: 5 });
  const last = barsOf(id, 60).pop();
  return last && now - S.seenAt <= SEEN_MAX && now - last.t <= 5 * 60 ? { price: last.c, t: last.t } : null;
}

/** Bougies 5 min gardées (écart de cotation avec Yahoo). */
async function mt5Bars(cfg, id) { await refresh(cfg); return barsOf(id, 300); }

/** Une ligne d'état pour /verif (null si MT5_KEY absente). */
function statusLine(cfg, now = Math.floor(Date.now() / 1000)) {
  if (!cfg.mt5Key) return null;
  if (S.error) return `🖥 MT5: ${S.error}`;
  if (!S.seenAt) return '🖥 MT5: nothing received yet from the PC';
  const age = Math.round((now - S.seenAt) / 60);
  return `🖥 MT5: ${now - S.seenAt > SEEN_MAX ? `PC silent for ${age} min, usual feeds used` : `PC connected, ${[...S.active.values()].filter(Boolean).length} market(s) on MT5`}`;
}

module.exports = { useMt5, register, refresh, mt5Intraday, mt5Active, mt5Quote, mt5Bars, statusLine, shouldTrade, _S: S, _reset: reset, KNOWN };
