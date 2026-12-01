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

function weekStart(date) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}

export function addIndicators(bars, sessions = []) {
  const [ema5, ema10, ema20, ema50, fast, slow, signal] = [5, 10, 20, 50, 3, 10, 16].map(ema);
  const [atr14, positive, negative, adx14] = Array.from({length: 4}, () => smoother(14, 1 / 14));
  const nextSession = new Map(sessions.map((day, index) => [day, sessions[index + 1]]));
  let week = null;
  let completedWeeks = 0;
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
    const next = nextSession.get(bar.date) || bars[index + 1]?.date;
    const isFriday = new Date(bar.date + 'T00:00:00Z').getUTCDay() === 5;
    if (next ? weekStart(next) !== weekStart(bar.date) : isFriday) {
      completedWeeks++;
      const f = fast(bar.close);
      const s = slow(bar.close);
      const macd = Number.isFinite(s) ? f - s : null;
      const sig = signal(macd);
      if (Number.isFinite(sig)) {
        week = {date: bar.date, macd, signal: sig, histogram: macd - sig, samples: completedWeeks,
          slope: week ? sig - week.signal : null, previousHistogram: week?.histogram ?? null};
      }
    }
    const rangeRatio = lastAtr > 0 ? range / lastAtr : null;
    lastAtr = atr;
    return {...bar, ema5: ema5(bar.close), ema10: ema10(bar.close), ema20: middle, ema50: ema50(bar.close), atr, adx, plus, minus, week, rangeRatio,
      upper: hasBand ? middle + 2.5 * atr : null, lower: hasBand ? middle - 2.5 * atr : null};
  });
}
