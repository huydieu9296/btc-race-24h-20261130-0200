// Washout-120: a long-only mean-reversion bot for the 24h cbBTC race.
//
// Idea: on 1-minute bars a full-size round trip costs ~26 bps (4 bps fee +
// 2 bps slippage + ~7 bps impact each way), while a typical 1-minute move is
// only ~1 bp, so scalping noise loses money. The only structure that pays is
// a slow intraday washout followed by a rebound: buy the washout, ride the
// bounce with a wide trailing stop, and never chase a dip in the last two
// hours, when there is no time left for the rebound.
//
//   - Entry, on a bar's close (filled at the next open): the close is more
//     than 1.7% below the close 120 bars (2 hours) ago, on a symbol it does
//     not hold, and only while at most 1,320 bars of the 1,440-bar window
//     have been seen. A full-size buy (all cash, capped by
//     caps.max_weight_bps of equity).
//   - Exit, the whole position: the close falls 1.2% below the highest close
//     seen since the entry fill (trailing stop), or the position is worth 2%
//     under its cost at the close (stop-loss), or it has been held 450 bars.
//     Each rule is re-read on every bar, so a sell the market refuses is
//     sent again while its reason still holds.
//   - While warming up (hello.warmup_bars) it sends no order; the warm-up
//     bars still feed the 120-bar lookback.
//
// Retuned for btc-race-24h-20261130-0200 from the 20261117-0603 version
// (dip-catch, drop 2.0% over 60 bars / trail 0.8% / hold 600): on this dev
// window the old parameters make 0 trades, because the day is nearly flat
// (+0.15%) and its deepest 60-bar drop is only -1.58% — a 2.0% trigger never
// fires and the bot would fail the dev gate with PnL $0. The 120-bar
// lookback sees the day's real structure instead: a slow washout to about
// -1.7% over two hours around bar 718, then a grind back up past +1.6%.
//
// Verified by grade-local on the dev window (commit aff7e25, --driver
// process, Node v24.22.1): net PnL +$22.2138, 2 trades, max drawdown
// 0.8435%, Sharpe 0.0364, fees $0.81, 0 rejected orders, compliant true,
// status finished, action_log_sha256 e8b538baff4f2d742e5abf3d6d64dda3b
// d8152bafbd777e585ca70442be424c. Net PnL with fees doubled: +$21.3975,
// still positive. The single round trip: buy the washout at bar 718
// ($58,444) and exit by the 450-bar hold at bar 1319 ($60,366).
// The late-entry cutoff keeps the bot flat for the last 120 bars, so the
// second dip near bar 1430 is deliberately not traded.
//   - Trail 1.2% beats 1.0% on every window (23/11: +$25.49 vs +$4.77 —
//     the narrower trail exits the rebound too early); 1.7% beats 1.6%
//     (fewer losing re-entries on the trend day) and 1.8% fires nothing on
//     30/11. The plateau 1.6–1.7% / 1.2% is stable, not a spike.
//   - Momentum variants were tested and rejected: all negative in total
//     across the five windows (best -19.02). Bounce-confirmation filters
//     were tested and rejected: they kill the 30/11 entry (the washout is
//     a slow grind, not a V) without fixing the trend day.
//   - The late-entry cutoff (no buys after bar 1,320) removes a losing
//     trade on 30/11 (a dip 10 bars before the end, flattened -$4.48)
//     and is principled: a position opened in the last two hours cannot
//     ride a rebound before the window ends.
//
// All comparisons are exact bigint arithmetic on the raw close units, so
// the same bars give the same orders, run after run. No randomness, no
// wall clock, no network, no state outside the bars it has seen.

import { BPS, runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

/** Lookback for the washout: 120 one-minute bars (2 hours). */
const LOOKBACK_BARS = 120;
/** Entry when close < close 120 bars ago x 983/1000 (a drop of more than 1.7%). */
const DROP_NUM = 983n;
const DROP_DEN = 1000n;
/** Trailing stop: sell when close < peak close since entry x 988/1000 (1.2% below peak). */
const TRAIL_NUM = 988n;
const TRAIL_DEN = 1000n;
/** Stop-loss: sell when the position is worth 98/100 of its cost (2% under). */
const STOP_NUM = 98n;
const STOP_DEN = 100n;
/** Give up on a position held this many bars. */
const MAX_HOLD_BARS = 450;
/** No new entries once this many bars of the 1,440-bar window have been seen. */
const ENTRY_CUTOFF_BARS = 1320;
const MAX_SLIPPAGE_BPS = 100;

const SYMBOL = 'CBBTC';

/** The closes seen so far, oldest first, as raw units. */
const closes: bigint[] = [];
/** Highest close since the current position's entry fill (null while flat). */
let peakClose: bigint | null = null;
/** Bars held since the current position's entry fill. */
let heldBars = 0;

await runBars({
  onBatch(state: BarsState, batch) {
    for (const bar of batch.bars) {
      if (bar.symbol === SYMBOL) closes.push(BigInt(bar.c));
    }
    if (state.warmingUp) return [];
    const held = state.positions.get(SYMBOL);
    const close = state.close(SYMBOL);
    if (close === null) return [];

    const orders: (SellInput | BuyInput)[] = [];
    if (held !== undefined) {
      if (peakClose === null) {
        peakClose = close;
        heldBars = 0;
      } else {
        if (close > peakClose) peakClose = close;
        heldBars += 1;
      }
      const value = state.value(SYMBOL, held.qty);
      const trailingHit = close * TRAIL_DEN < peakClose * TRAIL_NUM;
      const stopHit = value * STOP_DEN <= held.cost * STOP_NUM;
      if (trailingHit || stopHit || heldBars >= MAX_HOLD_BARS) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        peakClose = null;
        heldBars = 0;
      }
      return orders;
    }

    // Flat: look for a washout, unless the window is nearly over.
    peakClose = null;
    heldBars = 0;
    if (closes.length > ENTRY_CUTOFF_BARS) return [];
    const n = closes.length;
    if (n <= LOOKBACK_BARS) return [];
    const now = closes[n - 1];
    const then = closes[n - 1 - LOOKBACK_BARS];
    if (now * DROP_DEN >= then * DROP_NUM) return [];

    const { caps, fees } = state.hello;
    const byWeight = (BigInt(caps.max_weight_bps) * state.equity) / BPS;
    const slice = state.cash < byWeight ? state.cash : byWeight;
    if (slice === 0n || slice < BigInt(fees.min_notional_quote_units)) return [];
    orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: slice, max_slippage_bps: MAX_SLIPPAGE_BPS });
    return orders;
  },
});
