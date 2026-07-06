/**
 * chart-primitives.js — SVG chart building blocks and forecast helpers.
 */

/** Default unified-timeline width (viewBox units) when no container is measured. */
export const CHART_BASE_W = 620;

/** Reserved chart-host height so a repaint never collapses to zero briefly. */
export const TIMELINE_RESERVED_HEIGHT_PX = 380;

/**
 * Measure the pixel width available for a chart inside a card or timeline host.
 * @param {Element|null|undefined} anchorEl
 * @param {number} [fallback]
 * @returns {number}
 */
export function measureChartWidth(anchorEl, fallback = CHART_BASE_W) {
  const host = anchorEl?.closest?.('.card-body')
    || anchorEl?.closest?.('.ov-timeline-stack')
    || anchorEl?.parentElement;
  if (!host) return fallback;
  const w = host.clientWidth;
  return w > 0 ? w : fallback;
}

/**
 * Responsive timeline controller — paints synchronously on first draw and on
 * explicit `repaint()` so the host never sits empty for a frame (which would
 * collapse layout and jerk mobile scroll position).
 *
 * @param {Element|null|undefined} hostEl
 * @param {(chartW: number) => string} buildHtml
 * @param {{ minW?: number, reserveHeight?: number }} [opts]
 * @returns {{ setBuilder: Function, repaint: Function, disconnect: Function }}
 */
export function createResponsiveTimeline(hostEl, buildHtml, {
  minW = 280,
  reserveHeight = TIMELINE_RESERVED_HEIGHT_PX,
} = {}) {
  const noop = () => {};
  if (!hostEl || typeof buildHtml !== 'function') {
    return { setBuilder: noop, repaint: noop, disconnect: noop };
  }

  if (reserveHeight > 0) {
    hostEl.style.minHeight = `${reserveHeight}px`;
  }

  let builder = buildHtml;
  let lastW = 0;
  let lastHtml = '';
  let raf = 0;

  const paintNow = () => {
    const w = Math.max(minW, Math.round(measureChartWidth(hostEl)));
    const html = builder(w);
    if (lastHtml && lastW > 0 && Math.abs(w - lastW) < 2 && html === lastHtml) return;
    lastW = w;
    lastHtml = html;
    hostEl.innerHTML = html;
  };

  const paintDeferred = () => {
    if (typeof requestAnimationFrame === 'undefined') {
      paintNow();
      return;
    }
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(paintNow);
  };

  paintNow();

  let ro;
  const onResize = () => paintDeferred();
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(onResize);
    ro.observe(hostEl);
  } else if (typeof window !== 'undefined') {
    window.addEventListener('resize', onResize);
  }

  return {
    setBuilder(fn) {
      if (typeof fn === 'function') builder = fn;
    },
    repaint() {
      paintNow();
    },
    disconnect() {
      if (typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(raf);
      ro?.disconnect();
      if (typeof window !== 'undefined') window.removeEventListener('resize', onResize);
    },
  };
}

/**
 * Paint a timeline (or other chart block) at the container's pixel width while
 * keeping the viewBox height fixed so axis text does not scale with width.
 *
 * @param {Element|null|undefined} hostEl - element whose innerHTML is replaced
 * @param {(chartW: number) => string} buildHtml
 * @param {{ minW?: number, reserveHeight?: number }} [opts]
 * @returns {() => void} disconnect (ResizeObserver / resize listener)
 */
export function paintResponsiveTimeline(hostEl, buildHtml, opts = {}) {
  const ctrl = createResponsiveTimeline(hostEl, buildHtml, opts);
  return () => ctrl.disconnect();
}

/**
 * Chart label font sizes (viewBox units).
 *
 * Unified timeline charts set viewBox width to the measured pixel width and a
 * fixed pixel height (matching viewBox H), so rendered scale is ~1:1 and these
 * sizes land near 10–11px on screen — parity with Heating's Chart.js ticks.
 *
 * Numeric ticks/values use JetBrains Mono (var(--font-mono)); plain labels use
 * the sans family inherited via `.chart-svg text`.
 */
