/*
 * vector-charts.js — chart renderers for the VECTOR mockups.
 * Revision D+: stacked price + SoC plots mirror production chart-stack layout;
 * stylistic tokens only (VECTOR pastels, typography).
 */

const SVG = 'http://www.w3.org/2000/svg';

/** ViewBox font sizes — tick labels match production; NOW kept smaller than ticks. */
const CHART_FONT = { tick: 11, now: 8 };
const CHART_TICK_COLOR = 'var(--text-3)';
const CHART_GRID_MAJOR = 'var(--chart-grid-major, var(--hairline))';
const CHART_GRID_MINOR = 'var(--chart-grid-minor, var(--hairline))';

function el(name, attrs = {}, style = {}) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const [k, v] of Object.entries(style)) node.style[k] = v;
  return node;
}

function chartText(x, y, str, {
  anchor = 'start', size = CHART_FONT.tick, fill = CHART_TICK_COLOR,
  weight = null, mono = false, baseline = null, letterSpacing = null,
} = {}) {
  const attrs = { x, y, 'text-anchor': anchor, 'font-size': String(size) };
  if (mono) attrs['data-mono'] = '';
  if (baseline) attrs['dominant-baseline'] = baseline;
  if (letterSpacing) attrs['letter-spacing'] = letterSpacing;
  if (weight) attrs['font-weight'] = String(weight);
  const t = el('text', attrs, { fill });
  t.textContent = str;
  return t;
}

/** Legacy helper for unified-timeline mockups (`.chart` parent supplies CSS). */
function text(x, y, str, { cls = 'axis-label', anchor = 'start', fill = null, weight = null } = {}) {
  const t = el('text', { x, y, class: cls, 'text-anchor': anchor });
  if (fill) t.setAttribute('fill', fill);
  if (weight) t.setAttribute('font-weight', weight);
  t.textContent = str;
  return t;
}

/** Same min–max percentile bands as production priceZoneThresholds(). */
function priceZones(prices) {
  const valid = prices.filter((p) => !isNaN(p));
  if (!valid.length) return { lo: 0, hi: 0, max: 0.5, avg: 0 };
  const minPrice = Math.min(...valid);
  const maxPrice = Math.max(...valid);
  const range = maxPrice - minPrice || 1;
  const lo = minPrice + range * 0.33;
  const hi = minPrice + range * 0.66;
  const max = maxPrice * 1.08 || 0.5;
  const avg = valid.reduce((a, b) => a + b, 0) / valid.length;
  return { lo, hi, max, avg };
}

/** Horizontal y-axis grid: minor lines between labelled major ticks. */
function appendYGrid(svg, plotL, plotR, yAt, { majorCount, minorCount, maxVal, formatLabel }) {
  for (let i = 0; i <= minorCount; i++) {
    const val = (i / minorCount) * maxVal;
    const y = yAt(val);
    const isMajor = i % (minorCount / majorCount) === 0;
    svg.append(el('line', { x1: plotL, x2: plotR, y1: y, y2: y }, {
      stroke: isMajor ? CHART_GRID_MAJOR : CHART_GRID_MINOR,
      strokeWidth: 1,
      opacity: isMajor ? 0.18 : 0.07,
    }));
    if (isMajor) {
      svg.append(chartText(plotL - 6, y, formatLabel(val), {
        anchor: 'end', mono: true, baseline: 'middle',
      }));
    }
  }
}

/** Expensive band above hi, cheap band below lo; middle band unshaded. */
function appendPriceZoneBackground(svg, plotL, plotR, pPadT, pChartH, priceY, lo, hi) {
  const yLo = priceY(lo);
  const yHi = priceY(hi);
  const yBottom = pPadT + pChartH;
  const w = plotR - plotL;
  svg.append(el('rect', {
    x: plotL, y: pPadT, width: w, height: yHi - pPadT,
  }, { fill: 'var(--chart-zone-expensive)' }));
  svg.append(el('rect', {
    x: plotL, y: yLo, width: w, height: yBottom - yLo,
  }, { fill: 'var(--chart-zone-cheap)' }));
}

