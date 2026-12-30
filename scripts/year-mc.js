#!/usr/bin/env node
/**
 * Monte Carlo sur 1 an, compte par compte (demande de l'utilisateur, 09/12/2026), réglages actuels du bot (v6.51).
 * Chaque trajectoire = 1 année de jours ouvrés tirés au hasard parmi les journées réelles de src/mcDays.json
 * (déc. 2024 → nov. 2026) + les trades « le dollar mène l'or » et « l'argent mène l'or » rejoués par le moteur du bot :
 *   évaluation achetée → échec : rachetée le jour ouvré suivant → réussite : compte financé, retraits selon les règles
 *   de la firme (cycle de jours gagnants, part du gain, plafond, part du trader) → compte financé perdu : nouvelle évaluation.
 * Résultat : gain net de l'année (retraits reçus − évaluations achetées), sans frais d'activation ni abonnement mensuel.
 * Usage : PATHS=1000 node scripts/year-mc.js
 */
const path = require('path');
const cfg = require('../src/config');
const { runPhase, ftmoDay, cmeDay, payoutConsistent } = require('../src/ftmo');
const { accountOf, createFtmo, programOf } = require('../src/ftmoAccount');
const { rng, businessDays, phaseOptions } = require('../src/timeMachine');
const { backtest } = require('../src/gold');

const PATHS = Number(process.env.PATHS || 1000);
const H = Number(process.env.HORIZON || 365); // durée simulée en jours calendaires (HORIZON=30 : un mois)
const DAY = 86400;
const store = { loadJson: (k, d) => d, saveJson: () => {}, getMeta: () => null, setMeta: () => {} };
const MC = require('../src/mcDays.json');
const R = path.join(__dirname, '..', 'data', 'research');

