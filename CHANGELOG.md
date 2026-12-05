# Versions

Version number: `package.json` (shown as v5.39, v5.40, …). Each update (commit) adds 1 to the minor number
(`npm run bump`); a big change starts a new major number (`npm run bump major`). `/version` in Telegram, the startup log
and the website show it, `/version` also gives the git commit.

The numbering was rebuilt from the whole git history (27/11/2026): one major number per big step, then one minor
number per commit since that step.

| Version | From | Big step |
|---|---|---|
| v1.0 → v1.7 | 11/09/2026 | meme-coin scanner (Telegram alerts) |
| v2.0 → v2.21 | 17/11/2026 | paper trading: gold, then Nasdaq 100 and other markets, strategies and backtests |
| v3.0 → v3.82 | 18/11/2026 | simulated FTMO account (/ftmo), FTMO-style strategies, research and challenge simulator |
| v4.0 → v4.111 | 20/11/2026 | simulated Lucid account (LucidFlex 50K, /lucid), funded accounts, website, PDF, videos |
| v5.0 → v5.84 | 26/11/2026 | bot in English, Binance real-time gold / silver, Lucid optimizations |
| v6.0 → | 04/12/2026 | prop-firm accounts tuned by Monte Carlo, live-vs-backtest tools, LLM strategist trading BTC / ETH / SOL (paper) |

## v6.27 — 05/12/2026
- Lessons are checked: for every lesson (after a loss, or from a review) the bot compares the average R of the trades opened after it with the trades before (5 trades minimum). −0.3 R or worse: the lesson is no longer sent to the AI; +0.3 R or better: it is marked as working. `/llm` shows "Lessons check".
- Safety stop (on by default, `LLM_SAFETY=0` or `/llmkey safety off` to disable): after a realized loss of `LLM_DAY_LOSS_PCT` (3 %) of the capital in a UTC day, or `LLM_MAX_LOSSES` (4) losing trades in a row, the AI opens nothing until 00:00 UTC (open positions keep their stops, no useless questions to the model). One message when it triggers, one when it resumes. `/llmkey safety` shows the state, `/llmkey safety resume` lifts it.
- Volatility sizing (on by default, `LLM_VOL_SIZING=0` to disable): when the 1 h ATR is 1.5× / 2× / 2.5× its recent median the risk is cut to ×0.7 / ×0.5 / ×0.4. Never increased. The AI also receives `volatility_ratio_vs_recent_median`.
- More market data for the AI (Hyperliquid, public): open interest change over 1 h and 4 h (with the price move it tells new positions from closing ones), funding of the last 24 h with its trend, and funding on Binance and Bybit next to Hyperliquid's. Not added, on purpose: trade flow (the public API only returns the last 10 trades, about 2 seconds) and liquidations (not public).
- Memory by situation: each trade keeps the situation it was opened in (trend, 1 h RSI, volatility, session). Before every decision the AI receives its own closest past trades in a similar situation, with their results and the average.

## v6.26 — 05/12/2026
- Open P&L of the AI account fixed: its positions were valued with the Binance spot price used by the site's other accounts, while the AI enters, exits and sets its stops on Hyperliquid prices. The gap (about 2 % on SOL) made a short look like −$406 instead of about −$60. They are now valued with the Hyperliquid price of the moment (refreshed with every site update, falls back to the last known price).
- `/llm` shows each open position with the current price, its P&L in $ and in R.

## v6.25 — 05/12/2026
- Data given to the AI, fixed after a check against live Hyperliquid numbers: (1) the day in progress now counts in the 7-day / 14-day highs and lows and is sent as `today_so_far_ohlc` (before, a crash happening today was missing from "7d low"); (2) changes in % (1 h, 4 h, 24 h) are numbers, not text; (3) a funding of about 11% a year is flagged as Hyperliquid's neutral default, so the AI no longer reads it as crowded longs (it kept citing "funding 11%" as a signal).
- "AI decisions" message: the regime is no longer repeated when the reason already says the same thing.

## v6.24 — 05/12/2026
- Fewer empty answers: the 2nd try after an empty answer also turns thinking off on the server side (`chat_template_kwargs: enable_thinking false`); a model that refuses this option is asked again without it.
- `/llm` shows the last empty answer: crypto, model, finish reason, tokens used out of the limit and length of the thinking, with a hint when the model thinks too long to answer in time.

## v6.23 — 05/12/2026
- "AI decisions" message: a crypto whose answer failed (empty answer, NVIDIA slow or busy, missing market data) now gets its own ⚠️ line instead of disappearing from the message (the full error alert is still limited to once per 3 h). Long reasons are cut at a word with "…".

## v6.22 — 05/12/2026
- AI daily report (📋, every evening at `LLM_DAILY_HOUR_UTC`, default 21 UTC; `/llmday` any time): trades closed today with strategy, confidence and guard flag; AI vs holding vs EMA bot over the last 24 h and since the start; results by confidence band; usable answers per model; the model race; and a verdict on the evidence (under 30 trades: do not judge yet; behind a benchmark: no edge shown). Sent even with `/llmkey notify off`.
- Usable answers per model: every answer is logged (usable, empty, unreadable, error, time, saved by the 2nd try). `/llm` shows the rate per model over 3 days and suggests a model that answers clearly better (20 answers each, +15 points), without switching by itself.
- Fewer empty answers: after an empty or cut answer, the 2nd try now asks the model to answer directly (`/no_think`, no thinking out loud) with 3× more room.
- Model race: `/llmkey compare model-a,model-b` (3 max, env `LLM_COMPARE`, `off` to stop). Each compared model trades its own paper account on the same data with the same risk, costs and stops, silently; results in `/llm` and the daily report.