function chargingBandRects(bands, xOf, yTop, yBottom) {
  const frag = document.createDocumentFragment();
  for (const b of bands ?? []) {
    frag.append(el('rect', {
      x: xOf(b.t0), y: yTop, width: xOf(b.t1) - xOf(b.t0), height: yBottom - yTop,
    }, { fill: 'var(--accent-band)' }));
  }
  return frag;
}

function nowMarker(nowX, yTop, yBottom, plotL, plotR, showLabel = true) {
  if (nowX < plotL || nowX > plotR) return document.createDocumentFragment();
  const frag = document.createDocumentFragment();
  frag.append(el('line', {
    x1: nowX, x2: nowX, y1: yTop, y2: yBottom,
  }, { stroke: 'var(--chart-now-line)', strokeWidth: 1.5, strokeOpacity: 0.9 }));
  if (showLabel) {
    frag.append(chartText(nowX, yTop - 2, 'now', {
      anchor: 'middle', size: CHART_FONT.now, fill: 'var(--chart-now-line)',
      weight: '500', letterSpacing: '0.04em',
    }));
  }
  return frag;
}

/* ── Stacked plots (production chart-stack — Overview / Tuning) ─────────── */

export function renderStackedPlots(container, cfg) {
  const W = cfg.w ?? 620;
  const padL = 44, padR = 14;
  const plotL = padL, plotR = W - padR;
  const span = (cfg.tMax - cfg.tMin) || 1;
  const xOf = (t) => plotL + ((t - cfg.tMin) / span) * (plotR - plotL);
  const nowX = xOf(cfg.now);

  const prices = (cfg.price ?? []).map(([, , p]) => p);
  const zones = priceZones(prices);
  const pMax = cfg.priceMax ?? zones.max;

  // ── Chart 1: Price (top) ─────────────────────────────────────────────
  const PH = cfg.priceH ?? 154, pPadT = 14, pPadB = 10;
  const pChartH = PH - pPadT - pPadB;
  const pPlotB = pPadT + pChartH;
  const priceY = (p) => pPadT + pChartH - (Math.max(0, p) / pMax) * pChartH;

  const priceSvg = el('svg', {
    class: 'chart-svg chart-svg--price',
    viewBox: `0 0 ${W} ${PH}`,
  });

  // Price zone backdrop — expensive top, cheap bottom; middle unshaded
  appendPriceZoneBackground(priceSvg, plotL, plotR, pPadT, pChartH, priceY, zones.lo, zones.hi);
  priceSvg.append(chargingBandRects(cfg.bands, xOf, pPadT, pPlotB));

  // Y grid + tick labels (major every 20%, minor every 10%)
  appendYGrid(priceSvg, plotL, plotR, priceY, {
    majorCount: 5, minorCount: 10, maxVal: pMax,
    formatLabel: (v) => v.toFixed(2),
  });

  // Avg line
  const avgY = priceY(zones.avg);
  priceSvg.append(el('line', { x1: plotL, x2: plotR, y1: avgY, y2: avgY }, {
    stroke: 'var(--text-2)', strokeWidth: 1, strokeDasharray: '3,3', opacity: 0.5,
  }));

  // Price step line
  if (cfg.price?.length) {
    let d = '';
    cfg.price.forEach(([t0, t1, p], i) => {
      d += `${i ? 'L' : 'M'}${xOf(t0)},${priceY(p)} L${xOf(t1)},${priceY(p)} `;
    });
    priceSvg.append(el('path', { d }, {
      fill: 'none', stroke: 'var(--chart-price-line)', strokeWidth: 2.5, strokeLinecap: 'round',
    }));
  }

  priceSvg.append(nowMarker(nowX, pPadT, pPlotB, plotL, plotR, true));

  // ── Chart 2: SoC (bottom) ────────────────────────────────────────────
  const SH = cfg.socH ?? 192, sPadT = 4, sPadB = 20;
  const sChartH = SH - sPadT - sPadB;
  const sPlotB = sPadT + sChartH;
  const socY = (pct) => sPadT + sChartH - (Math.max(0, Math.min(100, pct)) / 100) * sChartH;

  const socSvg = el('svg', {
    class: 'chart-svg chart-svg--soc',
    viewBox: `0 0 ${W} ${SH}`,
  });

  // Below-min shade (same token as price expensive zone)
  const minY = socY(cfg.min ?? 20);
  socSvg.append(el('rect', {
    x: plotL, y: minY, width: plotR - plotL, height: sPlotB - minY,
  }, { fill: 'var(--chart-zone-expensive)' }));

  socSvg.append(chargingBandRects(cfg.bands, xOf, sPadT, sPlotB));

  // Y grid: major every 10%, minor every 5%
  appendYGrid(socSvg, plotL, plotR, socY, {
    majorCount: 10, minorCount: 20, maxVal: 100,
    formatLabel: (v) => String(Math.round(v)),
  });

  // Target reference line
  const tgtY = socY(cfg.target ?? 80);
  socSvg.append(el('line', { x1: plotL, x2: plotR, y1: tgtY, y2: tgtY }, {
    stroke: 'var(--accent)', strokeWidth: 1.75, strokeDasharray: '5,4', opacity: 0.9,
  }));

  socSvg.append(nowMarker(nowX, sPadT, sPlotB, plotL, plotR, false));

  const poly = (pts) => pts.map(([t, s], i) => `${i ? 'L' : 'M'}${xOf(t)},${socY(s)}`).join(' ');
  if (cfg.socHist?.length >= 2) {
    socSvg.append(el('path', { d: poly(cfg.socHist) }, {
      fill: 'none', stroke: 'var(--chart-soc)', strokeWidth: 3,
      strokeLinejoin: 'round', strokeLinecap: 'round',
    }));
  }
  if (cfg.socFc?.length >= 2) {
    const path = el('path', { d: poly(cfg.socFc) });
    path.style.fill = 'none';
    path.style.stroke = 'var(--chart-soc)';
    path.style.strokeWidth = '3';
    path.style.strokeLinejoin = 'round';
    path.style.strokeLinecap = 'round';
    if (cfg.socHist?.length >= 2) {
      path.style.strokeDasharray = '2,3';
      path.style.strokeOpacity = '0.85';
    }
    socSvg.append(path);
  }

  // X-axis on SoC plot only
  for (const [t, lbl] of cfg.xTicks ?? []) {
    socSvg.append(chartText(xOf(t), sPlotB + 14, lbl, { anchor: 'middle' }));
  }

  const stack = document.createElement('div');
  stack.className = 'chart-stack';

  const pricePanel = document.createElement('div');
  pricePanel.className = 'chart-mini';
  pricePanel.innerHTML = `
    <div class="chart-mini__header">
      <span class="chart-mini__title">Price</span>
      <span class="chart-mini__subtitle">${cfg.currency ?? 'kr'}/kWh</span>
    </div>`;
  pricePanel.append(priceSvg);

  const socPanel = document.createElement('div');
  socPanel.className = 'chart-mini';
  socPanel.innerHTML = `
    <div class="chart-mini__header chart-mini__header--soc">
      <span class="chart-mini__title">Battery level</span>
      <span class="chart-mini__subtitle">% SoC</span>
    </div>`;
  socPanel.append(socSvg);

  stack.append(pricePanel, socPanel);
  container.replaceChildren(stack);
}

