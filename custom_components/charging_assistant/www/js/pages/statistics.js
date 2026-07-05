/**
 * statistics.js — Charging statistics page.
 *
 * Rolling windows (24 h / 7 d / 30 d / month-to-date) plus selectable
 * calendar months backed by persisted daily rollups.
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
import { buildKpiCard } from '../ui-kpi.js';

const ROLLING_PERIOD_ORDER = [
  'last_24h',
  'last_7d',
  'last_30d',
  'month_to_date',
];

function buildCardNameHtml(title, meta = '') {
  const metaHtml = meta
    ? `<span class="card-name__meta">${meta}</span>`
    : '';
  return `
    <div class="card-name">
      <div class="card-name__row">
        <span class="card-name__text">${title}</span>
        ${metaHtml}
      </div>
      <div class="card-name__rule" aria-hidden="true"></div>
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

function formatMonthKeyLabel(monthKey) {
  if (!monthKey || typeof monthKey !== 'string') return monthKey || '—';
  const [year, month] = monthKey.split('-');
  const date = new Date(Number(year), Number(month) - 1, 1);
  return date.toLocaleString(undefined, { month: 'long', year: 'numeric' });
}

function rollingPeriodTabs(activePeriod, periods) {
  return `
    <div class="stats-period-tabs" role="tablist" aria-label="Rolling statistics period">
      ${ROLLING_PERIOD_ORDER.map((key) => {
        const label = periods?.[key]?.label || key;
        const active = key === activePeriod;
        return `
          <button
            type="button"
            class="stats-period-tabs__btn${active ? ' stats-period-tabs__btn--active' : ''}"
            data-rolling-period="${key}"
            role="tab"
            aria-selected="${active ? 'true' : 'false'}"
          >${label}</button>`;
      }).join('')}
    </div>`;
}

function calendarMonthTabs(activeMonth, availableMonths, calendarMonths) {
  if (!availableMonths?.length) {
    return '<p class="form-hint stats-month-empty">No calendar month data yet. Historical months appear here once charging activity is recorded.</p>';
  }

  return `
    <div class="stats-period-tabs stats-period-tabs--months" role="tablist" aria-label="Calendar month">
      ${availableMonths.map((monthKey) => {
        const label = calendarMonths?.[monthKey]?.label || formatMonthKeyLabel(monthKey);
        const active = monthKey === activeMonth;
        return `
          <button
            type="button"
            class="stats-period-tabs__btn${active ? ' stats-period-tabs__btn--active' : ''}"
            data-calendar-month="${monthKey}"
            role="tab"
            aria-selected="${active ? 'true' : 'false'}"
          >${label}</button>`;
      }).join('')}
    </div>`;
}

function buildPeriodDetail(periodStats, currency) {
  const p = periodStats;
  if (!p) return '<p class="form-hint">No statistics available for this period.</p>';

  const totalsRow = `
    <div class="kpi-grid stats-kpi-grid stats-kpi-grid--primary">
      ${buildKpiCard('Total Charging Energy', formatEnergy(p.total_charging_energy_kwh), { large: true })}
      ${buildKpiCard('Total Charging Cost', formatCost(p.total_charging_cost, currency), { large: true })}
      ${buildKpiCard(
        'Estimated Savings',
        p.estimated_savings != null ? formatCost(p.estimated_savings, currency) : '—',
        { unit: 'vs average market price', valueClass: 'text-green' },
      )}
    </div>`;

  const priceRow = `
    <div class="kpi-grid stats-kpi-grid stats-kpi-grid--secondary">
      ${buildKpiCard('Avg Energy Price', p.avg_energy_price != null ? formatPrice(p.avg_energy_price, currency) : '—')}
      ${buildKpiCard('Avg Charging Price', p.avg_charging_price != null ? formatPrice(p.avg_charging_price, currency) : '—')}
      ${buildKpiCard('Price Low', p.price_min != null ? formatPrice(p.price_min, currency) : '—', { valueClass: 'text-green' })}
      ${buildKpiCard('Price High', p.price_max != null ? formatPrice(p.price_max, currency) : '—', { valueClass: 'text-red' })}
    </div>`;

  const activityRow = `
    <div class="kpi-grid stats-kpi-grid stats-kpi-grid--secondary">
      ${buildKpiCard('Charging Time', hoursToDuration(p.charging_hours))}
      ${buildKpiCard('Plugged In', hoursToDuration(p.connected_hours))}
      ${buildKpiCard('Charging Sessions', String(p.charging_sessions ?? 0))}
      ${buildKpiCard('Peak Power', formatPower(p.max_power_kw))}
      ${buildKpiCard('Avg Charge Rate', p.avg_charging_power_kw != null ? formatPower(p.avg_charging_power_kw) : '—')}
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
  const rollingRows = ROLLING_PERIOD_ORDER
    .map((key) => stats?.periods?.[key])
    .filter(Boolean);
  const monthRows = (stats?.available_months || [])
    .map((key) => stats?.calendar_months?.[key])
    .filter(Boolean);
  const rows = [...rollingRows, ...monthRows];
  if (!rows.length) return '';

  const cell = (value, formatter) => {
    if (value == null || Number.isNaN(Number(value))) return '—';
    return formatter(value);
  };

  return `
    <div class="card card--named stats-comparison-card">
      ${buildCardNameHtml('Period comparison', 'Key metrics across all periods')}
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
                <td class="mono-value">${cell(p.avg_energy_price, (v) => formatPrice(v, currency))}</td>
                <td class="mono-value">${cell(p.avg_charging_price, (v) => formatPrice(v, currency))}</td>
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

function resolveActivePeriodStats(statsData, selection) {
  if (!statsData) return null;
  if (selection.mode === 'month') {
    return statsData.calendar_months?.[selection.month] || null;
  }
  return statsData.periods?.[selection.rolling] || null;
}

function resolveActiveLabel(statsData, selection) {
  const stats = resolveActivePeriodStats(statsData, selection);
  return stats?.label || 'Statistics';
}

function normalizeSelection(statsData, selection) {
  const rolling = statsData?.periods?.[selection.rolling]
    ? selection.rolling
    : (statsData?.default_period || 'last_7d');
  const months = statsData?.available_months || [];
  let mode = selection.mode;
  let month = selection.month;

  if (mode === 'month') {
    if (!months.length || !statsData?.calendar_months?.[month]) {
      mode = 'rolling';
      month = months[0] || null;
    }
  }

  return { mode, rolling, month };
}

export function renderStatistics(container, state, conn) {
  let selection = {
    mode: 'rolling',
    rolling: 'last_7d',
    month: null,
  };
  let hasUserSelection = false;
  let statsData = null;
  let loading = true;
  let fetchGeneration = 0;

  async function fetchStats({ background = false } = {}) {
    const generation = ++fetchGeneration;
    if (!background) {
      loading = true;
      paint();
    }
    const result = await conn.getStatistics();
    if (generation !== fetchGeneration) return;
    statsData = result;

    if (!hasUserSelection && statsData?.default_period) {
      selection = normalizeSelection(statsData, {
        ...selection,
        rolling: statsData.default_period,
      });
    } else {
      selection = normalizeSelection(statsData, selection);
      if (selection.mode === 'month' && !selection.month && statsData?.available_months?.length) {
        selection.month = statsData.available_months[0];
      }
    }

    loading = false;
    paint();
  }

  function wireInteractions() {
    container.querySelectorAll('[data-rolling-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hasUserSelection = true;
        selection = {
          mode: 'rolling',
          rolling: btn.dataset.rollingPeriod,
          month: selection.month,
        };
        paint();
      });
    });

    container.querySelectorAll('[data-calendar-month]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hasUserSelection = true;
        selection = {
          mode: 'month',
          rolling: selection.rolling,
          month: btn.dataset.calendarMonth,
        };
        paint();
      });
    });
  }

  function paint() {
    const currency = currencySymbol(statsData || state);
    const periods = statsData?.periods || {};
    const availableMonths = statsData?.available_months || [];
    const calendarMonths = statsData?.calendar_months || {};
    const activeStats = resolveActivePeriodStats(statsData, selection);
    const activeLabel = resolveActiveLabel(statsData, selection);
    const updatedMeta = statsData?.generated_at
      ? `Updated ${formatTime(statsData.generated_at)}`
      : '';

    container.innerHTML = `
      <div class="stats-page">
        <div class="stats-page__header">
          <h2 class="stats-page__title">Statistics</h2>
          <p class="stats-page__subtitle">
            Charging energy, cost and price performance over rolling windows and calendar months.
          </p>
        </div>

        ${!state.has_price_entity ? buildNoPriceBanner() : ''}

        <section class="stats-section" aria-labelledby="stats-rolling-heading">
          <div class="stats-section__head">
            <h3 class="stats-section__title" id="stats-rolling-heading">Rolling periods</h3>
            <p class="stats-section__hint">Sliding windows relative to now.</p>
          </div>
          ${statsData ? rollingPeriodTabs(
            selection.mode === 'rolling' ? selection.rolling : '',
            periods,
          ) : ''}
        </section>

        <section class="stats-section" aria-labelledby="stats-months-heading">
          <div class="stats-section__head">
            <h3 class="stats-section__title" id="stats-months-heading">Calendar months</h3>
            <p class="stats-section__hint">Full-month records from persisted daily rollups.</p>
          </div>
          ${statsData ? calendarMonthTabs(
            selection.mode === 'month' ? selection.month : '',
            availableMonths,
            calendarMonths,
          ) : ''}
        </section>

        <div class="card card--named stats-detail-card">
          ${buildCardNameHtml(activeLabel, updatedMeta)}
          <div class="card-body">
            ${loading
              ? '<p class="form-hint">Loading statistics…</p>'
              : buildPeriodDetail(activeStats, currency)}
          </div>
        </div>

        ${!loading && statsData ? buildComparisonTable(statsData, currency) : ''}
      </div>
    `;
    wireInteractions();
  }

  fetchStats();

  return {
    update(newState) {
      state = newState;
      if (!statsData) {
        fetchStats();
        return;
      }
      fetchStats({ background: true });
    },
  };
}
