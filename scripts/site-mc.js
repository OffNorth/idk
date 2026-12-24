#!/usr/bin/env node
/**
 * Fichiers de la Monte Carlo du site (public/data/mc de l'appli) : un fichier par compte (40 parcours animés, statistiques),
 * index.json et portfolio.json (« plusieurs comptes par prop firm » : mêmes journées tirées pour tous les comptes).
 * Réglages : comptes futures en intraday seulement (INTRA=1), LucidDaily avec perte max suiveuse en séance (MFEK=0,5),
 * trades argent ajoutés (EXTRA), frais d'activation de chaque firme déduits. Mode prudent : 5 retraits au plus par compte
 * financé, LucidDaily plafonné à 3 000 $ par retrait. Sans l'IA « feu vert » (AIREF=… AIMODEL=… pour la remettre).
 *   node scripts/site-mc.js <dossier de sortie> [PATHS=1000]
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const OUT = path.resolve(process.argv[2] || 'site-mc');
const PATHS = process.env.PATHS || '1000';
const ACCTS = ['topstepu', 'luciddailyu1', 'luciddailyu', 'luciddaily1', 'alphas', 'ftmo', 'ftmo1', 'apexu1', 'apexu', 'bulenox1', 'bulenoxu', 'topstep1', 'mffuu1', 'mffuu', 'lucidprou', 'lucidprou1', 'topstep', 'ftmo6'];
// frais d'activation par firme (vérifiés le 18/12/2026, à revérifier avant d'acheter)
const ACT = { Topstep: 149, 'Lucid Trading': 0, Apex: 129, 'Alpha Futures': 149, Bulenox: 148, MyFundedFutures: 0, FTMO: 0 };
const FIRM = (id) => (/^ftmo/.test(id) ? 'FTMO' : /^topstep/.test(id) ? 'Topstep' : /^lucid/.test(id) ? 'Lucid Trading' : /^apex/.test(id) ? 'Apex' : /^alpha/.test(id) ? 'Alpha Futures' : /^bulenox/.test(id) ? 'Bulenox' : 'MyFundedFutures');
const EXTRA = path.join(__dirname, '..', 'data', 'research', 'mc-extra-silver.json');
const TMP = path.join(OUT, '.tmp');

function run(id, env) {
  const ft = /^ftmo/.test(id);
  const e = { ...process.env, NOLEAD: '1', EXTRA, MFEK: '0.5', PATHS, ACCTS: id, ACT: String(ACT[FIRM(id)]), ...(ft ? {} : { INTRA: '1' }), ...env };
  return new Promise((res, rej) => execFile(process.execPath, [path.join(__dirname, 'year-mc.js')], { env: e, maxBuffer: 1 << 26 }, (err, so) => (err ? rej(err) : res(so))));
}
async function pool(jobs, n) {
  const res = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const k = i++; res[k] = await jobs[k](); } }));
  return res;
}

(async () => {
  if (!fs.existsSync(EXTRA)) throw new Error('trades argent absents : node scripts/mc-extra-intraday.js silver n_wvb05_t075 > data/research/mc-extra-silver.json');
  fs.mkdirSync(TMP, { recursive: true });
  const jobs = [];
  for (const id of ACCTS) {
    jobs.push(() => run(id, { PATHLOG: OUT, PATHN: '40' }));
    for (const h of ['0', '2']) {
      jobs.push(() => run(id, { HALF: h, ACT: '0', NETSOUT: path.join(TMP, `n${h}`) }));
      jobs.push(() => run(id, { HALF: h, ACT: '0', PMAX: '5', LDCAP: '3000', NETSOUT: path.join(TMP, `p${h}`) }));
    }
  }
  const t0 = Date.now();
  await pool(jobs, Number(process.env.JOBS || require('os').cpus().length));
  const rd = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  const gen = new Date().toISOString().slice(0, 10);
  const docs = ACCTS.map((id) => rd(path.join(OUT, `${id}.json`)));
  const index = { gen, accounts: docs.map((d) => ({ id: d.id, label: d.label, firm: d.firm, price: d.price, med: d.stats.med })).sort((a, b) => b.med - a.med) };
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
  const pf = { gen, paths: Number(PATHS), actFee: 150, actFees: ACT, actFeeOld: 0, accounts: ACCTS.map((id) => {
    const [n0, n2, p0, p2] = ['n0', 'n2', 'p0', 'p2'].map((k) => rd(path.join(TMP, k, `${id}.json`)));
    return { id, label: n0.label, firm: n0.firm, price: n0.price, b0: n0.b, b2: n2.b, n0: n0.nets, n2: n2.nets, p0: p0.nets, c0: p0.c, p2: p2.nets, c2: p2.c, act: ACT[FIRM(id)] };
  }) };
  fs.writeFileSync(path.join(OUT, 'portfolio.json'), JSON.stringify(pf));
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`${ACCTS.length} comptes en ${((Date.now() - t0) / 60000).toFixed(1)} min → ${OUT}`);
  for (const a of index.accounts) console.log(`${a.label.padEnd(44)} médiane ${a.med}`);
})().catch((e) => { console.error(e); process.exit(1); });
