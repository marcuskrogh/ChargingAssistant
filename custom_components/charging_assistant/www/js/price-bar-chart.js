/**
 * price-bar-chart.js — Price Forecast page bar-chart renderer.
 *
 * One flat bar per price interval on a continuous history→NOW→forecast
 * time axis: recorded prices left of NOW, forecast steps to the right.
 * Bars inside planned charging windows are highlighted in the accent colour.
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
  escAttr,
  forecastCapSteps,
} from './chart-primitives.js';
import { cheapestWindowIndex } from './plan-kpis.js';

/** SVG height (padT + chartH + padB) — keep in sync with geometry below. */
export const PRICE_BAR_CHART_SVG_HEIGHT = 248;
/** Chart host min-height: legend row + SVG + small buffer. */
export const PRICE_BAR_CHART_RESERVED_HEIGHT_PX = PRICE_BAR_CHART_SVG_HEIGHT + 32;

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
  const planStartMs = forecastAnchorMs(state);
  const horizon = state?.horizon || 24;
  const nowMs = Date.now();

  const n = Math.min(
    horizon,
    forecastCapSteps(state?.plot_forecast_hours, dtMs),
    Math.max(prices.length, powerForecast.length, 1),
  );

  const forecastEndMs = planStartMs + n * dtMs;

  // ── History (same windowing as the overview timeline) ───────────────────
  const histHours = Number(state?.plot_history_hours);
  const HIST_CAP_MS = (histHours > 0 ? histHours : 6) * 3600 * 1000;
  let hist = Array.isArray(state?.history)
    ? state.history
        .map(h => ({
          ms: Date.parse(h.t),
          power: Number(h.power),
          price: h.price == null ? NaN : Number(h.price),
        }))
        .filter(h => !isNaN(h.ms) && h.ms <= nowMs)
        .sort((a, b) => a.ms - b.ms)
    : [];
  const histStartMs = hist.length ? Math.max(hist[0].ms, nowMs - HIST_CAP_MS) : nowMs;
  hist = hist.filter(h => h.ms >= histStartMs);

  const priceNowVal = Number(state?.price_now);
  if (!isNaN(priceNowVal)) {
    const last = hist.length ? hist[hist.length - 1] : null;
    if (!last || Math.abs(last.ms - nowMs) > 5000 || Math.abs(last.price - priceNowVal) > 0.0001) {
      hist = [...hist, { ms: nowMs, power: Number(state?.optimal_power ?? 0), price: priceNowVal }];
    }
  }

  const domainStartMs = hist.length > 1 || (hist.length === 1 && hist[0].ms < nowMs - 60000)
    ? histStartMs
    : Math.min(nowMs, planStartMs);
  const domainEndMs = forecastEndMs;

  const validPrices = [];
  for (let i = 0; i < n; i++) {
    const p = prices[i];
    if (!isNaN(p)) validPrices.push(p);
  }
  for (const h of hist) {
    if (!isNaN(h.price)) validPrices.push(h.price);
  }
  if (!isNaN(priceNowVal)) validPrices.push(priceNowVal);

  if (n === 0 || validPrices.length === 0) {
    return '<p class="ov-empty">No price data.</p>';
  }

  // ── Geometry ────────────────────────────────────────────────────────────
  const W = Math.max(280, Math.round(chartW)), padL = 44, padR = 14;
  const plotL = padL, plotR = W - padR;
  const padT = 24, chartH = 170, padB = 54;
  const H = PRICE_BAR_CHART_SVG_HEIGHT;
  const plotB = padT + chartH;

  const span = (domainEndMs - domainStartMs) || 1;
  const xOf = (ms) => plotL + ((ms - domainStartMs) / span) * (plotR - plotL);
  const xLeft = (i) => xOf(planStartMs + i * dtMs);
  const xRight = (i) => xOf(planStartMs + (i + 1) * dtMs);

  const maxP = Math.max(...validPrices);
  const chartMax = maxP > 0 ? maxP * 1.12 : 0.5;
  const yAt = (p) => plotB - (Math.max(0, p) / chartMax) * chartH;

  // ── Y gridlines + margin tick labels ────────────────────────────────────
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

  // ── Bars: history (left of NOW) + forecast (from plan start) ────────────
  let bars = '';
  const minBarW = 1;

  for (let i = 0; i < hist.length; i++) {
    const p = hist[i].price;
    if (isNaN(p)) continue;
    const segStart = hist[i].ms;
    const segEnd = i + 1 < hist.length ? hist[i + 1].ms : nowMs;
    if (segEnd <= segStart) continue;
    const x = xOf(segStart);
    const w = Math.max(xOf(segEnd) - x, minBarW);
    const y = yAt(p);
    const h = Math.max(0, plotB - y);
    const fill = hist[i].power > 0.05 ? 'var(--accent)' : 'var(--bg-elevated)';
    bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}"
                   height="${h.toFixed(1)}" rx="2" fill="${fill}" opacity="0.92"/>`;
  }

  const chargingSet = new Set(chargingIndices(powerForecast, n));
  for (let i = 0; i < n; i++) {
    const p = prices[i];
    if (isNaN(p)) continue;
    const segStart = planStartMs + i * dtMs;
    const segEnd = planStartMs + (i + 1) * dtMs;
    if (segEnd <= nowMs) continue;
    const drawStart = Math.max(segStart, nowMs);
    const x = xOf(drawStart);
    const w = Math.max(xOf(segEnd) - x, minBarW);
    if (w <= 0) continue;
    const y = yAt(p);
    const h = Math.max(0, plotB - y);
    const fill = chargingSet.has(i) ? 'var(--accent)' : 'var(--bg-elevated)';
    bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}"
                   height="${h.toFixed(1)}" rx="2" fill="${fill}"/>`;
  }

  // ── NOW marker at real time ─────────────────────────────────────────────
  const nowX = xOf(nowMs);
  const nowMarker = buildNowMarker({ nowX, yTop: padT, yBottom: plotB, xMin: plotL, xMax: plotR });

  // ── X axis: tick + label roughly every 4 hours across the full domain ───
  let xAxis = '';
  const domainMs = domainEndMs - domainStartMs;
  const tickStep = domainMs > FOUR_HOURS_MS * 2 ? FOUR_HOURS_MS : Math.max(dtMs, domainMs / 6);
  const firstTick = Math.ceil(domainStartMs / tickStep) * tickStep;
  for (let ms = firstTick; ms <= domainEndMs; ms += tickStep) {
    const x = xOf(ms);
    const anchor = ms <= domainStartMs + tickStep * 0.5 ? 'start'
      : (ms >= domainEndMs - tickStep * 0.5 ? 'end' : 'middle');
    xAxis += `
      <line x1="${x.toFixed(1)}" y1="${plotB.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(plotB + 5).toFixed(1)}"
            stroke="${CHART_TICK_COLOR}" stroke-width="1"/>
      <text x="${x.toFixed(1)}" y="${(plotB + 16).toFixed(1)}" font-size="${CHART_FONT.tick}"
            font-family="var(--font-mono)" text-anchor="${anchor}"
            fill="${CHART_TICK_COLOR}">${chartTimeLabel(ms)}</text>`;
  }

  // ── Cheapest window underline ───────────────────────────────────────────
  let cheapestIdx = null;
  if (cheapestStartMs != null) {
    const idx = Math.round((cheapestStartMs - planStartMs) / dtMs);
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
    cheapestLabelMs = planStartMs + cheapestIdx * dtMs;
  }

  const svg = `
    <svg class="chart-svg chart-svg--price-bar" viewBox="0 0 ${W} ${H}"
         xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="height:${H}px">
      ${grid}${bars}${nowMarker}${xAxis}${cheapestMarkup}
    </svg>`;

  const clauses = [`${validPrices.length} price steps`];
  if (hist.length > 1) clauses.push(`${hist.length - 1} historical intervals`);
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
