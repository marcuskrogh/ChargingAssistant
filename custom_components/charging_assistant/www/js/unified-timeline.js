/**
 * unified-timeline.js — unified history→NOW→forecast timeline renderer.
 */

import { currencySymbol, forecastAnchorMs } from './utils.js';
import {
  CHART_BASE_W,
  CHART_FONT,
  CHART_GRID_COLOR,
  CHART_TICK_COLOR,
  anchorSocForecastAtLive,
  bridgeHistoryToLiveSoc,
  buildHistoryPriceStepLine,
  buildNowMarker,
  buildPriceStepLine,
  buildPriceZoneBackground,
  chargingIndices,
  chartTimeLabel,
  escAttr,
  forecastCapSteps,
  priceZoneThresholds,
  trimLeadingSocOutliers,
} from './chart-primitives.js';
import { computeTimelineConstraints } from './timeline-constraints.js';
import { cheapestWindowStartMs, computePlanKpis } from './plan-kpis.js';

/**
 * Shade charging intervals on a time-based timeline (history + forecast).
 *
 * History and forecast spans are collected in pixel space and merged before
 * drawing: the current interval can be covered by BOTH the recorded history
 * and the plan's first slot, and adjacent forecast slots share exact edges,
 * so drawing them as individual rects stacks translucent fills into visibly
 * darker patches. One rect per merged span keeps the shading uniform.
 */
function _timelineChargingBands(hist, nowMs, powerForecast, nFc, xOf, xLeft, xRight, yTop, yBottom) {
  const spans = [];
  for (let i = 0; i < hist.length; i++) {
    if (!(hist[i].power > 0.05)) continue;
    const a = xOf(hist[i].ms);
    const b = xOf(i + 1 < hist.length ? hist[i + 1].ms : nowMs);
    if (b > a) spans.push([a, b]);
  }
  for (const i of chargingIndices(powerForecast, nFc)) {
    const a = xLeft(i);
    const b = xRight(i);
    if (b > a) spans.push([a, b]);
  }
  if (!spans.length) return '';

  spans.sort((p, q) => p[0] - q[0]);
  const merged = [spans[0].slice()];
  for (let k = 1; k < spans.length; k++) {
    const last = merged[merged.length - 1];
    if (spans[k][0] <= last[1] + 0.75) last[1] = Math.max(last[1], spans[k][1]);
    else merged.push(spans[k].slice());
  }

  const h = yBottom - yTop;
  return merged.map(([a, b]) => `<rect x="${a.toFixed(1)}" y="${yTop.toFixed(1)}"
      width="${(b - a).toFixed(1)}" height="${h.toFixed(1)}"
      fill="var(--chart-charging-highlight)"/>`).join('');
}

