/**
 * price-forecast.js
 * Electricity Price Forecast page — 48h bar chart, stats, charging windows.
 */

import { formatPrice, formatTime, currencySymbol, priceCurrencyLabel, forecastAnchorMs } from '../utils.js';
import {
  buildPriceBarChart,
  buildPriceBarChartLegend,
  cheapestWindowStartMs,
  createResponsiveTimeline,
  PRICE_BAR_CHART_RESERVED_HEIGHT_PX,
} from '../chart-helpers.js';
import { buildPriceKpiCard } from '../ui-kpi.js';
import { detectChargingBlocks, formatDayLabel } from '../charging-windows.js';
import { createFullRenderPage } from '../page-base.js';
import { withPreservedScroll } from '../scroll-preserve.js';

// ── Price bar chart ────────────────────────────────────────────────────────
// One flat bar per forecast step, planned charging windows highlighted in
// the accent colour, a NOW marker and a cheapest-window underline. See
// buildPriceBarChart (chart-helpers.js / price-bar-chart.js) for the layout.

function priceForecastVisualKey(state) {
  return JSON.stringify({
    has_price_entity: state.has_price_entity,
    price_forecast: state.price_forecast,
    power_forecast: state.power_forecast,
    price_now: state.price_now,
    plugged_in: state.plugged_in,
    car_connected: state.car_connected,
    update_interval_s: state.update_interval_s,
    plan_start: state.plan_start,
    plot_forecast_hours: state.plot_forecast_hours,
    plot_history_hours: state.plot_history_hours,
    history: state.history,
    away_periods: state.away_periods,
    scheduled_departures: state.scheduled_departures,
    departure_time: state.departure_time,
    currency: state.currency,
  });
}

function buildPriceChartHtml(state, chartW, cheapestStartMs) {
  return `
    ${buildPriceBarChartLegend()}
    ${buildPriceBarChart(state, { chartW, cheapestStartMs })}
  `;
}

// ── Main render ────────────────────────────────────────────────────────────

let priceForecastChartCtrl = null;

function wirePriceForecastChart(container, state, cheapestStartMs) {
  const host = container.querySelector('.pf-chart-host');
  if (!host) {
    priceForecastChartCtrl?.disconnect();
    priceForecastChartCtrl = null;
    return;
  }

  const builder = (chartW) => buildPriceChartHtml(state, chartW, cheapestStartMs);

  if (priceForecastChartCtrl && priceForecastChartCtrl._host === host) {
    priceForecastChartCtrl.setBuilder(builder);
    priceForecastChartCtrl.repaint();
    return;
  }

  priceForecastChartCtrl?.disconnect();
  priceForecastChartCtrl = createResponsiveTimeline(host, builder, {
    reserveHeight: PRICE_BAR_CHART_RESERVED_HEIGHT_PX,
  });
  priceForecastChartCtrl._host = host;
}

export function renderPriceForecast(container, state, conn) {
  const page = createFullRenderPage(container, state, conn, renderInto, {
    shouldUpdate(newState, prevState) {
      return priceForecastVisualKey(newState) !== priceForecastVisualKey(prevState);
    },
  });
  return {
    update(newState) {
      page.update(newState);
    },
    destroy() {
      priceForecastChartCtrl?.disconnect();
      priceForecastChartCtrl = null;
      page.destroy();
    },
  };
}

