/**
 * Publication sur le canal / groupe Telegram (partagé entre bot.js et once.js).
 */
const life = require('./life');
const HTML = { parse_mode: 'HTML', link_preview_options: { is_disabled: true } };

const isParseError = (err) => /can't parse entities/i.test(err?.description || err?.message || '');
/** Texte HTML Telegram → texte simple (balises retirées, entités décodées), pour le renvoi après une erreur de HTML. */
function plainText(html) {
  return String(html ?? '').replace(/<\/?(b|strong|i|em|u|ins|s|strike|del|a|code|pre|span|tg-spoiler|tg-emoji|blockquote)(\s[^<>]*)?>/gi, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}
/** Passage autour de l'octet fautif (« … at byte offset N ») : pour retrouver le message à corriger. */
function badSnippet(err, html) {
  const m = /byte offset (\d+)/i.exec(err?.description || err?.message || '');
  if (!m) return null;
  const buf = Buffer.from(String(html ?? ''), 'utf8'), at = Number(m[1]);
  return buf.subarray(Math.max(0, at - 60), at + 40).toString('utf8');
}

function explainTelegramError(err) {
  const d = err?.description || err?.message || String(err);
  if (/upgraded to a supergroup/i.test(d)) return `${d} → the group became a "supergroup": its ID changed (new ID: ${err?.parameters?.migrate_to_chat_id ?? '?'}); put it in TELEGRAM_CHANNEL_ID.`;
  if (/can't parse entities/i.test(d)) return `${d} → malformed message (HTML): report it so it gets fixed.`;
  if (err?.error_code === 401 || /unauthorized/i.test(d)) return `${d} → invalid TELEGRAM_BOT_TOKEN (check the token given by @BotFather).`;
  if (/chat not found/i.test(d)) return `${d} → TELEGRAM_CHANNEL_ID is wrong (use @channel_name or the -100… ID).`;
  if (/not enough rights|need administrator|have no rights|not a member|kicked/i.test(d)) {
    return `${d} → add the bot as an ADMIN of the channel with the "Post messages" right.`;
  }
  return d;
}

/**
 * @param {import('grammy').Api} api
 * @param {object} cfg
 * @param {import('./store').Store} store
 */
function createChannel(api, cfg, store, { onError = null, dm = null } = {}) {
  // Groupe devenu supergroupe (nouvel ID) : l'ID mémorisé remplace celui du .env tant que celui-ci n'a pas changé
  const moved = store.getMeta('channelMoved');
  if (moved && String(cfg.channelId) === String(moved.from)) cfg.channelId = String(moved.to);

  /**
   * Envoi sur le groupe avec suivi : dernier envoi réussi / dernière erreur (affichés par /version et /testcanal),
   * nouvel essai automatique si le groupe est devenu un supergroupe, alerte (onError) en cas d'échec.
   */
  async function deliver(send) {
    try {
      const out = await send(cfg.channelId);
      store.setMeta('channelLastError', null);
      store.setMeta('channelLastOk', Date.now());
      return out;
    } catch (err) {
      const to = err?.parameters?.migrate_to_chat_id;
      if (to) {
        store.setMeta('channelMoved', { from: String(cfg.channelId), to: String(to) });
        console.warn(`[canal] groupe devenu supergroupe : ${cfg.channelId} → ${to} (mets ${to} dans TELEGRAM_CHANNEL_ID)`);
        cfg.channelId = String(to);
        const out = await send(cfg.channelId);
        store.setMeta('channelLastOk', Date.now());
        return out;
      }
      store.setMeta('channelLastError', { at: Date.now(), text: explainTelegramError(err) });
      if (onError) Promise.resolve(onError(err)).catch(() => {});
      throw err;
    }
  }

  /**
   * Message HTML sur le canal. opts.dm (messages de trade) : copie en privé aux admins (fonction `dm`) si le groupe
   * ne le reçoit pas (pas de canal, erreur) — ou toujours avec TRADE_DM=always.
   */
  async function sendText(text, extra = {}, opts = {}) {
    life.pulse();
    return withCopy(opts, () => htmlOrPlain(text, (body, html) => api.sendMessage(cfg.channelId, body, html ? { ...HTML, ...extra } : { ...extra, parse_mode: undefined, link_preview_options: HTML.link_preview_options })), () => dm({ text, extra }));
  }

  /**
   * Envoi en HTML ; si Telegram refuse le HTML (« can't parse entities », ex. un « < » non échappé), renvoi aussitôt en
   * texte simple pour ne pas perdre le message, et passage fautif gardé (store « channelHtmlFallback », diag) pour corriger la source.
   */
  async function htmlOrPlain(html, send) {
    try {
      return await send(html, true);
    } catch (err) {
      if (!isParseError(err)) throw err;
      const info = { at: Date.now(), error: err?.description || err?.message || String(err), snippet: badSnippet(err, html), count: (store.getMeta('channelHtmlFallback')?.count || 0) + 1 };
      store.setMeta('channelHtmlFallback', info);
      console.warn(`[canal] HTML refusé, renvoi en texte simple : ${info.error}${info.snippet ? ` · près de : ${JSON.stringify(info.snippet)}` : ''}`);
      return send(plainText(html), false);
    }
  }

  async function withCopy(opts, toGroup, toDm) {
    const copy = opts.dm && dm && cfg.tradeDm !== 'off';
    if (!cfg.channelId) {
      store.setMeta('channelSkipped', (store.getMeta('channelSkipped') || 0) + 1);
      if (copy) await toDm().catch(() => {});
      return null;
    }
    try {
      const out = await deliver(() => toGroup());
      if (copy && cfg.tradeDm === 'always') await toDm().catch(() => {});
      return out;
    } catch (err) {
      if (copy) await toDm().catch(() => {});
      throw err;
    }
  }

  /** État des envois au groupe (objet, pour le diagnostic envoyé au site). */
  function diag() {
    const id = String(cfg.channelId || '');
    return {
      set: !!id, id: id ? `${id.slice(0, 4)}…${id.slice(-3)}` : null, lastOk: store.getMeta('channelLastOk') || null,
      lastError: store.getMeta('channelLastError') || null, htmlFallback: store.getMeta('channelHtmlFallback') || null, skipped: store.getMeta('channelSkipped') || 0, moved: !!store.getMeta('channelMoved'),
    };
  }

  /** État des envois au groupe (une ligne, pour /version et /testcanal). */
  function status() {
    if (!cfg.channelId) return '📬 Group: TELEGRAM_CHANNEL_ID not set → no message sent';
    const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
    const ok = store.getMeta('channelLastOk');
    const bad = store.getMeta('channelLastError');
    return `📬 Group ${cfg.channelId}: ${ok ? `last successful post ${ago(ok)} ago` : 'no successful post recorded'}${bad && (!ok || bad.at > ok) ? ` · ❌ last error ${ago(bad.at)} ago: ${bad.text}` : ''}`;
  }

  /** Le bilan périodique est-il dû (selon SUMMARY_HOURS) ? */
  function summaryDue() {
    if (!cfg.channelId || cfg.summaryHours <= 0) return false;
    const last = store.getMeta('lastSummaryAt') || 0;
    return Date.now() - last >= cfg.summaryHours * 3_600_000;
  }

  function markSummary() {
    store.setMeta('lastSummaryAt', Date.now());
  }

  /** Image PNG (Buffer) avec légende HTML (extra : boutons…). */
  async function sendPhoto(png, caption, extra = {}, opts = {}) {
    life.pulse();
    const { InputFile } = require('grammy');
    return withCopy(opts, () => htmlOrPlain(caption, (cap, html) => api.sendPhoto(cfg.channelId, new InputFile(png, 'image.png'), html ? { caption: cap, parse_mode: 'HTML', ...extra } : { ...extra, caption: cap, parse_mode: undefined })), () => dm({ png, caption, extra }));
  }

  /** Vidéo MP4 (Buffer) avec légende HTML ; envoyée en fichier si Telegram refuse la vidéo. */
  async function sendVideo(mp4, caption, extra = {}, opts = {}) {
    life.pulse();
    const { InputFile } = require('grammy');
    const send = () => htmlOrPlain(caption, (cap, html) => api.sendVideo(cfg.channelId, new InputFile(mp4, 'trade.mp4'), { supports_streaming: true, width: 1080, height: 1920, ...(html ? { caption: cap, parse_mode: 'HTML', ...extra } : { ...extra, caption: cap, parse_mode: undefined }) }));
    return withCopy(opts, () => send().catch((err) => (/wrong|failed to get|too big/i.test(String(err.description || err.message)) ? api.sendDocument(cfg.channelId, new InputFile(mp4, 'trade.mp4'), { caption: plainText(caption) }) : Promise.reject(err))), () => dm({ text: caption, extra }));
  }

  /** Le graphique du portefeuille est-il dû (selon CHART_HOURS) ? */
  function chartDue() {
    if (!cfg.channelId || cfg.chartHours <= 0) return false;
    return Date.now() - (store.getMeta('lastChartAt') || 0) >= cfg.chartHours * 3_600_000;
  }

  function markChart() {
    store.setMeta('lastChartAt', Date.now());
  }

  /** Vérifie que le bot peut publier sur le canal / groupe. */
  async function check() {
    if (!cfg.channelId) {
      console.warn('⚠️  TELEGRAM_CHANNEL_ID non défini : aucune publication sur canal.');
      return false;
    }
    try {
      const chat = await api.getChat(cfg.channelId);
      const me = await api.getMe();
      const member = await api.getChatMember(chat.id, me.id);
      const isGroup = chat.type === 'group' || chat.type === 'supergroup';
      const canPost =
        member.status === 'creator' ||
        (member.status === 'administrator' && (isGroup || member.can_post_messages !== false)) ||
        (isGroup && member.status === 'member') ||
        (isGroup && member.status === 'restricted' && member.can_send_messages);
      if (!canPost) {
        const where = isGroup ? 'of the group' : 'of the channel';
        console.error(
          `❌ The bot can't post in "${chat.title}" (type: ${chat.type}, bot status: ${member.status}). ` +
            `Add it as an ADMIN ${where} with the "Post messages" right.`,
        );
        return false;
      }
      console.log(`✅ Canal « ${chat.title} » (${chat.id}) : publication autorisée.`);
      return true;
    } catch (err) {
      console.error(`❌ Canal inaccessible : ${explainTelegramError(err)}`);
      return false;
    }
  }

  return { sendText, sendPhoto, sendVideo, summaryDue, markSummary, chartDue, markChart, check, status, diag };
}

module.exports = { createChannel, explainTelegramError, HTML, plainText };
