/**
 * Compte crypto à part, 100 € en paper, 24 h/24 (demande du 12/12/2026) : 11 cryptos (contrats perpétuels Binance, données
 * publiques), 2 stratégies de tendance et un feu vert (boosting) entraîné sur leurs seuls trades.
 *   cx_brk4h   : cassure 4 h, clôture au-dessus du plus haut (achat) ou sous le plus bas (vente) des 20 bougies 4 h d'avant ;
 *                stop 2 ATR(14, 4 h), puis stop suiveur à 5 ATR du meilleur cours de clôture 4 h ; 10 jours au plus.
 *   cx_trend20 : tendance 20 jours, achat quand la clôture du jour repasse au-dessus de celle d'il y a 20 jours ; stop 3 ATR(14, jour),
 *                sortie quand elle repasse en dessous ; 90 jours au plus. Achats seulement.
 *   Feu vert : R attendu prédit par 200 arbres (src/cryptoAcct.json) ; les 25 % de signaux les plus faibles sont refusés.
 *   Risque 0,25 % du compte par trade (CRYPTO_ACCT_RISK), levier total ≤ 5 × ; frais 0,045 % + glissement 0,02 % par côté,
 *   funding Binance toutes les 8 h.
 * Recherche (scripts/crypto-acct-*.py, docs/crypto-acct-2026-12-12.txt) : réglages choisis sur 2020–2023, jugés sur 2024 → nov. 2026 :
 * +31 %/an, pire baisse −24 % avec le feu vert (+19 %/an, −36 % sans). CRYPTO_ACCT=0 pour le couper.
 */
const fs = require('fs');
const path = require('path');
const binance = require('./binance');

const FILE = 'crypto-acct.json';
const COST = 0.00065;
const H = 3600, H4 = 4 * H, D = 86400;
const STRATS = {
  cx_brk4h: { name: '4h breakout (both ways)', short: true },
  cx_trend20: { name: '20-day trend (buys)', short: false },
};

let model;
const loadModel = () => { if (model === undefined) { try { model = JSON.parse(fs.readFileSync(path.join(__dirname, 'cryptoAcct.json'), 'utf8')); } catch { model = null; } } return model; };

const inLeft = (bits, c) => c >= 0 && c < 256 && ((bits[c >>> 5] >>> (c & 31)) & 1) === 1;
/** R attendu du trade (arbres de scikit-learn, colonnes catégorielles en premier). */
function predict(m, x) {
  const row = m.order.map((k) => x[k]);
  let z = m.base;
  for (const t of m.trees) {
    let i = 0;
    while (!t.is_leaf[i]) {
      const v = row[t.feature_idx[i]];
      let left;
      if (v === null || v === undefined || Number.isNaN(v)) left = !!t.missing_go_to_left[i];
      else if (t.is_categorical[i]) left = inLeft(t.bits[t.bitset_idx[i]], v);
      else left = v <= t.num_threshold[i];
      i = left ? t.left[i] : t.right[i];
    }
    z += t.value[i];
  }
  return z;
}

