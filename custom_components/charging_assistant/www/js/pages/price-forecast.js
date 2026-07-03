/**
 * price-forecast.js
 * Electricity Price Forecast page — 48h bar chart, stats, charging windows.
 */

import { formatPrice, formatTime, mean, currencySymbol, priceCurrencyLabel, forecastAnchorMs } from '../utils.js';
import { buildPriceChartLegend, buildUnifiedTimeline } from '../chart-helpers.js';

// ── Stats helper ───────────────────────────────────────────────────────────

function formatPriceNumber(value) {
  const num = parseFloat(value);
  return isNaN(num) ? '—' : num.toFixed(2);
}

function priceKpiCard(label, value, currency, { valueClass = '' } = {}) {
  const unit = `${priceCurrencyLabel(currency)}/kWh`;
  return `
    <div class="kpi-card">
      <div class="kpi-label">${label}</div>
      <div class="kpi-value ${valueClass}">${formatPriceNumber(value)}</div>
      <div class="kpi-unit">${unit}</div>
    </div>`;
}

// ── Price timeline chart ───────────────────────────────────────────────────
// Rendered by the shared buildUnifiedTimeline (price-only mode) so it is
// visually identical to the Overview's price plot: recorded history left of
// the NOW marker, zone bands, charging bands, away/scheduled periods and
// departure markers, all in the same colours.

function buildPriceChart(state, validPrices) {
  if (validPrices.length === 0) return '<p style="color:#6b7280;font-size:12px;">No price data.</p>';
  return `
    ${buildPriceChartLegend()}
    ${buildUnifiedTimeline(state, null, null, { plots: 'price', idPrefix: 'pf' })}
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
      <strong class="banner-error__title">No price data</strong> — configure a price entity on the
      <a href="#configuration" style="color:#4fc3f7;text-decoration:none;">Configuration</a> page.
      Once configured, electricity price forecasts stay available even when the car is not plugged in.
    </div>` : '';

  const statsRow = `
    <div class="kpi-grid">
      ${priceKpiCard('Min', minP, currency, { valueClass: 'text-green' })}
      ${priceKpiCard('Now', nowP, currency, { valueClass: 'kpi-value--lg' })}
      ${priceKpiCard('Avg', avgP, currency)}
      ${priceKpiCard('Max', maxP, currency, { valueClass: 'text-red' })}
      <div class="kpi-card">
        <div class="kpi-label">Cheapest Window</div>
        <div class="kpi-value text-green" style="font-size:18px;">${cheapestStart ? formatTime(cheapestStart) : '—'}</div>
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
        ${buildPriceChart(state, validPrices)}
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
