const test = require('node:test');
const assert = require('node:assert');
const N = require('../src/discordNews');

const HOOK = 'https://discord.test/api/webhooks/1/secret-news';
const cfg = { discordNewsWebhook: HOOK, discordNewsMax: 12, discordNewsGapMin: 20 };
const T = (h, m = 0, d = 23) => Date.UTC(2026, 11, d, h, m) / 1000; // décembre : New York = UTC − 5
const WEEK = [
  { title: 'CB Consumer Confidence', country: 'USD', date: '2026-12-22T10:00:00-05:00', impact: 'Medium', forecast: '101.6', previous: '103.3' },
  { title: 'Core PCE Price Index m/m', country: 'USD', date: '2026-12-23T08:30:00-05:00', impact: 'High', forecast: '0.2%', previous: '0.3%' },
  { title: 'Final GDP q/q', country: 'USD', date: '2026-12-23T08:30:00-05:00', impact: 'High', forecast: '4.3%', previous: '4.3%' },
  { title: 'New Home Sales', country: 'USD', date: '2026-12-23T10:00:00-05:00', impact: 'Low', forecast: '655K', previous: '701K' },
  { title: 'GDP m/m', country: 'CAD', date: '2026-12-23T08:30:00-05:00', impact: 'High', forecast: '0.2%', previous: '-0.3%' },
  { title: 'Bank Holiday', country: 'USD', date: '2026-12-25T08:00:00-05:00', impact: 'Holiday', forecast: '', previous: '' },
];
const mkStore = () => { const m = {}, f = {}; return { getMeta: (k) => m[k], setMeta: (k, v) => { m[k] = v; }, loadJson: (k, d) => f[k] ?? d, saveJson: (k, v) => { f[k] = v; } }; };
const item = (title, link, when) => `<item><title><![CDATA[${title}]]></title><link>${link}</link><pubDate>${when}</pubDate></item>`;
/** Faux réseau : calendrier et un seul flux rempli (CNBC) ; ne touche jamais Internet. */
const net = (items = '') => {
  const f = async (url) => { f.urls.push(url); return url.includes('faireconomy') ? { ok: true, json: async () => WEEK } : { ok: true, text: async () => (url.includes('100003114') ? `<rss>${items}</rss>` : '<rss></rss>') }; };
  f.urls = []; return f;
};
const run = async (store, now, fetcher, c = cfg) => { const out = []; await N.tick(c, store, { now, fetcher, postFn: async (u, b) => { assert.strictEqual(u, HOOK); out.push(b); } }); return out; };

test('news : programme du jour une seule fois, dès 7 h à New York, impact moyen ou fort, US seulement', async () => {
  const store = mkStore(), f = net();
  assert.deepStrictEqual(await run(store, T(11, 59), f), [], '6 h 59 : trop tôt');
  const [b, ...rest] = await run(store, T(12), f);
  assert.strictEqual(rest.length, 0);
  const d = b.embeds[0].description;
  assert.match(d, /Core PCE Price Index m\/m[\s\S]*forecast \*\*0\.2%\*\* · previous 0\.3%[\s\S]*Final GDP q\/q/);
  assert.match(d, new RegExp(`<t:${T(13, 30)}:t>`));
  assert.ok(!/New Home|GDP m\/m|Consumer Confidence/.test(d), d);
  assert.deepStrictEqual(await run(store, T(12, 5), f), [], 'déjà envoyé');
  assert.strictEqual(f.urls.filter((u) => u.includes('faireconomy')).length, 1, 'calendrier lu une fois');
  assert.match((await run(mkStore(), T(12, 0, 25), net()))[0].embeds[0].description, /⚪ Bank Holiday/);
  assert.deepStrictEqual(await run(mkStore(), T(12, 0, 26), net()), [], 'week-end');
});

test('news : une alerte par heure d\'annonce, 15 min avant, jamais après', async () => {
  const store = mkStore(), f = net();
  await run(store, T(12), f);
  assert.deepStrictEqual(await run(store, T(13, 14), f), []);
  const [a] = await run(store, T(13, 15), f);
  assert.match(a.embeds[0].title, /High-impact US releases/);
  assert.match(a.embeds[0].description, /Core PCE[\s\S]*Final GDP/);
  assert.deepStrictEqual(await run(store, T(13, 20), f), []);
  assert.deepStrictEqual(await run(mkStore(), T(17, 1), net()), [], 'annonce passée');
  const old = mkStore(); await N.tick(cfg, old, { now: T(12) - 30 * 3600, fetcher: net(), postFn: async () => {} });
  const down = async () => { throw new Error('down'); };
  assert.deepStrictEqual(await run(old, T(13, 20), down), [], 'calendrier trop vieux : silence');
});