## v6.21 — 05/12/2026
- The AI says what it decides at every pass, trade or not, and why: one grouped message "AI decisions" with one line per crypto (⚪ no trade + regime and reason, ✅ takes a long/short + reason, 🔸 wanted a trade but confidence under the minimum, ⛔ refused by a guard or the second opinion, ➡️ keeps its open position, 🔚 closes). Switch with `/llmkey notify all|trades|off` (default `all`, env `LLM_NOTIFY`).

## v6.20 — 05/12/2026
- Coherence guard (`LLM_GUARD=record` default / `block` / `off`): flags a trade that contradicts its own numbers (short with 15m RSI under 22, long over 78, chasing outside the Bollinger band, short after a flush with 1h RSI under 25). In `record` the trade opens with a 🚩 and `/llm` compares flagged vs clean trades; in `block` it is refused.
- `/llmreplay [days]` (admin): replays the AI on the last 1-5 days (one decision every 4 h, same costs and stops) and compares with holding BTC/ETH/SOL. No news or order book in the past; a first look only.
- Lessons from losses: after a trade lost at 0.5 R or more, the AI writes one sentence about the mistake; the last 5 are sent back before each decision.
- Risk sized by measured confidence (`LLM_SIZE_BY_CONF=1`, off by default): halved in a confidence band that loses, +25 % in one that wins clearly (8 trades minimum).
- Fast crypto move alert (`VOL_ALERTS=1`, `VOL_ALERT_PCT=8`): 8 % in 4 h or a break under the 7-day low, once per coin every 6 h, with figures, headlines and a short AI comment.

## v6.19 — 05/12/2026
- LLM trader: the open message shows the risk as `$500` (not `+$500`); long reasons are cut at a word with "…". The prompt asks the model to keep its own thinking short and always end with the JSON, to reduce "no text (finish: length)" failures of thinking models.

## v6.18 — 05/12/2026
- LLM trader: decisions now use the strict path too. A thinking model (Nemotron) that returns an empty or cut answer gets a second try with more room, and its reasoning text is never taken for a decision. Before, those cases showed as "invalid" (63 of 72 in the first hours).
- `/llm` shows the last unusable answer (first 160 characters) to see what the model really sends, and counts unusable answers over the last 20 decisions only.
- Fix: the 90 s wait of the AI evening caption could keep the process alive.

## v6.17 — 05/12/2026
- Is the AI really good? `/llm` and `/plan` now compare it with two dumb benchmarks tracked with the same costs: just holding BTC/ETH/SOL, and an EMA20/50 cross bot (1 h, stop 1.5 ATR, target 2 R). Says "not ahead yet" until the AI beats both.
- `/plan`: what to do with each account (keep going / no extra risk / protect), strategies to watch, benchmark line.
- Drift guard (opt-in, `DRIFT_GUARD=1`, off by default): a strategy that lost on average 0.5 R or more over 12+ trades in the week gets its risk halved for 14 days (works without ADAPT_STRATEGIES). Not backtested: leave it off unless you want it.
- Less noise: the LLM trader's messages of one pass are sent as one message, and smart alerts + drift guard are grouped in one message.

## v6.16 — 05/12/2026 (audit fixes)
- LLM trader: a stop or target touched by the 5-minute candle in progress at the previous check is no longer missed.
- A slow model no longer freezes the bot: the LLM trader runs in the background (accounts and site updates keep going), and `/today`, `/llmkey nvapi-…` answer in the background; the AI evening caption waits 90 s at most, then the classic one is sent.
- Error alerts are per crypto and at most once per 3 h per identical failure (timeouts included). A timeout also tries the backup model.
- A `/llmstrat` added while the trader is mid-tick is no longer overwritten. An unreadable review JSON no longer repeats the paid review call every tick.

## v6.15 — 05/12/2026
- The LLM trader also gets the 8 latest crypto news headlines (CoinDesk / Cointelegraph RSS, read once every 10 minutes for all coins). Told to use them as regime context only, never to trade on a headline alone.

## v6.14 — 05/12/2026
- `/ask` and the AI daily summary now get the crypto market: BTC / ETH / SOL price, 24 h / 7 d / 14 d changes, distance from the 14-day high, worst 4-hour drop of the week, funding, open interest (Hyperliquid), plus the latest crypto news headlines (CoinDesk and Cointelegraph public RSS, titles only, not verified; the AI must say a cause is not proven).

## v6.13 — 05/12/2026
- Fix: a thinking model's reasoning ("Here's a thinking process…") could be sent as the answer of `/ask` or the daily summary. Reasoning text is never used as an answer any more (including truncated answers and <think> blocks): the bot retries with 3x more room, then shows a clear error. More room by default (3000 tokens for `/ask`).

## v6.12 — 05/12/2026
- `/llmkey test` and `/llmkey models` answer at once ("Working on it…") and send the result when ready, in the background.

