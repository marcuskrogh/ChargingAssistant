/**
 * statistics.js — Charging statistics page.
 *
 * Shows aggregated charging energy, cost, price and activity metrics over
 * meaningful periods (24 h, 7 d, 30 d, calendar month, month-to-date).
 */

import {
  formatPrice,
  formatEnergy,
  formatCost,
  formatPower,
  formatDuration,
  formatTime,
  currencySymbol,
  priceCurrencyLabel,
} from '../utils.js';

const PERIOD_ORDER = [
  'last_24h',
  'last_7d',
  'last_30d',
  'month_to_date',
  'calendar_month',
];

function kpiCard(label, value, unit = '', { valueClass = '', large = false } = {}) {
  return `
    <div class="kpi-card">
      <div class="kpi-label">${label}</div>
      <div class="kpi-value ${large ? 'kpi-value--lg' : ''} ${valueClass}">${value}</div>
      ${unit ? `<div class="kpi-unit">${unit}</div>` : ''}
    </div>`;
}

function hoursToDuration(hours) {
  return formatDuration(Math.round((hours || 0) * 3600));
}

function formatPeriodRange(startIso, endIso) {
  if (!startIso || !endIso) return '—';
  try {
    const start = new Date(startIso);
    const end = new Date(endIso);
    const opts = {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    };
    return `${start.toLocaleString(undefined, opts)} – ${end.toLocaleString(undefined, opts)}`;
  } catch {
    return '—';
  }
}

function periodTabs(activePeriod, periods) {
  return `
    <div class="stats-period-tabs" role="tablist" aria-label="Statistics period">
      ${PERIOD_ORDER.map((key) => {
        const label = periods?.[key]?.label || key;
        const active = key === activePeriod;
        return `
          <button
            type="button"
            class="stats-period-tabs__btn${active ? ' stats-period-tabs__btn--active' : ''}"
            data-period="${key}"
            role="tab"
            aria-selected="${active ? 'true' : 'false'}"
          >${label}</button>`;
      }).join('')}
    </div>`;
}

function buildPeriodDetail(stats, periodKey, currency) {
  const p = stats?.periods?.[periodKey];
  if (!p) return '<p class="form-hint">No statistics available for this period.</p>';

  const totalsRow = `
    <div class="kpi-grid stats-kpi-grid--primary">
      ${kpiCard('Total Charging Energy', formatEnergy(p.total_charging_energy_kwh), '', { large: true })}
      ${kpiCard('Total Charging Cost', formatCost(p.total_charging_cost, currency), '', { large: true })}
      ${kpiCard(
        'Estimated Savings',
        p.estimated_savings != null ? formatCost(p.estimated_savings, currency) : '—',
        'vs average market price',
        { valueClass: 'text-green' },
      )}
    </div>`;

  const priceRow = `
    <div class="kpi-grid stats-kpi-grid--secondary">
      ${kpiCard('Avg Energy Price', p.avg_energy_price != null ? formatPrice(p.avg_energy_price, currency) : '—')}
      ${kpiCard('Avg Charging Price', p.avg_charging_price != null ? formatPrice(p.avg_charging_price, currency) : '—')}
      ${kpiCard('Price Low', p.price_min != null ? formatPrice(p.price_min, currency) : '—', '', { valueClass: 'text-green' })}
      ${kpiCard('Price High', p.price_max != null ? formatPrice(p.price_max, currency) : '—', '', { valueClass: 'text-red' })}
    </div>`;

  const activityRow = `
    <div class="kpi-grid stats-kpi-grid--secondary">
      ${kpiCard('Charging Time', hoursToDuration(p.charging_hours))}
      ${kpiCard('Plugged In', hoursToDuration(p.connected_hours))}
      ${kpiCard('Charging Sessions', String(p.charging_sessions ?? 0))}
      ${kpiCard('Peak Power', formatPower(p.max_power_kw))}
      ${kpiCard('Avg Charge Rate', p.avg_charging_power_kw != null ? formatPower(p.avg_charging_power_kw) : '—')}
    </div>`;

  return `
    ${totalsRow}
    <div class="stats-section-label">Electricity prices</div>
    ${priceRow}
    <div class="stats-section-label">Charging activity</div>
    ${activityRow}
    <p class="form-hint stats-period-range">
      ${formatPeriodRange(p.start, p.end)}
    </p>`;
}

