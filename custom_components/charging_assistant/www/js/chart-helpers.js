/**
 * chart-helpers.js
 * Shared price-chart utilities for overview and price-forecast pages.
 */

import { currencySymbol, buildTimeLabels, forecastAnchorMs } from './utils.js';

/**
 * Chart label font sizes (viewBox units — these scale with the rendered SVG).
 *
 * Design target: visual parity with Heating's Chart.js plots, which render axis
 * ticks/legend at ~10px. Our SVG charts declare a viewBox (W≈560–580) and render
 * at the card's content width, so the browser scales every unit by
 * (renderedWidth / W). On a typical card (~500–540px wide) that scale is ~0.9,
 * so a viewBox font-size of 11 renders at ~10px — matching Heating. We therefore
 * size everything around 11 rather than forcing a literal 10 (which would render
 * ~9px and look too small once scaled), and reserve a slightly larger value for
 * the "NOW" label so it stays legible above the plot.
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
 * Reusable "NOW" marker — a dashed vertical line plus a small centered "NOW"
 * label above the plot, matching Heating's nowLinePlugin (setLineDash([4,4]),
 * stroke rgba(108,122,137,0.6), 9px label rgba(108,122,137,0.8)).
 *
 * Returns '' when nowX is null/undefined or falls outside [xMin, xMax] so a
 * now-time beyond the visible horizon draws nothing. Draw this BEFORE the data
 * series so the line sits behind them; the label sits above the plot top.
 */
