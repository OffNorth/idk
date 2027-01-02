# Paper Trading Bot — Gold, Nasdaq 100 and more, with simulated FTMO and Lucid accounts

A Telegram bot that **paper trades** gold, the Nasdaq 100, the S&P 500, the Dow Jones, the Russell 2000, silver, EUR/USD
and a few stocks with many strategies in parallel, and runs **simulated prop-firm accounts** (FTMO 1-step challenge and
LucidFlex evaluations) that follow the strategies that held up in testing. Every trade, pass, fail and payout is posted
to a Telegram group and to a live web dashboard.

> ⚠️ **Simulation only.** No real order is ever sent and no trading account is connected. Not financial advice.
> Past results ≠ future results.

📄 The full strategy file — every strategy, the account rules, all research results and a guide to trading the strategies
by hand — is in **[docs/strategies.pdf](docs/strategies.pdf)** (34 pages, English). The detailed research log written
during development is kept in French in [docs/research-log-fr.md](docs/research-log-fr.md).

---

## What it does

```
Every minute, 3 s after the round minute (every CHECK_INTERVAL_MINUTES without scalp strategies)
  │
  ├─ Prices and candles for each active market
  │     gold & silver: Binance public perpetuals XAUUSDT / XAGUSDT (real time, no account) → Yahoo Finance if blocked
  │     indices, EUR/USD, stocks: Yahoo Finance (≈ 10 min delay on futures) · optional OANDA (OANDA_TOKEN)
  │     frozen Yahoo candles (US holidays): home-made 1-min backup candles
  ├─ Each strategy is evaluated at the close of each candle of ITS timeframe (1 min → 1 day),
  │     only once the data shows the finished candle
  ├─ Paper trading: each strategy has its own simulated account
  ├─ Prop-firm accounts (FTMO, Lucid) copy the strategies they follow, with their own sizing and rules
  │     execution 30 s after the signal, validator AI, daily loss, trailing max loss, consistency rule, payouts
  │
  └─► Telegram group (every trade, AI blocks, pass / fail, payouts, daily summary) + live website + PnL videos
```

### Simulated accounts

| Account | Rules simulated | Strategies |
|---|---|---|
| **FTMO 100K, 1-step challenge** (`/ftmo`) | +10% target, 3% daily loss, 10% trailing max loss, best day ≤ 50% of the gain, min 4 days; funded: 80–90% split, payouts every 14 days | daily strategies (gold, S&P, EUR/USD) + gold / S&P / stock intraday breakouts |
| **LucidFlex 50K, three evaluations at once** (`/lucid`, `/lucid daily`, `/lucid combined`) | +6% ($3,000), no daily loss limit, $2,000 end-of-day trailing max loss locked at capital + $100, best day ≤ 40%, whole CME micro contracts | one evaluation takes the **intraday** strategies (Nasdaq, Dow, silver), one the **daily** ones (S&P, Nasdaq, Russell, silver), and a **combined** one takes both on the same account (`LUCID_COMBINED`) |
| **Separate funded Lucid account** | Lucid's official funded rules: no consistency rule, contract cap by profit (20 / 30 / 40 micros from $0 / $1,000 / $2,000), max loss locked at capital + $100 from the first payout, payout after 5 winning days ≥ $150 (≤ 50% of the gain, ≤ $2,000, 5 payouts max), 90% split | daily strategies only (`LUCID_FUNDED_DAILY_ONLY`) |

Account management that came out of the research (all switchable in `.env`):
- **Correlation-based sizing (FTMO)**: size × 0.5 when a position from the same market group (US indices and stocks,
  metals, currencies) is already open, or from 3 open positions.
- **Cushion-based risk (funded FTMO account)**: risk × remaining cushion before the max loss (× 1 down to × 0.25). Not used on
  funded Lucid: with its max loss locked from the first payout it cuts payouts.
- **Trailing stop (FTMO)**: once a trade has made +2 R, the stop trails 1 R from the best close.
- **Day management**: the Lucid intraday evaluation stops for the day at +$750 or after the first loss; FTMO the same way.
  The daily evaluation has none (`LUCID_DAILY_DAY_MGMT=0`: pass 46 → 49%).
- **Validator AI**: a logistic model scores every signal; it blocks the weakest ≈ 20% on FTMO and only gives its opinion on
  Lucid. It retrains carefully every Sunday on live signals.