// journées de mcDays + trades g_usdlead et g_aglead des mêmes jours
const dates = [];
for (let t = Date.parse(`${MC.from}T00:00:00Z`) / 1000; dates.length < MC.days.length; t += DAY) {
  const wd = new Date(t * 1000).getUTCDay(); if (wd !== 0 && wd !== 6) dates.push(new Date(t * 1000).toISOString().slice(0, 10));
}
const from = Date.parse(`${MC.from}T00:00:00Z`) / 1000 - 40 * DAY, to = Date.parse(`${MC.to}T23:59:59Z`) / 1000;
// NOLEAD=1 : sans les trades « le dollar / l'argent mène l'or » (fichiers 5 min absents ; stratégies retirées des comptes depuis le 10/12/2026)
const NOLEAD = process.env.NOLEAD === '1';
const gold = NOLEAD ? [] : require(path.join(R, 'xauusd-5m.json')).filter((b) => b[0] >= from && b[0] <= to).map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
const extra = new Map();
function addLead(mod, sid) {
  const list = backtest(mod.STRATEGY, gold, { size: 1000, feePct: 0.005, barSec: 300, market: 'gold' }).list;
  for (const t of list) {
    const d = ftmoDay(t.entryT), base = Date.parse(`${d}T00:00:00Z`) / 1000;
    if (!extra.has(d)) extra.set(d, []);
    extra.get(d).push({ s: sid, i: 1, o: t.entryT - base, d: Math.max(60, t.exitT - t.entryT), e: t.entry, l: t.initSl ?? t.sl, p: t.pnlPct, w: t.worstPct ?? Math.min(0, t.pnlPct), c: t.entry * 10, f: 3.5 });
  }
  return list.length;
}
const U = require('../src/usdlead');
if (!NOLEAD) for (const f of require('fs').readdirSync(R).filter((x) => /^EURUSDT-1h-/.test(x))) for (const b of require(path.join(R, f))) U.state.bars.set(b.t, b.c);
U.state.at = 2e9;
const nU = NOLEAD ? 0 : addLead(U, 'gold:g_usdlead');
const A9 = require('../src/aglead');
if (!NOLEAD) for (const b of require(path.join(R, 'polygon-SLV-5m-2024-11-18.json'))) A9.state.bars.set(b.t, b.c);
A9.state.at = 2e9;
const nA = NOLEAD ? 0 : addLead(A9, 'gold:g_aglead');
// EXTRA=fichier.json : trades d'un marché absent de src/mcDays.json (scripts/mc-extra-intraday.js), ajoutés aux mêmes journées
let nX = 0;
if (process.env.EXTRA) for (const [d, l] of Object.entries(require(path.resolve(process.env.EXTRA)))) { if (!extra.has(d)) extra.set(d, []); extra.get(d).push(...l); nX += l.length; }
// DROP=gold:g_nypdl,gold:g_mom8 : retirer ces stratégies de toutes les journées (pour comparer)
const DROP = new Set((process.env.DROP || '').split(',').filter(Boolean));
// AIREF=fichier.json AIMODEL=nom : trades refusés par une IA (scripts/ai-gbm.py, OUT=…), clé « marché:stratégie:entrée »
const INTRA = process.env.INTRA === '1', FK = Number(process.env.FK || 0.5);
const PATHLOG = process.env.PATHLOG || null, PATHN = Number(process.env.PATHN || 40);
const MK = [], SK = [], idx = (l, v) => { let i = l.indexOf(v); if (i < 0) { i = l.length; l.push(v); } return i; };
// AIQ=fichier.json AISIZE=règle : taille selon la confiance de l'IA (quantile hors échantillon du trade, clé « marché:stratégie:entrée ») ;
// règle « q1:m1,q2:m2,… » = multiplicateur m du risque sous chaque quantile q (dernier = au-dessus), m 0 = refusé
const AIQ = process.env.AIQ ? require(path.resolve(process.env.AIQ)) : null;
const AISIZE = (process.env.AISIZE || '').split(',').filter(Boolean).map((x) => x.split(':').map(Number));
const aiMul = (key) => { const q = AIQ?.[key]; if (q === undefined || !AISIZE.length) return 1; for (const [lim, m] of AISIZE) if (q < lim) return m; return AISIZE[AISIZE.length - 1][1]; };
const AIREF = process.env.AIREF ? new Set(require(path.resolve(process.env.AIREF))[process.env.AIMODEL]) : null;
// SKIPDIS=1 : pas de trade « dollar » les jours où « l'argent » part dans l'autre sens
const dir = (x) => (x.l < x.e ? 1 : -1);
// TPV=nas100:n_noise=0.75,gold:g_orb30=1 : ces stratégies avec le gain pris à K × le risque (fichiers de scripts/tp-sweep-build.js)
const TPV = new Map((process.env.TPV || '').split(',').filter(Boolean).map((x) => { const j = x.lastIndexOf('='); return [x.slice(0, j), x.slice(j + 1)]; }));
const TPF = {};
const TPS = {};
for (const K of new Set(TPV.values())) { TPF[K] = require(path.join(R, `mc-tp-${K}.json`)); TPS[K] = new Set(Object.values(TPF[K]).flat().map((x) => x.s)); }
const ALL = MC.days.map((day0, k) => {
  // variante absente du fichier (ex. n_orb15_t075) : prise sur la stratégie d'origine (même entrée, même stop), renommée
  const day = TPV.size ? [...day0.filter((x) => !TPV.has(x.s)), ...[...TPV].flatMap(([sid, K]) => { const src = TPS[K].has(sid) ? sid : sid.replace(/_t(05|075|1)$/, '');
    return (TPF[K][dates[k]] || []).filter((x) => x.s === src).map((x) => ({ ...x, s: sid })); })] : [...day0];
  // SORTO=1 (ou TPV) : trades du jour triés par heure d'entrée puis stratégie, pour comparer une variante à la base sans effet d'ordre
  if (TPV.size || process.env.SORTO === '1') day.sort((a, b) => a.o - b.o || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
  let ex = extra.get(dates[k]) || [];
  if (process.env.SKIPDIS === '1') {
    const ag = ex.find((x) => x.s === 'gold:g_aglead');
    if (ag) ex = ex.filter((x) => !(x.s === 'gold:g_usdlead' && dir(x) !== dir(ag)));
  }
  const base = Date.parse(`${dates[k]}T00:00:00Z`) / 1000;
  const kept = [...day, ...ex].filter((x) => !DROP.has(x.s) && !(AIREF && AIREF.has(`${x.s.replace(/_k(05|075|1|15|2)$/, '')}:${base + x.o}`))  /* variante « objectif K R » : même entrée que l'origine */);
  if (AIQ) for (let j = kept.length - 1; j >= 0; j--) { const mul = aiMul(`${kept[j].s.replace(/_k(05|075|1|15|2)$/, '')}:${base + kept[j].o}`); if (mul === 0) kept.splice(j, 1); else if (mul !== 1) kept[j] = { ...kept[j], aiMul: mul }; }
  kept.date = dates[k]; kept.base = base; // date réelle (annonces du jour, NEWS)
  return kept;
});
// HALF=1 / 2 : tirer les journées dans la 1re / 2e moitié seulement (choix / vérification)
const PMAX = Number(process.env.PMAX || 0), LDCAP = Number(process.env.LDCAP || 0), ACT = Number(process.env.ACT || 0);
const HALF = Number(process.env.HALF || 0), mid = Math.floor(ALL.length / 2);
const DAYS = HALF === 1 ? ALL.slice(0, mid) : HALF === 2 ? ALL.slice(mid) : ALL;
// EM / FX : multiplicateur du risque en évaluation / une fois financé (en plus des réglages) ; PSHARE : part du gain retirée (au lieu de la règle)
// ONE=1 : un seul trade par jour (le 1er qui s'ouvre), journée finie ensuite, gagné ou perdu (idée de l'utilisateur, 09/12/2026)
const ONE = process.env.ONE === '1';
const oneADay = (opt, force = false) => { // force : compte « 1 trade par jour » (A.oneTradeDay, lucid1)
  if (!ONE && !force) return opt;
  const used = new Set(), inner = opt.sizer;
  return { ...opt, sizer: (tr, st) => {
    const d = ftmoDay(tr.entryT); if (used.has(d)) return 0;
    const m = inner ? inner(tr, st) : 1; if (m > 0) used.add(d); return m;
  } };
};
const EM = Number(process.env.EM || 1), FX = Number(process.env.FX || 1), PSHARE = process.env.PSHARE ? Number(process.env.PSHARE) : null;

// FM=… : risque des prop firms une fois financées (fundedMul de FIRM_RULES), pour comparer
// RULES='{"apex":{"payout":{"consistency":50}}}' : règles de firme modifiées pour comparer (fusion dans FIRM_RULES)
if (process.env.RULES) for (const [id, o] of Object.entries(JSON.parse(process.env.RULES))) { const F = require('../src/ftmoAccount').FIRM_RULES[id]; Object.assign(F, { ...o, payout: { ...F.payout, ...(o.payout || {}) } }); }
if (process.env.FM) for (const F of Object.values(require('../src/ftmoAccount').FIRM_RULES)) F.fundedMul = Number(process.env.FM);
const PRICE = { lucid: 136, bulenox: 19, topstep: 49, apex: 60, tradeify: 99, mffu: 92, mffur: 138, mffup: 133, lucidpro: 172, luciddaily: 108, luciddaily100s: 200, alphas: 129, luciddaily150: 300, ...JSON.parse(process.env.PRICES || '{}') }; // PRICES='{"mffuu":79}' : prix d'évaluation modifiés pour comparer
// comptes passés en 100K (ACCOUNTS_100K, 15/12/2026) : prix estimé de l'évaluation 100K
const PRICE100 = { topstepu: 99, luciddailyu: 200 };
const priceOf = (A) => (A.oneDayBase && !(A.id in PRICE) ? priceOf({ ...accountOf(cfg, A.oneDayBase), capital: A.capital }) : null) ?? ((A.capital === 100_000 && PRICE100[A.id]) || (PRICE[A.id] ?? PRICE[require('../src/ftmoAccount').ULTRA_BASE[A.id]] ?? PRICE[require('../src/ftmoAccount').SELECT_BASE[A.id]] ?? PRICE[(A.firm || 'lucid').toLowerCase().replace('myfundedfutures', 'mffu')] ?? 136));

// Comptes FTMO (gold, nas100, ftmo6 ; 17/12/2026) : challenge en 2 étapes (+10 % puis +5 %, perte du jour 5 %, perte max 10 %
// fixe), financé : tout le gain retiré tous les 14 jours, 80 % pour le trader, prix de l'évaluation remboursé au 1er retrait
const FTMO_IDS = new Set(['gold', 'nas100', 'ftmo6', 'ftmo1', 'prime26', 'prime27', 'blitz']);
const isFtmo = (A) => !A.program && (FTMO_IDS.has(A.id) || A.firm === 'FTMO');
const FTMO_PRICE = { 10000: 89, 25000: 250, 50000: 345, 100000: 540, 200000: 1080 };
function yearOf(id) {
  // LIKEFTMO=1 (question de l'utilisateur, 24/12/2026) : stratégies, risques et « 1 trade par jour » du compte demandé, mais
  // évaluation et compte financé FTMO 1 étape (100 000 $, CFD, perte du jour 3 %, perte max 10 %, retraits tous les 14 j, 80 %)
  const LIKE = process.env.LIKEFTMO === '1';
  const A1 = accountOf(cfg, id), A0 = LIKE ? { ...A1, firm: 'FTMO', futures: false, program: undefined, label: `FTMO 100K · règles ${A1.label}` } : A1, T5 = !LIKE && A1.program?.payout?.rule === 'ftmo', FT = LIKE || T5 || isFtmo(A0); // T5 : The5ers (programme propre, retraits plafonnés)
  const A = FT && !T5 ? { ...A0, firm: 'FTMO', program: { ...programOf(cfg), split: 80, payout: { rule: 'ftmo', every: Number(process.env.FTMO_EVERY || 14) } } } : A0;
  const P = A.program;
  const s0 = LIKE ? { ...createFtmo({ cfg, store, account: id }).load(), capital: 100_000 } : createFtmo({ cfg, store, account: id }).load();
  const cap = Number(process.env.FTMOCAP) > 0 && FT ? Number(process.env.FTMOCAP) : s0.capital; // FTMOCAP=200000 : autre taille de compte FTMO (prix FTMO_PRICE)
  // NEWS=1 (défaut) : compte à plat autour des annonces USD fortes (A.newsFlat, LucidDaily financé) : trade intraday encore
  // ouvert dans une fenêtre (5 min avant → 2 min après, calendrier approximatif de src/newsCal.js) retiré (gain inconnu à la sortie forcée)
  const NC = require('../src/newsCal'), NEWS = process.env.NEWS !== '0';
  // Filtre de tendance journalière que le bot applique en direct sur les comptes CFD (FTMO, The5ers ; FTMO_TREND_FILTER), oublié ici jusqu'au
  // 30/12/2026 : gains surestimés (FTMO 100K 1 trade/jour : 25 000 $ affichés). TREND=0 pour l'enlever. Tendance de la veille : scripts/mc-trend.js
  const TREND = FT && !A.futures && !A.fixedRisk && A.trendFilter !== false && cfg.ftmoTrendFilter && process.env.TREND !== '0' ? require('../src/mcTrend.json').markets : null;
  const daysFor = (phase) => DAYS.map((day) => day.flatMap((x) => {
    if (NEWS && A.newsFlat?.includes(phase) && x.i && NC.overlaps(NC.approxEvents(day.date), day.base + x.o, day.base + x.o + x.d)) return [];
    const [m, sid] = x.s.split(':'), st = { id: sid, tf: x.i ? '5m' : '1d' };
    // INTRA=1 (15/12/2026) : pas de position gardée la nuit (règles des prop firms futures) : journalières à 0 ; une fois financé,
    // les stratégies intraday de l'évaluation au risque d'évaluation × FK (au lieu des journalières)
    if (TREND && x.i) { const d = TREND[m]?.[day.date]; if (d !== undefined && (d === 0 || (d === 1) !== (x.l < x.e))) return []; }
    const riskPct = INTRA ? (!x.i ? 0 : phase === 'funded' ? A.riskOf(m, st, 'eval') * FK : A.riskOf(m, st, phase) * EM)
      : A.riskOf(m, st, phase) * (phase === 'funded' ? FX : EM);
    return riskPct > 0 ? [{ ...x, m, riskPct: riskPct * (x.aiMul ?? 1) }] : [];
  }));
  const D = { eval: daysFor('eval'), funded: daysFor('funded') };
  const optE = phaseOptions(cfg, A0, { ...s0, phase: FT ? 1 : 'eval', capital: cap });
  const optE2 = FT && P.steps === 2 ? phaseOptions(cfg, A0, { ...s0, phase: 2, capital: cap }) : null;
  // SAMEDIR=n : pas plus de n positions ouvertes dans le même sens sur les indices (ensemble) / sur chaque autre marché
  const SD = Number(process.env.SAMEDIR || 0), grp = (m) => (['nas100', 'spx', 'dow', 'russell', 'nasx'].includes(m) ? 'idx' : m);
  const sdOpt = SD > 0 ? { maxSameDir: SD, sameDirKey: process.env.SDKEY === 'market' ? (tr) => tr.market : (tr) => grp(tr.market) } : {};
  Object.assign(optE, sdOpt); if (optE2) Object.assign(optE2, sdOpt);
  if (P.dayStopUsd) optE.dayStopPct = (P.dayStopUsd / cap) * 100;
  const optF = { ...phaseOptions(cfg, A0, { ...s0, phase: 'funded', capital: cap }), ...sdOpt, scaling: P.funded?.scaling || null, lockOnPayout: !FT };
  // OPENRISK=usd : risque total ouvert plafonné en évaluation (OPENRISKF=usd : en financé) ; ROOMFRAC=f : part de la marge restante
  // MFEK=0.5 : perte max suiveuse en cours de séance pour LucidDaily (src/ftmo.js intraTrail), meilleur moment du trade ≥ 0,5 R
  if (process.env.MFEK && /^luciddaily/.test(id)) { optE.intraTrail = Number(process.env.MFEK); optF.intraTrail = Number(process.env.MFEK); }
  if (Number(process.env.OPENRISK) > 0) optE.maxOpenRiskUsd = Number(process.env.OPENRISK);
  if (Number(process.env.OPENRISKF) > 0) optF.maxOpenRiskUsd = Number(process.env.OPENRISKF);
  if (Number(process.env.ROOMFRAC) > 0) optE.roomFrac = Number(process.env.ROOMFRAC);
  if (Number(process.env.ROOMFRACF) > 0) optF.roomFrac = Number(process.env.ROOMFRACF); // ROOMFRACF=f : idem une fois financé
  const pay = PSHARE ? { ...P.payout, share: PSHARE } : P.payout, split = (P.split ?? 90) / 100, price = T5 ? P.price : FT ? (FTMO_PRICE[cap] ?? 540) : priceOf(A);
  const now = Date.parse('2027-01-04T00:00:00Z') / 1000;
  const cal = businessDays(now, H); const end = now + H * DAY;
  const rand = rng(20261209);
  const nextWd = (t) => { let d = (Math.floor(t / DAY) + 1) * DAY; while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += DAY; return d; };
  const out = [], payDelay = [];
  for (let k = 0; k < PATHS; k++) {
    const pick = cal.map(() => Math.floor(rand() * DAYS.length));
    const trades = (phase) => cal.flatMap((d, j) => D[phase][pick[j]].map((x) => {
      const entryT = d + x.o;
      return { entryT, exitT: entryT + x.d, side: x.l < x.e ? 'long' : 'short', entry: x.e, initSl: x.l, pnlPct: x.p, worstPct: x.w, riskPct: x.riskPct, market: x.m, sid: x.s, contractUsd: x.c, contractFee: x.f };
    }));
    const TE = trades('eval'), TF = trades('funded');
    let t = now, bought = 0, paid = 0, nPay = 0, funded = 0, lostF = 0, first = null, passAt = null, fPaid = 0;
    // PATHLOG=dossier : les PATHN premiers parcours, trade par trade (site : Monte Carlo animé)
    const rec = PATHLOG && k < PATHN ? [] : null;
    const dd = (ts) => Math.round(((ts - now) / DAY) * 1000) / 1000;
    const logT = (l, ph) => { for (const x of l) rec.push(['T', dd(x.t), idx(MK, x.tr.market), idx(SK, x.tr.sid), x.tr.side === 'long' ? 1 : -1, Math.round(x.gain), Math.round(x.balance), ph]); };
    const flow = Array(12).fill(0), mo = (ts) => Math.min(11, Math.floor((ts - now) / (DAY * 365 / 12))); // flux par mois (MONTHLY=1)
    while (t < end) {
      bought++; flow[mo(t)] -= price;
      const until = P.windowDays ? Math.min(end, t + P.windowDays * DAY) : end;
      const elog = rec ? [] : null;
      if (rec) rec.push(['B', dd(t), price]);
      let r = runPhase(TE.filter((x) => x.entryT >= t && x.entryT < until), { ...oneADay(optE, !!A.oneTradeDay && A.oneTradeDay !== 'funded'), from: t, until, log: elog, start: { balance: cap, peak: cap, eodPeak: cap, dayPnl: {}, days: 0 } });
      if (optE2 && r.outcome === 'target') { // FTMO : 2e étape (vérification, +5 %) le jour ouvré suivant
        const t2 = nextWd(r.at);
        r = runPhase(TE.filter((x) => x.entryT >= t2 && x.entryT < end), { ...optE2, from: t2, until: end, log: elog, start: { balance: cap, peak: cap, eodPeak: cap, dayPnl: {}, days: 0 } });
      }
      if (rec) { logT(elog, 'e'); rec.push([r.outcome === 'target' ? 'P' : r.outcome === 'open' ? 'X' : 'F', dd(r.at), r.outcome]); }
      if (!first) first = r.outcome;
      if (r.outcome === 'target' && passAt == null) passAt = (r.at - now) / DAY;
      if (r.outcome === 'open') { if (!P.windowDays || until >= end) break; t = nextWd(until); continue; }
      if (r.outcome !== 'target') { t = nextWd(r.at); continue; }
      funded++;
      // compte financé : retraits (règle « lucid » : cycle de jours gagnants ≥ minDay, ≤ share du gain, ≤ cap, ≥ min, max retraits)
      const f0 = nextWd(r.at); let good = 0, n = 0, cycleStart = -Infinity; const cyc = new Map();
      let lastPay = f0;
      const payout = ({ day, t: tp, balance, capital, dayPnl }) => {
        const gain = balance - capital;
        if (pay.rule === 'ftmo') { if (tp - lastPay < pay.every * DAY || gain <= 0) return 0; const a = Math.min(gain, pay.cap ?? Infinity); if (a < (pay.min || 0)) return 0; lastPay = tp; n++; return a; }
        if ((dayPnl.get(day) || 0) >= pay.minDay) good++;
        cyc.set(day, dayPnl.get(day) || 0);
        if (pay.max && n >= pay.max) return 0;
        if (PMAX && n >= PMAX) return 0; // PMAX=5 (site, mode prudent) : retraits au plus par compte financé
        if (good < pay.cycleDays || gain <= 0 || balance <= cycleStart) return 0;
        if (!payoutConsistent(pay, cyc)) return 0;
        const amt = Math.min((gain - (pay.buffer || 0)) * (pay.buffer ? 1 : pay.share), pay.cap, LDCAP && /^luciddaily/.test(id) ? LDCAP : Infinity); // LDCAP=3000 : LucidDaily plafonné (mode prudent)
        if (pay.min && !(amt >= pay.min)) return 0;
        good = 0; n++; cycleStart = balance - amt; cyc.clear();
        return amt;
      };
      const flog = rec ? [] : null;
      const rf = runPhase(TF.filter((x) => x.entryT >= f0), { ...oneADay(optF, !!A.oneTradeDay && A.oneTradeDay !== 'eval'), from: f0, until: end, target: Infinity, bestDayPct: 0, payout, log: flog, start: { balance: cap, peak: cap, eodPeak: cap, dayPnl: {}, days: 0 } });
      if (rec) {
        const evs = [...flog.map((x) => ({ t: x.t, x })), ...rf.paid.map((p) => ({ t: p.t, p }))].sort((a, b) => a.t - b.t || (a.p ? -1 : 1));
        rec.push(['S', dd(f0)]);
        for (const e of evs) { if (e.x) logT([e.x], 'f'); else rec.push(['W', dd(e.t), Math.round(e.p.amount), Math.round(e.p.amount * split)]); }
        if (rf.outcome !== 'open') rec.push(['L', dd(rf.at), rf.outcome]);
      }
      if (rf.paid.length) { fPaid++; payDelay.push((rf.paid[0].t - f0) / DAY); }
      const got = rf.paid.reduce((a, p) => a + p.amount, 0);
      paid += got * split + (FT && rf.paid.length ? price * (P.refund ?? 1) : 0); nPay += rf.paid.length; // FTMO : évaluation remboursée au 1er retrait
      for (const p of rf.paid) flow[mo(p.t)] += p.amount * split;
      if (rf.outcome === 'open') break;
      lostF++; t = nextWd(rf.at);
    }
    const actCost = funded * ACT; // ACT=usd : frais d'activation de la firme, payés à chaque passage en financé (déduits du gain net)
    out.push({ net: paid - bought * price - actCost, paid, bought, nPay, funded, lostF, first, passAt, flow, rec, fPaid });
  }
  if (PATHLOG) {
    const nets = out.map((x) => Math.round(x.net)).sort((a, b) => a - b), qq = (p) => nets[Math.floor((nets.length - 1) * p)];
    const doc = { id, label: A.label, firm: A.firm, price, cap, split, days: H, maxLoss: P.maxUsd ?? (FT ? cap * P.max / 100 : null), target: (cap * (P.target ?? (FT ? 10 : 6))) / 100, gen: new Date().toISOString().slice(0, 10),
      stats: { paths: out.length, med: qq(0.5), p10: qq(0.1), p90: qq(0.9), pos: Math.round((100 * out.filter((x) => x.net > 0).length) / out.length),
        firstPass: Math.round((100 * out.filter((x) => x.first === 'target').length) / out.length), passDays: Math.round(([...out.filter((x) => x.passAt != null).map((x) => x.passAt)].sort((a, b) => a - b)[Math.floor((out.filter((x) => x.passAt != null).length - 1) / 2)] ?? NaN)),
        payP: Math.round((100 * out.reduce((a, x) => a + x.fPaid, 0)) / Math.max(1, out.reduce((a, x) => a + x.funded, 0))), payDays: Math.round([...payDelay].sort((a, b) => a - b)[Math.floor((payDelay.length - 1) / 2)] ?? NaN),
        actN: Math.round(out.reduce((a, x) => a + x.funded, 0) / out.length * 100) / 100, actCost: 0,
        nPay: Math.round(out.reduce((a, x) => a + x.nPay, 0) / out.length * 10) / 10, lostF: Math.round(out.reduce((a, x) => a + x.lostF, 0) / out.length * 10) / 10, bought: Math.round(out.reduce((a, x) => a + x.bought, 0) / out.length * 10) / 10 },
      nets, M: MK, S: SK, act: ACT, paths: out.filter((x) => x.rec).map((x) => ({ net: Math.round(x.net), ev: x.rec })) };
    require('fs').mkdirSync(PATHLOG, { recursive: true });
    require('fs').writeFileSync(path.join(PATHLOG, `${id}.json`), JSON.stringify(doc));
  }
  // NETSOUT=dossier : gain net de chaque trajectoire, dans l'ordre (mêmes journées tirées pour tous les comptes : portefeuille du site)
  if (process.env.NETSOUT) {
    const m = (f) => Math.round(out.reduce((a, x) => a + f(x), 0) / out.length * 100) / 100;
    require('fs').mkdirSync(process.env.NETSOUT, { recursive: true });
    require('fs').writeFileSync(path.join(process.env.NETSOUT, `${id}.json`), JSON.stringify({ id, label: A.label, firm: A.firm, price, nets: out.map((x) => Math.round(x.net)), b: m((x) => x.bought), c: m((x) => x.funded) }));
  }
  const q = (l, p) => [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) * p)];
  const avg = (f) => out.reduce((a, x) => a + f(x), 0) / out.length;
  const nets = out.map((x) => x.net);
  return { label: A.label, price, mean: avg((x) => x.net), p10: q(nets, 0.1), med: q(nets, 0.5), p90: q(nets, 0.9), pos: (100 * out.filter((x) => x.net > 0).length) / out.length,
    bought: avg((x) => x.bought), funded: (100 * out.filter((x) => x.funded > 0).length) / out.length, anyPay: (100 * out.filter((x) => x.nPay > 0).length) / out.length, nPay: avg((x) => x.nPay), paid: avg((x) => x.paid), lostF: avg((x) => x.lostF),
    firstPass: (100 * out.filter((x) => x.first === 'target').length) / out.length, firstFail: (100 * out.filter((x) => x.first && x.first !== 'target' && x.first !== 'open').length) / out.length,
    firstOpen: (100 * out.filter((x) => x.first === 'open').length) / out.length,
    months: Array.from({ length: 12 }, (_, k) => { const m = out.map((x) => x.flow[k]), c = out.map((x) => x.flow.slice(0, k + 1).reduce((a, b) => a + b, 0));
      return { mean: m.reduce((a, b) => a + b, 0) / m.length, pos: (100 * m.filter((v) => v > 0).length) / m.length, cmed: q(c, 0.5), cp10: q(c, 0.1) }; }), passDays: q(out.filter((x) => x.passAt != null).map((x) => x.passAt), 0.5) ?? NaN };
}

