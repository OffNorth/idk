// Simulation d'un compte prop firm (extrait de flow_prop.cjs)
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
    if (eqC - (monthStartTot - offset) >= cfg.monthTarget) {
      if (cfg.lock && open.size) { for (const x of open.values()) bal += x.rC * x.risk; open.clear(); lastEq = bal; }
      monthBlocked = true;
    }
    if (mode === 'challenge' && open.size === 0 && bal >= prof.target) return { pass: true, t: e.t };
  }
  if (monthKey) monthly.set(monthKey, tot() - monthStartTot);
  return { monthly, breaches, worstDay, maxDD, timeout: true, cnt };
}


module.exports = { PROFILES, buildEvents, simulate };
