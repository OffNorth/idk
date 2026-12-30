/** Compte « Blitz 200K » (src/blitz.js, compte `blitz`) et indicateurs partagés entre stratégies en direct. */
const test = require('node:test');
const assert = require('node:assert');
const cfg = require('../src/config');
const { selectStrategies, tfOf, TF_SEC } = require('../src/strategies');
const { createFtmo, accountOf } = require('../src/ftmoAccount');
const { BLITZ, ctx, score, halfDay, holiday } = require('../src/blitz');

const NY = new Set(['nas100', 'spx', 'dow', 'silver', 'russell', ...require('../src/stocks').STOCK_IDS]);
/** Bougies au hasard (graine fixe), séance de New York seulement pour les marchés qui l'utilisent (été : 13 h 30 → 20 h UTC). */
function bars(m, sec, days, seed = 7) {
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const gauss = () => { let s = 0; for (let i = 0; i < 12; i++) s += rnd(); return s - 6; };
  const out = [], t0 = Date.UTC(2026, 3, 13) / 1000;
  let p = 20000;
  for (let d = 0; d < days; d++) {
    const dow = new Date((t0 + d * 86400) * 1e3).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    p *= 1 + gauss() * 0.004;
    const drift = gauss() * 0.0002;
    for (let s = 0; s < 86400; s += sec) {
      const h = s / 3600;
      if (NY.has(m) && (h < 13.5 || h >= 20)) continue;
      const sd = 0.0008 * Math.sqrt(sec / 300), o = p, c = o * (1 + drift + gauss() * sd);
      out.push({ t: t0 + d * 86400 + s, o, h: Math.max(o, c) * (1 + rnd() * sd), l: Math.min(o, c) * (1 - rnd() * sd), c, v: 100 + rnd() * 900 });
      p = c;
    }
  }
  return out;
}
const day = (s) => Date.parse(`${s}T00:00:00Z`) / 864e5;

test('en direct, les indicateurs sont calculés une seule fois par marché : chaque stratégie y retrouve ses propres signaux', () => {
  // 30/12/2026 : spx:n_noise_k2 (Prime 2027) ne se déclenchait jamais, les champs de la zone de bruit manquaient dans le calcul partagé
  const lists = { gold: cfg.goldStrategies, nas100: cfg.nasStrategies, spx: cfg.spxStrategies, silver: cfg.silverStrategies, dow: cfg.dowStrategies, russell: cfg.russellStrategies };
  let seen = 0;
  for (const [m, ids] of Object.entries(lists)) {
    const by = {};
    for (const s of selectStrategies(ids).filter((x) => x.compute && tfOf(x) === '5m')) (by[tfOf(s)] ||= []).push(s);
    for (const [tf, list] of Object.entries(by)) {
      const sec = TF_SEC[tf], B = bars(m, sec, NY.has(m) ? 70 : 40), shared = list[0].compute(B, sec, m);
      for (const s of list) {
        const own = s.compute(B, sec, m);
        let a = 0;
        for (let i = Math.max(s.warmup || 0, 300); i < B.length; i++) {
          const x = s.evaluate(own, i), y = s.evaluate(shared, i);
          if (x.entry) a++;
          assert.strictEqual(y.entry || null, x.entry || null, `${m}:${s.id}, bougie ${i}`);
          assert.strictEqual(y.exitLong, x.exitLong, `${m}:${s.id}, sortie ${i}`);
        }
        if (a) seen++;
      }
    }
  }
  assert.ok(seen > 20, `${seen} stratégies avec au moins un signal`);
});