const usd = (x) => `${x < 0 ? '−' : ''}${Math.round(Math.abs(x)).toLocaleString('fr-FR')} $`;
console.log(`[EM ${EM} · FX ${FX} · PSHARE ${PSHARE ?? 'règle'} · HALF ${HALF} · SKIPDIS ${process.env.SKIPDIS || 0} · ONE ${ONE ? 1 : 0}] Monte Carlo ${H === 365 ? '1 an' : H + ' jours'} · ${PATHS} trajectoires · journées réelles ${MC.from} → ${MC.to} (${MC.days.length}) · g_usdlead ${nU} trades, g_aglead ${nA} trades · réglages v${require('../package.json').version}`);
console.log('Gain net = retraits reçus (part du trader) − évaluations achetées ; sans frais d\'activation ni abonnement.\n');
const IDS = (process.env.ACCTS || 'lucidc,lucid6,lucid1,bulenox6,lucid10,bulenox10,lucid,bulenox,topstep,apex,tradeify,mffu').split(',');
for (const id of IDS) {
  const A = accountOf(cfg, id); if (!A || ((!A.program || !A.program.payout) && !isFtmo(A))) { console.log(`${id} : pas de règles de retrait, ignoré`); continue; }
  const r = yearOf(id);
  console.log(`${r.label.padEnd(28)} gain net médian ${usd(r.med).padStart(9)} · moyen ${usd(r.mean).padStart(9)} · 10 % pires ${usd(r.p10).padStart(9)} · 10 % meilleurs ${usd(r.p90).padStart(9)} · ${H === 365 ? "année" : "période"} gagnante ${r.pos.toFixed(0).padStart(3)} %`);
  console.log(`${''.padEnd(28)} 1re évaluation : réussie ${r.firstPass.toFixed(0)} % · ratée ${r.firstFail.toFixed(0)} % · encore en cours ${r.firstOpen.toFixed(0)} % · réussite médiane en ${r.passDays.toFixed(0)} j`);
  if (process.env.MONTHLY === '1') {
    console.log(`${''.padEnd(28)} mois : gain net moyen du mois · mois gagnant · cumul médian (10 % pires)`);
    r.months.forEach((m, k) => console.log(`${''.padEnd(28)}   ${String(k + 1).padStart(2)} : ${usd(m.mean).padStart(9)} · ${m.pos.toFixed(0).padStart(3)} % · cumul ${usd(m.cmed).padStart(9)} (${usd(m.cp10)})`));
  }
  console.log(`${''.padEnd(28)} financé au moins 1 fois ${r.funded.toFixed(0)} % · au moins 1 retrait ${r.anyPay.toFixed(0)} % · ${r.nPay.toFixed(1)} retraits (${usd(r.paid)}) · ${r.bought.toFixed(1)} évaluations achetées à ${r.price} $ · ${r.lostF.toFixed(1)} comptes financés perdus`);
}
