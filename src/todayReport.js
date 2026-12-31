/**
 * /today : statistiques du jour de tous les comptes simulés en une image (barres : gain ou perte du jour, réalisé +
 * latent) et un court résumé (total, trades, gagnants, meilleur et pire compte). /pnl garde le détail trade par trade.
 */
const { createFtmo, ftmoAccounts } = require('./ftmoAccount');
const { allMarkets } = require('./markets');
const C = require('./cards');

const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const usd = (v) => `${v < -0.5 ? '−' : v > 0.5 ? '+' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;

/** Données du jour de chaque compte actif (comptes financés en sommeil exclus). */
function todayStats(cfg, store) {
  const prices = {};
  for (const m of allMarkets(cfg)) { const px = store.loadJson(m.file, {})?.lastPrice; if (px) prices[m.id] = px; }
  const out = [];
  for (const a of ftmoAccounts(cfg)) {
    const book = createFtmo({ cfg, store, account: a.id });
    if (book.asleep()) continue;
    const st = book.status(prices);
    const s = st.s;
    const total = st.equity - st.dayStart; // depuis l'ouverture de la journée de trading du compte
    out.push({
      a, total, realized: s.dayPnl?.[s.day] || 0, unrealized: st.unrealized, trades: st.today.length,
      wins: st.today.filter((x) => x.pnl > 0).length, open: Object.keys(s.open).length, capital: s.capital,
      progress: s.phase === 'funded' ? null : st.progress, phase: s.phase, attempt: s.attempt,
    });
  }
  const vote = cfg.lucidVote ? require('./lucidVote').row(store, prices.nas100) : null; // LucidDaily 50K vote : moteur à part
  if (vote) out.push(vote);
  return out;
}

const nameOf = (a) => (a.id === 'gold' || a.id === 'nas100' ? 'FTMO main' : a.futures ? a.label.replace(/^LucidFlex 50K /, 'Lucid ') : `${a.firm || 'FTMO'} ${a.label}`);

function todayReport(cfg, store, now = new Date()) {
  const rows = todayStats(cfg, store);
  if (!rows.length) return { png: null, caption: 'No active simulated account.' };
  const day = now.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', timeZone: cfg.tz || 'Europe/Paris' });
  const total = rows.reduce((s, r) => s + r.total, 0);
  const trades = rows.reduce((s, r) => s + r.trades, 0), wins = rows.reduce((s, r) => s + r.wins, 0);
  const open = rows.reduce((s, r) => s + r.open, 0);
  const sorted = [...rows].sort((p, q) => q.total - p.total);
  const png = C.rankingImage({
    market: null, title: `Today · ${day}`, subtitle: `${usd(total)} on all simulated accounts · ${trades} trade(s), ${wins} winner(s) · realized + unrealized`,
    rows: sorted.map((r) => ({ label: nameOf(r.a), value: r.total, text: `${usd(r.total)} · ${r.trades} tr`, rgb: r.total > 0.5 ? [26, 127, 90] : r.total < -0.5 ? [194, 65, 59] : [110, 118, 130], badge: r.open ? '●' : '' })),
    minScale: 100,
  });
  const lines = [`📅 <b>Today</b> · ${esc(day)} · simulated accounts`, `${total > 0.5 ? '🟢' : total < -0.5 ? '🔴' : '⚪'} <b>${usd(total)}</b> in total · ${trades} trade(s) closed, ${wins} winner(s)${open ? ` · ${open} position(s) open` : ''}`, ''];
  for (const r of sorted) {
    const goal = r.phase === 'funded' ? 'funded' : `#${r.attempt} · target ${Math.round(Math.min(1, Math.max(0, r.progress || 0)) * 100)}%`;
    lines.push(`${r.total > 0.5 ? '🟢' : r.total < -0.5 ? '🔴' : '⚪'} ${esc(nameOf(r.a))}: <b>${usd(r.total)}</b> · ${r.trades ? `${r.trades} tr (${r.wins} W)` : 'no trade'}${r.open ? ` · ${r.open} pos` : ''} · ${goal}`);
  }
  lines.push('', '<i>Simulation, fake money. /pnl for every trade of the day · /accounts for all accounts.</i>');
  return { png, caption: lines.join('\n') };
}

/** Légende du jour écrite par l'IA (trader LLM / NVIDIA) ; retombe sur la légende chiffrée classique si l'IA n'est pas disponible. */
async function aiCaption(cfg, store, r, now = new Date()) {
  let timer; const text = await Promise.race([require('./llmTrader').aiDaySummary(cfg, store, r.caption), new Promise((res) => { timer = setTimeout(() => res(null), 90_000); timer.unref?.(); })]).finally(() => clearTimeout(timer)); // au plus 90 s d'attente, sinon résumé classique
  if (!text) return r.caption;
  const day = now.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', timeZone: cfg.tz || 'Europe/Paris' });
  return `📅 <b>Today</b> · ${esc(day)}\n${text}\n\n<i>Written by the AI from the numbers of the day · simulation, fake money · /today plain for the numbers.</i>`;
}

module.exports = { todayReport, todayStats, aiCaption };