test('Blitz : 6 stratégies, un signal par jour au plus, jamais d’information du futur, tout fermé à 15 h 55', () => {
  assert.strictEqual(BLITZ.length, 6);
  for (const st of BLITZ) {
    const m = st.markets[0];
    let n = 0;
    for (const seed of [1, 2, 3]) {
      const B = bars(m, 300, 90, seed), x = st.compute(B, 300, m), days = new Set();
      for (let i = st.warmup; i < B.length; i++) {
        const r = st.evaluate(x, i), end = x.min[i] + 5;
        assert.strictEqual(r.exitLong, end >= 955 || holiday(x.day[i]), `${st.id} ${end}`);
        if (!r.entry) continue;
        n++;
        assert.ok(!days.has(x.day[i]) && end < 14 * 60 && r.sl / B[i].c >= 0.00149, st.id);
        days.add(x.day[i]);
        // même signal avec seulement les bougies connues à ce moment-là
        const cut = st.evaluate(st.compute(B.slice(0, i + 1), 300, m), i);
        assert.deepStrictEqual([cut.entry, cut.sl], [r.entry, r.sl], st.id);
      }
    }
    assert.ok(n >= 5, `${st.id} : ${n} signaux`);
  }
});

test('Blitz : pas d’entrée 2 h ou moins avant la clôture (règle FTMO sur le « gap trading »), sorties inchangées', () => {
  for (const st of BLITZ) {
    // un signal sur la bougie qui finit à `end`, séance qui ferme à `close` (minutes de New York)
    const at = (end, close) => st.evaluate({ min: [end - 5], closes: [20000], blitz: { bar: 5, dayOf: [{ close }], signals: { [st.id]: new Map([[0, { i: 0, side: 1, stop: 0.3 }]]) } } }, 0);
    assert.deepStrictEqual([13 * 60 + 55, 14 * 60, 15 * 60].map((end) => at(end, 960).entry), ['long', null, null], st.id);
    assert.deepStrictEqual([10 * 60 + 55, 11 * 60].map((end) => at(end, 780).entry), ['long', null], `${st.id}, jour court`);
    assert.deepStrictEqual([950, 955].map((end) => at(end, 960).exitLong), [false, true], st.id);
  }
});

test('Blitz : score du contexte, jours fériés et séances courtes de New York', () => {
  const d = { O: 101, pc: 100, atr: 0.01, r1: -0.002, pibs: 0.3, body: 0.4 };
  assert.strictEqual(score(d, 1), 4); // ouvert plus haut, veille clôturée bas et hésitante, achat
  assert.strictEqual(score({ ...d, r1: -0.02, pibs: 0.1, body: 0.9 }, -1), -4);
  for (const s of ['2026-12-25', '2027-01-01', '2027-01-18', '2027-03-26', '2027-07-05', '2027-12-24']) assert.ok(holiday(day(s)), s);
  for (const s of ['2026-12-24', '2027-01-04', '2027-07-02']) assert.ok(!holiday(day(s)), s);
  for (const s of ['2026-11-27', '2026-12-24', '2027-11-26', '2028-07-03']) assert.ok(halfDay(day(s)), s);
  for (const s of ['2026-07-02', '2027-07-02', '2027-12-23', '2026-11-20']) assert.ok(!halfDay(day(s)), s);
  // férié : ni signal, ni « veille » (les CFD cotent quand même le matin)
  const B = bars('nas100', 300, 60), st = BLITZ[0], x = st.compute(B, 300, 'nas100');
  assert.ok(ctx(x).days.length > 30 && ctx(x).days.every((q) => !holiday(q.k)));
  assert.ok(x.day.some((q) => holiday(q)), 'Memorial Day dans les données de test');
});

/** Compte Blitz en mémoire, avec tous les réglages FTMO généraux laissés à leur valeur habituelle. */
function blitz(over = {}, files = {}) {
  const mem = { ...files };
  const store = { loadJson: (f, d) => (mem[f] ? JSON.parse(JSON.stringify(mem[f])) : d), saveJson: (f, v) => { mem[f] = JSON.parse(JSON.stringify(v)); }, getMeta: () => null, setMeta: () => {} };
  const c = { ...cfg, ftmoFeeNas: 0, ftmoFeeGold: 0, ...over }, f = createFtmo({ cfg: c, store, account: 'blitz' });
  const put = (o) => { mem['blitz.json'] = { ...f.load(), ...o }; };
  return { f, put, mem };
}
const T = Date.parse('2026-12-08T15:35:00Z') / 1000; // mardi, 10 h 35 à New York (hors annonces)
const open = (m, id, t = T, side = 'long', stop = 0.002, px = 1000) => ({ type: 'open', market: { id: m, name: m }, strategy: { id, name: id, tf: '5m' }, pos: { side, entry: px, sl: px * (1 - (side === 'long' ? stop : -stop)), entryT: t } });
const risks = (f) => Object.values(f.load().open).map((p) => Math.round(p.risk));

