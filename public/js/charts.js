import { el, clearNode, formatCount } from './ui.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    n.setAttribute(k, String(v));
  }
  return n;
}

export function renderStatusDonut(container, kpis) {
  if (!container) return;
  clearNode(container);

  const doneStandard = Math.max(0, Number(kpis.btsDone || 0) - Number(kpis.fallbackCount || 0));
  const fallback = Number(kpis.fallbackCount || 0);
  const exc = Number(kpis.exceptionCount || 0);
  const pending = Math.max(0, Number(kpis.pendingCount || 0) - exc);
  const total = doneStandard + fallback + exc + pending;

  if (total === 0) {
    container.appendChild(el('div', { className: 'empty-cell', textContent: 'No shipment data for selected filter.' }));
    return;
  }

  const slices = [
    { label: 'BTS Done', value: doneStandard, color: '#10b981', swatchClass: 'swatch-green' },
    { label: 'Fallback Resolved', value: fallback, color: '#38bdf8', swatchClass: 'swatch-sky' },
    { label: 'Pending', value: pending, color: '#f59e0b', swatchClass: 'swatch-amber' },
    { label: 'Exception', value: exc, color: '#ef4444', swatchClass: 'swatch-red' }
  ];

  const size = 148;
  const r = 54;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;

  const svg = svgEl('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': 'Verification status breakdown chart' });
  svg.appendChild(svgEl('circle', { cx, cy, r, fill: 'none', stroke: 'var(--border)', 'stroke-width': 18 }));

  let offset = 0;
  for (const s of slices) {
    if (s.value <= 0) continue;
    const len = (s.value / total) * circ;
    const arc = svgEl('circle', {
      cx, cy, r,
      fill: 'none',
      stroke: s.color,
      'stroke-width': 18,
      'stroke-dasharray': `${len} ${circ - len}`,
      'stroke-dashoffset': String(-offset),
      transform: `rotate(-90 ${cx} ${cy})`
    });
    const title = svgEl('title');
    title.textContent = `${s.label}: ${formatCount(s.value)}`;
    arc.appendChild(title);
    svg.appendChild(arc);
    offset += len;
  }

  const centerText = svgEl('text', {
    x: cx, y: cy + 5, 'text-anchor': 'middle', fill: 'var(--text)',
    'font-size': '18', 'font-weight': '800'
  });
  centerText.textContent = `${kpis.btsRate || 0}%`;
  svg.appendChild(centerText);

  const legend = el('div', { className: 'chart-legend' }, slices.map((s) =>
    el('div', { className: 'legend-row' }, [
      el('span', { className: `legend-swatch ${s.swatchClass}` }),
      el('span', { textContent: `${s.label}: ${formatCount(s.value)}` })
    ])
  ));

  container.appendChild(el('div', { className: 'donut-wrap' }, [svg, legend]));
}

export function renderDailyTrendChart(container, trends) {
  if (!container) return;
  clearNode(container);

  if (!Array.isArray(trends) || trends.length === 0) {
    container.appendChild(el('div', { className: 'empty-cell', textContent: 'Upload MPD data to view daily trends.' }));
    return;
  }

  const w = 520;
  const h = 165;
  const padL = 32;
  const padB = 26;
  const padT = 12;
  const plotW = w - padL - 10;
  const plotH = h - padB - padT;
  const maxVal = Math.max(1, ...trends.map((t) => Number(t.total || 0)));

  const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, width: '100%', height: '165', role: 'img', 'aria-label': 'Daily shipment trend chart' });
  const barStep = plotW / trends.length;
  const barW = Math.min(28, Math.max(8, barStep * 0.62));

  // Baseline axis
  svg.appendChild(svgEl('line', { x1: padL, y1: padT + plotH, x2: w - 8, y2: padT + plotH, stroke: 'var(--border)' }));
  const maxLabel = svgEl('text', { x: padL - 5, y: padT + 8, 'text-anchor': 'end', fill: 'var(--muted)', 'font-size': '10' });
  maxLabel.textContent = String(maxVal);
  svg.appendChild(maxLabel);

  trends.forEach((t, idx) => {
    const done = Number(t.done || 0);
    const pending = Number(t.pending || 0);
    const doneH = (done / maxVal) * plotH;
    const pendH = (pending / maxVal) * plotH;
    const x = padL + idx * barStep + (barStep - barW) / 2;

    const yDone = padT + plotH - doneH;
    const yPend = yDone - pendH;

    if (doneH > 0) {
      const rDone = svgEl('rect', { x, y: yDone, width: barW, height: doneH, rx: 2, fill: '#10b981' });
      const tt = svgEl('title');
      tt.textContent = `${t.date}: ${done} verified`;
      rDone.appendChild(tt);
      svg.appendChild(rDone);
    }
    if (pendH > 0) {
      const rPend = svgEl('rect', { x, y: yPend, width: barW, height: pendH, rx: 2, fill: '#f59e0b' });
      const tt = svgEl('title');
      tt.textContent = `${t.date}: ${pending} pending`;
      rPend.appendChild(tt);
      svg.appendChild(rPend);
    }

    const lbl = svgEl('text', {
      x: x + barW / 2, y: h - 8, 'text-anchor': 'middle', fill: 'var(--muted)', 'font-size': '9'
    });
    lbl.textContent = String(t.date || '').slice(5);
    svg.appendChild(lbl);
  });

  container.appendChild(svg);
}

export function renderStationBars(container, stations) {
  if (!container) return;
  clearNode(container);

  if (!Array.isArray(stations) || stations.length === 0) {
    container.appendChild(el('div', { className: 'empty-cell', textContent: 'No station data available.' }));
    return;
  }

  const maxTotal = Math.max(1, ...stations.map((s) => Number(s.total || 0)));
  const list = el('div', { className: 'station-bar-list' }, stations.map((s) => {
    const done = Number(s.done || 0);
    const pending = Number(s.pending || 0);
    const donePct = (done / maxTotal) * 100;
    const pendPct = (pending / maxTotal) * 100;
    const barSvg = svgEl('svg', { viewBox: '0 0 100 6', preserveAspectRatio: 'none', width: '100%', height: '14', role: 'img', 'aria-label': `${s.stationName} bar` });
    barSvg.appendChild(svgEl('rect', { x: 0, y: 0, width: 100, height: 6, rx: 2, fill: 'var(--card-2)' }));
    if (donePct > 0) barSvg.appendChild(svgEl('rect', { x: 0, y: 0, width: donePct, height: 6, fill: '#10b981' }));
    if (pendPct > 0) barSvg.appendChild(svgEl('rect', { x: donePct, y: 0, width: pendPct, height: 6, fill: '#ef4444' }));
    return el('div', { className: 'station-bar-row' }, [
      el('div', { className: 'station-bar-meta' }, [
        el('strong', { textContent: s.stationName }),
        el('span', { className: 'muted-sm', textContent: `${formatCount(done)} verified · ${formatCount(pending)} pending (${formatCount(s.total)} total)` })
      ]),
      barSvg
    ]);
  }));
  container.appendChild(list);
}
