/**
 * price-bar-chart.js — Price Forecast page bar-chart renderer.
 *
 * Replaces the shared step-line price plot (buildUnifiedTimeline in
 * price-only mode) with a dedicated bar instrument: one flat bar per
 * forecast step, bars inside planned charging windows highlighted in the
 * accent colour, a NOW marker, a cheapest-window underline + label, and a
 * light y/x grid. The bar/gridline/NOW-marker/cheapest-window structure
 * follows the VECTOR design-language mockup's renderPriceBars()
 * (Docs/design-language/mockups/vector-charts.js, redesign branch — read
 * for geometry ideas only) but every colour here is drawn from the existing
 * industrial.css tokens, not the VECTOR palette.
 */
import { forecastAnchorMs } from './utils.js';
import {
  CHART_BASE_W,
  CHART_FONT,
  CHART_GRID_COLOR,
  CHART_TICK_COLOR,
  buildNowMarker,
  chargingIndices,
  chartTimeLabel,
  computeNowX,
  escAttr,
  forecastCapSteps,
} from './chart-primitives.js';
import { cheapestWindowIndex } from './plan-kpis.js';

const FOUR_HOURS_MS = 4 * 3600 * 1000;

/**
 * Build the Price Forecast page's bar chart.
 *
 * @param {object} state
 * @param {object} [opts]
 * @param {number} [opts.chartW] - measured pixel width (paintResponsiveTimeline).
 * @param {number|null} [opts.cheapestStartMs] - ms of the cheapest-window
 *   start, as already computed by the page (keeps the "Cheapest Window" KPI
 *   card and this chart's underline in agreement). When omitted, the window
 *   is recomputed internally over the displayed steps.
 * @returns {string} HTML string.
 */
