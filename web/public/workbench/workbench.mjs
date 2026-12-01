import { addCloseAverages, addIndicators, weeklyPoints } from './indicators.mjs?v=3';
import { createCharts, renderCloses } from './chart.mjs?v=4';
import { inspect } from './rules.mjs?v=3';
import { checkDirection, checkHealthyMarket, checkWeeklyMomentum } from './criteria.mjs?v=4';
import { frameworks } from './frameworks.mjs?v=5';

const $ = id => document.getElementById(id);
const names = {adx: 'ADX', pullback: 'Pullback', squeeze: 'Squeeze', turtle: 'Turtle Soup Plus One', weak: 'Weak ADX', young: 'Young Trend'};
const results = {pass: '通過', fail: '未達', blocked: '停止', missing: '資料不足', review: '待確認', limited: '限制', info: '參考'};
const quoteFormat = new Intl.NumberFormat('zh-HK', {minimumFractionDigits: 2, maximumFractionDigits: 3});
const format = n => Number.isFinite(n) ? quoteFormat.format(n) : '—';
const money = market => market === 'US' ? 'USD' : 'JPY';
const marketName = market => market === 'US' ? '美股' : '日股';
const safeSegment = s => typeof s === 'string' && /^[A-Za-z0-9._-]+$/.test(s) && s !== '.' && s !== '..';
const iso = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
const charts = createCharts($('candles'), {volume: $('volume'), adx: $('adx'), macd: $('macd')}, $('ohlc'));
const overlays = new Set(['ema','kc']);
let days = 66;
let closeDays = 0;
let bundle;
let selected;
let chart;
let bars = [];
let frame = 'A';
let closePoints = [];
let analysis;
let metrics;
let weeks = [];
let requestNumber = 0;

function node(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}
function pressed(container, field, predicate) {
  $(container).querySelectorAll('button').forEach(el => el.setAttribute('aria-pressed', String(predicate(el.dataset[field]))));
}
function bindGroup(container, field, fn) {
  $(container).addEventListener('click', event => {
    const btn = event.target.closest('button');
    if (btn && btn.dataset[field]) fn(btn.dataset[field]);
  });
}
function note(text) {
  $('message').hidden = !text;
  $('message').textContent = text;
}
async function read(path, description) {
  const response = await fetch(path, {headers:{Accept:'application/json'}});
  if (!response.ok) throw new Error(description + '未發布或暫時無法讀取。');
  return response.json();
}
function verifyBundle(data, snapshot) {
  if (data?.snapshot_id !== snapshot || !Array.isArray(data.signals) || !data.markets)
    throw new Error('訊號版本與掃描結果不符。');
  for (const market of ['US', 'JP']) {
    if (!iso(data.markets[market]?.date)) throw new Error('市場交易日無效。');
  }
  const seen = new Set();
  for (const s of data.signals) {
    const key = s.market + '/' + s.ticker;
    if (!['US','JP'].includes(s.market) || s.date !== data.markets[s.market].date || !safeSegment(s.ticker) || seen.has(key)
      || !Array.isArray(s.scans) || !Array.isArray(s.frames)) throw new Error('訊號清單與市場快照不符。');
    seen.add(key);
  }
}
function verifyChart(data, s, snapshot, supplemental = false) {
  const history = data?.bars;
  const last = Array.isArray(history) ? history.at(-1) : null;
  if (data?.snapshot_id !== snapshot || data.market !== s.market || data.date !== s.date || data.ticker !== s.ticker
    || !last || last.date !== s.date || Math.abs(last.close - s.close) > Math.abs(s.close) * 1e-6
    || (!supplemental && last.volume !== s.volume))
    throw new Error('圖表版本、代號或交易日與訊號不符。');
  let prior = '';
  for (const bar of data.bars) {
    if (!iso(bar.date) || bar.date <= prior || ![bar.open,bar.high,bar.low,bar.close,bar.volume].every(Number.isFinite)
      || bar.low <= 0 || bar.low > Math.min(bar.open,bar.close) || bar.high < Math.max(bar.open,bar.close) || bar.volume < 0)
      throw new Error('行情包含無效或重複的日 K。');
    prior = bar.date;
  }
  if (supplemental) {
    const closes = s.closes;
    const tail = Array.isArray(closes) ? history.slice(-closes.length) : [];
    if (typeof data.source !== 'string' || !data.source.trim() || !closes?.length || tail.length !== closes.length ||
        tail.some((bar, i) => !Number.isFinite(closes[i]) || Math.abs(bar.close - closes[i]) > 0.005))
      throw new Error('補充日線與快照收市價序列不符。');
  }
}
function fromScanSnapshot(data, version) {
  if (data?.snapshot_id !== version || data.mode !== 'real' || data.demo_disclaimer) {
    throw new Error('此交易日及快照版本的圖表未發布。');
  }
  const records = new Map();
  const markets = {};
  for (const market of ['US', 'JP']) {
    const date = data.markets[market].as_of;
    markets[market] = {date, status:'scan-only', sessions:[]};
    for (const [scan, value] of Object.entries(data.scans)) {
      const block = value.markets[market];
      for (const row of block.matches) {
        if (row.last_date !== date) throw new Error('收市走勢與市場交易日不符。');
        const key = market + '/' + row.symbol;
        if (!records.has(key)) records.set(key, {
          market, date, ticker:row.symbol, name:row.name, chart:false, close:row.close,
          rank:row.technical_rank, volume:row.volume, indicators:row.indicators, closes:row.sparkline, scans:[], frames:[],
        });
        const stock = records.get(key);
        stock.scans.push(scan);
        const frame = scan === 'turtle' ? 'B' : scan === 'squeeze' ? null : 'A';
        if (frame && !stock.frames.includes(frame)) stock.frames.push(frame);
      }
    }
  }
  return {snapshot_id:version, markets, signals:[...records.values()]};
}