function renderInto(container, state, conn) {
  const currency      = currencySymbol(state);
  const prices        = Array.isArray(state.price_forecast) ? state.price_forecast.map(Number) : [];
  const validPrices   = prices.filter(v => !isNaN(v));
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const dtSeconds     = state.update_interval_s || 1800;
  const unplugged     = !(state.plugged_in ?? state.car_connected);
  const anchorMs      = forecastAnchorMs(state);
  const dtMs          = dtSeconds * 1000;

  const minP     = validPrices.length ? Math.min(...validPrices) : null;
  const maxP     = validPrices.length ? Math.max(...validPrices) : null;
  const avgP     = validPrices.length
    ? validPrices.reduce((a, b) => a + b, 0) / validPrices.length
    : null;
  const nowP     = (() => {
    const p = Number(state.price_now);
    return !isNaN(p) ? p : (validPrices.length ? validPrices[0] : null);
  })();

  const cheapestMs = cheapestWindowStartMs(prices, dtMs, anchorMs, 3);
  const cheapestStart = cheapestMs != null ? new Date(cheapestMs).toISOString() : null;

  const chargingBlocks = detectChargingBlocks(
    powerForecast,
    prices,
    dtSeconds,
    anchorMs,
    { powerThreshold: 0.05 },
  );
  const windowsTitle = unplugged ? 'Recommended Plug-in Windows' : 'Planned Charging Windows';

  const noPriceBanner = validPrices.length === 0 ? `
    <div class="banner-error">
      <strong class="banner-error__title">No price data</strong> — configure a price entity on the
      <a href="#configuration" style="color:#4fc3f7;text-decoration:none;">Configuration</a> page.
      Once configured, electricity price forecasts stay available even when the car is not plugged in.
    </div>` : '';

  const statsRow = `
    <div class="kpi-grid">
      ${buildPriceKpiCard('Min', minP, currency, { valueClass: 'text-green' })}
      ${buildPriceKpiCard('Now', nowP, currency, { large: true })}
      ${buildPriceKpiCard('Avg', avgP, currency)}
      ${buildPriceKpiCard('Max', maxP, currency, { valueClass: 'text-red' })}
      <div class="kpi-card">
        <div class="kpi-label">Cheapest Window</div>
        <div class="kpi-value text-green" style="font-size:18px;">${cheapestStart ? formatTime(cheapestStart) : '—'}</div>
      </div>
    </div>`;

  const windowsHtml = chargingBlocks.length
    ? `<div style="display:flex;flex-direction:column;gap:8px;">
        ${chargingBlocks.map((w) => `
          <div style="display:flex;align-items:center;gap:12px;padding:10px 14px;background:var(--bg-elevated,#2a2f38);border-radius:4px;border-left:3px solid #00d4aa;">
            <div style="flex:1;">
              <div style="font-size:10px;color:#6b7280;">${formatDayLabel(w.startTime)}</div>
              <div style="font-family:monospace;font-size:14px;font-weight:600;color:#e8eaed;">${formatTime(w.startTime)} – ${formatTime(w.endTime)}</div>
            </div>
            <div style="font-size:11px;color:#9aa0a8;white-space:nowrap;">~${w.energyKwh.toFixed(2)} kWh</div>
            <div class="mono-value text-green" style="font-size:12px;white-space:nowrap;">${formatPrice(w.avgPrice ?? 0, currency)}</div>
          </div>`).join('')}
      </div>`
    : unplugged
      ? `<p style="color:#6b7280;font-size:13px;">Plug in during these windows for lowest cost.</p>`
      : `<p style="color:#6b7280;font-size:13px;">No charging windows planned.</p>`;

  withPreservedScroll(container, () => {
    container.innerHTML = `
    ${noPriceBanner}

    <div class="pf-page-header">
      <h2 class="pf-page-title">Electricity Price Forecast</h2>
      <p class="pf-page-subtitle">Electricity spot price (${priceCurrencyLabel(currency)}/kWh)</p>
    </div>

    ${statsRow}

    <div class="card pf-chart-card">
      <div class="card-header">
        <span class="card-title">Price Forecast</span>
        <span style="font-size:11px;color:#6b7280;">${validPrices.length} steps</span>
      </div>
      <div class="card-body">
        ${validPrices.length === 0
    ? '<p style="color:#6b7280;font-size:12px;">No price data.</p>'
    : '<div class="pf-chart-host"></div>'}
      </div>
    </div>

    <div class="card pf-windows-card">
      <div class="card-header">
        <span class="card-title">${windowsTitle}</span>
        <span style="font-size:11px;color:#6b7280;">${chargingBlocks.length} window${ chargingBlocks.length !== 1 ? 's' : ''}</span>
      </div>
      <div class="card-body">${windowsHtml}</div>
    </div>
  `;
  });

  wirePriceForecastChart(container, state, cheapestMs);
}