## v6.11 — 05/12/2026
- `/llmkey test`: speed test of the small chat models available on your NVIDIA key (tiny question, 40 s max each, in parallel), ranked fastest first with errors shown, to pick a model that suits a 15-minute decision.

## v6.10 — 05/12/2026
- NVIDIA server overloaded (503 / 429 / 502 / 504): the bot now retries with a backup model (`LLM_FALLBACK_MODEL`, default mistral-large-4; `/llmkey fallback <name|off>`), also for `/ask`, the daily summary and the second opinion.
- No more alert spam: the same outage (numbers changing between attempts) is reported once, and passing server outages at most every 3 hours.

## v6.9 — 05/12/2026
- More time for slow models (Kimi etc.): default model timeout 240 s (was 90), 2.5x more room for thinking models, same timeout for `/ask`, the daily summary and the second opinion. Adjust live with `/llmkey timeout <30-900 seconds>`.
- `/ask` now answers in the background so a slow model never blocks the other commands.

## v6.8 — 05/12/2026
- `/llmkey models` lists the chat-type models available on your NVIDIA key (embeddings, rerankers and science models filtered out). The gemma-3-12b-it suggestion is removed (retired by NVIDIA).

## v6.7 — 05/12/2026
- Fix: `/ask`, the AI daily summary and the second opinion could get an empty answer from a thinking model (text used up by its reasoning). Now one retry with 3x more room, reasoning text and content parts accepted, and a clear error with the finish reason if it still fails.

