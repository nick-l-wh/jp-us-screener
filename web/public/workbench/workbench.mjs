import { addIndicators } from './indicators.mjs';
import { createCharts, renderCloses } from './chart.mjs';
import { inspect, assess } from './rules.mjs';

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
let bundle;
let selected;
let chart;
let bars = [];
let frame = 'A';
let manualPlan;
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
function verifyChart(data, s, snapshot) {
  const last = data?.bars?.at(-1);
  if (data?.snapshot_id !== snapshot || data.market !== s.market || data.date !== s.date || data.ticker !== s.ticker
    || !last || last.date !== s.date || Math.abs(last.close - s.close) > Math.abs(s.close) * 1e-6 || last.volume !== s.volume)
    throw new Error('圖表版本、代號或交易日與訊號不符。');
  let prior = '';
  for (const bar of data.bars) {
    if (!iso(bar.date) || bar.date <= prior || ![bar.open,bar.high,bar.low,bar.close,bar.volume].every(Number.isFinite)
      || bar.low <= 0 || bar.low > Math.min(bar.open,bar.close) || bar.high < Math.max(bar.open,bar.close) || bar.volume < 0)
      throw new Error('行情包含無效或重複的日 K。');
    prior = bar.date;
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
          rank:row.technical_rank, closes:row.sparkline, scans:[], frames:[],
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

async function readBundle(root, version) {
  const response = await fetch(root + 'signals.json', {headers:{Accept:'application/json'}});
  if (response.ok) return response.json();
  const latest = await read('../data/latest.json', '掃描快照');
  return fromScanSnapshot(latest, version);
}

function showCloses(signal) {
  const closes = signal?.closes;
  const available = !bars.length && Array.isArray(closes) && closes.length >= 2 &&
    closes.every(value => Number.isFinite(value) && value > 0) && closes.at(-1) === signal.close;
  $('close-chart').hidden = !available;
  if (!available) return false;
  $('close-chart').setAttribute('aria-label', signal.ticker + ' 最近 ' + closes.length + ' 個收市價，至 ' + signal.date);
  renderCloses($('close-chart'), closes, signal.date, format);
  return true;
}

function inspectRequest() {
  const p = new URLSearchParams(location.search);
  const market = p.get('market'), ticker = p.get('ticker'), date = p.get('date'), snapshot = p.get('snapshot'), scan = p.get('scan');
  if (!['US','JP'].includes(market) || !safeSegment(ticker) || !iso(date)) throw new Error('請從掃描結果選取股票及交易日。');
  document.querySelector('.back').href = '../#/' + market.toLowerCase() + (names[scan] ? '/' + scan : '');
  if (!safeSegment(snapshot)) throw new Error(ticker + ' · ' + date + ' 尚未有對應版本的圖表資料。');
  return {market, ticker, date, snapshot, scan};
}
function urlFor(s) {
  const url = new URL(location.href);
  const scan = $('scan-filter').value || s.scans[0];
  url.search = new URLSearchParams({market:s.market, ticker:s.ticker, date:s.date, snapshot:bundle.snapshot_id, scan}).toString();
  return url.href;
}
function watchStatus(s) {
  const sessions = bundle.markets[s.market].sessions ?? [];
  return assess(s.plan, {date:s.date, sessions, quote:s.close ?? null, capital:null, riskPct:null}).status;
}
function renderWatch() {
  const market = $('market-filter').value, scan = $('scan-filter').value, f = $('frame-filter').value, status = $('status-filter').value;
  const matching = bundle.signals.filter(s => (!market || market === s.market) && (!scan || s.scans.includes(scan)) &&
    (!f || s.frames.includes(f)) && (!status || status === watchStatus(s)));
  $('count').textContent = matching.length + ' 隻候選';
  const rows = matching.map(s => {
    const a = node('a', '');
    a.href = urlFor(s);
    a.setAttribute('aria-current', String(s === selected));
    const name = node('b', s.ticker + ' · ' + s.market);
    name.append(node('small', s.scans.map(id => names[id] ?? id).join(' / ')));
    a.append(name,node('span',s.frames.join('/') || '—'),node('span',Number.isFinite(s.rank) ? s.rank.toFixed(1) : '—'));
    a.addEventListener('click', event => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      window.history.pushState(null, '', a.href);
      void loadSelection();
    });
    return a;
  });
  $('watch').replaceChildren(...(rows.length ? rows : [node('p', '沒有符合篩選條件的候選。','empty')]));
}
function populateWatch() {
  $('scan-filter').replaceChildren(new Option('全部策略', ''),...Object.entries(names).map(([id,n]) => new Option(n,id)));
  const statuses = [...new Set(bundle.signals.map(watchStatus))].sort();
  $('status-filter').replaceChildren(new Option('全部狀態',''),...statuses.map(s => new Option(s,s)));
  $('markets').replaceChildren(...['US','JP'].map(m => {
    const {date,status} = bundle.markets[m];
    const label = {complete:'完整',partial:'部分掃描未完整','scan-only':'收市走勢'}[status] ?? '待核實';
    const item = node('span','');
    item.append(node('b',marketName(m)),document.createTextNode('  ' + date + ' · ' + label));
    return item;
  }));
}
function priceLines() {
  const plan = manualPlan ?? selected?.plan;
  return plan ? [['Entry','entry',plan.entry],['Stop','stop',plan.stop],['Target','target',plan.target]]
    .filter(([, , value]) => Number.isFinite(value) && value > 0) : [];
}
function renderChart() {
  if (!bars.length) return;
  pressed('range','days', key => Number(key) === days);
  pressed('overlays','overlay', key => overlays.has(key));
  for (const span of document.querySelectorAll('.legend .ema5,.legend .ema10')) span.hidden = !overlays.has('ema');
  document.querySelector('.legend .ema20').hidden = !overlays.size;
  document.querySelector('.legend .kc').hidden = !overlays.has('kc');
  $('levels').replaceChildren(...priceLines().map(([label,cls,v]) => node('span',label + ' ' + format(v),cls)));
  charts({stock:{plan:manualPlan ?? selected.plan}, bars:days ? bars.slice(-days) : bars, overlays, format});
}
function renderCriteria() {
  pressed('frame','frame', f => f === frame);
  const rows = bars.length ? inspect(frame,bars,{...selected, plan:manualPlan ?? selected.plan},chart) : [];
  $('checks').replaceChildren(...(rows.length ? rows.map(({label,detail,status}) => {
    const row = node('div','','check');
    row.append(node('b',label),node('span',results[status] ?? status,status),node('p',detail));
    return row;
  }) : [node('p','等候此股票同一快照的行情。','sub')]));
}
function numberAt(id) { return $(id).value === '' ? null : $(id).valueAsNumber; }
function renderAction() {
  const plan = manualPlan ?? selected.plan;
  $('plan-source').textContent = manualPlan ? '手動試算' : plan ? '來源計劃' : '未提供計劃';
  const opts = {quote:numberAt('quote'), capital:numberAt('capital'), riskPct:numberAt('risk'), date:$('quote-date').value,
    sessions:chart?.sessions ?? bundle.markets[selected.market].sessions ?? [], signal:{...selected,plan}, history:bars, chart};
  const result = assess(plan,opts);
  if (plan) {
    const term = plan.startDate + ' 起，' + plan.validSessions + ' 個交易日' + (result.expires ? '（至 ' + result.expires + '）' : '');
    $('plan-summary').textContent = term + ' · 入場價帶 ' + format(plan.entryLow) + '–' + format(plan.entryHigh) + ' ' + money(selected.market);
  } else {
    $('plan-summary').textContent = '可輸入自己的價位和有效期作試算。';
  }
  const capital = opts.capital, risk = opts.riskPct;
  const invalidRisk = risk !== null && (!Number.isFinite(risk) || risk < 0.25 || risk > 1);
  const invalidCapital = capital !== null && !(capital > 0);
  const invalidQuote = opts.quote !== null && !(opts.quote > 0);
  const text = !plan ? '未有入場、止損及目標價。' : !bars.length ? '等候核實圖表。' : invalidQuote ? '請輸入正數報價。' : result.status;
  const shares = bars.length && result.shares != null ? result.shares.toLocaleString('zh-HK') : '—';
  const details = invalidRisk ? '單筆風險率須介乎 0.25% 至 1%。' : invalidCapital ? '總資金須為正數。'
    : 'R:R　' + (bars.length && Number.isFinite(result.rr) ? result.rr.toFixed(2) : '—') + '　　 試算股數　' + shares;
  $('assessment').replaceChildren(node('strong',text), node('small',details));
}
function exchangeToday(market) {
  const parts = new Intl.DateTimeFormat('en-US',{timeZone:market === 'US' ? 'America/New_York':'Asia/Tokyo',
    year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get = type => parts.find(p => p.type === type).value;
  return [get('year'),get('month'),get('day')].join('-');
}
function resetForm(s) {
  manualPlan = null;
  const form = $('manual-form');
  form.reset();
  const plan = s.plan ?? {};
  for (const field of ['setup','side','entry','stop','target','minRR','entryLow','entryHigh','startDate','validSessions','lotSize']) {
    if (plan[field] != null) form.elements[field].value = String(plan[field]);
  }
  form.elements.frame.value = plan.frame ?? frame;
  form.elements.startDate.value = plan.startDate ?? s.date;
  form.elements.lotSize.value = plan.lotSize ?? 1;
  form.elements.sizePercent.value = plan.sizeFactor ? 100*plan.sizeFactor : '';
  $('manual').open = false;
  $('quote').value = $('capital').value = $('risk').value = '';
  $('quote-date').value = exchangeToday(s.market);
  document.querySelectorAll('.currency').forEach(el => {el.textContent = money(s.market);});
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
      const data = await readBundle(root, snapshot);
      if (token !== requestNumber) return;
      verifyBundle(data,snapshot);
      bundle = data;
      populateWatch();
    }
    const s = bundle.signals.find(item => item.market === market && item.ticker === ticker && item.date === date);
    if (!s || (scan && !s.scans.includes(scan))) throw new Error('此快照沒有相符的代號、交易日及掃描命中。');
    selected = s;
    document.querySelector('.back').href = '../#/' + market.toLowerCase() + '/' + encodeURIComponent(scan || s.scans[0]);
    chart = null;
    bars = [];
    frame = s.plan?.frame ?? (scan === 'turtle' ? 'B' : s.frames[0]) ?? 'A';
    resetForm(s);
    note('');
    $('workspace').hidden = false;
    $('charts').hidden = true;
    $('no-chart').hidden = false;
    $('no-chart').textContent = s.chart ? '正在讀取日 K…' : 'Grok Bot 尚未提供此股票對應交易日的價格 CSV。';
    stockHeader(s);
    renderWatch();
    renderCriteria();
    renderAction();
    $('close-chart').hidden = true;
    if (!s.chart) {
      if (showCloses(s)) $('no-chart').textContent = '最近 ' + s.closes.length + ' 個收市價 · 完整日 K 等候同日 OHLCV。';
      return;
    }
    try {
      const data = await read(root + 'charts/' + market + '/' + encodeURIComponent(ticker) + '.json', '此股票的價格檔');
      if (token !== requestNumber) return;
      verifyChart(data,s,snapshot);
      chart = data;
      bars = addIndicators(chart.bars,chart.sessions ?? []);
      $('no-chart').hidden = true;
      $('charts').hidden = false;
      stockHeader(s);
      renderChart();
      renderCriteria();
      renderAction();
    } catch (error) {
      if (token !== requestNumber) return;
      chart = null;
      bars = [];
      $('no-chart').hidden = false;
      $('charts').hidden = true;
      $('no-chart').textContent = error.message;
      showCloses(s);
      renderCriteria();
      renderAction();
    }
  } catch (error) {
    if (token !== requestNumber) return;
    $('workspace').hidden = true;
    note(error.message);
  }
}
for (const id of ['market-filter','scan-filter','frame-filter','status-filter']) $(id).addEventListener('change',renderWatch);
bindGroup('range','days',key => {days = Number(key); renderChart();});
bindGroup('overlays','overlay',key => {if (overlays.has(key)) overlays.delete(key); else overlays.add(key); renderChart();});
bindGroup('frame','frame',key => {frame = key; renderCriteria();});
$('broker').addEventListener('input',renderAction);
$('manual-form').addEventListener('submit',event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const plan = {frame:data.get('frame'), setup:data.get('setup'), side:data.get('side'),startDate:data.get('startDate'),confirmed:data.has('confirmed')};
  for (const k of ['entry','stop','target','entryLow','entryHigh','minRR','validSessions','lotSize']) plan[k] = Number(data.get(k));
  plan.sizeFactor = Number(data.get('sizePercent')) / 100;
  manualPlan = plan;
  $('manual').open = false;
  frame = plan.frame;
  renderChart();
  renderCriteria();
  renderAction();
});
$('reset-plan').addEventListener('click',() => {resetForm(selected); renderChart(); renderAction();});
new ResizeObserver(() => { if (selected && !$('close-chart').hidden) showCloses(selected); }).observe($('close-chart'));
window.addEventListener('popstate',() => void loadSelection());
void loadSelection();
