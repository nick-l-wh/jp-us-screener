// Match the screener's SMA seed for exponential and Wilder averages.
function smoother(period, multiplier) {
  let count = 0;
  let total = 0;
  let value = null;
  return (sample) => {
    if (!Number.isFinite(sample)) return null;
    if (count < period) {
      total += sample;
      if (++count === period) value = total / period;
    } else {
      value += (sample - value) * multiplier;
    }
    return value;
  };
}

const ema = period => smoother(period, 2 / (period + 1));

export function addCloseAverages(closes) {
  const [ema5, ema10, ema20, ema50] = [5, 10, 20, 50].map(ema);
  return closes.map(close => ({
    close, ema5: ema5(close), ema10: ema10(close), ema20: ema20(close), ema50: ema50(close),
  }));
}

export function weeklyPoints(rows = []) {
  return rows.map(([date, macd, signal], index) => {
    const prior = rows[index - 1];
    return {date, macd, signal, histogram: macd - signal,
      slope: prior ? signal - prior[2] : null,
      previousHistogram: prior ? prior[1] - prior[2] : null};
  });
}

export function addIndicators(bars, weeks = []) {
  const [ema5, ema10, ema20, ema50] = [5, 10, 20, 50].map(ema);
  const [atr14, positive, negative, adx14] = Array.from({length: 4}, () => smoother(14, 1 / 14));
  let week = null;
  let weekIndex = 0;
  let lastAtr = null;
  return bars.map((bar, index) => {
    const previous = bars[index - 1];
    const range = previous ? Math.max(bar.high - bar.low, Math.abs(bar.high - previous.close), Math.abs(bar.low - previous.close)) : null;
    const atr = atr14(range);
    const up = previous ? bar.high - previous.high : 0;
    const down = previous ? previous.low - bar.low : 0;
    const plusDm = positive(previous ? (up > Math.max(down, 0) ? up : 0) : null);
    const minusDm = negative(previous ? (down > Math.max(up, 0) ? down : 0) : null);
    const plus = atr > 0 ? 100 * plusDm / atr : null;
    const minus = atr > 0 ? 100 * minusDm / atr : null;
    const dx = plus === null ? null : plus + minus === 0 ? 0 : 100 * Math.abs(plus - minus) / (plus + minus);
    const adx = adx14(dx);
    const middle = ema20(bar.close);
    const hasBand = Number.isFinite(atr) && Number.isFinite(middle);
    while (weeks[weekIndex]?.date <= bar.date) week = weeks[weekIndex++];
    const rangeRatio = lastAtr > 0 ? range / lastAtr : null;
    lastAtr = atr;
    return {...bar, ema5: ema5(bar.close), ema10: ema10(bar.close), ema20: middle, ema50: ema50(bar.close), atr, adx, plus, minus, week, rangeRatio,
      upper: hasBand ? middle + 2.5 * atr : null, lower: hasBand ? middle - 2.5 * atr : null};
  });
}