export function buildNowMarker({ nowX, yTop, yBottom, xMin = -Infinity, xMax = Infinity }) {
  if (nowX == null || isNaN(nowX) || nowX < xMin || nowX > xMax) return '';
  const x = nowX.toFixed(1);
  return `
    <line x1="${x}" y1="${yTop.toFixed(1)}" x2="${x}" y2="${yBottom.toFixed(1)}"
          stroke="rgba(108,122,137,0.6)" stroke-width="1" stroke-dasharray="4,4"/>
    <text x="${x}" y="${(yTop - 3).toFixed(1)}" font-size="${CHART_FONT.now}"
          fill="rgba(108,122,137,0.8)" text-anchor="middle">NOW</text>`;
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
 * Build horizontal background bands for cheap (teal), normal (yellow), expensive (red).
 */
export function buildPriceZoneBackground(x1, x2, padT, chartH, yAt, lo, hi) {
  const yLo = yAt(lo);
  const yHi = yAt(hi);
  const yBottom = padT + chartH;
  const w = x2 - x1;
  return `
    <rect x="${x1}" y="${padT}" width="${w}" height="${(yHi - padT).toFixed(1)}"
          fill="var(--chart-zone-expensive)"/>
    <rect x="${x1}" y="${yHi.toFixed(1)}" width="${w}" height="${(yLo - yHi).toFixed(1)}"
          fill="var(--chart-zone-normal)"/>
    <rect x="${x1}" y="${yLo.toFixed(1)}" width="${w}" height="${(yBottom - yLo).toFixed(1)}"
          fill="var(--chart-zone-cheap)"/>
  `;
}

/**
 * Build a piecewise-constant (step) price line.
 * Horizontal segment per interval; vertical jump at boundaries.
 */
export function buildPriceStepLine(prices, xLeft, xRight, yAt, n) {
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
  return `<path d="${d}" fill="none" stroke="var(--chart-price-line,#8fb8ad)" stroke-width="2"/>`;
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
export function buildHistoryPriceStepLine(hist, endMs, xOf, yAt) {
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
  return `<path d="${d}" fill="none" stroke="var(--chart-price-line,#8fb8ad)"
    stroke-width="2" stroke-opacity="0.85"/>`;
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

/**
 * Build the battery SoC trajectory mini-chart (overview stacked forecast).
 * Y-axis at 0 / min / target / 100 %, reference lines, charging bands, filled trajectory.
 */
export function buildSocTrajectoryChart({
  socForecast,
  powerForecast,
  n,
  xLeft,
  xRight,
  xCenter,
  minSocPct,
  targetSocPct,
  horizon,
  nowX = null,
  W = 560,
  padL = 44,
  padR = 6,
}) {
  const SH = 200;
  const sPadT = 16;
  const sPadB = 12;
  const sChartH = SH - sPadT - sPadB;
  const chartBottom = sPadT + sChartH;

  function socY(pct) {
    return sPadT + sChartH - (Math.max(0, Math.min(100, pct)) / 100) * sChartH;
  }

  const socPts = [];
  for (let i = 0; i < n; i++) {
    const s = parseFloat(socForecast[i]);
    if (!isNaN(s)) socPts.push(`${xCenter(i).toFixed(1)},${socY(s).toFixed(1)}`);
  }
  if (socPts.length < 2) return '';

  const chargeIdx = chargingIndices(powerForecast, n);
  const chargingBands = buildChargingBands(chargeIdx, xLeft, xRight, sPadT, chartBottom);

  const firstX = xCenter(0);
  const lastX = xCenter(socPts.length - 1);
  const trajectoryFill = `<polygon points="${firstX.toFixed(1)},${chartBottom.toFixed(1)} ${socPts.join(' ')} ${lastX.toFixed(1)},${chartBottom.toFixed(1)}"
      fill="var(--chart-soc)" fill-opacity="0.12" stroke="none"/>`;
  const trajectoryLine = `<polyline points="${socPts.join(' ')}" fill="none"
      stroke="var(--chart-soc)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;

  const minY = socY(minSocPct);
  const tgtY = socY(targetSocPct);
  const refLines = `
    <line x1="${padL}" y1="${minY.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${minY.toFixed(1)}"
          stroke="var(--alarm)" stroke-width="1.75" stroke-dasharray="5,4"/>
    <text x="${(padL - 6).toFixed(1)}" y="${minY.toFixed(1)}" font-size="${CHART_FONT.axis}"
          fill="var(--alarm)" text-anchor="end" dominant-baseline="middle">Min ${Math.round(minSocPct)}%</text>
    <line x1="${padL}" y1="${tgtY.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${tgtY.toFixed(1)}"
          stroke="var(--warning)" stroke-width="1.75" stroke-dasharray="5,4"/>
    <text x="${(padL - 6).toFixed(1)}" y="${tgtY.toFixed(1)}" font-size="${CHART_FONT.axis}"
          fill="var(--warning)" text-anchor="end" dominant-baseline="middle">Target ${Math.round(targetSocPct)}%</text>`;

  const tickValues = [...new Set([0, minSocPct, targetSocPct, 100])].sort((a, b) => a - b);
  let yTicks = '';
  for (const pct of tickValues) {
    const y = socY(pct);
    yTicks += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${y.toFixed(1)}"
                 stroke="var(--border)" stroke-width="1" opacity="0.35"/>`;
    if (pct !== minSocPct && pct !== targetSocPct) {
      yTicks += `<text x="${(padL - 6).toFixed(1)}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
                   font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}"
                   text-anchor="end" dominant-baseline="middle">${Math.round(pct)}%</text>`;
    }
  }

  const horizonLabel = horizon ? `${horizon}h forecast` : 'Forecast';

  // NOW marker drawn behind the trajectory (after gridlines), clipped to plot x-range.
  const nowMarker = buildNowMarker({
    nowX,
    yTop: sPadT,
    yBottom: chartBottom,
    xMin: padL,
    xMax: W - padR,
  });

  return `
    <div class="chart-mini chart-mini--soc">
      <div class="chart-mini__header">
        <span class="chart-mini__title">Battery Level</span>
        <span class="chart-mini__subtitle">${horizonLabel}</span>
      </div>
      <svg class="chart-svg chart-svg--soc" viewBox="0 0 ${W} ${SH}" xmlns="http://www.w3.org/2000/svg"
           style="width:100%;height:${SH}px;display:block;overflow:visible;">
        ${chargingBands}${yTicks}${nowMarker}${refLines}${trajectoryFill}${trajectoryLine}
      </svg>
    </div>`;
}

/**
 * Build the stacked price-plan + SoC-trajectory forecast charts from `state`.
 *
 * Returns the same `.chart-stack` markup the overview renders (price step-line
 * with zone background + charging bands + NOW marker, a shared mono time axis,
 * and the SoC trajectory chart). Shared so the Tuning "effect on plan" view
 * stays visually identical to the overview — same index→time→pixel mapping,
 * same WP-C helpers, same NOW marker. Returns a muted placeholder string when
 * no forecast data is present.
 *
 * @param {object} state - panel state with price_forecast/power_forecast/soc_forecast.
 * @returns {string} HTML string.
 */
export function buildPlanForecastCharts(state) {
  const currency      = currencySymbol(state);
  const horizon       = state.horizon || 24;
  const liveSoc       = state.soc != null ? Number(state.soc) : null;
  const socForecast   = anchorSocForecastAtLive(
    Array.isArray(state.soc_forecast) ? state.soc_forecast : [],
    liveSoc != null && !isNaN(liveSoc) ? liveSoc : null,
  );
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtSeconds     = state.update_interval_s || 1800;

  const n = Math.min(horizon, Math.max(socForecast.length, priceForecast.length, 1));
  if (n === 0 || (socForecast.length === 0 && priceForecast.length === 0)) {
    return '<p style="color:#6b7280;font-size:12px;margin:0;">No forecast data yet. Save parameters, then Recalculate to compute a plan.</p>';
  }

  const W = 560, padR = 6;
  const padL = 44;
  const chartW = W - padL - padR;
  const barW   = chartW / n;

  function xLeft(i)   { return padL + i * barW; }
  function xRight(i)  { return padL + (i + 1) * barW; }
  function xCenter(i) { return padL + i * barW + barW / 2; }

  const startMs = forecastAnchorMs(state);
  const nowX = computeNowX({ startMs, stepSeconds: dtSeconds, n, xLeft, xRight });

  const prices      = priceForecast.slice(0, n).map(Number);
  const validPrices = prices.filter(v => !isNaN(v));
  const zones    = validPrices.length ? priceZoneThresholds(validPrices) : null;
  const maxPrice = zones?.chartMax ?? 0.5;
  const avgPrice = validPrices.length ? validPrices.reduce((a, b) => a + b, 0) / validPrices.length : 0;
  const lo = zones?.lo ?? 0;
  const hi = zones?.hi ?? 0;

  // Shared X-axis time labels (rendered once, between the two charts)
  const timeLabels = buildTimeLabels(n, dtSeconds, startMs);
  const labelStep  = Math.max(1, Math.round(n / 6));
  let xLabels = '';
  for (let i = 0; i < n; i += labelStep) {
    const d   = new Date(timeLabels[i]);
    const txt = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    const isNewDay = d.getHours() === 0 && d.getMinutes() === 0;
    xLabels += `<text x="${xCenter(i).toFixed(1)}" y="16"
      font-size="${CHART_FONT.tick}" font-family="var(--font-mono)"
      fill="${isNewDay ? 'var(--text-secondary,#9aa0a8)' : CHART_TICK_COLOR}"
      text-anchor="middle" font-weight="${isNewDay ? '600' : '400'}">${txt}</text>`;
  }

  // ── Chart 1: Price line + zone background ───────────────────────────────
  const PH = 180, pPadT = 14, pPadB = 8;
  const pChartH = PH - pPadT - pPadB;

  function priceY(p) {
    return pPadT + pChartH - (Math.max(0, p) / (maxPrice || 1)) * pChartH;
  }

  const zoneBg = zones
    ? buildPriceZoneBackground(padL, W - padR, pPadT, pChartH, priceY, lo, hi)
    : '';

  const chargeIdx     = chargingIndices(powerForecast, n);
  const chargingBands = buildChargingBands(chargeIdx, xLeft, xRight, pPadT, pPadT + pChartH);
  const priceLine     = buildPriceStepLine(prices, xLeft, xRight, priceY, n);

  let yTicks = '';
  const yTickCount = 3;
  for (let t = 0; t <= yTickCount; t++) {
    const val = (t / yTickCount) * maxPrice;
    const y   = priceY(val);
    yTicks += `<text x="${(padL - 4).toFixed(1)}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
                font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}"
                text-anchor="end" dominant-baseline="middle">${val.toFixed(2)}</text>`;
  }

  const avgY    = priceY(avgPrice);
  const avgLine = validPrices.length
    ? `<line x1="${padL}" y1="${avgY.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${avgY.toFixed(1)}"
         stroke="var(--text-secondary,#9aa0a8)" stroke-width="1" stroke-dasharray="3,3" opacity="0.5"/>
       <text x="${(W - padR - 2).toFixed(1)}" y="${(avgY - 4).toFixed(1)}" font-size="${CHART_FONT.small}" fill="${CHART_TICK_COLOR}" text-anchor="end">avg</text>`
    : '';

  const priceNowMarker = buildNowMarker({
    nowX, yTop: pPadT, yBottom: pPadT + pChartH, xMin: padL, xMax: W - padR,
  });

  const priceSvg = `
    <div class="chart-mini" style="margin-bottom:0;">
      <div class="chart-mini__header">
        <span class="chart-mini__title">Price</span>
        <span class="chart-mini__subtitle">${currency}/kWh</span>
      </div>
      ${buildPriceChartLegend()}
      <svg class="chart-svg" viewBox="0 0 ${W} ${PH}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:${PH}px;display:block;overflow:visible;">
        ${zoneBg}${chargingBands}${yTicks}${priceNowMarker}${avgLine}${priceLine}
      </svg>
    </div>`;

  // Shared time axis between the two charts
  const axisH = 20;
  const axisSvg = `<svg class="chart-svg" viewBox="0 0 ${W} ${axisH}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:${axisH}px;display:block;">${xLabels}</svg>`;

  // ── Chart 2: SoC trajectory ─────────────────────────────────────────────
  const socSvg = buildSocTrajectoryChart({
    socForecast, powerForecast, n,
    xLeft, xRight, xCenter,
    minSocPct: state.min_soc_pct ?? 20,
    targetSocPct: state.target_soc_pct ?? 80,
    horizon, nowX, W, padL, padR,
  });

  return `<div class="chart-stack">${priceSvg}${axisSvg}${socSvg}</div>`;
}

/**
 * Derive plan KPIs from forecast arrays in `state`:
 *   plannedEnergyKwh  — sum of power * dt over the horizon
 *   estimatedCost     — sum of power * dt * price (currency units)
 *   finalSocPct       — last value of soc_forecast
 *   targetReachedTime — Date (ms) the trajectory first reaches targetSocPct, or null
 * Any KPI that cannot be computed from available data is returned as null.
 *
 * @param {object} state - panel state.
 * @returns {{plannedEnergyKwh:number|null, estimatedCost:number|null, finalSocPct:number|null, targetReachedMs:number|null}}
 */
export function computePlanKpis(state) {
  const liveSoc = state.soc != null ? Number(state.soc) : null;
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const socForecast   = anchorSocForecastAtLive(
    Array.isArray(state.soc_forecast) ? state.soc_forecast : [],
    liveSoc != null && !isNaN(liveSoc) ? liveSoc : null,
  );
  const dtSeconds     = state.update_interval_s || 1800;
  const dtHours       = dtSeconds / 3600;

  let plannedEnergyKwh = null;
  let estimatedCost    = null;
  if (powerForecast.length) {
    plannedEnergyKwh = 0;
    estimatedCost    = 0;
    let anyPrice = false;
    for (let i = 0; i < powerForecast.length; i++) {
      const p = Number(powerForecast[i]);
      if (isNaN(p)) continue;
      const e = p * dtHours;
      plannedEnergyKwh += e;
      const price = Number(priceForecast[i]);
      if (!isNaN(price)) { estimatedCost += e * price; anyPrice = true; }
    }
    if (!anyPrice) estimatedCost = null;
  }

  let finalSocPct = null;
  for (let i = socForecast.length - 1; i >= 0; i--) {
    const s = Number(socForecast[i]);
    if (!isNaN(s)) { finalSocPct = s; break; }
  }

  let targetReachedMs = null;
  const target = state.target_soc_pct;
  if (target != null && socForecast.length) {
    const startMs = forecastAnchorMs(state);
    for (let i = 0; i < socForecast.length; i++) {
      const s = Number(socForecast[i]);
      if (!isNaN(s) && s >= target) { targetReachedMs = startMs + i * dtSeconds * 1000; break; }
    }
  }

  return { plannedEnergyKwh, estimatedCost, finalSocPct, targetReachedMs };
}

/**
 * Daily savings vs charging the same energy at today's average forecast price.
 * Includes session energy/cost so far plus planned charging until local midnight.
 * Never returns a negative value. Returns 0 when there is no energy today but
 * price data exists; returns null when price data is unavailable.
 *
 * @param {object} state - panel state.
 * @param {object} kpis  - computeKpis() output.
 * @returns {number|null}
 */
export function computeDailySavings(state, kpis) {
  if (!state?.has_price_entity) return null;

  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  if (!powerForecast.length || !priceForecast.length) return null;

  const dtSeconds = state.update_interval_s || 1800;
  const dtHours   = dtSeconds / 3600;
  const dtMs      = dtSeconds * 1000;
  const anchorMs  = forecastAnchorMs(state);
  const now       = new Date();
  const endMs     = new Date(
    now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0,
  ).getTime();

  let plannedEnergy = 0;
  let plannedCost   = 0;
  const todayPrices = [];

  for (let i = 0; i < powerForecast.length; i++) {
    const slotStart = anchorMs + i * dtMs;
    if (slotStart >= endMs) break;

    const price = Number(priceForecast[i]);
    if (!isNaN(price)) todayPrices.push(price);

    const p = Number(powerForecast[i]);
    if (isNaN(p) || p <= 0) continue;
    const e = p * dtHours;
    plannedEnergy += e;
    if (!isNaN(price)) plannedCost += e * price;
  }

  const sessionEnergy = kpis?.sessionEnergy != null ? Math.max(0, kpis.sessionEnergy) : 0;
  const sessionCost   = kpis?.sessionCost   != null ? Math.max(0, kpis.sessionCost)   : 0;
  const totalEnergy   = sessionEnergy + plannedEnergy;
  const totalCost     = sessionCost + plannedCost;

  let avgPrice = null;
  if (todayPrices.length) {
    avgPrice = todayPrices.reduce((a, b) => a + b, 0) / todayPrices.length;
  } else if (kpis?.avgForecastPrice != null) {
    avgPrice = kpis.avgForecastPrice;
  }
  if (avgPrice == null) return null;

  if (totalEnergy <= 0.001) return 0;

  return Math.max(0, totalEnergy * avgPrice - totalCost);
}

// ── Unified Overview timeline (history → NOW → forecast) ───────────────────

/**
 * Find the start time (ms) of the cheapest contiguous `slots`-wide price window
 * within `prices`. Scans the forecast for the lowest mean over a sliding window.
 *
 * @param {Array<number>} prices  - forecast prices (per interval).
 * @param {number} dtMs           - interval length in ms.
 * @param {number} nowMs          - forecast start time in ms.
 * @param {number} slots          - window width in intervals (default 3).
 * @returns {number|null} ms of the window start, or null when too few valid prices.
 */
export function cheapestWindowStartMs(prices, dtMs, nowMs, slots = 3) {
  const arr = Array.isArray(prices) ? prices.map(Number) : [];
  if (arr.length < slots) return null;
  let bestIdx = null;
  let bestMean = Infinity;
  for (let i = 0; i + slots <= arr.length; i++) {
    let sum = 0;
    let valid = 0;
    for (let k = 0; k < slots; k++) {
      const v = arr[i + k];
      if (!isNaN(v)) { sum += v; valid++; }
    }
    if (valid === 0) continue;
    const m = sum / valid;
    if (m < bestMean) { bestMean = m; bestIdx = i; }
  }
  return bestIdx == null ? null : nowMs + bestIdx * dtMs;
}

/**
 * Minimal HTML legend for the unified Overview timeline (≤3 items).
 * Swatches are aria-hidden; each colour is paired with a text label.
 */
export function buildTimelineLegend() {
  return `
    <div class="chart-legend">
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--soc" aria-hidden="true"></span>Battery
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--charging" aria-hidden="true"></span>Charging
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--price" aria-hidden="true"></span>Price
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--away" aria-hidden="true"></span>Away
      </span>
    </div>`;
}

/**
 * Map JS Date weekday (Sun=0) to schedule day index (Mon=0 … Sun=6).
 */
export function scheduleDayIndex(date) {
  return (date.getDay() + 6) % 7;
}

/**
 * Combine a calendar date with an "HH:MM" string → epoch ms (local time).
 */
export function combineDateAndTime(date, hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return NaN;
  const parts = hhmm.split(':');
  if (parts.length < 2) return NaN;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return NaN;
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

function _dateStrFromDay(day) {
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');
}

function _scheduleId(sch) {
  return sch.id || sch.schedule_id || null;
}

function _isOccurrenceSkipped(scheduleId, dateStr, globalSkipDates, scheduleSkips) {
  if (globalSkipDates.has(dateStr)) return true;
  if (scheduleId && scheduleSkips.some(
    (s) => s.schedule_id === scheduleId && s.date === dateStr,
  )) {
    return true;
  }
  return false;
}

function _pushAwayWindow(away, day, sch, awayStart, awayEnd, domainStartMs, domainEndMs, DAY_MS) {
  const scheduleId = _scheduleId(sch);
  const startMs = combineDateAndTime(day, awayStart);
  let endMs = combineDateAndTime(day, awayEnd);
  if (isNaN(startMs) || isNaN(endMs)) return;
  if (endMs <= startMs) endMs += DAY_MS;
  const clipStart = Math.max(startMs, domainStartMs);
  const clipEnd = Math.min(endMs, domainEndMs);
  if (clipEnd > clipStart) {
    away.push({ startMs: clipStart, endMs: clipEnd, scheduleId });
  }
}

function _pushDepartureMarker(departures, depMs, targetSoc, scheduleId, domainStartMs, domainEndMs) {
  if (isNaN(depMs) || depMs < domainStartMs || depMs > domainEndMs) return;
  const socPart = targetSoc != null ? ` ${Math.round(targetSoc)}%` : '';
  departures.push({
    ms: depMs,
    label: `Dep ${_timeLabel(depMs)}${socPart}`,
    scheduleId,
  });
}

/**
 * Collect away windows and departure markers overlapping a timeline domain.
 * Supports typed schedules (departure/away), per-schedule skips, and legacy rows.
 *
 * @returns {{
 *   away: Array<{startMs:number,endMs:number,scheduleId?:string}>,
 *   departures: Array<{ms:number,label:string,scheduleId?:string}>
 * }}
 */
export function computeTimelineConstraints(state, domainStartMs, domainEndMs) {
  const away = [];
  const departures = [];
  const schedules = Array.isArray(state.schedules) ? state.schedules : [];
  const globalSkipDates = new Set(
    Array.isArray(state.schedule_skip_dates) ? state.schedule_skip_dates : [],
  );
  const scheduleSkips = Array.isArray(state.schedule_skips) ? state.schedule_skips : [];

  const dayStart = new Date(domainStartMs);
  dayStart.setHours(0, 0, 0, 0);
  const DAY_MS = 86400000;

  for (let dayMs = dayStart.getTime(); dayMs <= domainEndMs; dayMs += DAY_MS) {
    const day = new Date(dayMs);
    const dateStr = _dateStrFromDay(day);
    const weekday = scheduleDayIndex(day);

    for (const sch of schedules) {
      if (sch.enabled === false) continue;
      const scheduleId = _scheduleId(sch);
      if (_isOccurrenceSkipped(scheduleId, dateStr, globalSkipDates, scheduleSkips)) continue;

      const schedType = sch.type;
      const isLegacy = !schedType;

      if (isLegacy) {
        const days = Array.isArray(sch.days) ? sch.days : [];
        if (!days.includes(weekday)) continue;

        if (sch.away_start && sch.away_end) {
          _pushAwayWindow(
            away, day, sch, sch.away_start, sch.away_end,
            domainStartMs, domainEndMs, DAY_MS,
          );
        }
        if (sch.time) {
          const depMs = combineDateAndTime(day, sch.time);
          _pushDepartureMarker(
            departures, depMs, sch.target_soc, scheduleId,
            domainStartMs, domainEndMs,
          );
        }
        continue;
      }

      if (schedType === 'away') {
        const days = Array.isArray(sch.days) ? sch.days : [];
        if (!days.includes(weekday)) continue;
        _pushAwayWindow(
          away, day, sch, sch.away_start, sch.away_end,
          domainStartMs, domainEndMs, DAY_MS,
        );
        continue;
      }

      if (schedType === 'departure') {
        const recurring = sch.recurring !== false;
        if (recurring) {
          const days = Array.isArray(sch.days) ? sch.days : [];
          if (!days.includes(weekday)) continue;
          const depMs = combineDateAndTime(day, sch.time || '07:00');
          _pushDepartureMarker(
            departures, depMs, sch.target_soc, scheduleId,
            domainStartMs, domainEndMs,
          );
        } else {
          const depMs = sch.datetime ? Date.parse(sch.datetime) : NaN;
          if (!isNaN(depMs)) {
            const depDay = new Date(depMs);
            if (_dateStrFromDay(depDay) !== dateStr) continue;
            _pushDepartureMarker(
              departures, depMs, sch.target_soc, scheduleId,
              domainStartMs, domainEndMs,
            );
          }
        }
      }
    }
  }

  const oneOff = state.departure_time ? Date.parse(state.departure_time) : NaN;
  if (!isNaN(oneOff) && oneOff >= domainStartMs && oneOff <= domainEndMs) {
    const label = `Dep ${_timeLabel(oneOff)}`;
    if (!departures.some((d) => Math.abs(d.ms - oneOff) < 60000)) {
      departures.push({ ms: oneOff, label });
    }
  }

  away.sort((a, b) => a.startMs - b.startMs);
  departures.sort((a, b) => a.ms - b.ms);
  return { away, departures };
}

/**
 * Shade charging intervals on a time-based timeline (history + forecast).
 */
function _timelineChargingBands(hist, nowMs, powerForecast, nFc, xOf, xLeft, xRight, yTop, yBottom) {
  const h = yBottom - yTop;
  let svg = '';
  if (hist.length) {
    for (let i = 0; i < hist.length; i++) {
      if (!(hist[i].power > 0.05)) continue;
      const a = xOf(hist[i].ms);
      const b = xOf(i + 1 < hist.length ? hist[i + 1].ms : nowMs);
      const w = b - a;
      if (w <= 0) continue;
      svg += `<rect x="${a.toFixed(1)}" y="${yTop.toFixed(1)}" width="${w.toFixed(1)}"
        height="${h.toFixed(1)}" fill="var(--chart-charging-highlight)" fill-opacity="0.5"/>`;
    }
  }
  const chargeIdx = chargingIndices(powerForecast, nFc);
  svg += buildChargingBands(chargeIdx, xLeft, xRight, yTop, yBottom);
  return svg;
}

/** Away / unavailable windows on a time-based timeline. */
function _timelineAwayBands(constraints, xOf, yTop, yBottom) {
  let svg = '';
  for (const win of constraints.away) {
    const ax = xOf(win.startMs);
    const aw = xOf(win.endMs) - ax;
    if (aw <= 0) continue;
    svg += `<rect x="${ax.toFixed(1)}" y="${yTop.toFixed(1)}" width="${aw.toFixed(1)}"
      height="${(yBottom - yTop).toFixed(1)}" fill="var(--chart-away,#3a3f48)" fill-opacity="0.35"/>`;
  }
  return svg;
}

/**
 * Shared time-axis for stacked overview plots.
 * Tick marks align across price (top) and SoC (bottom); labels render only on SoC.
 */
function _timelineXAxis({
  plotL,
  plotR,
  domainStartMs,
  domainEndMs,
  xOf,
  axisY,
  tickCount,
  withLabels = false,
}) {
  let svg = `<line x1="${plotL}" y1="${axisY.toFixed(1)}" x2="${plotR}" y2="${axisY.toFixed(1)}"
    stroke="${CHART_GRID_COLOR}" stroke-width="1"/>`;
  for (let k = 0; k <= tickCount; k++) {
    const ms = domainStartMs + (k / tickCount) * (domainEndMs - domainStartMs);
    const x = xOf(ms);
    const d = new Date(ms);
    const isMidnight = d.getHours() === 0 && d.getMinutes() === 0;
    const tickLen = withLabels ? 5 : 4;
    svg += `<line x1="${x.toFixed(1)}" y1="${axisY.toFixed(1)}" x2="${x.toFixed(1)}"
      y2="${(axisY + tickLen).toFixed(1)}" stroke="${CHART_TICK_COLOR}" stroke-width="1"/>`;
    if (withLabels) {
      const anchor = k === 0 ? 'start' : k === tickCount ? 'end' : 'middle';
      svg += `<text x="${x.toFixed(1)}" y="${(axisY + 16).toFixed(1)}" font-size="${CHART_FONT.tick}"
        font-family="var(--font-mono)" text-anchor="${anchor}"
        fill="${isMidnight ? 'var(--text-secondary)' : CHART_TICK_COLOR}"
        font-weight="${isMidnight ? '600' : '400'}">${_timeLabel(ms)}</text>`;
    }
  }
  return svg;
}

/** Departure vertical markers shared across stacked timeline plots. */
function _timelineDepartureMarkers(constraints, xOf, nowX, plotL, plotR, yTop, yBottom, { labels = false } = {}) {
  let svg = '';
  for (const dep of constraints.departures) {
    const dx = xOf(dep.ms);
    if (dx < plotL || dx > plotR) continue;
    svg += `<line x1="${dx.toFixed(1)}" y1="${yTop.toFixed(1)}" x2="${dx.toFixed(1)}" y2="${yBottom.toFixed(1)}"
      stroke="var(--text-secondary)" stroke-width="1" stroke-dasharray="2,3" opacity="0.75"/>`;
    if (labels && Math.abs(dx - nowX) >= 28) {
      const labelY = Math.max(yTop + 2, 16);
      svg += `<text x="${dx.toFixed(1)}" y="${labelY.toFixed(1)}" font-size="${CHART_FONT.now}"
        fill="var(--text-secondary)" text-anchor="middle">${dep.label}</text>`;
    }
  }
  return svg;
}

/**
 * Build the unified Overview timeline as stacked price + SoC plots on one
 * continuous time axis: recent history left of a NOW divider, the forecast
 * plan to its right. Charging bands and vertical markers are drawn in both
 * plots so the cheapest-price windows align with charging periods.
 *
 * Feature-detects `state.history`: when absent (e.g. the Node harness), the
 * domain starts at NOW (forecast-only, NOW at the left edge).
 *
 * @param {object} state
 * @param {object} kpis  - computeKpis(state)
 * @param {object} plan  - computePlanKpis(state)
 * @returns {string} HTML string.
 */
export function buildUnifiedTimeline(state, kpis, plan) {
  const horizon       = state.horizon || 24;
  const liveSoc       = kpis.socPct;
  const socForecast   = anchorSocForecastAtLive(
    Array.isArray(state.soc_forecast) ? state.soc_forecast : [],
    liveSoc,
  );
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtMs          = (state.update_interval_s || 1800) * 1000;
  const nowMs         = Date.now();
  // Forecast index 0 sits at the backend's fixed grid boundary, not at the
  // real "now" — they can differ by up to one interval right after a
  // restart. History/NOW-marker placement stays on nowMs; forecast index
  // → time conversions use planStartMs.
  const planStartMs   = forecastAnchorMs(state);

  const nFc = Math.min(
    horizon,
    Math.max(socForecast.length, priceForecast.length, powerForecast.length, 1),
  );

  // No forecast at all → muted placeholder (mirrors buildPlanForecastCharts).
  if (socForecast.length === 0 && priceForecast.length === 0 && powerForecast.length === 0) {
    return '<p class="ov-empty">No forecast data yet. Waiting for the next update cycle…</p>';
  }

  const forecastEndMs = planStartMs + nFc * dtMs;

  // ── History (feature-detected) ─────────────────────────────────────────
  const HIST_CAP_MS = 6 * 3600 * 1000;
  let hist = Array.isArray(state.history)
    ? state.history
        .map(h => ({
          ms: Date.parse(h.t),
          soc: Number(h.soc),
          power: Number(h.power),
          price: h.price == null ? NaN : Number(h.price),
          conn: !!h.car_connected,
        }))
        .filter(h => !isNaN(h.ms) && h.ms <= nowMs)
        .sort((a, b) => a.ms - b.ms)
    : [];
  const histStartMs = hist.length ? Math.max(hist[0].ms, nowMs - HIST_CAP_MS) : nowMs;
  hist = hist.filter(h => h.ms >= histStartMs);
  hist = bridgeHistoryToLiveSoc(
    hist,
    nowMs,
    liveSoc,
    Number(state.optimal_power ?? 0),
    Boolean(state.plugged_in ?? state.car_connected),
  );

  const domainStartMs = hist.length ? histStartMs : Math.min(nowMs, planStartMs);
  const domainEndMs   = forecastEndMs;

  // ── Shared geometry (both plots use the same x mapping) ────────────────
  const W = 620, padL = 44, padR = 48;
  const plotL = padL, plotR = W - padR;
  const span = (domainEndMs - domainStartMs) || 1;
  function xOf(ms) {
    return plotL + ((ms - domainStartMs) / span) * (plotR - plotL);
  }
  const nowX = xOf(nowMs);
  const xLeft  = (i) => xOf(planStartMs + i * dtMs);
  const xRight = (i) => xOf(planStartMs + (i + 1) * dtMs);

  const minSoc    = state.min_soc_pct ?? 20;
  const targetSoc = state.target_soc_pct ?? 80;
  const currency  = currencySymbol(state);

  const constraints = computeTimelineConstraints(state, domainStartMs, domainEndMs);
  const xTickCount = (typeof window !== 'undefined' && window.innerWidth && window.innerWidth < 600) ? 4 : 5;

  // ── Price scaling (include current + recorded historical prices) ───────
  // The y-axis, zone bands and average must span every drawn price so the
  // historical line (left of NOW) stays inside the plot, not clipped above it.
  const prices      = priceForecast.slice(0, nFc).map(Number);
  const validPrices = prices.filter(v => !isNaN(v));
  const priceNowVal = Number(state.price_now ?? kpis.priceNow);
  if (!isNaN(priceNowVal)) validPrices.push(priceNowVal);
  for (const h of hist) {
    if (!isNaN(h.price)) validPrices.push(h.price);
  }
  const hasPrice = validPrices.length > 0 && Boolean(state.has_price_entity ?? true);
  const zones    = hasPrice ? priceZoneThresholds(validPrices) : null;
  const pMax     = zones?.chartMax ?? 0.5;
  const lo       = zones?.lo ?? 0;
  const hi       = zones?.hi ?? 0;
  const avgPrice = validPrices.length ? validPrices.reduce((a, b) => a + b, 0) / validPrices.length : 0;

  // ── Chart 1: Price (top) ───────────────────────────────────────────────
  const PH = 154, pPadT = 14, pPadB = 10;
  const pChartH = PH - pPadT - pPadB;
  const pPlotB = pPadT + pChartH;
  const priceClipId = 'ovPriceClip';

  function priceY(p) {
    return pPadT + pChartH - (Math.max(0, p) / (pMax || 1)) * pChartH;
  }

  const priceClipDef = `
    <defs>
      <clipPath id="${priceClipId}">
        <rect x="${plotL}" y="${pPadT}" width="${(plotR - plotL).toFixed(1)}" height="${pChartH.toFixed(1)}"/>
      </clipPath>
    </defs>`;

  const zoneBg = zones
    ? buildPriceZoneBackground(plotL, plotR, pPadT, pChartH, priceY, lo, hi)
    : '';

  let cheapestRect = '';
  if (hasPrice && prices.filter(v => !isNaN(v)).length >= 3) {
    const bestMs = cheapestWindowStartMs(prices, dtMs, planStartMs, 3);
    if (bestMs != null) {
      const bestIdx = Math.round((bestMs - planStartMs) / dtMs);
      const rx = xOf(planStartMs + bestIdx * dtMs);
      const rw = xOf(planStartMs + (bestIdx + 3) * dtMs) - rx;
      cheapestRect = `
        <rect x="${rx.toFixed(1)}" y="${pPadT.toFixed(1)}" width="${Math.max(0, rw).toFixed(1)}"
              height="${pChartH.toFixed(1)}" fill="var(--chart-zone-cheap)" fill-opacity="0.45"/>`;
    }
  }

  const priceCharging = _timelineChargingBands(
    hist, nowMs, powerForecast, nFc, xOf, xLeft, xRight, pPadT, pPlotB,
  );
  const priceAway = _timelineAwayBands(constraints, xOf, pPadT, pPlotB);
  const priceLine = hasPrice
    ? buildPriceStepLine(prices, xLeft, xRight, priceY, nFc)
    : '';
  const histPriceLine = hasPrice
    ? buildHistoryPriceStepLine(hist, nowMs, xOf, priceY)
    : '';

  let priceYTicks = '';
  const priceTickCount = 3;
  for (let t = 0; t <= priceTickCount; t++) {
    const val = (t / priceTickCount) * pMax;
    const y = priceY(val);
    priceYTicks += `
      <line x1="${plotL}" y1="${y.toFixed(1)}" x2="${plotR}" y2="${y.toFixed(1)}"
            stroke="var(--border)" stroke-width="1" opacity="0.18"/>
      <text x="${(plotR + 4).toFixed(1)}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
            font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}"
            text-anchor="start" dominant-baseline="middle">${val.toFixed(2)}</text>`;
  }

  const avgY = priceY(avgPrice);
  const avgLine = validPrices.length
    ? `<line x1="${plotL}" y1="${avgY.toFixed(1)}" x2="${plotR}" y2="${avgY.toFixed(1)}"
         stroke="var(--text-secondary,#9aa0a8)" stroke-width="1" stroke-dasharray="3,3" opacity="0.5"/>
       <text x="${(plotR - 2).toFixed(1)}" y="${(avgY - 4).toFixed(1)}" font-size="${CHART_FONT.small}"
             fill="${CHART_TICK_COLOR}" text-anchor="end">avg</text>`
    : '';

  const priceNowMarker = buildNowMarker({
    nowX, yTop: pPadT, yBottom: pPlotB, xMin: plotL, xMax: plotR,
  });
  const priceDepMarkers = _timelineDepartureMarkers(
    constraints, xOf, nowX, plotL, plotR, pPadT, pPlotB, { labels: true },
  );

  let cheapestLabel = '';
  if (hasPrice && prices.filter(v => !isNaN(v)).length >= 3) {
    const bestMs = cheapestWindowStartMs(prices, dtMs, planStartMs, 3);
    if (bestMs != null) {
      const rx = xOf(bestMs);
      const labelX = Math.min(Math.max(rx + 4, plotL + 2), plotR - 52);
      cheapestLabel = `<text x="${labelX.toFixed(1)}" y="${(pPadT + 10).toFixed(1)}" font-size="${CHART_FONT.now}"
        fill="var(--status-green)" text-anchor="start">Cheapest</text>`;
    }
  }

  const priceNowDot = !isNaN(priceNowVal)
    ? `<circle cx="${plotR.toFixed(1)}" cy="${priceY(priceNowVal).toFixed(1)}" r="2.5"
         fill="var(--chart-price-line,#8fb8ad)"/>`
    : '';

  const priceXAxis = _timelineXAxis({
    plotL, plotR, domainStartMs, domainEndMs, xOf,
    axisY: pPlotB, tickCount: xTickCount, withLabels: false,
  });

  const priceLayers = `
    <g clip-path="url(#${priceClipId})">
      ${priceAway}${zoneBg}${cheapestRect}${priceCharging}
    </g>
    ${priceYTicks}${priceNowMarker}${priceDepMarkers}${avgLine}${histPriceLine}${priceLine}${priceNowDot}${cheapestLabel}${priceXAxis}`;

  const pricePlotSvg = hasPrice
    ? `<svg class="chart-svg chart-svg--price ov-timeline-price" viewBox="0 0 ${W} ${PH}"
           xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
           style="width:100%;height:auto;max-height:${PH}px;display:block;overflow:visible;">
        ${priceClipDef}${priceLayers}
      </svg>`
    : '';

  // ── Chart 2: SoC (bottom) ─────────────────────────────────────────────
  const SH = 192, sPadT = 4, sPadB = 20;
  const sChartH = SH - sPadT - sPadB;
  const sPlotB = sPadT + sChartH;
  const socClipId = 'ovSocClip';

  function socY(pct) {
    return sPadT + sChartH - (Math.max(0, Math.min(100, pct)) / 100) * sChartH;
  }

  const socClipDef = `
    <defs>
      <clipPath id="${socClipId}">
        <rect x="${plotL}" y="${sPadT}" width="${(plotR - plotL).toFixed(1)}" height="${sChartH.toFixed(1)}"/>
      </clipPath>
    </defs>`;

  const socCharging = _timelineChargingBands(
    hist, nowMs, powerForecast, nFc, xOf, xLeft, xRight, sPadT, sPlotB,
  );
  const socAway = _timelineAwayBands(constraints, xOf, sPadT, sPlotB);

  const tickValues = [...new Set([0, minSoc, targetSoc, 100])].sort((a, b) => a - b);
  let socGridlines = '';
  for (const pct of tickValues) {
    const y = socY(pct);
    socGridlines += `<line x1="${plotL}" y1="${y.toFixed(1)}" x2="${plotR}" y2="${y.toFixed(1)}"
      stroke="var(--border)" stroke-width="1" opacity="0.35"/>`;
    if (pct === 0 || pct === 100) {
      socGridlines += `<text x="${(plotL - 6).toFixed(1)}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
        font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}" text-anchor="end"
        dominant-baseline="middle">${Math.round(pct)}%</text>`;
    }
  }

  const minY = socY(minSoc), tgtY = socY(targetSoc);
  const refLines = `
    <line x1="${plotL}" y1="${tgtY.toFixed(1)}" x2="${plotR}" y2="${tgtY.toFixed(1)}"
          stroke="var(--warning)" stroke-width="1.75" stroke-dasharray="5,4"/>
    <text x="${(plotL - 6).toFixed(1)}" y="${tgtY.toFixed(1)}" font-size="${CHART_FONT.axis}"
          fill="var(--warning)" text-anchor="end" dominant-baseline="middle">Target ${Math.round(targetSoc)}%</text>
    <line x1="${plotL}" y1="${minY.toFixed(1)}" x2="${plotR}" y2="${minY.toFixed(1)}"
          stroke="var(--alarm)" stroke-width="1.75" stroke-dasharray="5,4"/>
    <text x="${(plotL - 6).toFixed(1)}" y="${minY.toFixed(1)}" font-size="${CHART_FONT.axis}"
          fill="var(--alarm)" text-anchor="end" dominant-baseline="middle">Min ${Math.round(minSoc)}%</text>`;

  const socNowMarker = buildNowMarker({
    nowX, yTop: sPadT, yBottom: sPlotB, xMin: plotL, xMax: plotR,
  });
  const socDepMarkers = _timelineDepartureMarkers(
    constraints, xOf, nowX, plotL, plotR, sPadT, sPlotB,
  );

  let socLines = '';
  const histPts = hist
    .filter(h => !isNaN(h.soc))
    .map(h => `${xOf(h.ms).toFixed(1)},${socY(h.soc).toFixed(1)}`);
  const hasHist = histPts.length >= 2;
  if (hasHist) {
    socLines += `<polyline points="${histPts.join(' ')}" fill="none"
      stroke="var(--chart-soc)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  const fcPts = [];
  for (let i = 0; i < nFc; i++) {
    const s = Number(socForecast[i]);
    if (!isNaN(s)) fcPts.push(`${xOf(planStartMs + i * dtMs).toFixed(1)},${socY(s).toFixed(1)}`);
  }
  if (fcPts.length >= 2) {
    const firstX = xOf(planStartMs);
    const lastMs = planStartMs + (fcPts.length - 1) * dtMs;
    const lastX  = xOf(lastMs);
    socLines += `<polygon points="${firstX.toFixed(1)},${sPlotB.toFixed(1)} ${fcPts.join(' ')} ${lastX.toFixed(1)},${sPlotB.toFixed(1)}"
      fill="var(--chart-soc)" fill-opacity="0.10" stroke="none"/>`;
    const dash = hasHist ? ' stroke-dasharray="2,3" stroke-opacity="0.85"' : '';
    socLines += `<polyline points="${fcPts.join(' ')}" fill="none"
      stroke="var(--chart-soc)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"${dash}/>`;
  }

  let callout = '';
  if (plan && plan.targetReachedMs != null
      && plan.targetReachedMs >= nowMs && plan.targetReachedMs <= domainEndMs
      && liveSoc != null) {
    const cx = xOf(plan.targetReachedMs);
    const cy = socY(targetSoc);
    const anchor = cx > (plotL + plotR) * 0.72 ? 'end' : 'start';
    const tx = anchor === 'end'
      ? Math.min(cx - 6, plotR - 4)
      : Math.max(cx + 6, plotL + 4);
    const ty = Math.max(cy - 6, sPadT + 10);
    const label = `▲ ${Math.round(targetSoc)}% by ${_timeLabel(plan.targetReachedMs)}`;
    callout = `
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3" fill="var(--accent)"/>
      <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" font-size="${CHART_FONT.axis}"
            fill="var(--accent)" text-anchor="${anchor}">${label}</text>`;
  }

  const socXAxis = _timelineXAxis({
    plotL, plotR, domainStartMs, domainEndMs, xOf,
    axisY: sPlotB, tickCount: xTickCount, withLabels: true,
  });

  const socLayers = `
    <g clip-path="url(#${socClipId})">
      ${socAway}${socCharging}
    </g>
    ${socGridlines}${socNowMarker}${socDepMarkers}${refLines}${socLines}${callout}${socXAxis}`;

  const socPlotSvg = `<svg class="chart-svg chart-svg--soc ov-timeline-soc" viewBox="0 0 ${W} ${SH}"
           xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
           style="width:100%;height:auto;max-height:${SH}px;display:block;overflow:visible;">
        ${socClipDef}${socLayers}
      </svg>`;

  const timelinePanel = hasPrice
    ? `
    <div class="ov-timeline-panel">
      <div class="ov-timeline-headers">
        <div class="chart-mini__header ov-timeline-header ov-timeline-header--price">
          <span class="chart-mini__title">Price</span>
          <span class="chart-mini__subtitle">${currency}/kWh</span>
        </div>
        <div class="chart-mini__header ov-timeline-header ov-timeline-header--soc">
          <span class="chart-mini__title">Battery Level</span>
          <span class="chart-mini__subtitle">SoC</span>
        </div>
      </div>
      <div class="ov-timeline-plots">
        ${pricePlotSvg}
        ${socPlotSvg}
      </div>
    </div>`
    : `
    <div class="chart-mini chart-mini--soc">
      <div class="chart-mini__header">
        <span class="chart-mini__title">Battery Level</span>
        <span class="chart-mini__subtitle">SoC</span>
      </div>
      ${socPlotSvg}
    </div>`;

  // ── Accessibility summary ──────────────────────────────────────────────
  const clauses = [];
  if (liveSoc != null) clauses.push(`Battery ${Math.round(liveSoc)}% now`);
  if (plan && plan.targetReachedMs != null) {
    clauses.push(`charging plan reaches ${Math.round(targetSoc)}% by ${_timeLabel(plan.targetReachedMs)}`);
  }
  if (hasPrice && validPrices.length >= 3) {
    const bestMs = cheapestWindowStartMs(prices, dtMs, planStartMs, 3);
    if (bestMs != null) clauses.push(`cheapest window around ${_timeLabel(bestMs)}`);
  }
  if (plan && plan.plannedEnergyKwh != null && plan.plannedEnergyKwh > 0) {
    const costStr = plan.estimatedCost != null ? ` for ~${plan.estimatedCost.toFixed(2)}` : '';
    clauses.push(`${plan.plannedEnergyKwh.toFixed(1)} kWh planned${costStr}`);
  }
  const summary = (clauses.join('; ') || 'Charging plan timeline') + '.';

  return `
    <div class="chart-stack ov-timeline-stack" role="img" aria-label="${_escAttr(summary)}">
      ${timelinePanel}
      <p class="ov-sr-summary">${summary}</p>
    </div>`;
}

/** HH:MM label for a ms timestamp (24h). */
function _timeLabel(ms) {
  return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Escape a string for use inside an HTML attribute (aria-label). */
function _escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