test('Blitz : FTMO 200K en 2 étapes, 2 % par trade en évaluation, 1,5 % financé, stratégies suivies par leur marché', () => {
  const A = accountOf(cfg, 'blitz');
  assert.ok(A.enabled && !A.futures && !A.oneTradeDay && A.capital === 200_000);
  assert.deepStrictEqual([A.program.steps, A.program.daily, A.program.max, A.program.trailing, A.program.bestDay, A.program.minDays], [2, 5, 10, false, 0, 4]);
  assert.deepStrictEqual(A.strategies.map((k) => k.split(':')[1]).sort(), BLITZ.map((s) => s.id).sort());
  for (const k of A.strategies) {
    const [m, sid] = k.split(':'), st = selectStrategies([sid])[0];
    assert.ok(st.markets.includes(m) && cfg[m === 'nas100' ? 'nasStrategies' : `${m}Strategies`].includes(sid), k);
    assert.strictEqual(A.riskOf(m, st, 1), 2); assert.strictEqual(A.riskOf(m, st, 2), 2); assert.strictEqual(A.riskOf(m, st, 'funded'), 1.5);
  }
  assert.strictEqual(A.riskOf('nas100', { id: 'n_noise_k2', tf: '5m' }, 1), 0);
  assert.strictEqual(accountOf({ ...cfg, blitz: false }, 'blitz').enabled, false);
  assert.strictEqual(blitz().f.status({}).floor, 180_000);
});

test('Blitz : une position par marché, risque ouvert ≤ 3 %, perte du jour + risque ouvert ≤ 3 %', () => {
  let { f, put } = blitz();
  f.onCycle([open('nas100', 'z_noise'), open('nas100', 'z_vb'), open('spx', 'z_orb15')], {}, T);
  assert.deepStrictEqual(risks(f), [4000, 2000]); // 2 % puis le reste du plafond, pas de 2e position sur le Nasdaq
  // déjà −2 % dans la journée : il reste 1 % à risquer ; −3 % : plus rien
  ({ f, put } = blitz()); put({ day: '2026-12-08', dayStart: 200_000, balance: 196_000 });
  f.onCycle([open('nas100', 'z_noise')], {}, T); assert.deepStrictEqual(risks(f), [2000]);
  ({ f, put } = blitz()); put({ day: '2026-12-08', dayStart: 200_000, balance: 194_000 });
  f.onCycle([open('nas100', 'z_noise')], {}, T); assert.deepStrictEqual(risks(f), []); assert.strictEqual(f.load().riskSkip, 1);
  // près de la perte max : jamais plus que la marge restante ; financé : 1,5 %, sans réduction selon la marge
  ({ f, put } = blitz()); put({ day: '2026-12-08', dayStart: 181_500, balance: 181_500 });
  f.onCycle([open('nas100', 'z_noise')], {}, T); assert.deepStrictEqual(risks(f), [1500]);
  ({ f, put } = blitz()); put({ phase: 'funded', funded: { since: T }, day: '2026-12-08', dayStart: 190_000, balance: 190_000 });
  f.onCycle([open('nas100', 'z_noise'), open('spx', 'z_vbl')], {}, T); assert.deepStrictEqual(risks(f), [3000, 3000]);
});