/** ATR(14) lissé (Wilder) de chaque bougie. */
function atrOf(b, n = 14) {
  const out = new Array(b.length).fill(NaN);
  let a = NaN;
  for (let k = 1; k < b.length; k++) {
    const pc = b[k - 1].c, tr = Math.max(b[k].h - b[k].l, Math.abs(b[k].h - pc), Math.abs(b[k].l - pc));
    a = Number.isNaN(a) ? tr : a + (tr - a) / n;
    out[k] = a;
  }
  return out;
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

/** Indicateurs 1 h à la dernière bougie close avant `entry` (même calcul que scripts/crypto-acct-export.py). */
function hourly(bars, entry) {
  let i = -1;
  for (let k = bars.length - 1; k >= 0; k--) if (bars[k].t <= entry - H) { i = k; break; }
  if (i < 0) return null;
  const c = (k) => (k >= 0 ? bars[k].c : NaN), ret = (n) => c(i) / c(i - n) - 1;
  const A = atrOf(bars.slice(Math.max(0, i - 400), i + 1));
  const w = (n) => (i - n + 1 >= 0 ? bars.slice(i - n + 1, i + 1) : null);
  const w720 = w(720), w168 = w(168), w24 = w(24);
  const vm = w168 ? mean(w168.map((b) => b.v)) : NaN, vs = w168 ? Math.sqrt(mean(w168.map((b) => (b.v - vm) ** 2))) : NaN;
  return {
    r24: ret(24), r168: ret(168), r720: ret(720), atrp: A[A.length - 1] / c(i),
    sma: w720 ? c(i) / mean(w720.map((b) => b.c)) - 1 : NaN,
    vz: w168 ? (bars[i].v - vm) / vs : NaN,
    dz: w24 && w24.every((b) => b.bv !== undefined && b.v > 0) ? mean(w24.map((b) => (2 * b.bv - b.v) / b.v)) : NaN,
  };
}

/** Caractéristiques du feu vert (ordre de model.names). */
function features(m, { coin, sid, dir, entry, riskPct, funding, bars, btc }) {
  const a = hourly(bars, entry), b = hourly(btc, entry);
  if (!a || !b) return null;
  return [dir, a.r24 * dir, a.r168 * dir, a.r720 * dir, a.atrp, a.sma * dir, a.vz, a.dz * dir, Number.isFinite(funding) ? funding * dir : NaN,
    b.r168 * dir, b.r720 * dir, Math.floor(entry / H) % 24, (Math.floor(entry / D) + 4) % 7, m.coins.indexOf(coin), m.sids.indexOf(sid), riskPct];
}

/** Signaux sur bougies closes. bars4 / bars1d : bougies closes, la dernière vient de se clore. */
function signal4h(bars4) {
  const n = bars4.length, i = n - 1;
  if (n < 40) return null;
  const prev = bars4.slice(i - 20, i), hi = Math.max(...prev.map((b) => b.h)), lo = Math.min(...prev.map((b) => b.l));
  const A = atrOf(bars4)[i];
  const dir = bars4[i].c > hi ? 1 : bars4[i].c < lo ? -1 : 0;
  return { dir, atr: A, close: bars4[i].c, t: bars4[i].t };
}
function trend1d(bars1d) {
  const n = bars1d.length, i = n - 1;
  if (n < 40) return null;
  const m = (k) => Math.sign(bars1d[k].c / bars1d[k - 20].c - 1);
  return { m: m(i), prev: m(i - 1), atr: atrOf(bars1d)[i], t: bars1d[i].t };
}

const fresh = () => ({ start: 100, equity: 100, positions: {}, closed: [], refused: [], last4h: 0, last1d: 0, lastFund: 0, prices: {} });

/**
 * Prop firm crypto Crypto Fund Trader « Break » 50K (12/12/2026, demande de l'utilisateur ; cryptofundtrader.com) : objectif
 * 3 000 $, perte max suiveuse 4 % (2 000 $) sous le plus haut solde fermé, touchée par l'équité, pas de perte du jour, pas de
 * minimum de jours ; financé : 80 %, retrait à la demande (ici chaque semaine) si le meilleur jour du cycle ≤ 40 % du gain du
 * cycle, positions fermées au retrait. Prix 139 $ + activation 198 $ une fois réussi.
 * Mêmes signaux et même feu vert que le compte 100 €, risque fixe CRYPTO_PROP_RISK % du capital (1 %, 500 $) par trade.
 * Recherche (scripts/crypto-prop-sim.py, docs/crypto-prop-2026-12-12.txt), 1 an, 103 départs 2022 → 2025, risque 1 % avec
 * feu vert : gain net médian +6 760 $ (10 % pires −9 571 $), 1re éval réussie 48 % en 5 j médians, ~15 financés perdus / an.
 * Deux comptes : 'cftb_eval' (évaluation, rachetée après chaque échec ou réussite) et 'cftb_funded' (financé d'office).
 */
const PROPS = {
  cftb_eval: { label: 'CFT Break 50K · evaluation', firm: 'Crypto Fund Trader', cap: 50_000, phase: 'eval', target: 3000, trail: 2000, price: 139 },
  cftb_funded: { label: 'CFT Break 50K · funded', firm: 'Crypto Fund Trader', cap: 50_000, phase: 'funded', trail: 2000, split: 0.8, payEveryDays: 7, payCons: 0.4, price: 139 + 198 },
};
const freshProp = (P, attempt = 1) => ({ attempt, equity: P.cap, peak: P.cap, positions: {}, closed: [], dayKey: null, dayStart: P.cap, cycle: {}, lastPay: null, since: null });
const valueOf = (b, prices) => b.equity + Object.values(b.positions).reduce((s, p) => s + (prices[p.coin] ? p.dir * (prices[p.coin] / p.entry - 1) * p.notional : 0) + (p.funding || 0) - COST * p.notional, 0);

/**
 * Prix (mark) et funding de toutes les cryptos du compte, un seul appel Binance. Binance injoignable (pays ou hébergeur bloqué) :
 * Hyperliquid (même contrat perpétuel, funding horaire ramené à 8 h ; pas d'achats agressifs → caractéristique « dz » manquante).
 */
let source = 'binance';
async function marks(fetcher = fetch) {
  try {
    const res = await fetcher(`${binance.HOST}/fapi/v1/premiumIndex`, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`Binance premiumIndex ${res.status}`);
    const out = {};
    for (const r of await res.json()) out[r.symbol] = { price: +r.markPrice, funding: +r.lastFundingRate };
    source = 'binance';
    return out;
  } catch (err) {
    const ctx = await require('./hyperliquid').assetCtxs(fetcher);
    if (source !== 'hyperliquid') console.warn(`[crypto] ${err.message} : prix Hyperliquid`);
    source = 'hyperliquid';
    const out = {};
    for (const [coin, c] of Object.entries(ctx)) if (c.markPx > 0) out[`${coin}USDT`] = { price: c.markPx, funding: c.funding * 8 };
    return out;
  }
}
async function klinesAny(sym, sec, limit) {
  if (source === 'binance') return binance.klines(sym, sec, { limit });
  const now = Math.floor(Date.now() / 1000);
  return require('./hyperliquid').candles(sym.replace(/USDT$/, ''), sec, { from: now - limit * sec });
}
async function lastFunding(sym, fetcher = fetch) {
  if (source !== 'binance') return NaN; // (le funding du moment est déjà dans les prix Hyperliquid, mais pas au même rythme que l'entraînement)
  const res = await fetcher(`${binance.HOST}/fapi/v1/fundingRate?symbol=${sym}&limit=1`, { signal: AbortSignal.timeout(15_000) });
  const j = await res.json().catch(() => null);
  return Array.isArray(j) && j.length ? +j[j.length - 1].fundingRate : NaN;
}

const fmt = (v) => (v >= 100 ? v.toFixed(2) : v >= 1 ? v.toFixed(4) : v.toFixed(5));
const eur = (v) => `${v < 0 ? '−' : ''}€${Math.abs(v).toFixed(2)}`;

function closePos(st, key, price, reason, t) {
  const p = st.positions[key];
  const gross = p.dir * (price / p.entry - 1) * p.notional;
  const pnl = gross - 2 * COST * p.notional + (p.funding || 0);
  st.equity += pnl;
  const trade = { ...p, exit: price, exitT: t, reason, pnl, R: pnl / p.riskEur, equity: st.equity };
  delete st.positions[key];
  st.closed.push(trade);
  if (st.closed.length > 500) st.closed = st.closed.slice(-500);
  return trade;
}

/** Ferme toutes les positions d'un compte de prop firm au cours du moment. */
function closeAll(b, prices, reason, t) {
  return Object.keys(b.positions).map((key) => closePos(b, key, prices[b.positions[key].coin] || b.positions[key].entry, reason, t));
}
/**
 * Règles CFT Break : perte max suiveuse (plus haut solde fermé − trail) touchée par l'équité → compte perdu (racheté) ;
 * évaluation : objectif atteint (équité) → réussie, positions fermées, nouvelle évaluation ; financé : retrait chaque semaine.
 */
function propRules(id, b, P, prices, now) {
  const out = [];
  const day = Math.floor(now / D);
  let v = valueOf(b, prices);
  if (b.dayKey !== day) { if (b.dayKey !== null) b.cycle[b.dayKey] = v - b.dayStart; b.dayKey = day; b.dayStart = v; }
  b.peak = Math.max(b.peak, b.equity);
  const end = (result, extra = {}) => {
    closeAll(b, prices, result === 'fail' ? 'max loss (account lost)' : result === 'pass' ? 'target reached' : 'payout', now);
    const rec = { attempt: b.attempt, result, t: now, since: b.since, balance: b.equity, ...extra };
    const hist = [...(b.history || []), rec].slice(-50);
    return { rec, hist };
  };
  if (v <= b.peak - P.trail) {
    const { rec, hist } = end('fail');
    Object.assign(b, freshProp(P, b.attempt + 1), { since: now, history: hist, paid: b.paid || 0, payouts: b.payouts || 0 });
    out.push({ type: 'pfail', acct: id, ...rec });
    return out;
  }
  if (P.phase === 'eval' && v >= P.cap + P.target) {
    const { rec, hist } = end('pass', { days: Math.round((now - b.since) / D * 10) / 10 });
    Object.assign(b, freshProp(P, b.attempt + 1), { since: now, history: hist });
    out.push({ type: 'ppass', acct: id, ...rec });
    return out;
  }
  if (P.phase === 'funded' && now - (b.lastPay ?? b.since) >= P.payEveryDays * D && v > P.cap) {
    const days = Object.values({ ...b.cycle, [day]: v - b.dayStart });
    const gain = v - P.cap, best = Math.max(0, ...days);
    if (best <= P.payCons * gain) {
      const { rec } = end('payout');
      const amount = (b.equity - P.cap) * P.split;
      if (amount > 0) {
        b.paid = (b.paid || 0) + amount; b.payouts = (b.payouts || 0) + 1;
        b.history = [...(b.history || []), { ...rec, amount }].slice(-50);
        b.equity = P.cap; b.peak = P.cap; b.cycle = {}; b.dayStart = P.cap; b.lastPay = now;
        out.push({ type: 'ppayout', acct: id, ...rec, amount });
      }
    }
  }
  return out;
}

/**
 * Un passage. deps (tests) : { now, marks, klines, funding }.
 * Retourne les événements { type: 'open' | 'close' | 'refused', … }.
 */
async function run({ cfg, store, channel, publish = true }, deps = {}) {
  if (!cfg.cryptoAcct) return [];
  const m = loadModel();
  const now = deps.now ?? Math.floor(Date.now() / 1000);
  const st = { ...fresh(), ...store.loadJson(FILE, {}) };
  const coins = m?.coins || ['BTC', 'ETH', 'SOL', 'XRP', 'ADA', 'DOGE', 'LTC', 'LINK', 'DOT', 'BCH', 'AVAX'];
  const kl = deps.klines || klinesAny;
  const events = [];
  const px = await (deps.marks || marks)();
  st.source = deps.marks ? 'test' : source;
  for (const c of coins) if (px[`${c}USDT`]) st.prices[c] = px[`${c}USDT`].price;
  // comptes de prop firm (mêmes signaux) : st.props[id], positions à risque fixe en $
  st.props = cfg.cryptoProp ? st.props || {} : {};
  if (cfg.cryptoProp) for (const [id, P] of Object.entries(PROPS)) st.props[id] = { ...freshProp(P), since: now, history: [], ...(st.props[id] || {}) };
  const books = [{ id: 'main', b: st }, ...Object.entries(st.props).map(([id, b]) => ({ id, b, P: PROPS[id] }))];

  // 1. Funding toutes les 8 h (payé par les achats quand il est positif)
  const f8 = Math.floor(now / (8 * H));
  if (f8 > st.lastFund) {
    if (st.lastFund) for (const { b } of books) for (const p of Object.values(b.positions)) { const r = px[`${p.coin}USDT`]?.funding; if (Number.isFinite(r)) p.funding = (p.funding || 0) - p.dir * r * p.notional; }
    st.lastFund = f8;
  }
  // 2. Stops touchés (cours du moment)
  for (const { id, b } of books) for (const [key, p] of Object.entries(b.positions)) {
    const price = st.prices[p.coin];
    if (!price) continue;
    if ((p.dir > 0 && price <= p.sl) || (p.dir < 0 && price >= p.sl)) {
      const gap = now - (st.lastPass || 0) > 600; // passage précédent il y a plus de 10 min : sortie au cours du moment
      const trade = closePos(b, key, gap ? price : p.sl, p.trail ? 'trailing stop' : 'stop loss', now);
      if (id === 'main') events.push({ type: 'close', trade }); else events.push({ type: 'pclose', acct: id, trade });
    }
  }
  // 3. Nouvelle bougie 4 h (ou journalière) close : stops suiveurs, sorties, signaux
  const b4 = Math.floor(now / H4) * H4, b1 = Math.floor(now / D) * D;
  const new4 = b4 > st.last4h && now - b4 >= 60, new1 = b1 > st.last1d && now - b1 >= 60;
  if (new4 || new1) {
    const cands = [];
    const hist = {};
    for (const coin of coins) {
      const sym = `${coin}USDT`;
      try {
        const bars4 = (await kl(sym, H4, 120)).filter((b) => b.t + H4 <= now);
        const bars1d = new1 ? (await kl(sym, D, 80)).filter((b) => b.t + D <= now) : null;
        hist[coin] = { bars4 };
        const s4 = signal4h(bars4);
        const ev = (id, trade) => events.push(id === 'main' ? { type: 'close', trade } : { type: 'pclose', acct: id, trade });
        if (new4 && s4) {
          const key = `cx_brk4h:${coin}`;
          for (const { id, b } of books) {
            const p = b.positions[key];
            if (!p) continue;
            p.best = p.dir > 0 ? Math.max(p.best, s4.close) : Math.min(p.best, s4.close);
            const tr = p.best - p.dir * 5 * s4.atr;
            if ((p.dir > 0 && tr > p.sl) || (p.dir < 0 && tr < p.sl)) { p.sl = tr; p.trail = true; }
            if (s4.t + H4 - p.entryT >= 60 * H4) ev(id, closePos(b, key, st.prices[coin] || s4.close, 'time limit (10 days)', now));
          }
          if (s4.dir) cands.push({ coin, sid: 'cx_brk4h', dir: s4.dir, risk: 2 * s4.atr });
        }
        const t1 = bars1d && trend1d(bars1d);
        if (t1) {
          const key = `cx_trend20:${coin}`;
          for (const { id, b } of books) {
            const p = b.positions[key];
            if (p && (t1.m === -1 || t1.t + D - p.entryT >= 90 * D)) ev(id, closePos(b, key, st.prices[coin] || bars1d[bars1d.length - 1].c, t1.m === -1 ? 'trend reversed' : 'time limit (90 days)', now));
          }
          if (t1.m === 1 && t1.prev !== 1) cands.push({ coin, sid: 'cx_trend20', dir: 1, risk: 3 * t1.atr });
        }
      } catch (err) {
        console.warn(`[crypto] ${coin} : ${err.message}`);
      }
    }
    const free = (cd) => books.some(({ b }) => !b.positions[`${cd.sid}:${cd.coin}`]);
    cands.splice(0, cands.length, ...cands.filter(free));
    if (cands.length) {
      const btc = (await kl('BTCUSDT', H, 1000)).filter((b) => b.t + H <= now);
      for (const cd of cands) {
        const price = st.prices[cd.coin];
        if (!price || !(cd.risk > 0)) continue;
        const riskPct = cd.risk / price;
        let pred = null;
        if (m) {
          try {
            const bars = cd.coin === 'BTC' ? btc : (await kl(`${cd.coin}USDT`, H, 1000)).filter((b) => b.t + H <= now);
            const funding = await (deps.funding || lastFunding)(`${cd.coin}USDT`);
            const x = features(m, { ...cd, entry: now, riskPct, funding, bars, btc });
            if (x) pred = predict(m, x);
          } catch (err) { console.warn(`[crypto] feu vert ${cd.coin} : ${err.message}`); }
        }
        const green = pred === null || pred >= m.min;
        if (!green && cfg.cryptoAcctAi === 'block') {
          const r = { ...cd, price, pred, t: now };
          st.refused.push(r); if (st.refused.length > 100) st.refused = st.refused.slice(-100);
          events.push({ type: 'refused', ...r });
          continue;
        }
        const key = `${cd.sid}:${cd.coin}`;
        const pos = (riskEur) => ({ coin: cd.coin, sid: cd.sid, dir: cd.dir, entry: price, entryT: now, sl: price - cd.dir * cd.risk, best: price, riskEur, notional: riskEur / riskPct, pred, green, funding: 0 });
        // comptes de prop firm : risque fixe en $ (levier 1:100 chez CFT, jamais atteint ici)
        for (const { id, b, P } of books) {
          if (id === 'main' || b.positions[key]) continue;
          const q = pos(P.cap * cfg.cryptoPropRisk / 100);
          if (Object.values(b.positions).reduce((s, p) => s + p.notional, 0) + q.notional > 100 * b.equity) continue;
          b.positions[key] = q; events.push({ type: 'popen', acct: id, pos: q });
        }
        if (st.positions[key]) continue;
        const riskEur = st.equity * cfg.cryptoAcctRisk / 100, notional = riskEur / riskPct;
        const used = Object.values(st.positions).reduce((s, p) => s + p.notional, 0);
        if (used + notional > cfg.cryptoAcctLev * st.equity) continue;
        st.positions[key] = pos(riskEur);
        events.push({ type: 'open', pos: st.positions[key] });
      }
    }
    if (new4) st.last4h = b4;
    if (new1) st.last1d = b1;
  }
  // 4. Règles des comptes de prop firm (à chaque passage, équité au cours du moment)
  for (const { id, b, P } of books) if (P) events.push(...propRules(id, b, P, st.prices, now));
  st.lastPass = now;
  store.saveJson(FILE, st);
  if (publish && channel) for (const ev of events.filter((e) => !['refused', 'popen', 'pclose'].includes(e.type))) {
    try { await channel.sendText(message(ev, st)); } catch (err) { console.error(`[crypto] envoi impossible : ${err.message}`); }
  }
  for (const ev of events) console.log(`[crypto] ${ev.acct ? `${ev.acct} ` : ''}${ev.type} ${ev.pos?.coin || ev.trade?.coin || ev.coin || ''} ${ev.pos?.sid || ev.trade?.sid || ev.sid || ''}${ev.trade ? ` ${ev.trade.R.toFixed(2)} R` : ''}${ev.amount ? ` ${ev.amount.toFixed(0)} $` : ''}`);
  return events;
}

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const usd = (v) => `${v < 0 ? '−' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
function message(ev, st) {
  if (ev.acct) {
    const P = PROPS[ev.acct];
    if (ev.type === 'ppass') return `🏁 <b>${esc(P.label)}</b> · evaluation #${ev.attempt} <b>passed</b> in ${ev.days} days (balance ${usd(ev.balance)}) · a new evaluation starts`;
    if (ev.type === 'pfail') return `❌ <b>${esc(P.label)}</b> · account #${ev.attempt} lost (max loss: ${usd(P.trail)} below the highest balance) · balance ${usd(ev.balance)} · restarting (${usd(P.price)})`;
    if (ev.type === 'ppayout') return `💸 <b>${esc(P.label)}</b> · payout ${usd(ev.amount)} (${Math.round(P.split * 100)} % of the profit) · total paid ${usd(st.props?.[ev.acct]?.paid || ev.amount)}`;
  }
  if (ev.type === 'open') {
    const p = ev.pos;
    const light = p.pred === null ? 'no green light model' : `green light ✅ (${p.pred >= 0 ? '+' : ''}${p.pred.toFixed(2)} R expected)`;
    return `🪙 <b>Crypto account (€100)</b> · ${p.dir > 0 ? '🟢 LONG' : '🔴 SHORT'} <b>${esc(p.coin)}</b>\n${esc(STRATS[p.sid].name)} · entry ${fmt(p.entry)} · stop ${fmt(p.sl)}\nposition ${eur(p.notional)} · risk ${eur(p.riskEur)} · ${light}`;
  }
  const t = ev.trade;
  return `🪙 <b>Crypto account (€100)</b> · closed ${t.dir > 0 ? 'long' : 'short'} <b>${esc(t.coin)}</b> (${esc(t.reason)})\n${fmt(t.entry)} → ${fmt(t.exit)} · ${t.R >= 0 ? '+' : ''}${t.R.toFixed(2)} R (${t.pnl >= 0 ? '+' : ''}${eur(t.pnl)}) · balance ${eur(st.equity)}`;
}