/** Away / unavailable windows on a time-based timeline. */
function _timelineAwayBands(constraints, xOf, yTop, yBottom) {
  let svg = '';
  for (const win of constraints.away) {
    const ax = xOf(win.startMs);
    const aw = xOf(win.endMs) - ax;
    if (aw <= 0) continue;
    // Use --chart-away / --chart-away-stroke (indigo, shared with Schedule
    // Gantt). Do not fall back to #3a3f48 — that colour matches the dark
    // chart background and made away bands invisible.
    svg += `<rect class="chart-away-band" x="${ax.toFixed(1)}" y="${yTop.toFixed(1)}" width="${aw.toFixed(1)}"
      height="${(yBottom - yTop).toFixed(1)}"
      fill="var(--chart-away)" stroke="var(--chart-away-stroke)" stroke-width="1"/>`;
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
        font-weight="${isMidnight ? '600' : '400'}">${chartTimeLabel(ms)}</text>`;
    }
  }
  return svg;
}

/** Departure vertical markers shared across stacked timeline plots. */
function _timelineDepartureMarkers(constraints, xOf, plotL, plotR, yTop, yBottom) {
  let svg = '';
  for (const dep of constraints.departures) {
    const dx = xOf(dep.ms);
    if (dx < plotL || dx > plotR) continue;
    svg += `<line x1="${dx.toFixed(1)}" y1="${yTop.toFixed(1)}" x2="${dx.toFixed(1)}" y2="${yBottom.toFixed(1)}"
      stroke="var(--text-secondary)" stroke-width="1" stroke-dasharray="2,3" opacity="0.75"/>`;
  }
  return svg;
}

/**
 * Build the unified timeline as stacked price + SoC plots on one continuous
 * time axis: recent history left of a NOW divider, the forecast plan to its
 * right. Charging bands and vertical markers are drawn in both plots so the
 * cheapest-price windows align with charging periods.
 *
 * This is THE plot renderer for every page that shows the plan — Overview,
 * Tuning ("effect on plan") and Price Forecast all call it, so any design
 * change made here applies everywhere at once. Options:
 *   plots        - 'both' (default: price + SoC) or 'price' (price plot only,
 *                  with its own labelled time axis — Price Forecast page).
 *   idPrefix     - clip-path id prefix; give each page a unique one.
 *   emptyMessage - text shown when no forecast data exists yet.
 *
 * `kpis`/`plan` (Overview's computeKpis/computePlanKpis outputs) are derived
 * from `state` when not supplied, so other pages can call with just (state).
 *
 * Feature-detects `state.history`: when absent (e.g. the Node harness), the
 * domain starts at NOW (forecast-only, NOW at the left edge).
 *
 * @param {object} state
 * @param {object|null} kpis  - computeKpis(state)
 * @param {object|null} plan  - computePlanKpis(state)
 * @param {object} [opts]
 * @returns {string} HTML string.
 */
export function buildUnifiedTimeline(state, kpis = null, plan = null, opts = {}) {
  const {
    plots = 'both',
    idPrefix = 'ov',
    emptyMessage = 'No forecast data yet. Waiting for the next update cycle…',
    chartW = CHART_BASE_W,
  } = opts;
  const priceOnly = plots === 'price';
  if (!kpis) {
    const s = Number(state.soc);
    const p = Number(state.price_now);
    kpis = { socPct: isNaN(s) ? null : s, priceNow: p };
  }
  if (!plan) plan = computePlanKpis(state);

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

  // Forecast window: bounded by the controller horizon AND the configured
  // plot_forecast_hours display window (Configuration → Display & Plots).
  const nFc = Math.min(
    horizon,
    forecastCapSteps(state.plot_forecast_hours, dtMs),
    Math.max(socForecast.length, priceForecast.length, powerForecast.length, 1),
  );

  // No forecast at all → muted placeholder.
  if (socForecast.length === 0 && priceForecast.length === 0 && powerForecast.length === 0) {
    return `<p class="ov-empty">${emptyMessage}</p>`;
  }

  const forecastEndMs = planStartMs + nFc * dtMs;

  // ── History (feature-detected) ─────────────────────────────────────────
  // Window from the configured plot_history_hours (Configuration → Display &
  // Plots); falls back to the previous fixed 6 h cap when unset.
  const histHours = Number(state.plot_history_hours);
  const HIST_CAP_MS = (histHours > 0 ? histHours : 6) * 3600 * 1000;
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
  hist = trimLeadingSocOutliers(hist, liveSoc);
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
  const W = Math.max(280, Math.round(chartW)), padL = 44, padR = 14;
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
  // Standalone (price-only) mode is taller and reserves bottom padding for
  // its own time-axis labels; in stacked mode the SoC plot carries them.
  const PH = priceOnly ? 240 : 154, pPadT = 14, pPadB = priceOnly ? 26 : 10;
  const pChartH = PH - pPadT - pPadB;
  const pPlotB = pPadT + pChartH;
  const priceClipId = `${idPrefix}PriceClip`;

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

  const priceCharging = _timelineChargingBands(
    hist, nowMs, powerForecast, nFc, xOf, xLeft, xRight, pPadT, pPlotB,
  );
  const priceAway = _timelineAwayBands(constraints, xOf, pPadT, pPlotB);
  const priceLine = hasPrice
    ? buildPriceStepLine(prices, xLeft, xRight, priceY, nFc, 2.5)
    : '';
  const histPriceLine = hasPrice
    ? buildHistoryPriceStepLine(hist, nowMs, xOf, priceY, 2.5)
    : '';

  let priceYTicks = '';
  const priceTickCount = 5;
  for (let t = 0; t <= priceTickCount; t++) {
    const val = (t / priceTickCount) * pMax;
    const y = priceY(val);
    priceYTicks += `
      <line x1="${plotL}" y1="${y.toFixed(1)}" x2="${plotR}" y2="${y.toFixed(1)}"
            stroke="${CHART_GRID_COLOR}" stroke-width="1" opacity="0.15"/>
      <text x="${(plotL - 6).toFixed(1)}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
            font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}"
            text-anchor="end" dominant-baseline="middle">${val.toFixed(2)}</text>`;
  }

  const avgY = priceY(avgPrice);
  const avgLine = validPrices.length
    ? `<line x1="${plotL}" y1="${avgY.toFixed(1)}" x2="${plotR}" y2="${avgY.toFixed(1)}"
         stroke="var(--text-secondary,#9aa0a8)" stroke-width="1" stroke-dasharray="3,3" opacity="0.5"/>`
    : '';

  // Label only on the top plot; the SoC plot below shares the same x position
  // so repeating "NOW" there would be noise (and sPadT leaves no headroom).
  const priceNowMarker = buildNowMarker({
    nowX, yTop: pPadT, yBottom: pPlotB, xMin: plotL, xMax: plotR,
  });
  const priceDepMarkers = _timelineDepartureMarkers(
    constraints, xOf, plotL, plotR, pPadT, pPlotB,
  );

  const priceXAxis = _timelineXAxis({
    plotL, plotR, domainStartMs, domainEndMs, xOf,
    axisY: pPlotB, tickCount: xTickCount, withLabels: priceOnly,
  });

  // Away above translucent zone backgrounds so indigo shading stays visible.
  const priceLayers = `
    <g clip-path="url(#${priceClipId})">
      ${zoneBg}${priceAway}${priceCharging}
    </g>
    ${priceYTicks}${priceNowMarker}${priceDepMarkers}${avgLine}${histPriceLine}${priceLine}${priceXAxis}`;

  const pricePlotSvg = hasPrice
    ? `<svg class="chart-svg chart-svg--price ov-timeline-price" viewBox="0 0 ${W} ${PH}"
           xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
           style="height:${PH}px">
        ${priceClipDef}${priceLayers}
      </svg>`
    : '';

  // ── Chart 2: SoC (bottom) — skipped entirely in price-only mode ───────
  let socPlotSvg = '';
  if (!priceOnly) {
  const SH = 192, sPadT = 4, sPadB = 20;
  const sChartH = SH - sPadT - sPadB;
  const sPlotB = sPadT + sChartH;
  const socClipId = `${idPrefix}SocClip`;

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

  const minY = socY(minSoc), tgtY = socY(targetSoc);

  // Region below the minimum is shaded (same subtle red as the price plot's
  // expensive zone) instead of drawing a reference line for it.
  const belowMinShade = `<rect x="${plotL}" y="${minY.toFixed(1)}" width="${(plotR - plotL).toFixed(1)}"
    height="${(sPlotB - minY).toFixed(1)}" fill="var(--chart-zone-expensive)"/>`;

  let socGridlines = '';
  const socTickCount = 10;
  for (let t = 0; t <= socTickCount; t++) {
    const pct = (t / socTickCount) * 100;
    const y = socY(pct);
    socGridlines += `
      <line x1="${plotL}" y1="${y.toFixed(1)}" x2="${plotR}" y2="${y.toFixed(1)}"
            stroke="${CHART_GRID_COLOR}" stroke-width="1" opacity="0.15"/>
      <text x="${(plotL - 6).toFixed(1)}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
            font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}" text-anchor="end"
            dominant-baseline="middle">${Math.round(pct)}</text>`;
  }

  // Target stays a dashed reference line (teal); minimum has no line of its own.
  const refLines = `
    <line x1="${plotL}" y1="${tgtY.toFixed(1)}" x2="${plotR}" y2="${tgtY.toFixed(1)}"
          stroke="var(--accent)" stroke-width="1.75" stroke-dasharray="5,4"/>`;

  const socNowMarker = buildNowMarker({
    nowX, yTop: sPadT, yBottom: sPlotB, xMin: plotL, xMax: plotR, showLabel: false,
  });
  const socDepMarkers = _timelineDepartureMarkers(
    constraints, xOf, plotL, plotR, sPadT, sPlotB,
  );

  let socLines = '';
  const histPts = hist
    .filter(h => !isNaN(h.soc))
    .map(h => `${xOf(h.ms).toFixed(1)},${socY(h.soc).toFixed(1)}`);
  const hasHist = histPts.length >= 2;
  if (hasHist) {
    socLines += `<polyline points="${histPts.join(' ')}" fill="none"
      stroke="var(--chart-soc)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  const fcPts = [];
  const fcStartIdx = hasHist ? Math.max(0, Math.ceil((nowMs - planStartMs) / dtMs)) : 0;
  for (let i = fcStartIdx; i < nFc; i++) {
    const s = Number(socForecast[i]);
    if (!isNaN(s)) fcPts.push(`${xOf(planStartMs + i * dtMs).toFixed(1)},${socY(s).toFixed(1)}`);
  }
  if (fcPts.length >= 2) {
    const dash = hasHist ? ' stroke-dasharray="2,3" stroke-opacity="0.85"' : '';
    socLines += `<polyline points="${fcPts.join(' ')}" fill="none"
      stroke="var(--chart-soc)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"${dash}/>`;
  }

  const socXAxis = _timelineXAxis({
    plotL, plotR, domainStartMs, domainEndMs, xOf,
    axisY: sPlotB, tickCount: xTickCount, withLabels: true,
  });

  const socLayers = `
    <g clip-path="url(#${socClipId})">
      ${belowMinShade}${socAway}${socCharging}
    </g>
    ${socGridlines}${socNowMarker}${socDepMarkers}${refLines}${socLines}${socXAxis}`;

  socPlotSvg = `<svg class="chart-svg chart-svg--soc ov-timeline-soc" viewBox="0 0 ${W} ${SH}"
           xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
           style="height:${SH}px">
        ${socClipDef}${socLayers}
      </svg>`;
  }

  const priceHeader = `
      <div class="chart-mini__header ov-timeline-header ov-timeline-header--price">
        <span class="chart-mini__title">Price</span>
        <span class="chart-mini__subtitle">${currency}/kWh</span>
      </div>`;

  const timelinePanel = priceOnly
    ? (hasPrice
      ? `
    <div class="ov-timeline-panel">
      ${priceHeader}
      ${pricePlotSvg}
    </div>`
      : '<p class="ov-empty">No price data.</p>')
    : hasPrice
    ? `
    <div class="ov-timeline-panel">
      ${priceHeader}
      ${pricePlotSvg}
      <div class="chart-mini__header ov-timeline-header ov-timeline-header--soc">
        <span class="chart-mini__title">Battery Level</span>
        <span class="chart-mini__subtitle">% SoC</span>
      </div>
      ${socPlotSvg}
    </div>`
    : `
    <div class="chart-mini chart-mini--soc">
      <div class="chart-mini__header">
        <span class="chart-mini__title">Battery Level</span>
        <span class="chart-mini__subtitle">% SoC</span>
      </div>
      ${socPlotSvg}
    </div>`;

  // ── Accessibility summary ──────────────────────────────────────────────
  const clauses = [];
  if (liveSoc != null) clauses.push(`Battery ${Math.round(liveSoc)}% now`);
  if (plan && plan.targetReachedMs != null) {
    clauses.push(`charging plan reaches ${Math.round(targetSoc)}% by ${chartTimeLabel(plan.targetReachedMs)}`);
  }
  if (hasPrice && validPrices.length >= 3) {
    const bestMs = cheapestWindowStartMs(prices, dtMs, planStartMs, 3);
    if (bestMs != null) clauses.push(`cheapest window around ${chartTimeLabel(bestMs)}`);
  }
  if (plan && plan.plannedEnergyKwh != null && plan.plannedEnergyKwh > 0) {
    const costStr = plan.estimatedCost != null ? ` for ~${plan.estimatedCost.toFixed(2)}` : '';
    clauses.push(`${plan.plannedEnergyKwh.toFixed(1)} kWh planned${costStr}`);
  }
  const summary = (clauses.join('; ') || 'Charging plan timeline') + '.';

  return `
    <div class="chart-stack ov-timeline-stack" role="img" aria-label="${escAttr(summary)}">
      ${timelinePanel}
      <p class="ov-sr-summary">${summary}</p>
    </div>`;
}