/**
 * price-forecast.js
 * Electricity Price Forecast page — 48h bar chart, stats, charging windows.
 */

import { formatPrice, formatTime, buildTimeLabels, mean, currencySymbol, priceCurrencyLabel, forecastAnchorMs } from '../utils.js';
import {
  CHART_FONT,
  CHART_TICK_COLOR,
  CHART_GRID_COLOR,
  priceZoneThresholds,
  buildPriceZoneBackground,
  buildPriceStepLine,
  buildChargingBands,
  buildPriceChartLegend,
  buildNowMarker,
  computeNowX,
  chargingIndices,
} from '../chart-helpers.js';

// ── Stats helper ───────────────────────────────────────────────────────────

// ── Price line chart ───────────────────────────────────────────────────────

function buildPriceChart(prices, powerForecast, dtSeconds, currency = '€', startMs = Date.now()) {
  const n = prices.length;
  if (n === 0) return '<p style="color:#6b7280;font-size:12px;">No price data.</p>';

  const validPrices = prices.filter(v => !isNaN(v));
  if (validPrices.length === 0) return '<p style="color:#6b7280;font-size:12px;">No price data.</p>';

  const W = 580, H = 360;
  const padL = 52, padR = 12, padT = 20, padB = 40;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const zones = priceZoneThresholds(validPrices);
  const { lo, hi, chartMax: maxP } = zones;
  const avg = mean(validPrices) ?? 0;
  const curLabel = priceCurrencyLabel(currency);

  function yAt(p) { return padT + chartH - (Math.max(0, p) / maxP) * chartH; }
  function xAt(i) { return padL + i * (chartW / n); }
  function xLeft(i) { return xAt(i); }
  function xRight(i) { return xAt(i) + barW; }
  function xCenter(i) { return xAt(i) + barW / 2; }
  const barW = chartW / n;

  // Forecast index 0 sits at the backend's fixed grid boundary (startMs).
  // Map the current time's fractional index through the same x pixel mapping.
  const nowX = computeNowX({ startMs, stepSeconds: dtSeconds, n, xLeft, xRight });
  const nowMarker = buildNowMarker({ nowX, yTop: padT, yBottom: padT + chartH, xMin: padL, xMax: W - padR });

  const zoneBg = buildPriceZoneBackground(padL, W - padR, padT, chartH, yAt, lo, hi);

  let yAxis = '';
  const yTicks = 5;
  for (let t = 0; t <= yTicks; t++) {
    const val = (t / yTicks) * maxP;
    const y   = yAt(val);
    yAxis += `<text x="${padL - 6}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
                font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}"
                text-anchor="end" dominant-baseline="middle">${val.toFixed(2)}</text>
              <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"
                stroke="${CHART_GRID_COLOR}" stroke-width="0.5" stroke-dasharray="3,3" opacity="0.5"/>`;
  }

  const avgY = yAt(avg);
  const avgLine = `<line x1="${padL}" y1="${avgY.toFixed(1)}" x2="${W - padR}" y2="${avgY.toFixed(1)}"
                     stroke="var(--text-secondary,#9aa0a8)" stroke-width="1" stroke-dasharray="4,4" opacity="0.7"/>
                   <text x="${W - padR - 2}" y="${(avgY - 5).toFixed(1)}" font-size="${CHART_FONT.small}"
                     fill="${CHART_TICK_COLOR}" text-anchor="end">avg</text>`;

  const chargeIdx = chargingIndices(powerForecast, n);
  const chargingBands = buildChargingBands(chargeIdx, xLeft, xRight, padT, padT + chartH);
  const priceLine = buildPriceStepLine(prices, xLeft, xRight, yAt, n);

  let xLabels = '';
  const labels = buildTimeLabels(n, dtSeconds, startMs);
  const step = Math.max(1, Math.round(n / 6));
  for (let i = 0; i < n; i += step) {
    const d   = new Date(labels[i]);
    const txt = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    const bx  = xCenter(i);
    xLabels += `<text x="${bx.toFixed(1)}" y="${H - 8}" font-size="${CHART_FONT.tick}"
                  font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}" text-anchor="middle">${txt}</text>`;
  }

  const yLabel = `<text x="14" y="${(padT + chartH / 2).toFixed(1)}" font-size="${CHART_FONT.axis}" fill="${CHART_TICK_COLOR}"
                    text-anchor="middle" transform="rotate(-90,14,${(padT + chartH / 2).toFixed(1)})">${curLabel}/kWh</text>`;

  return `
    ${buildPriceChartLegend()}
    <svg class="chart-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"
         style="width:100%;height:auto;display:block;">
      ${zoneBg}
      ${chargingBands}
      ${yAxis}
      ${nowMarker}
      ${avgLine}
      ${priceLine}
      ${xLabels}
      ${yLabel}
    </svg>
  `;
}

