// Télécharge et met en cache (bougies 15 min) les cryptos proposées en CFD par les prop firms. Les CSV 1 min sont supprimés après lecture.
const { load15 } = require('./lib.cjs');
const SYMS = [['SOLUSDT', [2020, 8]], ['XRPUSDT', [2020, 1]], ['ADAUSDT', [2020, 1]], ['DOGEUSDT', [2020, 1]], ['LTCUSDT', [2020, 1]], ['LINKUSDT', [2020, 1]], ['DOTUSDT', [2020, 8]], ['BCHUSDT', [2020, 1]], ['AVAXUSDT', [2020, 9]]];
(async () => { for (const [s, from] of SYMS) { const b = await load15(s, from, [2026, 10], { keepCsv: false }); console.log(s, b.length); } console.log('FINI'); })().catch((e) => { console.error(e); process.exit(1); });
