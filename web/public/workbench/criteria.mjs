const check = (label, detail, status) => ({ label, detail, status });
const numeric = Number.isFinite;
const signed = (value) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`;

export function checkMarketBreadth(history, breadth = {}) {
  const sessions = history.slice(-5).map(({ date }) => breadth[date]);
  const latest = sessions.at(-1);
  if (!latest) return check('SMM 大市市寬', '這個市場的掃描日沒有 SMM 數據。框架 A 的市場條件待判定。', 'missing');

  const quarterKnown = (day) => numeric(day?.quarterUp25) && numeric(day?.quarterDown25);
  const quarterBear = sessions.length === 5 && sessions.every((day) => quarterKnown(day) && day.quarterDown25 > day.quarterUp25);
  const extreme = numeric(latest.dailyUp4) && latest.dailyUp4 > 1000;
  if (extreme || quarterBear) {
    const causes = [extreme && `單日升 4% 檔數 ${latest.dailyUp4} > 1,000`, quarterBear && '季度跌 25% 檔數連續五個交易日高於季度升 25% 檔數'].filter(Boolean);
    return check('SMM 大市市寬', `${causes.join('。')}。停止 A 買入。${quarterBear ? '依規則，淡倉觀察限於 TI65 < 0.95 的反彈弱勢股。' : ''}`, 'blocked');
  }

  const recent = sessions.slice(-2);
  const consecutiveHot = recent.length === 2 && recent.every((day) => numeric(day?.dailyUp4) && day.dailyUp4 > 300);
  const highRatio = numeric(latest.tenDayRatio) && latest.tenDayRatio > 2;
  const highT2108 = numeric(latest.t2108) && latest.t2108 > 70;
  const latePhase = latest.phase === 'range' || latest.phase === 'late_stage';
  if (consecutiveHot || highRatio || highT2108 || latePhase) {
    const causes = [consecutiveHot && '單日升 4% 檔數連續兩個交易日 > 300', highRatio && `10 日比率 ${latest.tenDayRatio.toFixed(2)} > 2`, highT2108 && `T2108 ${latest.t2108.toFixed(1)} > 70`, latePhase && (latest.phase === 'range' ? '橫行收窄' : 'Late Stage')].filter(Boolean);
    const scope = latePhase ? '限制突破。只看回調並縮注，或評估框架 B。' : '停止追買突破，只看 20 EMA 回調。';
    return check('SMM 大市市寬', `${causes.join('。')}。${scope}`, 'limited');
  }

  const healthy = quarterKnown(latest) && latest.quarterUp25 > latest.quarterDown25
    && numeric(latest.tenDayRatio) && latest.tenDayRatio >= 0.5 && latest.tenDayRatio <= 2;
  const phaseKnown = ['normal', 'range', 'late_stage'].includes(latest.phase);
  const overheatingInputs = recent.length === 2 && recent.every((day) => numeric(day?.dailyUp4)) && numeric(latest.t2108);
  if (healthy && overheatingInputs && phaseKnown) {
    return check('SMM 大市市寬', `季度升跌 25% 檔數 ${latest.quarterUp25}／${latest.quarterDown25}，10 日比率 ${latest.tenDayRatio.toFixed(2)}。可檢查突破及回調形態。`, 'pass');
  }
  return check('SMM 大市市寬', healthy ? '季度升跌與 10 日比率符合牛市區間，過熱或市況資料仍不齊全。' : '健康牛市條件未確認。檢查季度升跌檔數、10 日比率及市況。', 'missing');
}

export function checkHealthyMarket(date, breadth = {}) {
  const day = breadth[date];
  if (![day?.quarterUp25, day?.quarterDown25, day?.tenDayRatio].every(numeric)) {
    return check('SMM 大市市寬', '缺少同日季度升跌 25% 檔數或 10 日 4% 升跌比率。', 'missing');
  }
  const pass = day.quarterUp25 > day.quarterDown25 && day.tenDayRatio >= 0.5 && day.tenDayRatio <= 2;
  return check('SMM 大市市寬', `單季升／跌 25%：${day.quarterUp25}／${day.quarterDown25}。10 日 4% 升跌比率 ${day.tenDayRatio.toFixed(2)}。`, pass ? 'pass' : 'fail');
}

export function checkDirection(bar, ti65) {
  const diAvailable = numeric(bar?.plus) && numeric(bar?.minus);
  const diPass = diAvailable && bar.plus > 30 && bar.plus > bar.minus;
  const checks = [check('+DI(14) 方向與強度', diAvailable ? `+DI ${bar.plus.toFixed(2)} ／ −DI ${bar.minus.toFixed(2)}。要求 +DI > 30 且 +DI > −DI。` : '未有足夠日線計算。', diAvailable ? diPass ? 'pass' : 'fail' : 'missing')];
  if (!numeric(ti65)) {
    checks.push(check('TI65 與動能總判定', '此檔沒有比率口徑的 TI65。待核對 0.95–1.05 無趨勢區及 > 1.05 的替代條件。', 'missing'));
  } else if (ti65 >= 0.95 && ti65 <= 1.05) {
    checks.push({
      ...check('TI65 與動能總判定', `TI65 ${ti65.toFixed(3)} 落喺 0.95–1.05 無趨勢區。即使 +DI 達標，框架 A 嘅動能條件亦不通過。`, 'blocked'),
      statusLabel: '不通過',
    });
  } else {
    checks.push(check('TI65 與動能總判定', `TI65 ${ti65.toFixed(3)}。順勢多頭要求 +DI 過關或 TI65 > 1.05。`, diPass || ti65 > 1.05 ? 'pass' : diAvailable ? 'fail' : 'missing'));
  }
  return checks;
}

export function checkWeeklyMomentum(week, high) {
  if (!week || !numeric(week.slope) || !numeric(week.previousHistogram)) {
    return [check('週線 MACD（3／10／16）', '需要至少 26 根已完成週線，才能比較本週與前一週訊號。', 'missing')];
  }
  const above = week.macd > week.signal;
  const rises = week.slope > 0;
  const turns = week.previousHistogram < 0 && week.histogram > 0;
  return [
    check('週線 MACD（3／10／16）', `${week.date ? week.date + ' · ' : ''}快線 ${signed(week.macd)} ／ 慢線 ${signed(week.signal)}（${rises ? '向上' : week.slope < 0 ? '向下' : '持平'}）。柱值 ${signed(week.previousHistogram)} → ${signed(week.histogram)}。`, (above && rises) || turns ? 'pass' : 'fail'),
    check('死兆星新高', week.slope < 0 ? `週線慢線向下。當日高位 ${high}，新高的比較期間待確認。` : '週線慢線沒有向下，當下未見此警號。', week.slope < 0 ? 'review' : 'pass'),
  ];
}

function distanceFromRange(value, { low, high }) {
  return 100 * Math.max(low - value, value - high, 0) / value;
}

function retracement(history, format) {
  const prior = history.at(-2);
  const bar = history.at(-1);
  if (!prior) return [check('Retracement', '未有足夠日線檢查。', 'missing')];
  const closeTo = (average) => numeric(average) ? `${format(average)}（距 K 棒 ${distanceFromRange(average, bar).toFixed(2)}%）` : '資料不足';
  const brokeHigh = bar.high > prior.high;
  const gap = bar.open < prior.low ? '開市跌出前日區間（Gap Down）' : bar.open > prior.high ? '開市升出前日區間（Gap Up）' : '開市位於前日價格區間內';
  return [
    check('Holy Grail／First Flag', `20 EMA ${closeTo(bar.ema20)}。First Flag 另看 10 EMA ${closeTo(bar.ema10)}。貼近程度及旗形品質待看圖確認。`, 'review'),
    check('回調後觸發', `${brokeHigh ? '當日最高價越過' : '當日最高價未越過'}前日高位 ${format(prior.high)}。${brokeHigh ? '日線無法確認先回調再突破。' : ''}日線 MACD 柱的參數待確認。`, 'review'),
    check('ADX Gapper', `${gap}。另核對原趨勢及盤中觸發。`, 'review'),
  ];
}

export function checkTurtleSoup(history, format) {
  if (history.length < 21) return check('Turtle Soup／Plus One', '需要至少 21 根日線。', 'missing');
  const lastIndex = history.length - 1;
  for (const index of [lastIndex, lastIndex - 1]) {
    if (index < 20) continue;
    const preceding = history.slice(index - 20, index);
    const previousLow = Math.min(...preceding.map((bar) => bar.low));
    const age = 20 - preceding.findLastIndex((bar) => bar.low === previousLow);
    const bar = history[index];
    if (bar.low >= previousLow || age < 3) continue;
    const reclaim = history.slice(index).find((item) => item.high >= previousLow);
    const timing = reclaim ? `Day ${reclaim.date === bar.date ? 1 : 2} 高位觸及前低，需核對盤中順序及買入觸發。` : index === lastIndex ? 'Day 1 尚未觸及前低，留意 Day 2。' : 'Day 2 完結仍未觸及前低，按規則取消。';
    const ageNote = age === 3 ? '（3–4 日門檻待確認）' : '';
    return check('Turtle Soup／Plus One', `${bar.date} 創 20 日新低 ${format(bar.low)}。前低 ${format(previousLow)} 距今 ${age} 個交易日${ageNote}。${timing}`, !reclaim && index !== lastIndex ? 'fail' : 'review');
  }
  return check('Turtle Soup／Plus One', '最近兩根日線未見創 20 日新低且前低相隔至少三個交易日的組合。', 'fail');
}

export function evaluateCriteria({ frame, history, breadth, marketSessions, ti65, format }) {
  const last = history.at(-1);
  if (frame === 'B') return [
    check('Climax Stop Point', '確認是否出現高潮止損點，再核對反轉動作。這兩項需要看圖確認。', 'review'),
    check('Trap · 回到原區間', '先標記平行區間，檢查假突破後是否在 2–4 日內收回區間，再核對量能及方向觸發。', 'review'),
    checkTurtleSoup(history, format),
    check('均值回歸參考', `20 EMA／Keltner 中線 ${format(last.ema20)}。弱勢股可先看 10 EMA ${format(last.ema10)}。`, 'info'),
  ];
  return [
    checkMarketBreadth(marketSessions?.length ? marketSessions : history, breadth),
    ...checkDirection(history.length >= 15 ? last : null, ti65),
    ...checkWeeklyMomentum(last.week, format(last.high)),
    ...retracement(history, format),
  ];
}
