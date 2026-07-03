/*
 * vector-charts.js — chart renderers for the VECTOR mockups.
 * Implements the §5 "charts as instruments" rules of Docs/design-language/VECTOR.md:
 * thin strokes, dotted forecasts, one accent plan band, margin labels, no glow.
 *
 * All colours are referenced as CSS custom properties so the same DOM renders
 * correctly in dark and light themes.
 */

const SVG = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}, style = {}) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const [k, v] of Object.entries(style)) node.style[k] = v;
  return node;
}

function text(x, y, str, { cls = 'axis-label', anchor = 'start', fill = null } = {}) {
  const t = el('text', { x, y, class: cls, 'text-anchor': anchor });
  if (fill) t.style.fill = fill;
  t.textContent = str;
  return t;
}

/* ── Unified timeline (Overview §6.1 / Tuning §6.4) ──────────────────────── */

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
      { stroke: 'var(--accent)', strokeWidth: 1 }));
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
      { fill: 'none', stroke: 'var(--text-3)', strokeWidth: 1 }));
  }

  // 4. Reference lines: target amber, min red, dotted, margin-labelled (§5.4)
  for (const [val, colour] of [[cfg.target, 'var(--amber)'], [cfg.min, 'var(--red)']]) {
    if (val == null) continue;
    svg.append(el('line', { x1: x0, x2: x1, y1: ySoc(val), y2: ySoc(val) },
      { stroke: colour, strokeWidth: 1, strokeDasharray: '2 4', opacity: 0.8 }));
    svg.append(text(x0 - 8, ySoc(val) + 3, String(val), { anchor: 'end', fill: colour }));
  }

  // 5. Measured SoC — solid; forecast — dotted (§5.2)
  const poly = (pts) => pts.map(([t, s], i) => `${i ? 'L' : 'M'}${x(t)},${ySoc(s)}`).join(' ');
  if (cfg.socHist?.length) {
    svg.append(el('path', { d: poly(cfg.socHist) },
      { fill: 'none', stroke: 'var(--data)', strokeWidth: 1.5 }));
  }
  if (cfg.socFc?.length) {
    svg.append(el('path', { d: poly(cfg.socFc) },
      { fill: 'none', stroke: 'var(--data)', strokeWidth: 1.5, strokeDasharray: '2 5', strokeLinecap: 'round' }));
  }

  // 6. NOW rule (§5.5) and departure rule (§5.6)
  if (cfg.now != null) {
    const nx = x(cfg.now);
    svg.append(el('line', { x1: nx, x2: nx, y1: y0, y2: y1 },
      { stroke: 'var(--hairline-strong)', strokeWidth: 1 }));
    svg.append(el('path', { d: `M${nx - 3},${y0 - 5} L${nx + 3},${y0 - 5} L${nx},${y0} Z` },
      { fill: 'var(--hairline-strong)' }));
    svg.append(text(nx, y0 - 8, 'NOW', { cls: 'margin-label', anchor: 'middle' }));
  }
  if (cfg.dep != null) {
    const dx = x(cfg.dep);
    svg.append(el('line', { x1: dx, x2: dx, y1: y0, y2: y1 },
      { stroke: 'var(--text-3)', strokeWidth: 1, strokeDasharray: '2 4' }));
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
      x: x0 + i * slot + 0.5, y: yP(p),
      width: Math.max(slot - 1, 1), height: y1 - yP(p),
    }, { fill: inPlan ? 'var(--accent)' : 'var(--hairline-strong)' }));
  });

  // Cheapest window: 2px accent rule beneath the axis (§5.9)
  if (cfg.cheapest) {
    const [a, b] = cfg.cheapest;
    svg.append(el('line', {
      x1: x0 + a * slot, x2: x0 + b * slot, y1: y1 + 4, y2: y1 + 4,
    }, { stroke: 'var(--accent)', strokeWidth: 2 }));
    svg.append(text(x0 + ((a + b) / 2) * slot, y1 + 18, 'CHEAPEST',
      { cls: 'margin-label', anchor: 'middle', fill: 'var(--accent)' }));
  }

  // NOW rule (§5.5)
  if (cfg.nowIdx != null) {
    const nx = x0 + cfg.nowIdx * slot;
    svg.append(el('line', { x1: nx, x2: nx, y1: y0, y2: y1 },
      { stroke: 'var(--hairline-strong)', strokeWidth: 1 }));
    svg.append(text(nx, y0 - 8, 'NOW', { cls: 'margin-label', anchor: 'middle' }));
  }

  // Time labels every `cfg.labelEvery` steps
  cfg.labels?.forEach(([i, lbl]) => {
    svg.append(text(x0 + i * slot, y1 + 18, lbl, { anchor: 'middle' }));
  });

  container.append(svg);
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

  // Away bands: flat neutral fill (§6.2)
  for (const a of cfg.away ?? []) {
    for (let d = a.d0; d <= a.d1; d++) {
      const h0 = d === a.d0 ? a.h0 : 0;
      const h1 = d === a.d1 ? a.h1 : 24;
      svg.append(el('rect', {
        x: x(h0), y: rowY(d) + 6, width: x(h1) - x(h0), height: rowH - 12,
      }, { fill: 'var(--text-3)', opacity: 0.2 }));
    }
    if (a.label != null) {
      svg.append(text(x(a.d0 === a.d1 ? (a.h0 + a.h1) / 2 : a.h0 + 2),
        rowY(a.d0) + rowH / 2 + 3, a.label, { anchor: 'middle' }));
    }
  }

  // Departures: 2px accent tick + micro time label (§6.2)
  for (const dep of cfg.departures ?? []) {
    const dx = x(dep.h);
    const y = rowY(dep.d);
    svg.append(el('line', { x1: dx, x2: dx, y1: y + 4, y2: y + rowH - 4 },
      { stroke: 'var(--accent)', strokeWidth: 2 }));
    svg.append(text(dx + 6, y + rowH / 2 + 3, dep.label,
      { cls: 'margin-label', fill: 'var(--accent)' }));
  }

  // NOW rule
  if (cfg.now) {
    const nx = x(cfg.now.h);
    const y = rowY(cfg.now.d);
    svg.append(el('line', { x1: nx, x2: nx, y1: y, y2: y + rowH },
      { stroke: 'var(--hairline-strong)', strokeWidth: 1.5 }));
  }

  container.append(svg);
}