/** Vue du compte pour le site (livePush) et /crypto. */
function view(store) {
  const st = store.loadJson(FILE, null);
  if (!st) return null;
  const open = Object.values(st.positions || {}).map((p) => {
    const price = st.prices?.[p.coin];
    const unr = price ? p.dir * (price / p.entry - 1) * p.notional : 0;
    return { coin: p.coin, sid: p.sid, side: p.dir > 0 ? 'long' : 'short', entry: p.entry, sl: p.sl, entryT: p.entryT, notional: p.notional, unrealized: unr, pred: p.pred, price };
  });
  const unr = open.reduce((s, p) => s + p.unrealized, 0);
  return {
    start: st.start, equity: st.equity, value: st.equity + unr, currency: '€', open,
    closed: (st.closed || []).slice(-100).map((t) => ({ coin: t.coin, sid: t.sid, side: t.dir > 0 ? 'long' : 'short', entry: t.entry, exit: t.exit, entryT: t.entryT, exitT: t.exitT, pnl: t.pnl, R: t.R, reason: t.reason, pred: t.pred })),
    refused: (st.refused || []).slice(-30).map((r) => ({ coin: r.coin, sid: r.sid, side: r.dir > 0 ? 'long' : 'short', price: r.price, pred: r.pred, t: r.t })),
    strategies: Object.entries(STRATS).map(([sid, s]) => ({ sid, name: s.name })),
    props: Object.entries(st.props || {}).filter(([id]) => PROPS[id]).map(([id, b]) => {
      const P = PROPS[id], hist = b.history || [];
      const value = valueOf(b, st.prices || {});
      return {
        id, label: P.label, firm: P.firm, phase: P.phase, cap: P.cap, target: P.target || null, floor: b.peak - P.trail, balance: b.equity, value,
        attempt: b.attempt, since: b.since, passes: hist.filter((h) => h.result === 'pass').length, fails: hist.filter((h) => h.result === 'fail').length,
        paid: b.paid || 0, payouts: b.payouts || 0, cost: P.price * b.attempt, open: Object.keys(b.positions).length,
        history: hist.slice(-10), closed: (b.closed || []).slice(-30).map((t) => ({ coin: t.coin, sid: t.sid, side: t.dir > 0 ? 'long' : 'short', entryT: t.entryT, exitT: t.exitT, pnl: t.pnl, R: t.R, reason: t.reason })),
      };
    }),
  };
}

module.exports = { PROPS, propRules, valueOf, run, view, predict, features, hourly, atrOf, signal4h, trend1d, loadModel, message, FILE, STRATS };
