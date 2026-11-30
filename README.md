# Washout-120 — BTC race 24h (btc-race-24h-20261130-0200)

[![make.fun](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/huydieu9296/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/huydieu9296/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

Long-only bot trading cbBTC/USDC on 1-minute bars. It buys slow intraday
washouts and rides the rebound with a wide trailing stop.

- **Entry:** close more than 1.7% below the close 120 bars (2 hours) ago →
  buy full size (all cash, capped by `max_weight_bps`), only while at most
  1,320 bars of the 1,440-bar window have been seen.
- **Exit (whole position):** close 1.2% below the highest close since entry
  (trailing stop), or position worth 2% under cost (stop-loss), or held
  450 bars.
- **Runtime:** Node 22, `node /bot/main.ts`. Standard library only; the
  protocol shim in `vendor/` is a byte-identical copy of the kit SDK
  (sha256 `9677370b0ab7e759c486a929afc95a11fb0fb32c7ec37053d3ebabd426aec5c8`).
- **Deterministic:** all decisions are exact bigint comparisons on bar
  closes; no randomness, no wall clock, no network.

This entry retunes the bot built for btc-race-24h-20261117-0603 (dip-catch,
drop 2.0% over 60 bars / trail 0.8% / hold 600). On this dev window the old
parameters make 0 trades: the day is nearly flat (+0.15%) and its deepest
60-bar drop is only -1.58%, so a 2.0% trigger never fires and the bot would
fail the dev gate with PnL $0. The 120-bar lookback sees the day's real
structure instead: a slow washout to about -1.7% over two hours around
bar 718, then a grind back up past +1.6%.

## Local grade (dev window)

```sh
node cli/makefun.mjs grade-local --kit <kit dir> --bot <this dir> --driver process
```

Dev-window result, commit `aff7e25` (`--driver process`, Node v24.22.1),
graded twice with identical action logs:

| Run | Net PnL (USDC) | Trades | Max drawdown | Sharpe | Compliant |
|-----|---------------|--------|--------------|--------|-----------|
| 1 | +22.2138 | 2 | 0.8435% | 0.0364 | true |
| 2 | +22.2138 | 2 | 0.8435% | 0.0364 | true |

- `action_log_sha256` both runs:
  `e8b538baff4f2d742e5abf3d6d64dda3bbd8152bafbd777e585ca70442be424c`
  → deterministic, two runs byte-identical.
- Net PnL with fees doubled: **+$21.3975** (still positive). Total fees:
  $0.81. Rejected orders: 0. Status: `finished`, error: null.
- The single round trip: buy the washout at bar 718 ($58,444), exit by the
  450-bar hold at bar 1319 ($60,366). The late-entry cutoff keeps the bot
  flat for the last 120 bars, so the dip near bar 1430 is deliberately not
  traded.
- Cross-checks on earlier competitions' dev windows (offline simulator
  replicating the harness fill math exactly — it reproduces the 17/11
  grade-local result +$8.31 / 2 trades / 1.08% DD to the cent, and this
  window's +$22.21 to the cent): 23/11 +$25.49, 18/11 +$12.58, 17/11 $0
  (0 trades — no 120-bar drop past 1.7% that day), 15/11 -$18.21 (a -4.0%
  trend day: dip-catching into a falling market loses, trailing stop caps
  each leg near 1.2% + costs). Momentum variants and bounce-confirmation
  filters were tested and rejected (all negative / kill the 30/11 entry).

## Submission (done by the main session, not here)

1. Create the public GitHub repo `huydieu9296/btc-race-24h-20261130-0200`
   (MIT license, badges above) and push this commit.
2. Bundle transcripts and run `makefun check`, then submit via `makefun`
   with the repo + commit before the deadline (21:48 UTC 30/11/2026 =
   04:48 VN 01/12/2026).