- **Funded FTMO**: risk × 0.75 and partial exits (⅓ at +1 R, ⅓ at +2 R).
- **Funded Lucid**: risk × 2 (`LUCID_FUNDED_RISK_MUL`): payouts over 12 months ≈ $2,611 (Nov 24–26) and $2,749 (2020–24)
  instead of $2,054 / $1,841, but the first payout comes within 60 days less often recently (67% vs 85%).
  Daily strategies only (27/11/2026): payouts over 12 months $2,253 → $3,021 (Nov 24–26), 2020–24 equal, accounts lost 91 → 78%.
  Since 27/11/2026: risk × 3 until the first payout, then × 1 (`LUCID_FUNDED_RISK_MUL` / `LUCID_FUNDED_RISK_MUL_AFTER`): the max
  loss locks at the first payout, so the account is protected after it. Payouts over 12 months $3,021 → $5,159 (Nov 24–26) and
  $2,888 → $3,467 (2020–24), accounts lost 78% → 32% / 59%, first payout within 60 days unchanged.

The plan these accounts serve: pass Lucid fast, collect Lucid payouts, use them to pay for FTMO accounts set up to last.

---

## Key research results

Everything is tested the same way: strategies and settings are **chosen on one period and verified on another**, fees
included; an idea is only kept if no period gets worse. Pass rates below are "challenge passed within a year" over
2009–2019 | 2020–2026 | Nov 2024 → Nov 2026 (intraday data only exists for the last window).

| Topic | Result |
|---|---|
| Daily vs intraday | Daily trend / seasonal strategies are the most solid; on 1-hour candles and below, almost everything loses to fees and noise |
| FTMO account | ≈ 55 / 57 / 73% with the current settings, then +8 / +4 / +2 points from correlation-based sizing |
| Lucid account | ≈ 50 / 62 / 78%; running two different evaluations (intraday / daily) gets at least one pass within a year 92% of the time instead of 49%, at $198 instead of $279 per funded account |
| Funded accounts | cushion-based risk on FTMO: payouts over 24 months $17,052 → $23,768, accounts lost 99% → 29%. Funded Lucid with the official rules: ≈ $2,050 of payouts over 12 months, first payout within 60 days 85% (Nov 24–26); the cushion rule would cut that to $1,300, so it is off on Lucid |
| Validator AI | helps FTMO (+3 to +7 points), not Lucid (opinion only) |
| Prop firms (same strategies) | Lucid, Tradeify, Topstep, Apex and Take Profit Trader pass about equally often; monthly subscriptions cost 2–5× more per funded account when evaluations last months |
| Rejected after testing | Trader Dale volume-profile and price-action setups (npm run dale), order flow, ICT, news trading, overnight drift, VIX term structure, risk by hour, longer targets once funded, pullback limit entries, closing before weekends, 1-min gold entries, abandoning bad evaluations, adding to winners, many extra markets |

Full tables: [docs/strategies.pdf](docs/strategies.pdf), part 3.

---

## Telegram commands

| Command | Role |
|---|---|
| `/menu [gold\|nasdaq]` | 🎛 Interactive panel (images that change with the buttons) |
| `/chart [gold\|nasdaq]` | 🕯 Candlestick chart |
| `/ftmo` · `/lucid` · `/lucid daily` · `/lucid combined` | 🏦 🟣 Simulated FTMO and Lucid accounts |
| `/pnl [ftmo\|lucid] [days]` | 📅 Daily PnL of the simulated accounts |
| `/vote` | 🗳 Vote accounts (LucidDaily 50K, FTMO 200K): votes of the 12 strategies, positions, money of each plan |
| `/timemachine` | 🔮 Odds of passing the current challenge (1,000 simulated years) |
| `/history [gold\|nasdaq\|sp500\|eur\|ftmo]` | Trade history |
| `/simulation [gold\|nasdaq] [year]` | Strategy simulation over the price history |
| `/strategies` | How each active strategy works |
| `/myportfolio` | 💼 Simulated personal portfolio (50% world, 10% gold, 40% bot strategies incl. Bitcoin and Ethereum trend mix) |
| `/interface` | 🖥 Live dashboard on the website |
| `/video` | 🎬 PnL video of a trade (send your own video to the bot in private) |
| `/game` · `/leaderboard` | 🎯 Daily prediction game |
| `/nasdaq` · `/gold` · `/sp500` · `/eurusd` | Text reports |
| `/version` · `/verif` | Version in service · consistency check of trades and data sources |
| `/fund [ftmo\|lucid]` · `/reset [ftmo\|lucid] ok` | (admin) force a funded account · reset accounts (stats kept) |
| `/export` · `/adapt` · `/bilan` · `/testcanal` · `/settings` · `/pause` · `/resume` · `/backtest` · `/pronostic` | (admin) tools |

