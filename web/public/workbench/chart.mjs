const color = {
  grid: '#233240', faint: '#1b2936', text: '#a3b4c6', up: '#56d9aa', down: '#f07788',
  close: '#e0ebfc', candleUp: '#33cb96', candleDown: '#ef536c', ema50: '#e082af', entry: '#87b5fb', stop: '#fb8e99', target: '#60e0b5', ema5: '#60b4eb', ema10: '#f2c175', ema20: '#bb9afd', kc: '#6489bc',
};

function surface(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const resolution = window.devicePixelRatio || 1;
  const bufferWidth = Math.round(width * resolution);
  const bufferHeight = Math.round(height * resolution);
  if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
    canvas.width = bufferWidth;
    canvas.height = bufferHeight;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(resolution, 0, 0, resolution, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textBaseline = 'middle';
  return { ctx, width, height };
}

function line(ctx, fromX, fromY, toX, toY, stroke, dash = []) {
  ctx.setLineDash(dash);
  ctx.strokeStyle = stroke;
  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  ctx.lineTo(toX, toY);
  ctx.stroke();
  ctx.setLineDash([]);
}

function label(ctx, text, x, y, fill = color.text) {
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function axis({ width, height, count, low, high, top = 12, bottom = 26 }) {
  const left = 12;
  const right = width - (width < 420 ? 57 : 74);
  const inner = Math.max(1, right - left);
  const step = inner / count;
  return {
    left, right, top, bottom: height - bottom, step,
    x: (index) => left + (index + 0.5) * step,
    y: (value) => top + (high - value) / (high - low) * (height - bottom - top),
  };
}

function trend(ctx, bars, plot, values, stroke) {
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  let active = false;
  bars.forEach((bar, index) => {
    const value = values(bar);
    if (!Number.isFinite(value)) { active = false; return; }
    if (active) ctx.lineTo(plot.x(index), plot.y(value));
    else ctx.moveTo(plot.x(index), plot.y(value));
    active = true;
  });
  ctx.stroke();
  ctx.lineWidth = 1;
}

function dateGrid(ctx, plot, bars, showDate) {
  const columns = (plot.right - plot.left) < 460 ? 4 : 6;
  for (let column = 0; column < columns; column++) {
    const index = Math.round((bars.length - 1) * (column + 0.3) / columns);
    const x = plot.x(index);
    line(ctx, x, plot.top, x, plot.bottom, color.faint);
    if (showDate) label(ctx, bars[index].date.slice(5).replace('-', '/'), x - 14, plot.bottom + 12);
  }
}

const emaKeys = ['ema5', 'ema10', 'ema50'];

export function renderCloses(canvas, points, date, overlays, fmt) {
  const {ctx, width, height} = surface(canvas);
  const lines = ['close'];
  if (overlays.has('ema')) lines.push(...emaKeys);
  if (overlays.has('ema') || overlays.has('kc')) lines.push('ema20');
  if (overlays.has('kc')) lines.push('upper', 'lower');
  const values = points.flatMap(point => lines.map(key => point[key])).filter(Number.isFinite);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.085 || 1;
  const low = min - pad, high = max + pad;
  const plot = axis({width, height, count: points.length, low, high});
  for (let i = 0; i <= 5; i++) {
    const value = low + (high - low) * i / 5;
    const y = plot.y(value);
    line(ctx, plot.left, y, plot.right, y, color.grid);
    label(ctx, fmt(value), plot.right + 8, y);
  }
  for (const key of lines) trend(ctx, points, plot, point => point[key], color[key] ?? color.kc);
  const lastIndex = points.length - 1;
  ctx.fillStyle = color.close;
  ctx.beginPath();
  ctx.arc(plot.x(lastIndex), plot.y(points[lastIndex].close), 3, 0, 2 * Math.PI);
  ctx.fill();
  label(ctx, date, plot.right - ctx.measureText(date).width, plot.bottom + 12);
}

function renderPrice(canvas, bars, stock, overlays, selectedIndex, fmt) {
  const { ctx, width, height } = surface(canvas);
  const levels = stock.plan
    ? [['Target', stock.plan.target, color.target], ['Entry', stock.plan.entry, color.entry], ['Stop', stock.plan.stop, color.stop]].filter(([, price]) => Number.isFinite(price) && price > 0) : [];
  const showEma = overlays.has('ema');
  const showChannel = overlays.has('kc');
  const values = bars.flatMap((bar) => [
    bar.high, bar.low,
    ...(showChannel ? [bar.upper, bar.lower] : []),
    ...(showEma || showChannel ? [bar.ema20] : []),
    ...(showEma ? [bar.ema5, bar.ema10, bar.ema50] : []),
  ]);
  values.push(...levels.map((level) => level[1]));
  const min = Math.min(...values.filter(Number.isFinite));
  const max = Math.max(...values.filter(Number.isFinite));
  const margin = (max - min) * 0.085 || 1;
  const low = min - margin;
  const high = max + margin;
  const plot = axis({ width, height, count: bars.length, low, high });

  dateGrid(ctx, plot, bars, true);
  for (let tick = 0; tick <= 5; tick++) {
    const value = low + (high - low) * tick / 5;
    const y = plot.y(value);
    line(ctx, plot.left, y, plot.right, y, color.grid);
    if (levels.every(([, price]) => Math.abs(plot.y(price) - y) > 14)) label(ctx, fmt(value), plot.right + 8, y);
  }

  if (showChannel) {
    for (const key of ['upper', 'lower']) trend(ctx, bars, plot, (bar) => bar[key], color.kc);
  }

  const candleWidth = Math.max(1, Math.min(9, plot.step * 0.66));
  bars.forEach((bar, index) => {
    const x = plot.x(index);
    const rising = bar.close > bar.open;
    const stroke = bar.close === bar.open ? color.close : rising ? color.candleUp : color.candleDown;
    const top = plot.y(Math.max(bar.open, bar.close));
    const bottom = plot.y(Math.min(bar.open, bar.close));
    const left = x - candleWidth / 2;
    line(ctx, x, plot.y(bar.high), x, top, stroke);
    line(ctx, x, bottom, x, plot.y(bar.low), stroke);
    if (rising && candleWidth > 2 && bottom - top > 2) {
      ctx.strokeStyle = stroke;
      ctx.strokeRect(left + 0.5, top + 0.5, candleWidth - 1, bottom - top - 1);
    } else {
      ctx.fillStyle = stroke;
      ctx.fillRect(left, top, candleWidth, Math.max(1, bottom - top));
    }
  });

  if (showEma || showChannel) trend(ctx, bars, plot, (bar) => bar.ema20, color.ema20);
  if (showEma) {
    for (const key of emaKeys) trend(ctx, bars, plot, (bar) => bar[key], color[key]);
  }

  let previousY = 0;
  for (const [name, value, stroke] of levels.sort((a, b) => b[1] - a[1])) {
    const y = plot.y(value);
    line(ctx, plot.left, y, plot.right, y, stroke, [4, 5]);
    const labelY = Math.max(y, previousY + 18);
    const text = fmt(value);
    const width = ctx.measureText(text).width + 10;
    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.roundRect(plot.right + 3, labelY - 8, width, 16, 3);
    ctx.fill();
    label(ctx, text, plot.right + 8, labelY, '#101923');
    if (name === 'Target' && plot.step > 4) label(ctx, name, plot.left + 3, y - 10, stroke);
    previousY = labelY;
  }
  if (selectedIndex !== null) {
    const x = plot.x(selectedIndex);
    line(ctx, x, plot.top, x, plot.bottom, '#9aacc0', [3, 4]);
    const y = plot.y(bars[selectedIndex].close);
    line(ctx, plot.left, y, plot.right, y, '#8199b0', [3, 4]);
  }
  return plot;
}

function renderPane(canvas, bars, mode, selectedIndex) {
  const { ctx, width, height } = surface(canvas);
  const isVolume = mode === 'volume';
  const isAdx = mode === 'adx';
  const macdValues = bars.flatMap((bar) => bar.week ? [bar.week.macd, bar.week.signal, bar.week.histogram] : []);
  const low = isVolume || isAdx ? 0 : Math.min(-0.01, ...macdValues) * 1.15;
  const high = isVolume ? Math.max(1, ...bars.map((bar) => bar.volume)) * 1.16
    : isAdx ? Math.max(45, ...bars.flatMap((bar) => [bar.adx, bar.plus, bar.minus])) * 1.12
      : Math.max(0.01, ...macdValues) * 1.15;
  const plot = axis({ width, height, count: bars.length, low, high, top: 29, bottom: 25 });
  dateGrid(ctx, plot, bars, true);
  for (let tick = 0; tick <= 2; tick++) {
    const value = low + (high - low) * tick / 2;
    const y = plot.y(value);
    line(ctx, plot.left, y, plot.right, y, color.grid);
    label(ctx, isVolume ? `${(value / 1e6).toFixed(0)}M` : value.toFixed(1), plot.right + 8, y);
  }
  const hintedIndex = selectedIndex ?? bars.length - 1;
  const bar = bars[hintedIndex];
  if (isAdx) {
    for (const [key, name, stroke, x] of [['adx', 'ADX', color.ema10, 13], ['plus', '+DI', color.up, 103], ['minus', '−DI', color.down, 185]]) {
      trend(ctx, bars, plot, (bar) => bar[key], stroke);
      label(ctx, `${name} ${(bar[key]?.toFixed(1) ?? '—')}`, x, 13, stroke);
    }
  } else {
    const zero = plot.y(0);
    const barWidth = Math.max(1, Math.min(9, plot.step * 0.63));
    bars.forEach((item, index) => {
      const value = isVolume ? item.volume : item.week?.histogram;
      if (!Number.isFinite(value)) return;
      const up = isVolume ? item.close >= item.open : value >= 0;
      ctx.fillStyle = up ? 'rgba(86,217,170,.56)' : 'rgba(240,119,136,.58)';
      const y = plot.y(value);
      ctx.fillRect(plot.x(index) - barWidth / 2, Math.min(y, zero), barWidth, Math.max(1, Math.abs(y - zero)));
    });
    if (isVolume) label(ctx, `Vol ${(bar.volume / 1e6).toFixed(2)}M`, 13, 13);
    else if (bar.week) {
      trend(ctx, bars, plot, (bar) => bar.week?.macd, color.ema5);
      trend(ctx, bars, plot, (bar) => bar.week?.signal, color.ema10);
      label(ctx, `MACD ${bar.week.macd.toFixed(2)}`, 13, 13, color.ema5);
      label(ctx, `慢線 ${bar.week.signal.toFixed(2)}`, 135, 13, color.ema10);
    }
  }
  if (selectedIndex !== null) line(ctx, plot.x(selectedIndex), plot.top, plot.x(selectedIndex), plot.bottom, '#9aacc0', [3, 4]);
}

export function createCharts(price, panes, info) {
  let data;
  let plot;
  let selectedIndex = null;
  function render() {
    if (!data || !price.clientWidth) return;
    const { stock, bars, overlays, format } = data;
    const bar = bars[selectedIndex ?? bars.length - 1];
    info.textContent = `${bar.date}　O ${format(bar.open)}　H ${format(bar.high)}　L ${format(bar.low)}　C ${format(bar.close)}`;
    plot = renderPrice(price, bars, stock, overlays, selectedIndex, format);
    for (const [mode, canvas] of Object.entries(panes)) renderPane(canvas, bars, mode, selectedIndex);
  }
  for (const canvas of [price, ...Object.values(panes)]) {
    canvas.addEventListener('pointermove', (event) => {
      if (!data || !plot) return;
      const x = event.clientX - canvas.getBoundingClientRect().left;
      const index = Math.floor((x - plot.left) / plot.step);
      const next = index >= 0 && index < data.bars.length ? index : null;
      if (next !== selectedIndex) { selectedIndex = next; render(); }
    });
    canvas.addEventListener('pointerleave', () => { selectedIndex = null; render(); });
  }
  for (const canvas of [price, ...Object.values(panes)]) {
    canvas.addEventListener('keydown', (event) => {
      if (!data || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const last = data.bars.length - 1;
      if (event.key === 'Home') selectedIndex = 0;
      else if (event.key === 'End') selectedIndex = last;
      else selectedIndex = Math.max(0, Math.min(last, (selectedIndex ?? last) + (event.key === 'ArrowLeft' ? -1 : 1)));
      render();
    });
  }
  const observer = new ResizeObserver(render);
  observer.observe(price);
  return (next) => { data = next; selectedIndex = null; render(); };
}