/* ── Unified timeline (legacy mockup — superseded by renderStackedPlots) ── */

export function renderTimeline(container, cfg) {
  const W = cfg.w ?? 976;
  const H = cfg.h ?? 260;
  const M = { l: 36, r: 8, t: 26, b: 24 };
  const x0 = M.l, x1 = W - M.r, y0 = M.t, y1 = H - M.b;

  const x = (t) => x0 + ((t - cfg.tMin) / (cfg.tMax - cfg.tMin)) * (x1 - x0);
  const ySoc = (s) => y1 - (s / 100) * (y1 - y0);
  const yPrice = (p) => y1 - (p / cfg.priceMax) * (y1 - y0) * 0.36;

  const svg = el('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}` });

  // 1. Horizontal gridlines: 50% + baseline only (§5.1)
  for (const s of [0, 50]) {
    svg.append(el('line', { x1: x0, x2: x1, y1: ySoc(s), y2: ySoc(s) },
      { stroke: 'var(--hairline)', strokeWidth: 1, opacity: s === 0 ? 1 : 0.5 }));
  }
  for (const [s, lbl] of [[0, '0'], [50, '50'], [100, '100']]) {
    svg.append(text(x0 - 8, ySoc(s) + 3, lbl, { anchor: 'end' }));
  }

  // 2. Plan bands — the only area fill (§5.3)
  for (const b of cfg.bands ?? []) {
    svg.append(el('rect', {
      x: x(b.t0), y: y0, width: x(b.t1) - x(b.t0), height: y1 - y0,
    }, { fill: 'var(--accent-band)' }));
    svg.append(el('line', { x1: x(b.t0), x2: x(b.t1), y1: y0, y2: y0 },
      { stroke: 'var(--accent)', strokeWidth: 2 }));
    if (b.label) {
      // Inside the band, below its top edge, so it never collides with the
      // NOW/DEP labels living in the top margin.
      svg.append(text((x(b.t0) + x(b.t1)) / 2, y0 + 16, b.label,
        { cls: 'margin-label', anchor: 'middle', fill: 'var(--accent)' }));
    }
  }

  // 3. Price step line (§5.2)
  if (cfg.price?.length) {
    let d = '';
    cfg.price.forEach(([t0, t1, p], i) => {
      d += `${i ? 'L' : 'M'}${x(t0)},${yPrice(p)} L${x(t1)},${yPrice(p)} `;
    });
    svg.append(el('path', { d },
      { fill: 'none', stroke: 'var(--text-3)', strokeWidth: 1.75 }));
  }

  // 4. Reference lines: target amber, min red, dotted, margin-labelled (§5.4)
  for (const [val, colour] of [[cfg.target, 'var(--amber)'], [cfg.min, 'var(--red)']]) {
    if (val == null) continue;
    svg.append(el('line', { x1: x0, x2: x1, y1: ySoc(val), y2: ySoc(val) },
      { stroke: colour, strokeWidth: 1.5, strokeDasharray: '3 5', opacity: 0.85 }));
    svg.append(text(x0 - 8, ySoc(val) + 3, String(val), { anchor: 'end', fill: colour }));
  }

  // 5. Measured SoC — solid; forecast — dotted (§5.2)
  const poly = (pts) => pts.map(([t, s], i) => `${i ? 'L' : 'M'}${x(t)},${ySoc(s)}`).join(' ');
  if (cfg.socHist?.length) {
    svg.append(el('path', { d: poly(cfg.socHist) },
      { fill: 'none', stroke: 'var(--data)', strokeWidth: 2.5 }));
  }
  if (cfg.socFc?.length) {
    svg.append(el('path', { d: poly(cfg.socFc) },
      { fill: 'none', stroke: 'var(--data)', strokeWidth: 2.5, strokeDasharray: '3 7', strokeLinecap: 'round' }));
  }

  // 6. NOW rule (§5.5) and departure rule (§5.6)
  if (cfg.now != null) {
    const nx = x(cfg.now);
    svg.append(el('line', { x1: nx, x2: nx, y1: y0, y2: y1 },
      { stroke: 'var(--hairline-strong)', strokeWidth: 2 }));
    svg.append(el('path', { d: `M${nx - 4},${y0 - 6} L${nx + 4},${y0 - 6} L${nx},${y0} Z` },
      { fill: 'var(--hairline-strong)' }));
    svg.append(text(nx, y0 - 8, 'NOW', { cls: 'margin-label', anchor: 'middle' }));
  }
  if (cfg.dep != null) {
    const dx = x(cfg.dep);
    svg.append(el('line', { x1: dx, x2: dx, y1: y0, y2: y1 },
      { stroke: 'var(--text-3)', strokeWidth: 1.5, strokeDasharray: '3 5' }));
    svg.append(text(dx, y0 - 8, cfg.depLabel ?? 'DEP', { cls: 'margin-label', anchor: 'middle' }));
  }

  // 7. Time axis labels only — no vertical gridlines (§5.1)
  for (const [t, lbl] of cfg.xTicks ?? []) {
    svg.append(text(x(t), y1 + 16, lbl, { anchor: 'middle' }));
  }

  container.append(svg);
}

/* ── Price bar instrument (Price forecast §6.3) ──────────────────────────── */

export function renderPriceBars(container, cfg) {
  const W = cfg.w ?? 976;
  const H = cfg.h ?? 240;
  const M = { l: 40, r: 8, t: 26, b: 26 };
  const x0 = M.l, x1 = W - M.r, y0 = M.t, y1 = H - M.b;
  const n = cfg.prices.length;
  const slot = (x1 - x0) / n;
  const yP = (p) => y1 - (p / cfg.priceMax) * (y1 - y0);

  const svg = el('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}` });

  // Gridlines + margin labels at 3 price levels (§5.1)
  for (const p of cfg.yTicks) {
    svg.append(el('line', { x1: x0, x2: x1, y1: yP(p), y2: yP(p) },
      { stroke: 'var(--hairline)', strokeWidth: 1, opacity: p === 0 ? 1 : 0.5 }));
    svg.append(text(x0 - 8, yP(p) + 3, p.toFixed(2), { anchor: 'end' }));
  }

  // Bars: flat, 1px gap; plan hours in accent (§5.9)
  cfg.prices.forEach((p, i) => {
    const inPlan = cfg.plan?.some(([a, b]) => i >= a && i < b);
    svg.append(el('rect', {
      x: x0 + i * slot + 0.5, y: yP(p), rx: 2,
      width: Math.max(slot - 1, 1), height: y1 - yP(p),
    }, { fill: inPlan ? 'var(--accent)' : 'var(--hairline-strong)' }));
  });

  // Cheapest window: 2px accent rule beneath the axis (§5.9)
  if (cfg.cheapest) {
    const [a, b] = cfg.cheapest;
    svg.append(el('line', {
      x1: x0 + a * slot, x2: x0 + b * slot, y1: y1 + 4, y2: y1 + 4,
    }, { stroke: 'var(--accent)', strokeWidth: 3 }));
    svg.append(text(x0 + ((a + b) / 2) * slot, y1 + 18, 'CHEAPEST',
      { cls: 'margin-label', anchor: 'middle', fill: 'var(--accent)' }));
  }

  // NOW rule (§5.5)
  if (cfg.nowIdx != null) {
    const nx = x0 + cfg.nowIdx * slot;
    svg.append(el('line', { x1: nx, x2: nx, y1: y0, y2: y1 },
      { stroke: 'var(--hairline-strong)', strokeWidth: 2 }));
    svg.append(text(nx, y0 - 8, 'NOW', { cls: 'margin-label', anchor: 'middle' }));
  }

  // Time labels every `cfg.labelEvery` steps
  cfg.labels?.forEach(([i, lbl]) => {
    svg.append(text(x0 + i * slot, y1 + 18, lbl, { anchor: 'middle' }));
  });

  container.append(svg);
}

/* ── Day strip (§5.4 variant) — the week instrument collapsed to today ──── */

export function renderDayStrip(container, cfg) {
  const W = cfg.w ?? 976;
  const rowH = 44;
  const M = { l: 8, r: 8, t: 20, b: 18 };
  const H = M.t + rowH + M.b;
  const x0 = M.l, x1 = W - M.r;
  const x = (h) => x0 + (h / 24) * (x1 - x0);

  const svg = el('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}` });

  // The lane: one solid field capsule for the whole day
  svg.append(el('rect', {
    x: x0, y: M.t, width: x1 - x0, height: rowH, rx: 10,
  }, { fill: 'var(--field)' }));

  // Hour marks at the quarters, labels above
  for (const h of [0, 6, 12, 18, 24]) {
    if (h > 0 && h < 24) {
      svg.append(el('line', { x1: x(h), x2: x(h), y1: M.t, y2: M.t + rowH },
        { stroke: 'var(--hairline)', strokeWidth: 1 }));
    }
    const anchor = h === 0 ? 'start' : h === 24 ? 'end' : 'middle';
    svg.append(text(x(h), M.t - 8, String(h).padStart(2, '0') + ':00', { anchor }));
  }

  // Away periods: solid opaque pills, as on the week instrument
  for (const a of cfg.away ?? []) {
    const bandH = rowH - 12;
    svg.append(el('rect', {
      x: x(a.h0), y: M.t + 6, width: x(a.h1) - x(a.h0), height: bandH, rx: bandH / 2,
    }, { fill: 'var(--away)' }));
    if (a.label) {
      svg.append(text(x((a.h0 + a.h1) / 2), M.t + rowH / 2 + 4, a.label,
        { anchor: 'middle', fill: 'var(--text)' }));
    }
  }

  // Departures: caramel round-cap ticks + time label
  for (const dep of cfg.departures ?? []) {
    const dx = x(dep.h);
    svg.append(el('line', { x1: dx, x2: dx, y1: M.t + 7, y2: M.t + rowH - 7 },
      { stroke: 'var(--accent)', strokeWidth: 5, strokeLinecap: 'round' }));
    svg.append(text(dx + 8, M.t + rowH / 2 + 4, dep.label,
      { cls: 'margin-label', fill: 'var(--accent)' }));
  }

  // NOW: warm-tan rule through the lane, label beneath
  if (cfg.now != null) {
    const nx = x(cfg.now);
    svg.append(el('line', { x1: nx, x2: nx, y1: M.t - 3, y2: M.t + rowH + 3 },
      { stroke: 'var(--now-marker)', strokeWidth: 2 }));
    svg.append(chartText(nx, M.t + rowH + 14, 'now',
      { anchor: 'middle', size: 8, fill: 'var(--now-marker)', weight: '500', letterSpacing: '0.04em' }));
  }

  container.replaceChildren(svg);
}

/* ── Week instrument (Schedule §6.2) ─────────────────────────────────────── */

export function renderWeek(container, cfg) {
  const W = cfg.w ?? 976;
  const rowH = 34;
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const M = { l: 44, r: 8, t: 22, b: 8 };
  const H = M.t + rowH * 7 + M.b;
  const x0 = M.l, x1 = W - M.r;
  const x = (h) => x0 + (h / 24) * (x1 - x0);
  const rowY = (d) => M.t + d * rowH;

  const svg = el('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}` });

  // Hour scale: hairlines at 06 / 12 / 18 only (§6.2)
  for (const h of [0, 6, 12, 18, 24]) {
    const strong = h === 0 || h === 24;
    svg.append(el('line', { x1: x(h), x2: x(h), y1: M.t, y2: M.t + rowH * 7 },
      { stroke: 'var(--hairline)', strokeWidth: 1, opacity: strong ? 1 : 0.6 }));
    if (h < 24) svg.append(text(x(h) + 4, M.t - 8, String(h).padStart(2, '0') + ':00'));
  }

  days.forEach((day, d) => {
    const y = rowY(d);
    svg.append(el('line', { x1: x0, x2: x1, y1: y + rowH, y2: y + rowH },
      { stroke: 'var(--hairline)', strokeWidth: 1 }));
    svg.append(text(x0 - 10, y + rowH / 2 + 4, day, { anchor: 'end' }));
  });

  // Away bands: solid opaque pills (--away) — clearly bounded, never a wash (§6.2)
  for (const a of cfg.away ?? []) {
    for (let d = a.d0; d <= a.d1; d++) {
      const h0 = d === a.d0 ? a.h0 : 0;
      const h1 = d === a.d1 ? a.h1 : 24;
      const bandH = rowH - 10;
      svg.append(el('rect', {
        x: x(h0), y: rowY(d) + 5, width: x(h1) - x(h0), height: bandH, rx: bandH / 2,
      }, { fill: 'var(--away)' }));
    }
    if (a.label != null) {
      svg.append(text(x(a.d0 === a.d1 ? (a.h0 + a.h1) / 2 : a.h0 + 2),
        rowY(a.d0) + rowH / 2 + 3, a.label, { anchor: 'middle', fill: 'var(--text)' }));
    }
  }

  // Departures: solid accent tick with rounded caps + micro time label (§6.2)
  for (const dep of cfg.departures ?? []) {
    const dx = x(dep.h);
    const y = rowY(dep.d);
    svg.append(el('line', { x1: dx, x2: dx, y1: y + 6, y2: y + rowH - 6 },
      { stroke: 'var(--accent)', strokeWidth: 5, strokeLinecap: 'round' }));
    svg.append(text(dx + 6, y + rowH / 2 + 3, dep.label,
      { cls: 'margin-label', fill: 'var(--accent)' }));
  }

  // NOW rule
  if (cfg.now) {
    const nx = x(cfg.now.h);
    const y = rowY(cfg.now.d);
    svg.append(el('line', { x1: nx, x2: nx, y1: y, y2: y + rowH },
      { stroke: 'var(--hairline-strong)', strokeWidth: 2 }));
  }

  container.append(svg);
}