## v6.6 — 05/12/2026
- LLM trader: confidence check (win rate and average R by confidence band, in `/llm` and fed to its reviews) to see whether its confidence means anything.
- LLM trader: second opinion (devil's advocate call) before opening a trade. `LLM_SECOND=record` (default: noted and shown, trade opens anyway), `veto` (can refuse), `off`. Results compared in `/llm`.
- Smart alerts (`SMART_ALERTS=1`): account at 80 % of its target (once per attempt), more than 75 % of the max loss used (once a day), LLM trader down 5 % (once a day).
- `/ask <question>` (admin): the AI answers from the real bot data (morning brief, week, LLM report).
- Site v108: AI trade journal on the LLM account (idea, reasoning, confidence, second opinion).

## v6.5 — 05/12/2026
- The end-of-day summary (evening post and `/today`) is now written by the AI (NVIDIA model) from the numbers of the day and the LLM trader's day, with the image unchanged. No key, error or timeout (45 s) → the classic numbers caption is sent instead. `/today plain` gives the numbers only.

## v6.4 — 05/12/2026
- LLM trader gets a playbook of 14 known setups in its prompt (inspiration only: use, adapt, combine or invent), and the rule of each classic bot strategy active on the coin.
- `/llmstrat <rule>` (admin): give the model your own strategy to test (up to 10, `/llmstrat` lists, `/llmstrat clear`); it appears in its snapshot and it says in its reasoning when it applies it.

## v6.3 — 05/12/2026
- LLM trader gets much more data: 1 h / 4 h / daily candles, MACD, Bollinger, ATR 1 h, volume vs 24 h average, VWAP, 7- and 14-day highs/lows, previous day levels, the other cryptos (day change, funding), its own account state and the UTC time.

## v6.2 — 05/12/2026
- LLM trader now also sees funding rate, open interest, order-book imbalance/spread (Hyperliquid) and what the bot's classic strategies are doing (context only, never a validation).
- Morning brief on Telegram (`MORNING_BRIEF=1`, `/brief`): accounts close to the target or to the max loss, LLM trader night.
- Research harness: `SLIPBPS` knob (slippage stress test of the prop-firm backtests).

## v6.1 — 04/12/2026
- LLM trader: a late answer from a slow model is never cancelled. The decision is executed anyway, at the price of the moment of the answer
  (latest 1-minute candle), with the stop and target recomputed from it, instead of the price of the question.

## v6.0 — 04/12/2026
- Big step: the bot now runs prop-firm accounts tuned by Monte Carlo (five firms, funded risk x0.33), compares live with backtests (website
  table, weekly report) and has an LLM strategist (NVIDIA API) that designs and reviews its own strategies on BTC / ETH / SOL, paper only.
- LLM trader account: $50,000 (LLM_CAPITAL, was $10,000; the existing balance follows, history kept). Risk per trade stays 1% of the balance.

## v5.84 — 04/12/2026
- LLM trader: the model now designs its own strategies instead of validating signals. For each coin it reads the market regime, weighs
  strategy families (trend, breakout, pullback, mean reversion, range fade, momentum, volatility), picks or invents ONE named setup
  with its rule, then sets stop and target; "flat" must say which strategies it considered. Group messages show the setup name and idea;
  results are tracked per strategy name (the website lists each setup as a strategy). Every 6 hours (LLM_REVIEW_HOURS, at least 3 new
  closed trades) it reviews its own results, writes lessons (what to repeat, favor / avoid families) and gets them back in every later
  decision; `/llm` shows its strategies and the last review.

## v5.83 — 04/12/2026
- LLM trader: the model call timeout goes from 45 s to 90 s (LLM_TIMEOUT_SEC) with one retry after a timeout, and `/llm` shows the last
  answer time, suggesting a faster model (`/llmkey model google/gemma-3-12b-it`) when it is slow.

## v5.82 — 04/12/2026
- The LLM trader test now appears on the website as its own account (Bot tab, site v105): balance, open positions, trades, curve and
  the compared curves, as soon as it has run once (account id `llm`, published by src/livePush.js).

## v5.81 — 04/12/2026
- LLM trader: default model changed to mistralai/mistral-large-4-1t-a52b (meta/llama-3.3-70b-instruct is retired at NVIDIA, HTTP 410).
  A retired model no longer blocks the key: the key is kept, the trader stays off and the bot asks for a model with
  `/llmkey model <name>` then `/llmkey on`.

## v5.79 — 04/12/2026
- LLM trader test (src/llmTrader.js, paper, fake money): a model hosted by NVIDIA (NIM API, OpenAI-compatible) looks at BTC, ETH
  and SOL every 15 minutes (Hyperliquid public candles, no key) and answers long / short / flat / close with its stop (in ATR) and
  target (in R). The bot applies it on a separate $10,000 simulated account (1% risk per trade, 0.045% fee each side, max 3x,
  stop and target checked with 5-minute candles). Off by default. Send `/llmkey nvapi-…` in Telegram (admin only; the message is deleted, the key is tested
  with a real call, kept in llm-key.json on the server and excluded from the backup; `/llmkey off|on|delete`) or set `NVIDIA_API_KEY` + `LLM_TRADER=1` in the .env, optional `LLM_MODEL`, `LLM_COINS`, `LLM_EVERY_MIN`, `LLM_RISK_PCT`, `LLM_UNTIL`; `/llm` shows the state.
  Trades and errors are posted in the group; a refused key is reported once and never printed.

## v5.78 — 04/12/2026
- Sunday report: new "week in numbers" block (src/weekly.js) added to the weekly review: total result and best/worst account,
  simulated payouts of the week, drifting strategies (>= 5 trades this week with average R <= -0.3: alert only, nothing is
  paused automatically) and accounts that already used more than 65% of their max loss.
- Six improvement ideas tested (npm run lucid-ideas3): (1) same-direction cap kept at 2 (cap 1 passes slightly more often but
  is much slower, see v5.61); (2) Top 6 not re-ranked: live paper data is only 1-6 trades per strategy, far too little
  (re-check on 31/12 with the scheduled reminder); (3) Lucid funded risk x0.33 not applied: ONLY=49 FIRM=Lucid FM=1/0.5/0.33
  gives mean yearly payout $2243 / $1369 / $1095 (median $0 / $0 / $658, account lost in 78% / 78% / 66% of years):
  safer but halves the average; (4) automatic pause of decaying strategies not adopted (no sound way to tell decay from
  noise on a few weeks): alert in the weekly report instead; (5) site v104: live vs backtest gap in dollars per account.
- Research harness: section 49 accepts FIRM=Lucid.

## v5.77 — 04/12/2026
- **Funded-account risk cut to a third on Tradeify and MFFU too** (`fundedMul` 0.33; now all five prop firms). Monte Carlo
  (300 years): median withdrawal in the year 0 → $936 (Tradeify) / $770 (MFFU), losing years 63 → 39 % / 56 → 39 %. Tradeify's
  account is still lost in 83 % of years (100 % before). Lucid funded unchanged.

## v5.76 — 04/12/2026
- **Evening summary on Telegram**: once per weekday after the New York close (`DIGEST_HOUR_UTC`, 21 UTC), the bot posts the same
  image and text as `/today` (result of every simulated account, realized + unrealized). `DAILY_SUMMARY=0` turns it off.

## v5.75 — 04/12/2026
- **Lucid top 6 and Bulenox top 6: Nasdaq risk in evaluation 1.35 % → 1.5 % per trade** (`TOP6_EVAL_RISK_PCT`). Gold stays at 0.2 %,
  funded phase unchanged (0.45 %), FTMO Top 6 unchanged. Monte Carlo on Bulenox top 6 (`TOPK`, 1,000 years): funded within 30 days
  46 → 52 %, within 60 days 74 → 79 %, median 31 → 26 days, same cost. Lucid top 6 not simulated separately (similar rules).

## v5.74 — 04/12/2026
- **Funded-account risk cut to a third on Bulenox, Topstep and Apex** (`fundedMul` 0.33 in `FIRM_RULES`; Tradeify, MFFU and
  Lucid funded unchanged, not tested yet). Monte Carlo (`FM=0.33 ONLY=49`, 300 synthetic years each): median withdrawal in the
  year 0 → $780–930, losing years 55–61 % → 36–43 %, account still lost in about 60 % of years. Average gains are lower (e.g.
  Topstep $3,656 → $1,247) and the first withdrawal within 60 days is rarer. Only applies to accounts that reach the funded phase.

## v5.73 — 04/12/2026
- Prop-firm evaluations now risk about **1.5 % of the account per trade** instead of about 2 % (`evalMul` 5 → 3.75 for Bulenox,
  Topstep, Apex, Tradeify; MFFU 4 → 3.75). Backtest Nov 2024 → Nov 2026 (`ONLY=45`, buy a new evaluation after each failure):
  funded within 30 days 96–99 % → 95–96 %, median 6–8 → 8–10 days, fewer evaluations bought (e.g. Tradeify 2.40 → 1.99).
  A stopped trade now costs about $750 instead of about $1,000 on a 50K account. Bulenox top 6 and funded accounts unchanged.

## v5.72 — 03/12/2026
- **Tesla gap-and-go (`tsla:n_gapgo`) added to the FTMO Top 6 account** (`TOP6_FTMO_EXTRA`, user request). FTMO only: no
  Tesla futures at Lucid / Bulenox, so `lucid6` and `bulenox6` are unchanged. Backtest Nov 2024 → Nov 2026: success within a
  year 40 → 55 %, median 91 → 84 days (60 extra trades, small sample). Same risk as the account's other intraday strategies
  (0.375 %), stock leverage capped at 1:5.

## v5.71 — 03/12/2026
- New paper-only strategy **n_gapgo** (gap-and-go) on two new markets, **Tesla (TSLA)** and **natural gas (UNG)**: open gap of at
  least 0.5 × the 20-day average daily range, first 15 minutes in the same direction, stop at the other end of that range,
  target 2 R, exit 15:55 NY. Not in any simulated account (`TRIAL_STRATEGIES=tsla:n_gapgo,ung:n_gapgo`); trades show in the
  site's paper tab. Backtest on 5-min Polygon data (Nov 2024 → Nov 2026, fees included): TSLA +0.21 / +0.20 R per trade
  (28 / 32 trades), UNG +0.14 / +0.01 R (53 / 68 trades) for year 1 / year 2 — UNG is borderline.
- Funded-account Monte Carlo (research section 49, `docs/montecarlo-funded-2026-12-03.txt`): in 1,000 synthetic years the
  funded account is lost within the year in 70–100 % of cases depending on the firm.

## v5.70 — 03/12/2026
- The live state carries the status of the archive push (`diag.archive`: last success, last error), so the cause can be
  read from the website without access to the server console; an error while building the archive is caught and
  reported too. The archive still had not reached the server on 03/12 with v5.69.

## v5.69 — 02/12/2026
- New simulated account **Bulenox 50K top 6**: Bulenox rules and programme (max loss $2,500, daily loss $1,100 that ends
  the day, payouts), strategies and risks of the Lucid top 6 account (TOP6_STRATEGIES, × 3 during the evaluation, gold at
  LUCID_EVAL_GOLD_RISK_PCT). In /accounts, /today, /pnl, the website and the exports. BULENOX_TOP6=0 to turn it off.

## v5.68 — 02/12/2026
- Archive sent to the website: 30 s timeout instead of 10 s, failures written to the console (once per different
  error, with the size sent) and retried after 2 minutes. On 02/12 the archive never reached the server while the main
  state did, and the failure was silent.

## v5.67 — 02/12/2026
- New Telegram command /today (also /stats, /aujourdhui): today's stats of every simulated account in one image
  (bars: gain or loss of the day, realized + unrealized, ● = position open) with a short summary (total, trades,
  winners, each account's result and target progress) and buttons to all accounts and the live interface.
  /pnl keeps the trade-by-trade detail.

## v5.66 — 02/12/2026
- Website state: the archive of previous challenges' trades is no longer in the main state (pushed every 15 s); it is
  sent every 10 minutes to its own slot (`archive`) and the website loads it only when the history needs it. The main
  state stays small: the Supabase function refuses states over 400 KB, so the growing archive would have stopped the
  live updates sooner or later. The `archive` slot only accepts the key already registered for the main state.
- Account events for the website notifications (evaluation passed, account failed, funded, payout): tracked in
  data/live-events.json, the last 30 are sent with the state.

## v5.65 — 01/12/2026
Fixes from a full audit of the bot and the website:
- Stale-feed fallback: no more home-made candles every evening after the New York close. Yahoo keeps a current
  `regularMarketTime` for ^NDX after the close; the fallback now stops when the regular session is over
  (`currentTradingPeriod.regular.end`) or when the price has not moved for 15 minutes.
- Tradeify funded (lockAt null = never locked): the max loss no longer locks at the starting capital after the first
  payout (`lockAt != null`). For every account with a dollar trailing max loss, a payout also lowers the highest
  end-of-day balance, so a payout alone can no longer put the balance on the floor.
- Price-source switch (Yahoo ↔ Binance/OANDA): open positions of all accounts are shifted, not only 6 of them
  (FTMO Top 6, Lucid ×5 / safe / top 6 and the 5 prop firms were missing). A test checks the list against every account.
- Day lock / loss limit closing all positions now updates the account high and the day's loss count like any close.
- FTMO 1-step: trailing max loss recalculated at midnight (Prague time) from the highest end-of-day balance, as in
  FTMO's rules for accounts ordered since 12/10/2026 (it followed every trade before), and reset at each payout.
- An unreadable data file is no longer silently replaced: it is copied aside and logged.
- Website diagnostics list every account.

## v5.64 — 01/12/2026
- Personal portfolio: two new bot sleeves, “Trend mix · Bitcoin” and “Trend mix · Ethereum” (Yahoo BTC-USD / ETH-USD,
  daily). Each day the share invested is the number of bullish signals out of 6 (price above its 20 / 50 / 100-day
  averages, higher than 7 / 14 / 30 days ago) divided by 6, cut when 30-day volatility is above 60%/yr; the rest earns the
  cash rate. No short, no leverage, 0.1% fees. The 40% bot part is now split over 7 sleeves (5.7% each). Research on
  Binance candles, Jan 2024 → Oct 2026, signal checked at 8 different times of day: Bitcoin +18 to +27%/yr (worst
  drawdown ~27%, holding Bitcoin −53%), Ethereum +16 to +30%/yr (~36%). Portfolio history 2005–2026: 10.2 → 12.2%/yr,
  worst drawdown −26% unchanged; since 2018: 12.0 → 15.9%/yr. Not added: the same rule on Solana (+8 to +15%/yr) and a
  20-day breakout on Solana (−1 to +23%/yr depending on the check time: too fragile).
- /myportfolio and the website show the share invested in each crypto sleeve.

## v5.63 — 01/12/2026
- Solana €100 account: x_solorb021 (stop 0.2% / target 1%, 5× position) removed. It was negative in the backtest
  (−0.14 R per trade) and fees take about half of a 0.2% stop; live it lost on both of its trades. x_solorb15 (stop 1% /
  target 5%) keeps running. Random-direction "spam" trading with a 0.1–1% stop or a 0.1% trailing stop was also tested on
  SOL 5-minute candles 2022–2026: every setting ruined the account once fees were counted. Not added.

## v5.62 — 01/12/2026
- €100 Solana account shown everywhere: Telegram accounts drawer (/accounts) lists each Solana strategy (value in €,
  return, trades, open position) with a ◎ Solana €100 button to its panel (portfolio, positions, history, chart); the
  Solana portfolio total is in €. The website receives it too (new `sol` block in the live state) and shows it as an
  account card and in the accounts drawer.

## v5.61 — 01/12/2026
- Main FTMO account tuned for SPEED (the goal is to get funded fast; npm run lucid-ideas3, idea 44, Nov 2024–26,
  rebuying the challenge after each failure, 60 settings): risk × 2.5 during the challenge on every market
  (FTMO_SPEED_MUL; normal risk once funded) and at most 2 open positions per direction and group of markets
  (FTMO_MAX_SAME_DIR=2). First funded account: median 75 → 43 days, within 30 days 14% → 36%, within 60 days
  38% → 63%, challenges bought 1.1 → 2.3. The v5.60 setting (one position per group) passed more often but was slower
  (median 99 days with rebuys). Other accounts unchanged.

## v5.60 — 01/12/2026
- Main FTMO account: at most one open position in the same direction per group of markets (indices together: Nasdaq,
  S&P, Dow, Russell, Nasdaq 24h; gold and every other market on its own), and gold:g_mom8 removed (FTMO_MAX_SAME_DIR=1,
  0 to turn off). npm run lucid-ideas3, ideas 42–43 (36 settings, then strategy sets): passes within a year
  48/69/86% → 84/77/90% (2009–19 | 2020–26 | Nov 24–26), median time Nov 24–26 43 → 62 days. Lower risk (× 0.75)
  was 2 points better on average but a month slower: not kept.
- Lucid safe evaluation: its settings are already the best of 48 (passes 100% within a year, 65 days median, Nov 24–26)
  and its strategies too (without gold or without the Nasdaq outside the session: 71–76%). Unchanged.

## v5.59 — 01/12/2026
- Prop firm accounts tuned firm by firm (npm run lucid-ideas3, idea 41, Nov 2024–26, rebuying after each failure; 48
  settings then 4 strategy sets per firm). Intraday risk during the evaluation × 5 instead of × 3 (MyFundedFutures × 4),
  2 losing trades per day (Topstep and MyFundedFutures: 3). First funded account: Bulenox 13 → 6 days (median), funded
  within 30 days 89% → 99%, average cost $31 → $37; Topstep 13 → 8 days, 84% → 96%, $57 → $51; Apex 12 → 6 days,
  88% → 99%, $112 → $138; Tradeify 12 → 6 days, 87% → 99%, $190 → $238; MyFundedFutures 13 → 8 days, 84% → 96%,
  $176 → $210. The current strategies stay: adding four Nasdaq strategies of the FTMO account or the daily ones makes
  every firm slower.

## v5.58 — 01/12/2026
- Telegram: accounts "drawer". /accounts (also /comptes) shows every simulated account at a glance: a picture ranking
  them by gain or loss, a summary per account (value, evaluation number, progress to the target, max loss used, open
  positions) and one button per account to open its panel. Each account panel has an "🗂 All accounts" button.

## v5.57 — 01/12/2026
- Website: prop firm accounts show their daily loss that ends the day (Bulenox, Apex, Tradeify) and Apex's days
  left to pass, instead of "daily loss: no limit".

## v5.56 — 01/12/2026
- The Lucid "safe" evaluation takes no intraday trade on Fed decision days (LUCID_SAFE_SKIP_EVENTS=fomc; cpi and nfp
  also possible, empty to turn off). npm run lucid-ideas3 (idea 40, Nov 2024–26): intraday trades on Fed days average
  −0.40 R (44 trades), on jobs-report days −0.24 R, on inflation days +0.15 R (overall +0.14 R). Safe evaluation: passes
  98% → 100%, failures within 14 days 8% → 6%, same speed. Not applied elsewhere: on FTMO the effect is mixed, and the
  fast evaluations get slower without those volatile days.
- New calendar of US announcements (src/econEvents.js): Fed decisions 2009–2027 (federalreserve.gov), inflation and
  jobs reports 2009–2026 (ALFRED, St. Louis Fed).

## v5.55 — 01/12/2026
- 5 more simulated futures prop firms, 50K evaluations: Bulenox, Topstep, Apex, Tradeify and MyFundedFutures
  (pf-<firm>.json). Their own rules (from secondary sources, Nov 2026, to be checked on each site): max loss (Bulenox
  $2,500, others $2,000, end-of-day trailing), locking, consistency (Topstep and MyFundedFutures: best day ≤ 50%),
  daily loss that ends the day without failing (Bulenox $1,100, Apex $1,000, Tradeify $1,250), Apex 30 days to pass,
  contract caps. They trade like the former Lucid intraday evaluation (risk × 3, day over after 2 losses, Nasdaq
  outside the session); once funded, on the same account, daily strategies only with a progressive contract cap.
  Payout rules of the funded accounts are approximations. npm run lucid-ideas3 (idea 39), Nov 2024–26, rebuying after
  each failure: first funded account in 12–13 days (median) for all five, average cost $31 (Bulenox with a code),
  $56 (Topstep), $112 (Apex with a code), $175 (MyFundedFutures), $192 (Tradeify), against $263 at Lucid.
  PROP_FIRMS to choose (empty to turn off). Telegram: one button per firm.
- Accounts now carry a "futures" flag (micro contracts, Lucid-style day management) instead of testing the "Lucid" name.

## v5.54 — 01/12/2026
- Lucid: the intraday, intraday ×5 and combined evaluations are stopped (all three hit the $2,000 max loss on 30/11, with
  5 Nasdaq buys open at the same time). Still running: the "safe" evaluation and the funded account.
  LUCID_INTRADAY_EVAL=1, LUCID_AGGRESSIVE=1, LUCID_COMBINED=1 to bring them back.
- New "Top 6" accounts, one FTMO (ftmo6.json) and one Lucid evaluation (lucid6.json), trading only the 6 strategies
  that made the most in paper from 19/11 to 30/11 ($1,000 per trade): nas100:n_noise, gold:g_mom8, gold:g_orb30,
  nas100:n_or60_t05, nas100:n_orb15, nas100:n_crabel4_t05 (TOP6_STRATEGIES). Same rules and risks as the other accounts
  of the same firm; gold at 0.2% on Lucid. TOP6=0 to turn off. Telegram: "FTMO top 6" and "Lucid top 6" buttons.
- Trade messages of a second FTMO account carry its tag ("FTMO top6").

## v5.53 — 01/12/2026
- Solana account: candles from Hyperliquid's free public API (SOL perpetual, 5-minute candles), then Binance, then
  Yahoo if one is unreachable. Fees set to Hyperliquid's taker fee (0.045% per side).
- npm run rr with TRAIL=1: trailing stop instead of a fixed target (stop 0.3–1%, trailing 0.5–2%, from the start or
  after +1 R, out at the end of the day or after 3 days). It does not rescue SOL: nothing positive with taker fees
  (+0.03 to +0.04 R only with maker fees). Gold previous-day breakout: +0.14 R, same as with a fixed target, but
  positive in each of the 5 periods (+0.08 to +0.19 R) and 38–54% winners instead of 1–10%.

## v5.52 — 30/11/2026
- New separate €100 paper account on Solana (Binance SOLUSDT perpetual, 5-minute candles; Yahoo SOL-USD if Binance is
  blocked), to watch the "tight stop, far target" idea live. Opening-range breakout of New York (9:30–10:00 ET, first
  break until 13:30), entry at the broken level, out at midnight UTC, 1% of the account at risk per trade:
  x_solorb15 stop 1% / target 5% (npm run rr: +0.02 R per trade 2020–2026, positive in each period but barely) and
  x_solorb021 stop 0.2% / target 1% (the user's version: −0.14 R). No FTMO / Lucid account follows it. SOL=0 to turn off.
- npm run rr: tight stop / far target tested on gold (2009–2026), QQQ, SPY, EUR/USD, BTC, ETH and SOL.

## v5.51 — 30/11/2026
- New Lucid evaluation "intraday safe" (lucid5.json): the best chance of passing with a single evaluation bought, no
  rebuy (npm run lucid-ideas3, idea 30, about 130 settings tested). Same strategies as the intraday evaluation
  (with the Nasdaq outside the New York session), intraday risk × 1.5 instead of × 3, day over after the 1st loss.
  Nov 24–26: passes 98% of the time within a year, median 62 days (the fast intraday: 53% in 8 days). Only 2 years of
  data and a favorable period: expect more like 70–85%. LUCID_SAFE=0 to turn off.

## v5.50 — 30/11/2026
- Lucid: the daily evaluation is off (it adds nothing to the speed: median 14 days with or without it;
  LUCID_DAILY_EVAL=1 to bring it back). In its place, a 2nd intraday evaluation "intraday ×5" (lucid4.json): same
  strategies and rules as the intraday evaluation, intraday risk × 5 instead of × 3. Days to the first funded account
  (evaluations rebought after each failure): median 14 → 11, within 14 days 46% → 58%, within 30 days 87% → 90%.
  Higher (× 7, × 10) is not faster. LUCID_AGGRESSIVE=0 to turn off, LUCID_AGGRESSIVE_EVAL_MUL to change.

## v5.49 — 30/11/2026
- Faster Lucid evaluations. New measure: days to the first funded account when the evaluation is bought again after
  each failure (npm run lucid-ideas3, ideas 24–26). The Lucid intraday evaluation now ends its day after 2 losing trades
  instead of 1 (LUCID_INTRADAY_MAX_LOSSES_DAY=2) and also takes the Nasdaq volume accumulation outside the New York
  session. With the 3 evaluations at once: median 27 → 14 days, funded within 30 days 59% → 87%, evaluations bought
  $593 → $617. The daily and combined evaluations and the funded account are unchanged.
- The FTMO test of v5.48 was redone with the current settings (trend filter, +5% day lock, crypto): still better,
  Nov 24–26 84% → 86%.

## v5.48 — 29/11/2026
- New market "Nasdaq 24h" (Nasdaq futures NQ=F, Yahoo, 5-minute candles with volume, night session included) and
  strategy x_vp1x: Trader Dale volume accumulation, OUTSIDE the New York session only. Six calm 30-minute candles, a
  breakout, then a limit order at the zone's point of control; stop 15% of the daily ATR, target 2 R, 1 day at most.
  QQQ 2024–2026 outside the session: +0.66 R (79 trades); in the session: nothing. FTMO account only, 0.3%:
  Nov 24–26 69% → 73%, nothing worse (npm run lucid-ideas3, idea 23). Lucid passes less with it: not added.
  NASX=0 to turn off. Limit entries: a strategy can now give its own entry price (the level).

## v5.47 — 29/11/2026
- Order book recording: every minute, a summary of the Binance order book for BTC, ETH, gold and silver (mid, spread,
  resting buy / sell volume within 2, 5 and 10 bps, imbalance, largest order each side) in data/orderbook/ (one CSV per
  day, compressed once the day is over). For future research only; nothing is traded with it. ORDERBOOK=0 to turn off.

## v5.46 — 28/11/2026
- Friend's research merged (orderflow-lab/, pull request #1). The crypto strategy now uses his exact rules: green 4h
  candle, volume and delta / volume above their 100-candle average + 0.5 sd, entry at the next open (buys only, FTMO,
  0.25%). With our costs and funding: BTC buys +0.73 R, ETH +0.67 R; FTMO 2020–26 70% → 71%, Nov 24–26 82% → 84%.
  His 11-crypto version tested: no gain on the FTMO account.

## v5.45 — 28/11/2026
- New markets BTC and ETH (Binance perpetuals, 4h candles with the real aggressive-buy volume; Yahoo as a fallback):
  4h breakout confirmed by volume and delta, buys only, stop 1.5 ATR then trailing 3 ATR, 10 days max, on the FTMO account
  only at 0.25% (FTMO pass within a year on 2020–26: 53% → 66%). Engine: optional maximum holding time per strategy.

## v5.44 — 28/11/2026
- FTMO: intraday signals only in the direction of the daily trend (close, EMA 50, EMA 200 aligned the day before;
  nothing when neutral) and day locked at +5% during the challenge (open positions closed). Research (ideas 16–17):
  pass within a year 42/47/69% → 51/53/84%. Not on Lucid (worse there).
- Tested and rejected: one position per idea, removing weak strategies, stronger daily strategies.

## v5.43 — 28/11/2026
- Daily backup of the bot's data (simulated accounts, trades, archives, AI learning, game) to the website's server,
  private (key derived from the bot token), the previous backup kept. If the server loses its data, the bot restores
  the last backup by itself at startup. /backup (admin) backs up now; npm run restore to restore by hand.

## v5.42 — 28/11/2026
- Sunday analysis: the bot publishes the Lucid strategies' paper trades and the AI scorecard to the website;
  scripts/weekly-stats.js + scripts/weekly-report.py build the weekly PDF (docs/weekly/, website “Week” button), written
  every Sunday by a scheduled Claude session.

## v5.41 — 28/11/2026
- AI learns from every paper signal (all strategies, followed or not), not only the FTMO account's: about 2–3× more examples
  (AI_LEARN_ALL=1). Lucid signals are stored too.
- Signal results labeled at every pass (not only on Sunday); live AI scorecard in /adapt and /export (accepted vs refused
  signals, win rate by AI probability).
- /export also holds the daily and combined Lucid evaluations and the archived trades of previous challenges.

## v5.40 — 27/11/2026
- /export open to everyone (the file holds no token, channel ID or server path).

## v5.39 — 27/11/2026
Readable version numbers rebuilt from the history. Since v5.0, in particular:
- Lucid: three evaluations (intraday, daily, combined) and a separate funded account; funded risk × 3 until the first
  payout then × 1; no opposite positions between Lucid accounts; no Nasdaq daily strategies; gold g_nypdl (0.2%) on the
  evaluations; silver intraday Crabel NR7 15 min; Russell RSI 2 on the funded account.
- Faster New York time computation (lower CPU); long Telegram messages split cleanly (/strategies).