test('Blitz : aucun des réglages FTMO généraux (tendance, stop suiveur, sorties partielles, journée verrouillée, IA)', () => {
  const trend = { trend: { dir: -1 }, accounts: { z_noise: { position: { entryT: T, best: 1010 }, closed: [] } } };
  const { f, put } = blitz({ ftmoTrendFilter: true, ftmoTrailActR: 2, ftmoFundedPartials: ['1', '2'], ftmoDayLockPct: 5, aiObserveAccounts: [] }, { 'nas100.json': trend });
  put({ phase: 'funded', funded: { since: T }, day: '2026-12-08', dayStart: 200_000 });
  f.onCycle([open('nas100', 'z_noise')], {}, T); // achat contre la tendance journalière : pris quand même
  f.onCycle([], { nas100: 1010 }, T + 300); // +5 R : ni sortie partielle, ni stop remonté
  const s = f.load(), p = Object.values(s.open)[0];
  assert.ok(p && p.sl === 998 && !p.partsDone && s.closed.length === 0);
});

test('Blitz : positions fermées dès l’objectif, 2 jours ouvrés d’attente, trades minuscules s’il manque des jours', () => {
  const { f, put } = blitz();
  put({ day: '2026-12-08', dayStart: 217_000, balance: 217_000, days: ['a', 'b', 'c'] });
  f.onCycle([open('nas100', 'z_noise')], {}, T); // risque 4 000 $ sur 0,2 % → 2 000 000 $
  let out = f.onCycle([], { nas100: 1001.4 }, T + 300); // 219 800 $ : pas encore
  assert.ok(!out.length && f.load().phase === 1);
  out = f.onCycle([], { nas100: 1001.6 }, T + 600); // 220 200 $
  assert.deepStrictEqual(out.map((x) => x.type), ['trade', 'pass']);
  assert.strictEqual(f.load().phase, 2); assert.strictEqual(f.load().balance, 200_000);
  // réussi le mardi : mercredi et jeudi sans trade, reprise le vendredi
  for (const [d, n] of [[1, 0], [2, 0], [3, 1]]) { f.onCycle([open('spx', 'z_orb15', T + d * 86400 - 600)], {}, T + d * 86400 - 600); assert.strictEqual(risks(f).length, n, `jour ${d}`); }
  // étape 2 : objectif atteint en 2 jours → 40 $ de risque par jour jusqu'au 4e jour de trading
  const g = blitz(); g.put({ phase: 2, day: '2026-12-08', dayStart: 210_070, balance: 210_070, days: ['a', 'b'] });
  g.f.onCycle([open('nas100', 'z_noise')], {}, T); assert.deepStrictEqual(risks(g.f), [40]);
  out = g.f.onCycle([], { nas100: 1000 }, T + 300); assert.deepStrictEqual(out.map((x) => x.type), ['trade']); assert.strictEqual(g.f.load().phase, 2); // 3 jours sur 4
  g.f.onCycle([open('nas100', 'z_vb', T + 86400)], {}, T + 86400);
  out = g.f.onCycle([], { nas100: 1000 }, T + 86700); assert.ok(out.some((x) => x.type === 'pass') && g.f.load().phase === 'funded');
});

test('Blitz : financé, tout le gain retiré tous les 14 jours (80 %), pas d’entrée autour des annonces', () => {
  const { f, put, mem } = blitz();
  put({ phase: 'funded', funded: { since: T - 20 * 86400 }, day: '2026-12-08', dayStart: 212_000, balance: 212_000 });
  const w = f.onCycle([], {}, T + 86400).find((x) => x.type === 'payout');
  assert.ok(w && w.amount === 12_000 && w.trader === 9600); assert.strictEqual(f.load().balance, 200_000);
  assert.ok(f.load().holdUntil > T + 2 * 86400, 'attente après le retrait');
  mem['news-calendar.json'] = { at: T, week: [], events: [{ t: T + 60, title: 'ISM' }] };
  for (const [phase, n] of [[1, 1], ['funded', 0]]) {
    put({ phase, funded: phase === 1 ? null : { since: T }, holdUntil: 0, open: {}, day: '2026-12-08', dayStart: 200_000, balance: 200_000 });
    f.onCycle([open('nas100', 'z_noise')], {}, T); assert.strictEqual(risks(f).length, n, `phase ${phase}`);
  }
});
