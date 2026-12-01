import { evaluateCriteria } from './criteria.mjs';

const finite = Number.isFinite;
const positive = value => finite(value) && value > 0;
const fmt = value => finite(value) ? value.toLocaleString('zh-HK', { maximumFractionDigits: 3 }) : '—';
const row = (label, detail, status) => ({ label, detail, status });
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const yesNo = value => value === true ? '已確認' : value === false ? '未成立' : '待確認';

function measurement(label, value, threshold, test) {
  return row(label, '實測 ' + fmt(value) + '；要求 ' + threshold + '。', finite(value) ? (test(value) ? 'pass' : 'fail') : 'missing');
}

function quality(history, signal) {
  const c = signal.context || {};
  const last = history.at(-1);
  const turnover = c.dollarVolumeUsd ?? (signal.market === 'US' ? last.close * last.volume : null);
  const extension = positive(last.ema50) ? 100 * (last.close / last.ema50 - 1) : null;
  const legStatus = c.leg >= 4 ? 'blocked' : c.leg === 3 ? 'limited' : 'pass';
  return [
    measurement('每日美元成交額（USD）', turnover, '> 60,000,000 USD', v => v > 60_000_000),
    measurement('平均每日波幅 ADR%', c.adrPct, '> 2.4%', v => v > 2.4),
    measurement('全市場相對強度百分位', c.strengthPercentile, '≥ 93（前 7%）', v => v >= 93 && v <= 100),
    row('走勢質素', '底部逐步抬高、走勢整齊：' + yesNo(c.orderly) + '。網球股優先。', typeof c.orderly === 'boolean' ? (c.orderly ? 'pass' : 'fail') : 'review'),
    row('趨勢腳數', '目前第 ' + fmt(c.leg) + ' 腳。優先第 1 腳突破或 First Flag；第 3 腳半注，第 4 腳停止。收窄 20–30 個交易日後由來源確認重置。', Number.isInteger(c.leg) && c.leg > 0 ? legStatus : 'review'),
    measurement('距 50 EMA（%）', extension, '≤ 20% 方可追高', v => v <= 20),
  ];
}

function breakouts(history) {
  const [a, b, c] = history.slice(-3);
  const recent = history.slice(-51, -1);
  const latest = history.at(-1);
  const baseline = recent.length === 50 ? mean(recent.map(bar => bar.volume)) : null;
  const multiple = positive(baseline) ? latest.volume / baseline : null;
  const coil = row('Five Point Coil', '量比 ' + fmt(multiple) + '×（當日／前 50 日均量）。要求 ≥ 3×，並見大型收窄、波幅擴張及突破。', finite(multiple) ? (multiple < 3 ? 'fail' : 'review') : 'missing');
  if (!c) return [coil, row('OD/ID、3-bar Triangle', '需要連續三根日線。', 'missing')];
  const inside = c.high < Math.min(a.high,b.high) && c.low > Math.max(a.low,b.low);
  const wideMiddle = b.high-b.low > Math.max(a.high-a.low,c.high-c.low);
  return [
    coil,
    row('OD/ID', '中間棒高低 ' + fmt(b.high) + '／' + fmt(b.low) + '。區間' + (wideMiddle ? '大於' : '未大於') + '兩側，核對中間長棒與兩側短棒的形態後等突破；停損放另一端，數日內分段減倉。', wideMiddle ? 'review' : 'fail'),
    row('3-bar Triangle', '第 3 棒高低 ' + fmt(c.high) + '／' + fmt(c.low) + '；前兩棒較低高點 ' + fmt(Math.min(a.high,b.high)) + '、較高低點 ' + fmt(Math.max(a.low,b.low)) + '。' + (inside ? '已收窄，等待區間突破。' : '未收窄至兩棒內。') + '延伸段尾端另查 3 Push Up。', inside ? 'pass' : 'fail'),
  ];
}