async function readBundle(root, version, date) {
  const response = await fetch(root + 'signals.json', {headers:{Accept:'application/json'}});
  if (response.ok) return response.json();
  const latest = await read('../data/latest.json', '掃描快照');
  if (latest.snapshot_id === version) return fromScanSnapshot(latest, version);
  const dated = await read('../data/snapshot-' + date + '.json', '掃描快照');
  return fromScanSnapshot(dated, version);
}

async function readChart(root, snapshot, stock) {
  const path = stock.market + '/' + encodeURIComponent(stock.ticker) + '.json';
  if (stock.chart) return read(root + 'charts/' + path, '此股票的價格檔');
  const response = await fetch('../data/workbench-ohlcv/' + encodeURIComponent(snapshot) + '/' + path, {
    headers:{Accept:'application/json'},
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('補充日線暫時無法讀取。');
  return response.json();
}

function closeHistory(signal) {
  const closes = signal.closes;
  return Array.isArray(closes) && closes.length >= 2 &&
    closes.every(value => Number.isFinite(value) && value > 0) && closes.at(-1) === signal.close
    ? addCloseAverages(closes).map((point, i) => {
      const band = metrics?.channel?.length === closes.length ? metrics.channel[i] : null;
      if (!band?.every(Number.isFinite)) return point;
      const [middle, upper, lower] = band;
      return {...point, ema20:middle, upper, lower};
    }) : [];
}

function inspectRequest() {
  const p = new URLSearchParams(location.search);
  const market = p.get('market'), ticker = p.get('ticker'), date = p.get('date'), snapshot = p.get('snapshot'), scan = p.get('scan');
  if (!['US','JP'].includes(market) || !safeSegment(ticker) || !iso(date)) throw new Error('請從掃描結果選取股票及交易日。');
  document.querySelector('.back').href = '../#/' + market.toLowerCase() + (names[scan] ? '/' + scan : '');
  if (!safeSegment(snapshot)) throw new Error(ticker + ' · ' + date + ' 尚未有對應版本的圖表資料。');
  return {market, ticker, date, snapshot, scan};
}
function priceLines() {
  const plan = selected?.plan;
  return plan ? [['Entry','entry',plan.entry],['Stop','stop',plan.stop],['Target','target',plan.target]]
    .filter(([, , value]) => Number.isFinite(value) && value > 0) : [];
}
function renderChart() {
  const full = bars.length > 0;
  const closeOnly = !full && closePoints.length > 0;
  $('chart-tools').hidden = !full && !closeOnly;
  $('close-chart').hidden = !closeOnly;
  $('close-legend').hidden = !closeOnly;
  const shownDays = full ? days : closeDays;
  pressed('range','days', key => Number(key) === shownDays);
  for (const button of $('range').querySelectorAll('[data-days]')) {
    button.hidden = closeOnly && Number(button.dataset.days) >= closePoints.length;
  }
  pressed('overlays','overlay', key => overlays.has(key));
  for (const span of document.querySelectorAll('.legend .ema5,.legend .ema10,.legend .ema50')) span.hidden = !overlays.has('ema');
  document.querySelector('.legend .ema20').hidden = !overlays.size;
  const channel = full || closePoints.some(point => Number.isFinite(point.upper));
  document.querySelector('.legend .kc').hidden = !channel || !overlays.has('kc');
  $('overlays').querySelector('[data-overlay="kc"]').textContent = channel ? 'Keltner' : 'Keltner 中線';
  if (full) {
    $('levels').replaceChildren(...priceLines().map(([label,cls,v]) => node('span',label + ' ' + format(v),cls)));
    charts({stock:{plan:selected.plan}, bars:days ? bars.slice(-days) : bars, overlays, format});
  }
  if (closeOnly) {
    const visible = closeDays ? closePoints.slice(-closeDays) : closePoints;
    $('close-chart').setAttribute('aria-label', selected.ticker + ' 最近 ' + visible.length + ' 個收市價及所選指標，至 ' + selected.date);
    renderCloses($('close-chart'), visible, selected.date, overlays, format);
  }
}

function closeOnlyChecks() {
  const last = closePoints.at(-1);
  if (frame === 'B') return last ? [{
    label:'均值回歸參考', status:'info',
    detail:'20 EMA／Keltner 中線 ' + format(last.ema20) + '。弱勢股可先看 10 EMA ' + format(last.ema10) + '。',
  }] : [];
  return [];
}

function trendChecks() {
  const bar = bars.at(-1);
  const {plus_di14:plus, minus_di14:minus} = selected.indicators ?? {};
  const week = weeks.at(-1);
  const checks = [
    checkHealthyMarket(selected.date, chart?.breadth),
    ...checkDirection(bar ?? {plus, minus}, metrics?.ti65),
    ...checkWeeklyMomentum(week, format(bar?.high)),
  ];
  if (week && metrics?.weeklySource) {
    const macd = checks.find(item => item.label.startsWith('週線 MACD'));
    macd.detail += ' 週線行情來源 ' + metrics.weeklySource + '。';
  }
  if (selected.context?.newHigh === true && week?.slope < 0) {
    const warning = checks.find(item => item.label === '死兆星新高');
    if (warning) Object.assign(warning, {detail:'來源確認股價創新高，週線慢線向下。',status:'blocked'});
  }
  return checks;
}

function renderCriteria() {
  pressed('frame','frame', value => value === frame);
  const rows = frame === 'A' ? trendChecks() : bars.length ? inspect(frame,bars,selected,chart) : closeOnlyChecks();
  const openGroups = new Map([...$('checks').querySelectorAll('details')].map(item => [item.dataset.title,item.open]));
  const sections = frameworks[frame].map(group => {
    const details = node('details','','criteria-group');
    details.dataset.title = group.title;
    details.open = openGroups.get(group.title) ?? group.open ?? false;
    details.append(node('summary',group.title));
    for (const [title, prefixes, rules] of group.topics) {
      const topic = node('section','','criteria-topic');
      const list = node('ul','');
      list.replaceChildren(...rules.map(rule => node('li',rule)));
      topic.append(node('h3',title),list);
      const measured = rows.filter(row => prefixes.some(prefix => row.label.startsWith(prefix)));
      for (const {label,detail,status,statusLabel} of measured) {
        const check = node('div','','check');
        check.append(node('b',label),node('span',statusLabel ?? results[status] ?? status,status),node('p',detail));
        topic.append(check);
      }
      if (!measured.length && group.showMissing !== false) topic.append(node('p',bars.length ? '待核對形態及來源數據。' : '檢核資料不足。','criteria-missing'));
      details.append(topic);
    }
    return details;
  });
  $('checks').replaceChildren(...sections);
}

function stockHeader(s) {
  $('market-label').textContent = marketName(s.market) + '　/　' + s.date;
  $('ticker').textContent = s.ticker;
  $('company').textContent = s.name;
  $('hits').textContent = s.scans.map(id => names[id] ?? id).join(' · ') + (Number.isFinite(s.rank) ? '　排名 ' + s.rank.toFixed(1) : '');
  document.title = s.ticker + ' · 個股工作台';
  $('price').textContent = format(bars.at(-1)?.close ?? s.close) + ' ' + money(s.market);
  const prev = bars.at(-2), last = bars.at(-1);
  const change = prev ? last.close - prev.close : null;
  $('change').textContent = prev ? (change >= 0 ? '+' : '') + format(change) + '（' + (100 * change/prev.close).toFixed(2) + '%）' : '';
  $('change').className = prev ? (change >= 0 ? 'up' : 'down') : '';
}
async function loadSelection() {
  const token = ++requestNumber;
  try {
    const {market,ticker,date,snapshot,scan} = inspectRequest();
    const root = '../data/workbench/' + encodeURIComponent(snapshot) + '/';
    if (bundle?.snapshot_id !== snapshot) {
      $('workspace').hidden = true;
      note('正在載入 ' + market + ' · ' + ticker + ' · ' + date + ' 的掃描快照…');
      const [data, lookup] = await Promise.all([
        readBundle(root, snapshot, date),
        read('../data/workbench-analysis/' + encodeURIComponent(snapshot) + '.json?v=6', '指標').catch(() => null),
      ]);
      if (token !== requestNumber) return;
      verifyBundle(data,snapshot);
      bundle = data;
      analysis = lookup?.snapshot_id === snapshot ? lookup.stocks : null;
    }
    const s = bundle.signals.find(item => item.market === market && item.ticker === ticker && item.date === date);
    if (!s || (scan && !s.scans.includes(scan))) throw new Error('此快照沒有相符的代號、交易日及掃描命中。');
    selected = s;
    document.querySelector('.back').href = '../#/' + market.toLowerCase() + '/' + encodeURIComponent(scan || s.scans[0]);
    chart = null;
    bars = [];
    const entry = analysis?.[market + ':' + ticker];
    metrics = entry?.date === date ? entry : null;
    weeks = weeklyPoints(metrics?.weekly);
    closePoints = closeHistory(s);
    frame = s.plan?.frame ?? (scan === 'turtle' ? 'B' : s.frames[0]) ?? 'A';
    note('');
    $('workspace').hidden = false;
    $('charts').hidden = true;
    $('no-chart').hidden = false;
    $('no-chart').textContent = s.chart ? '正在讀取日 K…' : 'Grok Bot 尚未提供此股票對應交易日的價格 CSV。';
    stockHeader(s);
    renderCriteria();
    $('chart-tools').hidden = true;
    $('close-chart').hidden = true;
    if (!s.chart) {
      if (closePoints.length) {
        const channelPoints = closePoints.filter(point => Number.isFinite(point.upper)).length;
        const channelNote = channelPoints === 0 ? 'Keltner 上下軌等候同日 OHLCV。'
          : channelPoints < closePoints.length ? 'Keltner 上下軌由累積足夠日線後開始顯示。'
          : 'Keltner 上下軌按日線高低及收市價計算。';
        $('no-chart').textContent = '最近 ' + closePoints.length + ' 個收市價。' + channelNote +
          (metrics?.source ? '歷史行情來源 ' + metrics.source + '。' : '');
      }
      renderChart();
    }
    try {
      const data = await readChart(root,snapshot,s);
      if (token !== requestNumber || !data) return;
      verifyChart(data,s,snapshot,!s.chart);
      chart = data;
      bars = addIndicators(chart.bars,weeks);
      $('no-chart').hidden = !chart.source;
      if (chart.source) $('no-chart').textContent = '日線陰陽燭 · 行情及成交量來源 ' + chart.source + '。';
      $('charts').hidden = false;
      stockHeader(s);
      renderChart();
      renderCriteria();
    } catch (error) {
      if (token !== requestNumber) return;
      chart = null;
      bars = [];
      $('no-chart').hidden = false;
      $('charts').hidden = true;
      $('no-chart').textContent = error.message;
      renderChart();
      renderCriteria();
    }
  } catch (error) {
    if (token !== requestNumber) return;
    $('workspace').hidden = true;
    note(error.message);
  }
}
bindGroup('range','days',key => {
  if (bars.length) days = Number(key);
  else closeDays = Number(key);
  renderChart();
});
bindGroup('overlays','overlay',key => {if (overlays.has(key)) overlays.delete(key); else overlays.add(key); renderChart();});
bindGroup('frame','frame',key => {frame = key; renderCriteria();});
new ResizeObserver(() => { if (!$('close-chart').hidden) renderChart(); }).observe($('close-chart'));
window.addEventListener('popstate',() => void loadSelection());
void loadSelection();
