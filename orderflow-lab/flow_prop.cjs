#!/usr/bin/env node
/**
 * Simulation « compte prop firm » du mélange flow breakout (T4 + T4b + T1, BTC + ETH), pertes latentes comprises.
 * Règles simulées (en % du capital de départ, pas de composition) :
 *   FTMO 1-step : perte du jour 3 % (équité pire cas de la bougie vs équité de début de journée UTC), perte max 10 % SUIVEUSE
 *                 (depuis le plus haut d'équité), objectif +10 % (solde clôturé, aucune position ouverte).
 *   Lucid-like  : pas de limite journalière, perte max suiveuse 4 % (2 000 $ sur 50 000 $), objectif +6 %.
 * Protections ajoutées par le bot de trading :
 *   - plafond de risque ouvert cumulé (BTC et ETH sont corrélés : 6 positions possibles en même temps)
 *   - arrêt du jour à −X % : on clôture tout et on ne reprend pas avant le lendemain
 *   - risque réduit quand on s'approche de la perte max (coussin), comme le bot le fait déjà
 *   - option : plus de nouveau trade quand le mois est à +CIBLE %
 * Sorties : (1) un passage continu 2020 → oct. 2026 (compte remis à zéro à chaque rupture), (2) taux de réussite d'un challenge démarré
 * chaque mois, 12 mois pour le réussir.
 */
const { load15, agg, features, run } = require('./lib.cjs');

const PROFILES = {
  FTMO: { daily: 3, maxDD: 10, target: 10, lock: Infinity },
  Lucid: { daily: Infinity, maxDD: 4, target: 6, lock: 0.2 },
};

function buildEvents(trades) {
  const ev = []; let id = 0;
  for (const x of trades) {
    id++;
    ev.push({ t: x.et, k: 1, id });
    x.path.forEach(([t, rC, rW], i) => ev.push({ t, k: 0, id, rC, rW, last: i === x.path.length - 1 }));
  }
  ev.sort((a, b) => a.t - b.t || a.k - b.k);
  return ev;
}

function simulate(events, cfg, prof, t0, t1, mode) {
  let bal = 0, peak = 0, lastEq = 0, dayKey = null, dayStart = 0, monthKey = null, monthStartTot = 0, offset = 0;
  let dayBlocked = false, monthBlocked = false, breaches = 0, worstDay = 0, maxDD = 0;
  const open = new Map(), monthly = new Map(); const cnt = { taken: 0, blocked: 0, cushion: 0, cap: 0 };
  const tot = () => offset + lastEq;
  for (const e of events) {
    if (e.t < t0 || e.t >= t1) continue;
    const dk = Math.floor(e.t / 86400), mk = new Date(e.t * 1000).toISOString().slice(0, 7);
    if (dk !== dayKey) { dayKey = dk; dayStart = lastEq; dayBlocked = false; }
    if (mk !== monthKey) {
      if (monthKey) monthly.set(monthKey, tot() - monthStartTot);
      if (mode === 'continuous' && monthKey && open.size === 0 && bal > 0) { offset += bal; bal = 0; peak = 0; lastEq = 0; dayStart = 0; } // retrait des gains, le compte repart du capital
      monthKey = mk; monthStartTot = tot(); monthBlocked = false;
    }
    if (e.k === 1) { // entrée
      if (dayBlocked || monthBlocked) { cnt.blocked++; continue; }
      const floor = Math.min(peak - prof.maxDD, prof.lock);
      const m = Math.min(1, (lastEq - floor) / (0.6 * prof.maxDD));
      const risk = cfg.risk * Math.max(m, 0.25);
      if (lastEq - floor < 3 * risk) { cnt.cushion++; continue; }
      let openRisk = 0; for (const o of open.values()) openRisk += o.risk;
      if (openRisk + risk > cfg.cap + 1e-9) { cnt.cap++; continue; }
      cnt.taken++; open.set(e.id, { risk, rC: 0, rW: 0 });
      continue;
    }
    const o = open.get(e.id); if (!o) continue;
    o.rC = e.rC; o.rW = e.rW;
    if (e.last) { bal += o.rC * o.risk; open.delete(e.id); }
    let eqC = bal, eqW = bal; for (const x of open.values()) { eqC += x.rC * x.risk; eqW += x.rW * x.risk; }
    worstDay = Math.min(worstDay, eqW - dayStart);
    if (eqW - dayStart <= -prof.daily || eqW <= Math.min(peak - prof.maxDD, prof.lock)) { // rupture du compte
      if (mode === 'challenge') return { fail: true, t: e.t };
      breaches++; offset += eqW; bal = 0; peak = 0; lastEq = 0; dayStart = 0; open.clear(); dayBlocked = true;
      continue;
    }
    lastEq = eqC; peak = Math.max(peak, eqC); maxDD = Math.max(maxDD, peak - eqC);
    if (eqC - dayStart <= -cfg.dayStop) { for (const x of open.values()) bal += x.rC * x.risk; open.clear(); lastEq = bal; dayBlocked = true; }
    if (eqC - (monthStartTot - offset) >= cfg.monthTarget) monthBlocked = true;
    if (mode === 'challenge' && open.size === 0 && bal >= prof.target) return { pass: true, t: e.t };
  }
  if (monthKey) monthly.set(monthKey, tot() - monthStartTot);
  return { monthly, breaches, worstDay, maxDD, timeout: true, cnt };
}