export const CHART_FONT = {
  tick: 11,   // numeric axis ticks (mono)
  axis: 11,   // axis titles / reference-line labels (sans)
  small: 11,  // small annotations (e.g. "avg")
  legend: 11, // legend text
  now: 10,    // "NOW" marker label
};

/** Muted axis-tick colour (matches Heating's #6b7280 / --text-dim). */
export const CHART_TICK_COLOR = 'var(--text-dim,#6b7280)';
/** Faint gridline colour (matches Heating's rgba(54,59,68,…) / --border). */
export const CHART_GRID_COLOR = 'var(--border,#363b44)';

/**
 * Number of forecast steps covered by the configured plot_forecast_hours
 * display window (Configuration → Display & Plots). Returns Infinity when the
 * window is unset/invalid so callers' Math.min() falls back to the horizon.
 *
 * @param {number|string|null|undefined} plotForecastHours
 * @param {number} stepMs - forecast step length in milliseconds
 * @returns {number}
 */
export function forecastCapSteps(plotForecastHours, stepMs) {
  const hours = Number(plotForecastHours);
  if (!(hours > 0) || !(stepMs > 0)) return Infinity;
  return Math.max(1, Math.round((hours * 3600 * 1000) / stepMs));
}

/**
 * Shift an MPC SoC forecast so its first point matches live sensor SoC.
 * Preserves the planned charging curve shape when coordinator data is stale
 * (e.g. default 50 % before the first solve, or between update cycles).
 *
 * @param {number[]} socForecast
 * @param {number|null|undefined} liveSocPct
 * @returns {number[]}
 */
export function anchorSocForecastAtLive(socForecast, liveSocPct) {
  if (liveSocPct == null || !Array.isArray(socForecast) || socForecast.length === 0) {
    return socForecast;
  }
  const first = Number(socForecast[0]);
  if (isNaN(first)) return socForecast;
  const delta = liveSocPct - first;
  if (Math.abs(delta) <= 0.5) return socForecast;
  return socForecast.map((s) => {
    const v = Number(s);
    return isNaN(v) ? s : Math.max(0, Math.min(100, v + delta));
  });
}

/**
 * Ensure history ends at live SoC at NOW for timeline rendering.
 *
 * @param {Array<{ms:number,soc:number,power:number,conn:boolean}>} hist
 * @param {number} nowMs
 * @param {number|null|undefined} liveSocPct
 * @param {number} livePower
 * @param {boolean} livePlugged
 * @returns {Array<{ms:number,soc:number,power:number,conn:boolean}>}
 */
export function bridgeHistoryToLiveSoc(hist, nowMs, liveSocPct, livePower = 0, livePlugged = false) {
  if (liveSocPct == null || isNaN(liveSocPct)) return hist;
  const last = hist.length ? hist[hist.length - 1] : null;
  if (last && Math.abs(last.ms - nowMs) < 5000 && Math.abs(last.soc - liveSocPct) <= 0.5) {
    return hist;
  }
  return [...hist, {
    ms: nowMs,
    soc: liveSocPct,
    power: livePower,
    conn: livePlugged,
  }];
}

/**
 * Drop leading history samples that look like stale placeholders (e.g. the
 * default 50 % reading logged before the SoC sensor was ready).
 *
 * @param {Array<{ms:number,soc:number}>} hist
 * @param {number|null|undefined} liveSocPct
 * @param {number} maxDelta  - max |ΔSoC| from the next point / live reading.
 * @returns {typeof hist}
 */
export function trimLeadingSocOutliers(hist, liveSocPct, maxDelta = 15) {
  if (!Array.isArray(hist) || hist.length < 2) return hist;
  let start = 0;
  while (start < hist.length - 1) {
    const soc = Number(hist[start].soc);
    const nextSoc = Number(hist[start + 1].soc);
    if (isNaN(soc)) { start++; continue; }
    const ref = !isNaN(liveSocPct) ? liveSocPct : nextSoc;
    if (Math.abs(soc - nextSoc) > maxDelta && Math.abs(soc - ref) > maxDelta) {
      start++;
    } else {
      break;
    }
  }
  return start > 0 ? hist.slice(start) : hist;
}