French command names (`/graphique`, `/historique`, `/financer`, `/portefeuille`, `/jeu`, `/classement`) still work.

---

## Requirements

| Need | Why |
|---|---|
| An always-on host running **Node.js 20+** (e.g. Bot-Hosting) | check signals and stops every minute |
| A Telegram bot token (@BotFather) + a group or channel where the bot can post | post the trades |
| Internet access to Yahoo Finance and Binance (public data, no key) | prices and candles |
| ~150 MB of RAM, a few MB of disk | account and position state (`data/`) |
| Optional: ffmpeg (downloaded automatically) | PnL videos |

## Installation

```bash
git clone https://github.com/OffNorth/idk.git && cd idk
npm install
cp .env.example .env   # fill in TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID, ALLOWED_TELEGRAM_USER_IDS
npm start
```

On startup the console shows the version, the Telegram connection and the first pass over the markets.
`npm run binance-check` tells you whether Binance's public gold / silver data is reachable from your machine.

On a **VPS** (systemd, backups, updates): see [deploy/README.md](deploy/README.md).

On **Bot-Hosting**: a **Node.js** server, start file `bot.js`, create `.env` under *Files*, then *Restart*.

**Backup mode: GitHub Actions** — `.github/workflows/scanner.yml` runs one pass every 10 min on GitHub's servers, without
Telegram commands. Only enable it if the bot is not running elsewhere (otherwise trades are posted twice). Secrets:
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHANNEL_ID`.

## Versions

The bot shows a readable version (v5.39, v5.40, …) taken from `package.json`, rebuilt from the whole history: one major
number per big step (v1 scanner, v2 paper trading, v3 FTMO, v4 Lucid, v5 English + Binance), one minor number per update.
`/version` also gives the git commit. `npm run bump` at each update (`npm run bump major` for a big step). History: [CHANGELOG.md](CHANGELOG.md).

## Configuration

Every setting lives in `.env`; **[.env.example](.env.example)** lists them all with their defaults and an explanation.
The most useful ones:

| Variable | Default | Role |
|---|---|---|
| `FTMO_PROGRAM` | `1step` | FTMO program: `1step`, `2step` or `swing` |
| `FTMO_STRATEGIES` | see `.env.example` | strategies followed by the FTMO account (`market:id`) |
| `LUCID_SPLIT` | 1 | two Lucid evaluations (intraday / daily); 0 = a single one |
| `LUCID_COMBINED` | 1 | third Lucid evaluation taking intraday + daily on the same account |
| `LUCID_EVAL_GOLD` / `LUCID_EVAL_GOLD_RISK_PCT` | `gold:g_nypdl` / 0.2 | gold intraday on the Lucid evaluations only (never funded) |
| `LUCID_FUNDED_STRATEGIES` | `russell:rsi2` | daily strategies taken only by the funded Lucid account (payouts $4,406 → $5,346 over 12 months, Nov 24–26) |
| `ORDERBOOK` | 1 | record a per-minute summary of the Binance order book (BTC, ETH, gold, silver) in data/orderbook/ for future research |
| `CRYPTO` / `FTMO_CRYPTO_RISK_PCT` | 1 / 0.25 | BTC and ETH (Binance perpetuals): 4h breakout with volume and real delta, buys only, FTMO account only |
| `LUCID_DAILY_EVAL` | 0 | Lucid daily evaluation (off: it does not get funded faster) |
| `LUCID_AGGRESSIVE` / `LUCID_AGGRESSIVE_EVAL_MUL` | 1 / 5 | 2nd Lucid intraday evaluation at a higher risk (× 5 instead of × 3) |
| `FTMO_SPEED_MUL` | 2.5 | main FTMO account: risk multiplier during the challenge (speed); 1 for the normal risk |
| `FTMO_MAX_SAME_DIR` | 2 | main FTMO account: max open positions in the same direction per group of markets (indices together); 0 to turn off |
| `BULENOX_TOP6` | 1 | Bulenox 50K account trading the 6 best strategies (Lucid top 6 risks) |
| `PROP_FIRMS` | bulenox,topstep,apex,tradeify,mffu | other simulated futures prop firms (50K evaluations, their own rules); empty to turn off |
| `TOP6` / `TOP6_STRATEGIES` | 1 / 6 strategies | FTMO and Lucid "Top 6" accounts: only the 6 strategies that made the most in paper (19/11 → 30/11) |
| `TOP6_FTMO_EXTRA` | tsla:n_gapgo | Extra strategies for the FTMO Top 6 account only (Tesla gap-and-go; no Tesla futures at Lucid / Bulenox) |
| `LLM_TRADER` / `NVIDIA_API_KEY` | 0 / empty | LLM trader test (paper): a NVIDIA-hosted model trades BTC/ETH/SOL on a separate fake account. Key: `/llmkey nvapi-…` in Telegram (admin only, message deleted, key tested) or the server .env. Also `LLM_MODEL`, `LLM_COINS`, `LLM_EVERY_MIN` (15), `LLM_RISK_PCT` (1), `LLM_CAPITAL` (50000), `LLM_MIN_CONF` (0.55), `LLM_UNTIL`; `/llm` shows the state; `/llmstrat <rule>` gives it a strategy to test; `LLM_SECOND` (record/veto/off) second opinion before each trade; `/ask <question>` the AI answers from the bot data |
| `MORNING_BRIEF` / `MORNING_HOUR_UTC` | 0 / 6 | Daily morning brief on Telegram (accounts close to target or to the max loss, LLM trader night); `/brief` sends it now |
| `DAILY_SUMMARY` | 1 | Evening summary of all simulated accounts (image + text, like `/today`) once per weekday at `DIGEST_HOUR_UTC` (21 UTC) |
| `LUCID_INTRADAY_EVAL` / `LUCID_AGGRESSIVE` / `LUCID_COMBINED` | 0 / 0 / 0 | Lucid intraday, intraday ×5 and combined evaluations (stopped on 01/12/2026) |
| `SOL` | 1 | separate €100 Solana paper account (opening-range breakout, tight stop / far target), followed by no prop account |
| `LUCID_SAFE` / `LUCID_SAFE_EVAL_MUL` / `LUCID_SAFE_MAX_LOSSES_DAY` | 1 / 1.5 / 1 | Lucid "safe" intraday evaluation: lower risk, day over after 1 loss (best chance with one evaluation) |
| `LUCID_SAFE_SKIP_EVENTS` | fomc | Lucid safe evaluation: no intraday trade on these announcement days (fomc, cpi, nfp; empty to turn off) |
| `LUCID_INTRADAY_MAX_LOSSES_DAY` | 2 | Lucid intraday evaluation: day over after this many losing trades (faster to the first funded account) |
| `NASX` / `FTMO_NASX_RISK_PCT` | 1 / 0.3 | Nasdaq futures (NQ=F) 24h: Trader Dale volume accumulation outside the New York session, FTMO account only |
| `FTMO_TREND_FILTER` / `FTMO_DAY_LOCK_PCT` | 1 / 5 | FTMO and The5ers intraday only with the daily trend (not on Prime 2026, Prime 2027 and Blitz); day locked at +5% during the challenge (pass 42/47/69% → 51/53/84%) |
| `BLITZ` / `BLITZ_RISK_PCT` / `BLITZ_FUNDED_RISK_PCT` | 1 / 2 / 1.5 | paper FTMO 200K 2-step account "Blitz": 6 Nasdaq / S&P 500 breakouts, no entry from 14:00 New York on (FTMO two-hour rule), everything closed at 15:55 (docs/blitz-2026-12-30.txt) |
| `LUCID_VOTE` | 1 | paper LucidDaily 50K "vote" account: 12 Nasdaq strategies vote every 5 minutes, whole MNQ, $85 evaluations re-bought when lost, 5 a year at most (docs/lucid-petites-evals-2026-12-31.txt) |
| `FTMO_VOTE` | 1 | paper FTMO 200K 2-step account following the same 12 votes: $557,000 of Nasdaq for 3 votes, closed at −3% on a day or at the target, no opening from 14:00 New York on (docs/ftmo-vote-2026-12-31.txt) |
| `SUPERVISOR` | 1 | a small process starts the bot, restarts it after a crash or when it has been frozen for 5 minutes, and the bot then says so in a private message; 0 = a single process |
| `PRIME26` / `PRIME27` | 1 / 1 | paper FTMO 100K accounts: the 12 best strategies of 2026 picked in hindsight / 4 index strategies picked on 2011–2026 |
| `LUCID_NO_NAS_DAILY` | 1 | no Nasdaq daily strategies on Lucid (multi-day Nasdaq buys blocked the intraday evaluation): median time to a passed evaluation 125 → 42 days, funded payouts ≈ −15% |
| `LUCID_NO_CROSS_HEDGE` | 1 | no opposite positions from one Lucid account to another (Lucid forbids hedging between accounts) |
| `LUCID_FUNDED_DAILY_ONLY` / `LUCID_DAILY_DAY_MGMT` | 1 / 0 | funded Lucid on daily strategies only / day management on the daily evaluation |
| `FTMO_GROUP_SIZING` / `FUNDED_CUSHION` | 1 / 1 | correlation-based sizing (FTMO) / cushion-based risk (funded accounts) |
| `FTMO_AI` / `LUCID_AI` | `block` / `observe` | validator AI mode |
| `AI_MARKET` / `AI_MARKET_MIN` | 1 / 0.3 | validator AI that looks at the market (previous day, trend, day so far) and scores each signal from 0 to 100; signals under 30 are refused; 0 = previous AI |
| `AI_MARKET_ACCOUNTS` | the 8 futures 1 trade/day accounts | accounts where that AI refuses signals; it only gives its opinion on the others |
| `BINANCE_FEED` | 1 | Binance real-time gold / silver candles (falls back to Yahoo) |
| `OANDA_TOKEN` | (empty) | optional real-time candles from an OANDA demo account |
| `FILL_DELAY_SEC` | 30 | execution delay after the signal on the prop-firm accounts |
| `PUBLISH_FTMO_ONLY` | 1 | the group only sees the prop-firm accounts |
| `LIVE_PUSH` / `SITE_URL` | 1 / marches-eight.vercel.app | live dashboard |

## Development

```bash
npm test            # unit tests (node:test)
npm run selftest    # the whole bot replayed offline: commands, buttons, messages, full account cycle
npm run pdf         # rebuild docs/strategies.pdf (Python + reportlab)
npm run check       # syntax check
```

Research scripts (`npm run <name>`) re-run any study from the PDF, for example `research`, `ftmo`, `lucid-research`,
`ai-research`, `sessions`, `ideas`, `optimize`, `optimize2`. Historical data is cached in `data/research/`.
`blitz-lab/` replays the accounts with the bot's real engine on 2011–2026 (see `blitz-lab/LISEZMOI.txt`).

## Project layout

```
bot.js                 Telegram bot + periodic pass
src/supervisor.js      starts bot.js and restarts it if it stops or freezes · src/life.js heartbeat, last stop, errors · src/memory.js free memory
once.js                a single pass (GitHub Actions / cron)
selftest.js            offline replay of the whole bot
*-research.js, ftmo*.js research scripts (one per study)
src/cycle.js           one pass: markets → paper trading → prop-firm accounts → messages
src/markets.js         markets, data sources (Yahoo, Binance, OANDA), fees, financing
src/binance.js         Binance public perpetual candles (gold, silver)
src/staleFeed.js       backup candles when Yahoo freezes
src/gold.js            paper trading engine + backtest
src/strategies.js      strategy registry (+ gold2, nas2, goldmom, nasintra, sessions, meanrev, scalp2, ftmostrats, events)
src/strategies.en.json English names and descriptions of the strategies
src/ftmoAccount.js     simulated FTMO / Lucid accounts (rules, sizing, payouts, messages)
src/ftmo.js            challenge simulator used by the research and the Time Machine
src/lucidVote.js       LucidDaily 50K "vote" account: the 12 votes, the shared engine, its rules, payouts and messages
src/ftmoVote.js        FTMO 200K "vote" account: FTMO rules on the same engine · src/votes.js both accounts for the rest of the bot
src/sizing.js          sizing rules (correlation groups, cushion-based risk…)
src/aiMarket.js        validator AI in service (fixed model, src/aiMarket.json) · src/aiGbm.js, src/aiFilter.js previous ones · src/adapt.js weekly check
src/fill.js            execution 30 s after the signal
src/timeMachine.js     odds of the current challenge (Monte Carlo)
src/interactive.js     /menu panel and buttons · src/cards.js, src/draw.js, src/chart.js images
src/livePush.js        live state for the website · src/export.js statistics export
src/pnlVideo.js        PnL card videos · src/videoBot.js Telegram side
src/personalPortfolio.js simulated personal portfolio
src/catalog.js         strategy catalog (family, verdict, result) used by the PDF
scripts/make-pdf.py    builds docs/strategies.pdf (+ guide_pdf.py, guide-examples.js)
mt5-demo/              Windows program that copies the Blitz paper trades into a MetaTrader 5 DEMO account (guide: LISEZMOI.txt)
docs/                  strategies.pdf, charts, French research log
```

Code comments are mostly in French.