function wrr(history, context, sessions) {
  const outside = b => positive(b.upper) && finite(b.lower) && (b.close > b.upper || b.close < b.lower);
  const last = history.at(-1);
  // A source-identified climax can precede the two-session long confirmation window.
  const i = context.climaxDate ? history.findIndex(b => b.date === context.climaxDate) : history.findLastIndex(outside);
  if (i < 0) {
    return [row('WRR · 高潮棒', '收市 ' + fmt(last.close) + '。Keltner 下／上軌 ' + fmt(last.lower) + '／' + fmt(last.upper) + '。先要收在通道以外，再核對單邊走勢及量幅擴張。', context.climaxDate || !finite(last.upper) ? 'missing' : 'fail')];
  }
  const climax = history[i];
  const long = climax.close < climax.lower;
  const preceding = history[i-1];
  const expansion = preceding ? '當日／前日波幅 ' + fmt(climax.high-climax.low) + '／' + fmt(preceding.high-preceding.low) + '，成交量 ' + fmt(climax.volume) + '／' + fmt(preceding.volume) + '。' : '';
  // Date-scoped manual evidence must refer to the same candle.
  const flags = context.climaxDate === climax.date || climax.date === last.date ? context : {};
  const evidence = [flags.extendedRun, flags.rangeExpansion, flags.volumeExpansion];
  const setup = !outside(climax) || evidence.includes(false) ? 'fail' : evidence.every(flag => flag === true) ? 'pass' : 'review';
  const checks = [row('WRR · 高潮棒', climax.date + ' 收市 ' + fmt(climax.close) + '；下／上軌 ' + fmt(climax.lower) + '／' + fmt(climax.upper) + '。' + expansion + '單邊延伸 ' + yesNo(flags.extendedRun) + '、波幅擴張 ' + yesNo(flags.rangeExpansion) + '、成交擴張 ' + yesNo(flags.volumeExpansion) + '。須同時確認單邊延伸、量幅擴張及收市喺通道外。', setup)];
  if (!outside(climax)) return checks;
  const later = history.slice(i+1);
  const calendarIndex = sessions.indexOf(climax.date);
  const allowed = calendarIndex >= 0 ? sessions.slice(calendarIndex+1,calendarIndex+3) : [];
  const trigger = long ? climax.high : climax.low;
  const first = later.find(b => long ? allowed.includes(b.date) && b.high > trigger : b.low < trigger);
  const expired = long && allowed.length === 2 && last.date >= allowed[1];
  const fullWindow = !long || (allowed.length === 2 && allowed.every(date => later.some(b => b.date === date)));
  const state = first ? '已於 ' + first.date + ' 穿越觸發價' : expired && fullWindow ? '兩個交易日已完結，未觸發' : long && (!allowed.length || (expired && !fullWindow)) ? '待交易日曆或完整日線' : '等待穿越';
  const stop = long ? climax.low : climax.high;
  checks.push(row('WRR · ' + (long ? '低位反轉' : '高位反轉'), (long ? '兩個交易日內升穿 ' : '跌穿 ') + fmt(trigger) + '，止損 ' + fmt(stop) + '，目標 20 EMA ' + fmt(last.ema20) + '。' + state + '。', first ? (setup === 'pass' ? 'pass' : setup) : expired && fullWindow ? 'fail' : 'review'));
  return checks;
}

function reversals(history, context) {
  const last = history.at(-1);
  const prev = history.at(-2);
  const range = positive(context.rangeLow) && context.rangeHigh > context.rangeLow;
  const breakout = context.breakoutDate;
  const elapsed = history.findIndex(bar => bar.date === breakout);
  const backInside = range && last.close >= context.rangeLow && last.close <= context.rangeHigh;
  const age = elapsed === -1 ? null : history.length - 1 - elapsed;
  const trap = row('Bull／Bear Trap', '原區間 ' + fmt(context.rangeLow) + '–' + fmt(context.rangeHigh) + '，突破後經過 ' + fmt(age) + ' 根日線；收市 ' + fmt(last.close) + '。要求 2–4 日內收回區間。Bull Trap 再跌穿前收 ' + fmt(prev?.close) + '；Bear Trap 等跳回區間或帶量向上裂口。', range && finite(age) ? (backInside && age >= 2 && age <= 4 ? 'review' : 'fail') : 'review');
  let gaps = 0;
  let direction;
  for (let i = history.length - 1; i > 0; i--) {
    const bar = history[i], prior = history[i-1];
    const up = bar.low > prior.high, down = bar.high < prior.low;
    if ((!up && !down) || (gaps && up !== direction)) break;
    direction = up;
    gaps++;
  }
  return [trap, row('Exhaustion Gap', '截至本日連續同向整段裂口 ' + gaps + ' 個。要求延伸段末期連續 3–4 日天量跳空；核對高潮長影線或補回缺口才進場。參考今日高位 ' + fmt(last.high) + '，目標 20 EMA ' + fmt(last.ema20) + '。', 'review')];
}