function buildComparisonTable(stats, currency) {
  const rows = PERIOD_ORDER
    .map((key) => stats?.periods?.[key])
    .filter(Boolean);
  if (!rows.length) return '';

  const cur = priceCurrencyLabel(currency);
  const cell = (value, formatter) => {
    if (value == null || Number.isNaN(Number(value))) return '—';
    return formatter(value);
  };

  return `
    <div class="card card--named stats-comparison-card">
      <div class="card-header">
        <span class="card-title">Period comparison</span>
        <span class="card-name__meta">Key metrics across all periods</span>
      </div>
      <div class="card-body stats-comparison-wrap">
        <table class="schedule-table stats-comparison-table">
          <thead>
            <tr>
              <th>Period</th>
              <th>Energy</th>
              <th>Cost</th>
              <th>Avg price</th>
              <th>Chg. price</th>
              <th>Savings</th>
              <th>Sessions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((p) => `
              <tr data-period-row="${p.period}">
                <td>${p.label}</td>
                <td class="mono-value">${cell(p.total_charging_energy_kwh, formatEnergy)}</td>
                <td class="mono-value">${cell(p.total_charging_cost, (v) => formatCost(v, currency))}</td>
                <td class="mono-value">${cell(p.avg_energy_price, (v) => `${Number(v).toFixed(2)} ${cur}`)}</td>
                <td class="mono-value">${cell(p.avg_charging_price, (v) => `${Number(v).toFixed(2)} ${cur}`)}</td>
                <td class="mono-value text-green">${cell(p.estimated_savings, (v) => formatCost(v, currency))}</td>
                <td class="mono-value">${p.charging_sessions ?? 0}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

function buildNoPriceBanner() {
  return `
    <div class="banner-advisory">
      <span class="banner-advisory__icon">&#9888;</span>
      <div class="banner-advisory__body">
        <strong class="banner-advisory__title">Limited price data</strong>
        Cost and savings figures need a price entity.
        <a href="#configuration" class="toggle-link">Configure on the Configuration page</a>.
      </div>
    </div>`;
}

export function renderStatistics(container, state, conn) {
  let activePeriod = 'last_7d';
  let statsData = null;
  let loading = true;
  let fetchGeneration = 0;

  async function fetchStats() {
    const generation = ++fetchGeneration;
    loading = true;
    paint();
    const result = await conn.getStatistics();
    if (generation !== fetchGeneration) return;
    statsData = result;
    if (statsData?.default_period) {
      activePeriod = statsData.default_period;
    }
    loading = false;
    paint();
  }

  function wireTabs() {
    container.querySelectorAll('[data-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activePeriod = btn.dataset.period;
        paint();
      });
    });
  }

  function paint() {
    const currency = currencySymbol(statsData || state);
    const periods = statsData?.periods || {};
    const activeLabel = periods[activePeriod]?.label || 'Statistics';

    container.innerHTML = `
      <div class="stats-page">
        <div class="stats-page__header">
          <h2 class="stats-page__title">Statistics</h2>
          <p class="stats-page__subtitle">
            Charging energy, cost and price performance over meaningful time periods.
          </p>
        </div>

        ${!state.has_price_entity ? buildNoPriceBanner() : ''}

        ${statsData ? periodTabs(activePeriod, periods) : ''}

        <div class="card card--named stats-detail-card">
          <div class="card-header">
            <span class="card-title">${activeLabel}</span>
            ${statsData?.generated_at
              ? `<span class="card-name__meta">Updated ${formatTime(statsData.generated_at)}</span>`
              : ''}
          </div>
          <div class="card-body">
            ${loading
              ? '<p class="form-hint">Loading statistics…</p>'
              : buildPeriodDetail(statsData, activePeriod, currency)}
          </div>
        </div>

        ${!loading && statsData ? buildComparisonTable(statsData, currency) : ''}
      </div>
    `;
    wireTabs();
  }

  fetchStats();

  return {
    update(newState) {
      state = newState;
      fetchStats();
    },
  };
}