export function buildPriceBarChart(state, opts = {}) {
  const { chartW = CHART_BASE_W, cheapestStartMs = null } = opts;

  const priceForecast = Array.isArray(state?.price_forecast) ? state.price_forecast : [];
  const powerForecast = Array.isArray(state?.power_forecast) ? state.power_forecast : [];
  const prices = priceForecast.map(Number);
  const dtSeconds = state?.update_interval_s || 1800;
  const dtMs = dtSeconds * 1000;
  const anchorMs = forecastAnchorMs(state);
  const horizon = state?.horizon || 24;

  // Forecast window: bounded by the controller horizon AND the configured
  // plot_forecast_hours display window, matching every other forecast chart.
  const n = Math.min(
    horizon,
    forecastCapSteps(state?.plot_forecast_hours, dtMs),
    Math.max(prices.length, powerForecast.length, 1),
  );

  const validPrices = [];
  for (let i = 0; i < n; i++) {
    const p = prices[i];
    if (!isNaN(p)) validPrices.push(p);
  }
  if (n === 0 || validPrices.length === 0) {
    return '<p class="ov-empty">No price data.</p>';
  }

  // ── Geometry (mirrors buildUnifiedTimeline's padL/padR so this chart's
  // plot area lines up with the rest of the app) ─────────────────────────
  const W = Math.max(280, Math.round(chartW)), padL = 44, padR = 14;
  const plotL = padL, plotR = W - padR;
  const padT = 24, chartH = 170, padB = 54;
  const H = padT + chartH + padB;
  const plotB = padT + chartH;

  const slot = (plotR - plotL) / n;
  const xLeft = (i) => plotL + i * slot;
  const xRight = (i) => plotL + (i + 1) * slot;

  const maxP = Math.max(...validPrices);
  const chartMax = maxP > 0 ? maxP * 1.12 : 0.5;
  const yAt = (p) => plotB - (Math.max(0, p) / chartMax) * chartH;

  // ── Y gridlines + margin tick labels (the 0-line doubles as the axis
  // baseline, drawn solid; the rest are faint) ───────────────────────────
  const tickCount = 3;
  let grid = '';
  for (let t = 0; t <= tickCount; t++) {
    const val = (t / tickCount) * chartMax;
    const y = yAt(val);
    grid += `
      <line x1="${plotL}" y1="${y.toFixed(1)}" x2="${plotR}" y2="${y.toFixed(1)}"
            stroke="${CHART_GRID_COLOR}" stroke-width="1" opacity="${t === 0 ? '1' : '0.15'}"/>
      <text x="${(plotL - 6).toFixed(1)}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
            font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}"
            text-anchor="end" dominant-baseline="middle">${val.toFixed(2)}</text>`;
  }

  // ── Bars: one per step, 1px gap, slight rounding; steps inside planned
  // charging windows (chargingIndices) drawn in the accent colour ────────
  const chargingSet = new Set(chargingIndices(powerForecast, n));
  let bars = '';
  for (let i = 0; i < n; i++) {
    const p = prices[i];
    if (isNaN(p)) continue;
    const x = xLeft(i) + 0.5;
    const w = Math.max(slot - 1, 1);
    const y = yAt(p);
    const h = Math.max(0, plotB - y);
    const fill = chargingSet.has(i) ? 'var(--accent)' : 'var(--bg-elevated)';
    bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}"
                   height="${h.toFixed(1)}" rx="2" fill="${fill}"/>`;
  }

  // ── NOW marker ───────────────────────────────────────────────────────────
  const nowX = computeNowX({ startMs: anchorMs, stepSeconds: dtSeconds, n, xLeft, xRight });
  const nowMarker = buildNowMarker({ nowX, yTop: padT, yBottom: plotB, xMin: plotL, xMax: plotR });

  // ── X axis: solid tick + time label roughly every 4 hours ──────────────
  let xAxis = '';
  const totalMs = n * dtMs;
  for (let t = 0; t <= totalMs; t += FOUR_HOURS_MS) {
    const ms = anchorMs + t;
    const frac = t / totalMs;
    const x = plotL + frac * (plotR - plotL);
    const anchor = t === 0 ? 'start' : (t === totalMs ? 'end' : 'middle');
    xAxis += `
      <line x1="${x.toFixed(1)}" y1="${plotB.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(plotB + 5).toFixed(1)}"
            stroke="${CHART_TICK_COLOR}" stroke-width="1"/>
      <text x="${x.toFixed(1)}" y="${(plotB + 16).toFixed(1)}" font-size="${CHART_FONT.tick}"
            font-family="var(--font-mono)" text-anchor="${anchor}"
            fill="${CHART_TICK_COLOR}">${chartTimeLabel(ms)}</text>`;
  }

  // ── Cheapest window: accent rule + uppercase label beneath the x-axis
  // labels (its own row, so it never collides with the time labels above
  // it regardless of where the window falls on the axis) ─────────────────
  let cheapestIdx = null;
  if (cheapestStartMs != null) {
    const idx = Math.round((cheapestStartMs - anchorMs) / dtMs);
    if (idx >= 0 && idx + 3 <= n) cheapestIdx = idx;
  } else {
    cheapestIdx = cheapestWindowIndex(prices.slice(0, n), 3);
  }
  let cheapestMarkup = '';
  let cheapestLabelMs = null;
  if (cheapestIdx != null) {
    const a = xLeft(cheapestIdx), b = xRight(cheapestIdx + 2);
    const ruleY = plotB + 30;
    const labelY = plotB + 44;
    cheapestMarkup = `
      <line x1="${a.toFixed(1)}" y1="${ruleY.toFixed(1)}" x2="${b.toFixed(1)}" y2="${ruleY.toFixed(1)}"
            stroke="var(--accent)" stroke-width="3" stroke-linecap="round"/>
      <text x="${((a + b) / 2).toFixed(1)}" y="${labelY.toFixed(1)}" font-size="${CHART_FONT.small}"
            font-weight="600" letter-spacing="0.6" fill="var(--accent)"
            text-anchor="middle">CHEAPEST</text>`;
    cheapestLabelMs = anchorMs + cheapestIdx * dtMs;
  }

  const svg = `
    <svg class="chart-svg chart-svg--price-bar" viewBox="0 0 ${W} ${H}"
         xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="height:${H}px">
      ${grid}${bars}${nowMarker}${xAxis}${cheapestMarkup}
    </svg>`;

  // ── Accessibility summary ──────────────────────────────────────────────
  const clauses = [`${validPrices.length} price steps`];
  if (cheapestLabelMs != null) clauses.push(`cheapest window around ${chartTimeLabel(cheapestLabelMs)}`);
  if (chargingSet.size) {
    clauses.push(`${chargingSet.size} step${chargingSet.size === 1 ? '' : 's'} planned for charging`);
  }
  const summary = clauses.join('; ') + '.';

  return `
    <div class="chart-stack" role="img" aria-label="${escAttr(summary)}">
      ${svg}
      <p class="ov-sr-summary">${summary}</p>
    </div>`;
}