export function inspect(frame, history, signal, chart) {
  if (!history.length) return [row('收市行情', '等待此快照的歷史日線。', 'missing')];
  const c = signal.context || {};
  const latest = history.at(-1);
  const marketSessions = (chart.sessions || []).filter(date => date <= latest.date).slice(-5).map(date => ({ date }));
  const base = evaluateCriteria({ frame, history, marketSessions, breadth: chart.breadth || {}, ti65: c.ti65, format: fmt });
  if (frame === 'B') return [...wrr(history, c, chart.sessions || []), ...reversals(history, c), ...base.filter(item => !item.label.startsWith('Trap ·'))];
  if (c.newHigh === true && latest.week?.slope < 0) {
    const warning = base.find(item => item.label === '死兆星新高');
    if (warning) Object.assign(warning, { detail: '來源已確認新高，週線 MACD 慢線向下。停止買入。', status: 'blocked' });
  }
  const initialStop = signal.plan?.stop, entry = signal.plan?.entry;
  const stopPct = positive(entry) && positive(initialStop) ? Math.abs(100*(entry-initialStop)/entry) : null;
  const stopRule = row('初始止損', '入場至止損 ' + fmt(stopPct) + '%；上限為 ADR ' + fmt(c.adrPct) + '%。止損取當日低位或形態對面極值。', finite(stopPct) && positive(c.adrPct) ? (stopPct <= c.adrPct ? 'pass' : 'fail') : 'missing');
  return [...base, ...quality(history, signal), ...breakouts(history), stopRule,
    row('減倉及離場', '入場後 3–5 日先減 1/3–1/2；快股看收市跌穿 10 EMA ' + fmt(latest.ema10) + '，慢股看 20 EMA ' + fmt(latest.ema20) + '。檢查末段最大波幅棒、3 Push Up 跌破、高位放量滯升、週線死兆星新高及 SMM 單日升 4% 超過 1,000 檔。', 'info')];
}

const isoDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;

function samePrice(a, b, context) {
  // Broker levels can be rounded to the instrument's supplied minimum tick.
  const tolerance = positive(context.tickSize) ? context.tickSize : Math.max(Math.abs(a), Math.abs(b), 1) * 1e-9;
  return Math.abs(a - b) <= tolerance;
}

function trendGate(plan, history, signal, chart, scale) {
  const c = signal.context || {};
  const setup = plan.setup || c.setup;
  const last = history.at(-1);
  const checks = inspect('A', history, {...signal,plan}, chart);
  const get = label => checks.find(check => check.label === label)?.status;
  const base = ['每日美元成交額（USD）','平均每日波幅 ADR%','初始止損'];
  if (plan.side === 'short') {
    // Short entries are specified separately from the long-only weekly/strength gates.
    if (!['bear_rally','adx_gapper'].includes(setup)) return '待形態確認';
    if (base.some(label => get(label) === 'fail') || c.patternConfirmed === false) return '條件未達';
    if (base.some(label => get(label) !== 'pass') || !finite(c.ti65)) return '待條件資料';
    if (c.ti65 >= 0.95) return '條件未達';
    if (setup === 'bear_rally') {
      const recent = chart.sessions.filter(d => d <= last.date).slice(-5).map(d => chart.breadth?.[d]);
      if (recent.length !== 5 || !recent.every(d => finite(d?.quarterDown25) && finite(d?.quarterUp25))) return '待條件資料';
      if (!recent.every(d => d.quarterDown25 > d.quarterUp25)) return '條件未達';
    } else {
      const prior = history.at(-2);
      if (!prior) return '待條件資料';
      if (last.open <= prior.high || !samePrice(plan.stop,last.high,c)) return '條件未達';
    }
    return c.patternConfirmed === true ? null : '待形態確認';
  }
  base.push('SMM 大市市寬','TI65 與動能總判定','週線 MACD（3／10／16）','死兆星新高',
    '全市場相對強度百分位','走勢質素','趨勢腳數','距 50 EMA（%）');
  if (base.some(label => ['fail','blocked'].includes(get(label))) || c.patternConfirmed === false) return '條件未達';
  if (base.some(label => !['pass','limited'].includes(get(label)))) return '待條件資料';
  if (!['retracement','breakout','adx_gapper'].includes(setup)) return '待形態確認';
  if (get('SMM 大市市寬') === 'limited') {
    if (setup !== 'retracement') return '條件未達';
    if (['range','late_stage'].includes(chart.breadth?.[last.date]?.phase) && scale >= 1) return '條件未達';
  }
  return c.patternConfirmed === true ? null : '待形態確認';
}