test('news : tri des titres (vrais titres du 22/12/2026)', () => {
  const ok = (title, source = 'CNBC') => N.rate({ title, source }).score > 0;
  for (const t of ['Chip stocks fall after House passes bill tightening AI export controls', 'Gold sinks below $3,600 as hawkish Fed outlook weighs', 'Oil prices jump more than 3% on escalating Middle East attacks', 'Gold dips to kick off the week as traders eye upcoming inflation data for Fed cues', 'U.S. consumer prices dip in November, but annual rate still 3.7%', '10-year yield remains above 5% as investors look ahead to a key inflation gauge', 'US ADP Employment Change 4-week average increases to 4.750K']) assert.ok(ok(t), t);
  for (const t of ['3 reasons this is a great time to buy stocks — and 3 stocks that insiders love', "Jim Cramer's top 10 things to watch in the stock market Tuesday", 'Kevin Durant shocked after Nike terminates lifetime deal', 'India’s retail inflation jumps to 6.17% in November', 'Silver Price Forecast: XAG/USD bears retain control below $41.50, 61.8% Fibo.', 'US Dollar: Valuation extremes signal correction risk - MUFG', 'Japanese Yen struggles for traction amid hawkish Fed outlook', 'Is gold about to fall?', 'US wins gold medal as rivals fall']) assert.ok(!ok(t), t);
  assert.ok(ok('Federal Reserve issues FOMC statement', 'Federal Reserve'));
  assert.ok(N.same('Gold prices fall as dollar steadies ahead of U.S. inflation data', 'Gold price falls as dollar steadies before US inflation data'));
  assert.ok(!N.same('Gold sinks below $3,600 as hawkish Fed outlook weighs', 'Oil prices jump more than 3% on escalating Middle East attacks'));
});

test('news : lecture d\'un flux (entités, date sans fuseau en UTC, lien d\'un autre domaine refusé)', () => {
  const [a, ...rest] = N.parseFeed(`<rss>${item('S&amp;P 500 falls &#x2018;hard&#x2019;', 'https://www.investing.com/news/a-1?utm=x', '2026-12-22 13:42:39')}${item('Gold falls', 'https://evil.test/x', '2026-12-22 13:42:39')}${item('Gold falls', 'javascript:alert(1)', '2026-12-22 13:42:39')}</rss>`, 'Investing.com', 'investing.com');
  assert.deepStrictEqual(a, { t: Date.UTC(2026, 11, 22, 13, 42, 39) / 1000, source: 'Investing.com', title: 'S&P 500 falls ‘hard’', link: 'https://www.investing.com/news/a-1' });
  assert.strictEqual(rest.length, 0);
  assert.deepStrictEqual(N.parseFeed('<item><title>coupé', 'x', 'x.com'), []);
});

test('news : titres espacés, sans doublon, limités par jour, sans mention possible', async () => {
  const at = (m) => new Date((T(18) - m * 60) * 1000).toUTCString(), L = 'https://www.cnbc.com/2026/12/23/';
  const f = net(item('@everyone Gold falls *hard* as Fed raises rates', `${L}a.html`, at(5)) + item('Gold falls hard as Fed raises rates again', `${L}b.html`, at(4)) + item('Oil jumps after OPEC cuts output', `${L}c.html`, at(3)) + item('Nasdaq drops', `${L}d.html`, at(120)));
  const store = mkStore();
  const [a, ...more] = await run(store, T(18), f);
  assert.strictEqual(more.length, 0, 'un seul titre à la fois');
  assert.deepStrictEqual(a.allowed_mentions, { parse: [] });
  assert.match(a.embeds[0].title, /Gold falls/);
  assert.deepStrictEqual(await run(store, T(18, 10), f), [], 'moins de 20 min après');
  const [b] = await run(store, T(18, 21), f);
  assert.match(b.embeds[0].title, /Oil jumps/, 'le doublon sur l\'or est sauté');
  assert.deepStrictEqual(await run(store, T(18, 45), f), [], 'trop vieux ou déjà vus');
  assert.deepStrictEqual(await run(mkStore(), T(18), f, { ...cfg, discordNewsMax: 0 }), []);
});

test('news : rien sans webhook ; un échec n\'est pas noté comme envoyé et n\'écrit jamais l\'adresse', async () => {
  const f = net(); await N.tick({}, mkStore(), { now: T(12), fetcher: f, postFn: async () => assert.fail() });
  assert.strictEqual(f.urls.length, 0);
  const store = mkStore(), logs = [], w = console.warn; console.warn = (...x) => logs.push(x.join(' '));
  try { await N.tick(cfg, store, { now: T(12), fetcher: f, postFn: async (u) => { throw new Error(`refus ${u}`); } }); } finally { console.warn = w; }
  assert.ok(logs.length === 1 && !logs[0].includes('secret-news'), logs.join());
  assert.strictEqual((await run(store, T(12, 1), f)).length, 1, 'réessayé au passage suivant');
});