// ── Charging windows detection ─────────────────────────────────────────────

function detectChargingWindows(powerForecast, priceForecast, dtSeconds, startMs = Date.now()) {
  const windows = [];
  let inWindow  = false;
  let start     = 0;
  const now     = startMs;

  for (let i = 0; i <= powerForecast.length; i++) {
    const pw = parseFloat(powerForecast[i]);
    const charging = !isNaN(pw) && pw > 0.05;
    if (charging && !inWindow) {
      inWindow = true;
      start    = i;
    } else if (!charging && inWindow) {
      inWindow = false;
      const end      = i;
      const slicePrices = priceForecast.slice(start, end).map(Number).filter(v => !isNaN(v));
      const avgPrice    = mean(slicePrices) ?? 0;
      const energyKwh   = powerForecast.slice(start, end)
        .map(Number)
        .filter(v => !isNaN(v))
        .reduce((s, v) => s + v * (dtSeconds / 3600), 0);
      const startTime = new Date(now + start * dtSeconds * 1000);
      const endTime   = new Date(now + end   * dtSeconds * 1000);
      windows.push({
        startTime: startTime.toISOString(),
        endTime:   endTime.toISOString(),
        avgPrice,
        energyKwh,
        steps: end - start,
      });
    }
  }
  return windows;
}

// ── Day label helper ───────────────────────────────────────────────────────