/**
 * Reusable "NOW" marker — a solid vertical line in the shared now-line colour
 * (--chart-now-line, the same orange as the Schedule page's now indicator)
 * plus a small centered "NOW" label above the plot. Drawn solid and tinted so
 * it stands apart from the grey dashed departure markers and the dashed
 * min/target reference lines, which it was previously easy to confuse with.
 *
 * Returns '' when nowX is null/undefined or falls outside [xMin, xMax] so a
 * now-time beyond the visible horizon draws nothing. Draw this BEFORE the data
 * series so the line sits behind them; the label sits above the plot top.
 */
export const CHART_NOW_COLOR = 'var(--chart-now-line,#ff7a59)';

export function buildNowMarker({ nowX, yTop, yBottom, xMin = -Infinity, xMax = Infinity, showLabel = true }) {
  if (nowX == null || isNaN(nowX) || nowX < xMin || nowX > xMax) return '';
  const x = nowX.toFixed(1);
  const label = showLabel
    ? `<text x="${x}" y="${(yTop - 3).toFixed(1)}" font-size="${CHART_FONT.now}"
          fill="${CHART_NOW_COLOR}" font-weight="600" letter-spacing="0.5" text-anchor="middle">NOW</text>`
    : '';
  return `
    <line x1="${x}" y1="${yTop.toFixed(1)}" x2="${x}" y2="${yBottom.toFixed(1)}"
          stroke="${CHART_NOW_COLOR}" stroke-width="1.5" stroke-opacity="0.9"/>${label}`;
}

/**
 * Compute the x-pixel for the current time on an index→pixel axis.
 *
 * The forecast arrays begin at `startMs` (the fixed grid boundary reported
 * by the backend as `state.plan_start`, see forecastAnchorMs()) and advance
 * `stepSeconds` per index. So the fractional index for "now" is
 * (Date.now() - startMs) / stepMs, which we map through the page's own
 * xLeft/xRight pixel mapping (index 0's left edge → index n's right edge).
 * Returns null when now is outside [0, n].
 */
export function computeNowX({ startMs, stepSeconds, n, xLeft, xRight }) {
  if (!stepSeconds || !n) return null;
  const frac = (Date.now() - startMs) / (stepSeconds * 1000);
  if (frac < 0 || frac > n) return null;
  const x0 = xLeft(0);
  const xN = xRight(n - 1);
  return x0 + (frac / n) * (xN - x0);
}

/**
 * Compute cheap / normal / expensive price thresholds from a price series.
 * Uses min–max percentile bands (bottom third = cheap, middle = normal, top = expensive).
 */
export function priceZoneThresholds(validPrices) {
  const minPrice = Math.min(...validPrices);
  const maxPrice = Math.max(...validPrices);
  const range = maxPrice - minPrice || 1;
  return {
    minPrice,
    maxPrice,
    lo: minPrice + range * 0.33,
    hi: minPrice + range * 0.66,
    chartMax: maxPrice * 1.08 || 0.5,
  };
}

/**
 * Build horizontal background bands for cheap (teal) and expensive (red).
 * The normal (middle) band is intentionally left unshaded.
 */
export function buildPriceZoneBackground(x1, x2, padT, chartH, yAt, lo, hi) {
  const yLo = yAt(lo);
  const yHi = yAt(hi);
  const yBottom = padT + chartH;
  const w = x2 - x1;
  return `
    <rect x="${x1}" y="${padT}" width="${w}" height="${(yHi - padT).toFixed(1)}"
          fill="var(--chart-zone-expensive)"/>
    <rect x="${x1}" y="${yLo.toFixed(1)}" width="${w}" height="${(yBottom - yLo).toFixed(1)}"
          fill="var(--chart-zone-cheap)"/>
  `;
}

/**
 * Build a piecewise-constant (step) price line.
 * Horizontal segment per interval; vertical jump at boundaries.
 */