function reversalGate(plan, history, signal, chart, date, quote, scale) {
  const c = signal.context || {};
  const setup = plan.setup || c.setup;
  const last = history.at(-1), long = plan.side === 'long';
  if (scale >= 1 || c.patternConfirmed === false) return '條件未達';
  if (!finite(last.ema20)) return '待條件資料';
  if (!samePrice(plan.target,last.ema20,c)) return '條件未達';
  const anchorDate = setup === 'trap' ? c.breakoutDate : c.climaxDate;
  if (!['wrr','trap','exhaustion_gap'].includes(setup) || !anchorDate) return '待形態確認';
  const index = history.findIndex(b => b.date === anchorDate);
  const anchor = history[index];
  const start = chart.sessions.indexOf(anchorDate), current = chart.sessions.indexOf(date);
  if (!anchor || start < 0 || current < start) return '待條件資料';
  if (setup === 'wrr') {
    if (![anchor.upper,anchor.lower].every(finite)) return '待條件資料';
    if (long ? anchor.close >= anchor.lower : anchor.close <= anchor.upper) return '條件未達';
    if (!samePrice(plan.stop,long ? anchor.low : anchor.high,c)) return '條件未達';
    const flags = [c.extendedRun,c.rangeExpansion,c.volumeExpansion];
    if (flags.includes(false)) return '條件未達';
    if (flags.some(flag => flag !== true)) return '待形態確認';
    const trigger = long ? anchor.high : anchor.low;
    if (long ? plan.entry < trigger : plan.entry > trigger) return '條件未達';
    const subsequent = history.slice(index+1).filter(b => !long || chart.sessions.indexOf(b.date) <= start+2);
    const broke = subsequent.some(b => long ? b.high > trigger : b.low < trigger);
    if (broke || (current > start && (!long || current <= start+2) && (long ? quote > trigger : quote < trigger))) return null;
    return long && current > start+2 ? '條件未達' : '等待觸發';
  }
  if (setup === 'trap') {
    if (!(positive(c.rangeLow) && c.rangeHigh > c.rangeLow)) return '待條件資料';
    if (long ? anchor.low >= c.rangeLow : anchor.high <= c.rangeHigh) return '條件未達';
    const reclaim = history.slice(index+1).find(b => {
      const age = chart.sessions.indexOf(b.date) - start;
      return age >= 2 && age <= 4 && b.close >= c.rangeLow && b.close <= c.rangeHigh;
    });
    if (!reclaim) return current-start > 4 ? '條件未達' : '等待觸發';
    const before = history[history.indexOf(reclaim)-1];
    if (!long && quote >= before.close) return '等待觸發';
    if (!samePrice(plan.stop,long ? anchor.low : reclaim.high,c)) return '條件未達';
    return c.patternConfirmed === true ? null : '待形態確認';
  }
  if (index < 3 || !finite(anchor.volume)) return '待條件資料';
  let gaps = 0;
  for (let i=index; i>0; i--) {
    if (long ? history[i].high >= history[i-1].low : history[i].low <= history[i-1].high) break;
    gaps++;
  }
  if (gaps < 3 || gaps > 4 || c.extendedRun === false || c.volumeExpansion === false) return '條件未達';
  if (c.extendedRun !== true || c.volumeExpansion !== true) return '待形態確認';
  if (!samePrice(plan.stop,long ? anchor.low : anchor.high,c)) return '條件未達';
  const prior = history[index-1];
  const filled = history.slice(index+1).some(b => long ? b.high >= prior.low : b.low <= prior.high);
  if (!filled && c.climaxDot !== true) return '待形態確認';
  return null;
}