function dayLabel(isoString) {
  const d = new Date(isoString);
  const now = new Date();
  const todayStr    = now.toDateString();
  const tomorrowStr = new Date(now.getTime() + 86400000).toDateString();
  if (d.toDateString() === todayStr)    return 'Today';
  if (d.toDateString() === tomorrowStr) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

// ── Main render ────────────────────────────────────────────────────────────

export function renderPriceForecast(container, state, conn) {
  renderInto(container, state, conn);
  return { update: (newState) => renderInto(container, newState, conn) };
}

function renderInto(container, state, conn) {
  const currency      = currencySymbol(state);
  const prices        = Array.isArray(state.price_forecast) ? state.price_forecast.map(Number) : [];
  const validPrices   = prices.filter(v => !isNaN(v));
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const dtSeconds     = state.update_interval_s || 1800;
  const unplugged     = !(state.plugged_in ?? state.car_connected);
  const anchorMs      = forecastAnchorMs(state);

  const minP     = validPrices.length ? Math.min(...validPrices) : null;
  const maxP     = validPrices.length ? Math.max(...validPrices) : null;
  const avgP     = mean(validPrices);
  const nowP     = (() => {
    const p = Number(state.price_now);
    return !isNaN(p) ? p : (validPrices.length ? validPrices[0] : null);
  })();

  let cheapestStart = null;
  if (validPrices.length >= 3) {
    let bestMean = Infinity;
    let bestIdx  = 0;
    for (let i = 0; i <= prices.length - 3; i++) {
      const slice = prices.slice(i, i + 3).filter(v => !isNaN(v));
      if (slice.length < 3) continue;
      const m = slice.reduce((a, b) => a + b, 0) / 3;
      if (m < bestMean) { bestMean = m; bestIdx = i; }
    }
    if (bestMean < Infinity) {
      cheapestStart = new Date(anchorMs + bestIdx * dtSeconds * 1000).toISOString();
    }
  }

  const chargingWindows = detectChargingWindows(powerForecast, prices, dtSeconds, anchorMs);
  const windowsTitle    = unplugged ? 'Recommended Plug-in Windows' : 'Planned Charging Windows';

  // ── No-price banner (compact left-bordered strip) ──────────────────────
  const noPriceBanner = validPrices.length === 0 ? `
    <div class="banner-error">
      <strong class="banner-error__title">No price data</strong> — configure a price entity in Settings &rarr; Devices &amp; Services &rarr; Charging Assistant &rarr; Configure.
      Once configured, electricity price forecasts stay available even when the car is not plugged in.
    </div>` : '';

  // ── Compact stats row ──────────────────────────────────────────────────
  const labelStyle = 'font-size:10px;color:#6b7280;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:3px;';
  const statsRow = `
    <div style="display:flex;gap:24px;flex-wrap:wrap;padding:16px 0;border-bottom:1px solid #363b44;border-top:1px solid #363b44;margin-bottom:20px;">
      <div>
        <div style="${labelStyle}">Min</div>
        <div class="mono-value text-green">${minP != null ? formatPrice(minP, currency) : '—'}</div>
      </div>
      <div>
        <div style="${labelStyle}">Now</div>
        <div class="mono-value--lg">${nowP != null ? formatPrice(nowP, currency) : '—'}</div>
      </div>
      <div>
        <div style="${labelStyle}">Avg</div>
        <div class="mono-value">${avgP != null ? formatPrice(avgP, currency) : '—'}</div>
      </div>
      <div>
        <div style="${labelStyle}">Max</div>
        <div class="mono-value text-red">${maxP != null ? formatPrice(maxP, currency) : '—'}</div>
      </div>
      <div>
        <div style="${labelStyle}">Cheapest Window</div>
        <div style="font-family:monospace;font-size:14px;color:#00d4aa;">${cheapestStart ? formatTime(cheapestStart) : '—'}</div>
      </div>
    </div>`;

  // ── Pill-style charging windows ────────────────────────────────────────
  const windowsHtml = chargingWindows.length
    ? `<div style="display:flex;flex-direction:column;gap:8px;">
        ${chargingWindows.map(w => `
          <div style="display:flex;align-items:center;gap:12px;padding:10px 14px;background:var(--bg-elevated,#2a2f38);border-radius:4px;border-left:3px solid #00d4aa;">
            <div style="flex:1;">
              <div style="font-size:10px;color:#6b7280;">${dayLabel(w.startTime)}</div>
              <div style="font-family:monospace;font-size:14px;font-weight:600;color:#e8eaed;">${formatTime(w.startTime)} – ${formatTime(w.endTime)}</div>
            </div>
            <div style="font-size:11px;color:#9aa0a8;white-space:nowrap;">~${w.energyKwh.toFixed(2)} kWh</div>
            <div class="mono-value text-green" style="font-size:12px;white-space:nowrap;">${formatPrice(w.avgPrice, currency)}</div>
          </div>`).join('')}
      </div>`
    : unplugged
      ? `<p style="color:#6b7280;font-size:13px;">Plug in during these windows for lowest cost.</p>`
      : `<p style="color:#6b7280;font-size:13px;">No charging windows planned.</p>`;

  container.innerHTML = `
    ${noPriceBanner}

    <div style="margin-bottom:20px;">
      <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0 0 4px;">Electricity Price Forecast</h2>
      <p style="font-size:12px;color:#6b7280;margin:0;">Electricity spot price (${priceCurrencyLabel(currency)}/kWh)</p>
    </div>

    ${statsRow}

    <div class="card" style="margin-bottom:24px;">
      <div class="card-header">
        <span class="card-title">Price Forecast</span>
        <span style="font-size:11px;color:#6b7280;">${validPrices.length} steps</span>
      </div>
      <div class="card-body">
        ${buildPriceChart(prices, powerForecast, dtSeconds, currency, anchorMs)}
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <span class="card-title">${windowsTitle}</span>
        <span style="font-size:11px;color:#6b7280;">${chargingWindows.length} window${ chargingWindows.length !== 1 ? 's' : ''}</span>
      </div>
      <div class="card-body">${windowsHtml}</div>
    </div>
  `;
}