export function buildPriceStepLine(prices, xLeft, xRight, yAt, n, strokeWidth = 2, strokeColor = 'var(--chart-price-line,#4fc3f7)') {
  let d = '';
  let drawing = false;

  for (let i = 0; i < n; i++) {
    const p = prices[i];
    if (isNaN(p)) {
      drawing = false;
      continue;
    }
    const xl = xLeft(i);
    const xr = xRight(i);
    const y = yAt(p);

    if (!drawing) {
      d += `${d ? ' ' : ''}M ${xl.toFixed(1)} ${y.toFixed(1)} H ${xr.toFixed(1)}`;
      drawing = true;
    } else {
      d += ` V ${y.toFixed(1)} H ${xr.toFixed(1)}`;
    }
  }

  if (!d) return '';
  return `<path d="${d}" fill="none" stroke="${strokeColor}" stroke-width="${strokeWidth}"/>`;
}

/**
 * Build a piecewise-constant (step) price line from recorded history points on a
 * time-based x-axis. Each point's price holds until the next point's timestamp
 * (the final point extends to `endMs`, typically NOW). Points without a valid
 * price are skipped, breaking the line so gaps in recorded data are not bridged.
 *
 * @param {Array<{ms:number,price:number}>} hist  - history points (ascending ms).
 * @param {number} endMs                          - right edge for the last segment.
 * @param {(ms:number)=>number} xOf               - time→pixel mapping.
 * @param {(p:number)=>number} yAt                - price→pixel mapping.
 * @returns {string} SVG path markup, or '' when no valid prices exist.
 */
export function buildHistoryPriceStepLine(hist, endMs, xOf, yAt, strokeWidth = 2, strokeColor = 'var(--chart-price-line,#4fc3f7)') {
  const pts = (Array.isArray(hist) ? hist : []).filter(h => !isNaN(h.price));
  if (pts.length === 0) return '';
  let d = '';
  let drawing = false;
  for (let i = 0; i < pts.length; i++) {
    const segEnd = i + 1 < pts.length ? pts[i + 1].ms : endMs;
    const xl = xOf(pts[i].ms);
    const xr = xOf(segEnd);
    if (xr <= xl) { drawing = false; continue; }
    const y = yAt(pts[i].price);
    if (!drawing) {
      d += `${d ? ' ' : ''}M ${xl.toFixed(1)} ${y.toFixed(1)} H ${xr.toFixed(1)}`;
      drawing = true;
    } else {
      d += ` V ${y.toFixed(1)} H ${xr.toFixed(1)}`;
    }
  }
  if (!d) return '';
  return `<path d="${d}" fill="none" stroke="${strokeColor}"
    stroke-width="${strokeWidth}" stroke-opacity="0.85"/>`;
}

/**
 * Shade charging intervals with a subtle teal band behind the price line.
 */
export function buildChargingBands(indices, xLeft, xRight, yTop, yBottom) {
  if (!indices.length) return '';
  const h = yBottom - yTop;
  let svg = '';
  for (const i of indices) {
    const xl = xLeft(i);
    const w = xRight(i) - xl;
    svg += `<rect x="${xl.toFixed(1)}" y="${yTop.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"
              fill="var(--chart-charging-highlight)"/>`;
  }
  return svg;
}

/**
 * HTML legend row for price charts (Price line, charging windows, zone bands).
 */
export function buildPriceChartLegend() {
  return `
    <div class="chart-legend">
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--line" aria-hidden="true"></span>Price
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--charging" aria-hidden="true"></span>Charging window
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--zone-cheap" aria-hidden="true"></span>Cheap
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--zone-normal" aria-hidden="true"></span>Normal
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--zone-expensive" aria-hidden="true"></span>Expensive
      </span>
    </div>`;
}

/**
 * Collect indices where charging power exceeds threshold.
 */
export function chargingIndices(powerForecast, n, threshold = 0.05) {
  const indices = [];
  for (let i = 0; i < n; i++) {
    const pw = parseFloat(powerForecast[i]);
    if (!isNaN(pw) && pw > threshold) indices.push(i);
  }
  return indices;
}
/** HH:MM label for a ms timestamp (24h). */
export function chartTimeLabel(ms) {
  return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Escape a string for use inside an HTML attribute (aria-label). */
export function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