export function assess(plan, {quote, capital, riskPct, date, sessions, history, signal, chart} = {}) {
  let rr = null, shares = null, expires = null;
  const result = status => ({ status, rr, shares, expires });
  if (!plan) return result('無計劃');
  const {side, entry, entryLow, entryHigh, stop, target, minRR, startDate, validSessions, confirmed} = plan;
  const long = side === 'long';
  if (!['long','short'].includes(side) || ![entry,entryLow,entryHigh,stop,target,minRR].every(positive) ||
      entryLow > entry || entryHigh < entry || !isoDate(startDate) || !Number.isInteger(validSessions) || validSessions < 1 ||
      !(long ? stop < entryLow && entryHigh < target : target < entryLow && entryHigh < stop)) return result('計劃資料不足');
  const dates = Array.isArray(sessions) ? sessions : [];
  if (!isoDate(date) || dates.some((d,i) => !isoDate(d) || i > 0 && d <= dates[i-1])) return result('待交易日曆');
  const start = dates.indexOf(startDate);
  if (start < 0) return result('待交易日曆');
  expires = dates[start + validSessions - 1] ?? null;
  if (date < startDate) return result('等待觸發');
  if (expires && date > expires) return result('已過期');
  if (!expires || date > dates.at(-1)) return result('待交易日曆');
  if (!dates.includes(date)) return result('非交易日');
  if (!positive(quote)) return result('待報價');
  const risk = long ? quote-stop : stop-quote;
  const reward = long ? target-quote : quote-target;
  if (risk <= 0) return result('已觸及止損');
  if (reward <= 0) return result('已達目標');
  rr = reward/risk;
  if (long ? quote < entry : quote > entry) return result('等待觸發');
  if (rr < minRR) return result('R:R 不足');
  if (quote < entryLow || quote > entryHigh) return result('超出入場價帶');
  if (confirmed !== true) return result('待確認');
  let scale = plan.sizeFactor ?? 1;
  if (!positive(scale) || scale > 1) return result('計劃資料不足');
  const frame = plan.frame ?? (signal?.frames?.length === 1 ? signal.frames[0] : undefined);
  const c = signal?.context || {};
  if (frame === 'A' && c.leg >= 4) return result('待確認');
  if (frame === 'A' && c.leg === 3) scale = Math.min(scale,0.5);
  if (long && frame === 'A' && history?.length && chart) {
    const hardFilters = ['SMM 大市市寬','TI65 與動能總判定','週線 MACD（3／10／16）','死兆星新高','每日美元成交額（USD）','平均每日波幅 ADR%','全市場相對強度百分位','走勢質素','趨勢腳數','距 50 EMA（%）','初始止損'];
    const checks = inspect(frame,history,signal,chart);
    if (checks.some(item => hardFilters.includes(item.label) && ['blocked','fail'].includes(item.status))) return result('待確認');
    const breadth = checks.find(item => item.label === 'SMM 大市市寬');
    if (breadth?.status === 'limited' && c.setup !== 'retracement') return result('待確認');
    if (breadth?.status === 'limited' && ['range','late_stage'].includes(chart.breadth?.[signal.date]?.phase) && scale >= 1) return result('待確認');
  }
  if (frame === 'B') {
    if (scale >= 1) return result('待確認');
    const middle = history?.at(-1)?.ema20;
    // The target can be rounded to a valid exchange tick on the submitted plan.
    if (positive(middle) && positive(c.tickSize) && Math.abs(target - middle) > c.tickSize) return result('待確認');
  }
  const lot = plan.lotSize ?? 1;
  if (!Number.isInteger(lot) || lot < 1) return result('計劃資料不足');
  if (positive(capital) && finite(riskPct) && riskPct >= 0.25 && riskPct <= 1) {
    const allowed = Math.min(capital * riskPct / 100 * scale / risk, capital / quote);
    shares = Math.floor(allowed / lot) * lot;
  }
  return result('符合入場條件');
}