(async () => {
  const trades = [];
  for (const sym of ['BTCUSDT', 'ETHUSDT']) {
    process.stdout.write(`Chargement ${sym}…\n`);
    const b15 = await load15(sym, [2020, 1], [2026, 10]);
    const b4 = agg(b15, 240), b1 = agg(b15, 60), f4 = features(b4), f1 = features(b1);
    trades.push(...run(b4, f4, { N: 20, a: 0.5, b: 0.5, exit: 'trail' }, 0.08), ...run(b4, f4, { N: 40, a: 0.5, b: 0.5, exit: 'trail' }, 0.08), ...run(b1, f1, { N: 40, a: 1, b: 1, exit: 'trail' }, 0.08));
  }
  const events = buildEvents(trades);
  const T0 = Date.UTC(2020, 0, 1) / 1000, T1 = Date.UTC(2026, 10, 1) / 1000;
  const starts = []; for (let y = 2020, m = 0; y < 2025 || m <= 9; m === 11 ? (y++, m = 0) : m++) starts.push(Date.UTC(y, m, 1) / 1000);
  const addMonths = (t, n) => { const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) / 1000; };

  for (const [pname, prof] of Object.entries(PROFILES)) {
    console.log(`\n===== ${pname} : perte jour ${prof.daily === Infinity ? '—' : prof.daily + ' %'}, perte max suiveuse ${prof.maxDD} %, objectif +${prof.target} % =====`);
    console.log('config'.padEnd(52) + ' | passage continu 2020–26                                                        | challenge démarré chaque mois (12 mois)');
    const cfgs = [];
    for (const risk of (pname === 'FTMO' ? [0.25, 0.5, 0.75] : [0.1, 0.2, 0.3])) for (const capMul of [2, 4]) for (const monthTarget of [Infinity, 2]) cfgs.push({ risk, cap: risk * capMul, dayStop: pname === 'FTMO' ? 2 : 1.5, monthTarget });
    for (const cfg of cfgs) {
      const label = `risque ${cfg.risk} %, plafond ${cfg.cap.toFixed(2)} %, stop jour −${cfg.dayStop} %, cible mois ${cfg.monthTarget === Infinity ? '—' : '+' + cfg.monthTarget + ' %'}`;
      const r = simulate(events, cfg, prof, T0, T1, 'continuous');
      const m = [...r.monthly.values()], n = m.length, s = [...m].sort((a, b) => a - b);
      let pass = 0, fail = 0, tout = 0; const days = [];
      for (const s0 of starts) { const o = simulate(events, cfg, prof, s0, addMonths(s0, 12), 'challenge'); if (o.pass) { pass++; days.push((o.t - s0) / 86400); } else if (o.fail) fail++; else tout++; }
      days.sort((a, b) => a - b);
      console.log(`   trades pris ${r.cnt.taken} · refusés : jour/mois ${r.cnt.blocked}, coussin ${r.cnt.cushion}, plafond ${r.cnt.cap}`);
      console.log(`${label.padEnd(52)} | ${(m.reduce((a, b) => a + b, 0) / n).toFixed(2).padStart(5)} %/mois · ≥+2 % ${String(Math.round(m.filter((x) => x >= 2).length / n * 100)).padStart(3)} % · >0 ${String(Math.round(m.filter((x) => x > 0).length / n * 100)).padStart(3)} % · pire mois ${s[0].toFixed(1).padStart(5)} % · pire jour ${r.worstDay.toFixed(1).padStart(5)} % · creux ${r.maxDD.toFixed(1).padStart(4)} % · ruptures ${r.breaches} | réussis ${String(Math.round(pass / starts.length * 100)).padStart(3)} % · cassés ${String(Math.round(fail / starts.length * 100)).padStart(3)} % · en cours ${String(Math.round(tout / starts.length * 100)).padStart(3)} % · médiane ${days.length ? Math.round(days[Math.floor(days.length / 2)]) : '—'} j`);
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
