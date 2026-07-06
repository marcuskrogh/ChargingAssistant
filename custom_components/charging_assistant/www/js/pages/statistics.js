/**
 * statistics.js — Charging statistics page.
 *
 * Section A: rolling windows (24 h / 7 d / 30 d / month-to-date).
 * Section B: calendar-month history with year grid and month comparison.
 *
 * Lifecycle: mount skeleton once → patch content on data/selection changes →
 * destroy clears timers. Stats refresh is decoupled from panel-state churn.
 */
import {
  formatPrice,
  formatEnergy,
  formatCost,
  formatPower,
  formatDuration,
  formatTime,
  currencySymbol,
} from '../utils.js';
import { buildKpiCard } from '../ui-kpi.js';
import { CHART_FONT, CHART_GRID_COLOR, CHART_TICK_COLOR } from '../chart-primitives.js';
export const ROLLING_PERIOD_ORDER = [
  'last_24h',
  'last_7d',
  'last_30d',
  'month_to_date',
];
export const STATS_REFRESH_MS = 60_000;
export const SELECTION_STORAGE_KEY = 'charging-assistant.stats.selection';
export const MONTH_COMPARISON_METRICS = [
  { key: 'total_charging_energy_kwh', label: 'Energy', format: 'energy', lowerIsBetter: false },
  { key: 'total_charging_cost', label: 'Cost', format: 'cost', lowerIsBetter: true },
  { key: 'avg_energy_price', label: 'Avg price', format: 'price', lowerIsBetter: true },
  { key: 'avg_charging_price', label: 'Chg. price', format: 'price', lowerIsBetter: true },
  { key: 'estimated_savings', label: 'Savings', format: 'cost', lowerIsBetter: false },
  { key: 'charging_sessions', label: 'Sessions', format: 'int', lowerIsBetter: false },
  { key: 'charging_hours', label: 'Charging time', format: 'hours', lowerIsBetter: false },
  { key: 'avg_charging_power_kw', label: 'Avg charge rate', format: 'power', lowerIsBetter: false },
];
export const MONTH_CHART_COLORS = [
  'var(--chart-power,#00d4aa)',
  'var(--chart-soc,#4fc3f7)',
  'var(--chart-price,#81c784)',
  'var(--chart-price-high,#c9a227)',
  'var(--chart-now-line,#ff7a59)',
  'var(--status-amber,#c9a227)',
];
const MONTH_SHORT_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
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
export function formatMonthKeyLabel(monthKey) {
  if (!monthKey || typeof monthKey !== 'string') return monthKey || '—';
  const [year, month] = monthKey.split('-');
  const date = new Date(Number(year), Number(month) - 1, 1);
  return date.toLocaleString(undefined, { month: 'long', year: 'numeric' });
}
export function getDefaultYear(statsData) {
  if (statsData?.current_month) {
    return Number(statsData.current_month.split('-')[0]);
  }
  if (statsData?.years?.length) return statsData.years[0];
  return new Date().getFullYear();
}
export function resolveMonthStats(statsData, monthKey) {
  if (!statsData || !monthKey) return null;
  return statsData.calendar_months?.[monthKey]
    ?? statsData.months_by_year?.[monthKey.slice(0, 4)]?.[monthKey]
    ?? null;
}
export function buildRollingPeriodTabsHtml(activePeriod, periods) {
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
/** @deprecated Calendar month tabs removed from Section A; kept for harness compatibility. */
export function buildCalendarMonthTabsHtml(activeMonth, availableMonths, calendarMonths) {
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
export function buildPeriodDetailHtml(periodStats, currency) {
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
function comparisonCell(value, formatter) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return formatter(value);
}
export function buildComparisonRowsHtml(stats, currency) {
  const rows = ROLLING_PERIOD_ORDER
    .map((key) => stats?.periods?.[key])
    .filter(Boolean);
  if (!rows.length) return '';
  return rows.map((p) => `
    <tr data-period-row="${p.period}">
      <td>${p.label}</td>
      <td class="mono-value">${comparisonCell(p.total_charging_energy_kwh, formatEnergy)}</td>
      <td class="mono-value">${comparisonCell(p.total_charging_cost, (v) => formatCost(v, currency))}</td>
      <td class="mono-value">${comparisonCell(p.avg_energy_price, (v) => formatPrice(v, currency))}</td>
      <td class="mono-value">${comparisonCell(p.avg_charging_price, (v) => formatPrice(v, currency))}</td>
      <td class="mono-value text-green">${comparisonCell(p.estimated_savings, (v) => formatCost(v, currency))}</td>
      <td class="mono-value">${p.charging_sessions ?? 0}</td>
    </tr>
  `).join('');
}
export function buildYearSelectorHtml(years, selectedYear) {
  const yearList = Array.isArray(years) && years.length ? years : [selectedYear];
  return `
    <label class="stats-year-select">
      <span class="stats-year-select__label">Year</span>
      <select class="form-select stats-year-select__input" data-stats-year-select aria-label="Select year">
        ${yearList.map((y) => `
          <option value="${y}"${Number(y) === Number(selectedYear) ? ' selected' : ''}>${y}</option>
        `).join('')}
      </select>
    </label>`;
}
function monthCellStatsHtml(stats, currency) {
  if (!stats) return '';
  return `
    <div class="stats-month-cell__stat mono-value">${formatEnergy(stats.total_charging_energy_kwh)}</div>
    <div class="stats-month-cell__stat mono-value">${formatCost(stats.total_charging_cost, currency)}</div>
    <div class="stats-month-cell__stat">${stats.charging_sessions ?? 0} sessions</div>`;
}
export function buildMonthGridHtml({
  year,
  monthsByYear,
  currentMonth,
  selectedMonth,
  compareMode,
  compareMonths,
  currency,
}) {
  const yearKey = String(year);
  const yearGrid = monthsByYear?.[yearKey] || {};
  return `
    <div class="stats-month-grid" role="list" aria-label="Monthly overview for ${year}">
      ${MONTH_SHORT_NAMES.map((shortName, idx) => {
        const monthNum = idx + 1;
        const monthKey = `${yearKey}-${String(monthNum).padStart(2, '0')}`;
        const stats = yearGrid[monthKey] ?? null;
        const hasData = stats != null;
        const isCurrent = monthKey === currentMonth;
        const isSelected = monthKey === selectedMonth && !compareMode;
        const isCompared = compareMonths.includes(monthKey);
        const classes = [
          'stats-month-cell',
          hasData ? 'stats-month-cell--has-data' : 'stats-month-cell--empty',
          isCurrent ? 'stats-month-cell--current' : '',
          isSelected ? 'stats-month-cell--selected' : '',
          compareMode && hasData ? 'stats-month-cell--compareable' : '',
          isCompared ? 'stats-month-cell--compared' : '',
        ].filter(Boolean).join(' ');
        const checkmark = compareMode && hasData
          ? `<span class="stats-month-cell__check" aria-hidden="true">${isCompared ? '✓' : ''}</span>`
          : '';
        const currentBadge = isCurrent
          ? '<span class="stats-month-cell__badge">Current</span>'
          : '';
        return `
          <button
            type="button"
            class="${classes}"
            data-month-key="${monthKey}"
            data-has-data="${hasData ? 'true' : 'false'}"
            role="listitem"
            ${hasData ? '' : 'disabled'}
            aria-pressed="${isSelected || isCompared ? 'true' : 'false'}"
          >
            ${checkmark}
            <span class="stats-month-cell__name">${shortName}</span>
            ${currentBadge}
            ${hasData ? monthCellStatsHtml(stats, currency) : '<span class="stats-month-cell__empty">No data</span>'}
          </button>`;
      }).join('')}
    </div>`;
}
export function buildCompareBarHtml(compareMonths, compareMode) {
  if (!compareMode) return '';
  const sorted = [...compareMonths].sort();
  const chips = sorted.map((key) => `
    <span class="stats-compare-chip">
      <span>${formatMonthKeyLabel(key)}</span>
      <button type="button" class="stats-compare-chip__remove" data-remove-compare-month="${key}" aria-label="Remove ${formatMonthKeyLabel(key)}">×</button>
    </span>
  `).join('');
  const canCompare = sorted.length >= 2;
  return `
    <div class="stats-compare-bar" data-stats-compare-bar>
      <div class="stats-compare-bar__chips">${chips || '<span class="form-hint stats-compare-bar__hint">Select 2 or more months to compare</span>'}</div>
      <button
        type="button"
        class="btn-primary stats-compare-bar__action"
        data-stats-run-compare
        ${canCompare ? '' : 'disabled'}
      >Compare</button>
    </div>`;
}
export function toggleCompareMonth(compareMonths, monthKey) {
  const set = new Set(compareMonths);
  if (set.has(monthKey)) {
    set.delete(monthKey);
  } else {
    set.add(monthKey);
  }
  return [...set].sort();
}
function formatMetricValue(value, format, currency) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  switch (format) {
    case 'energy': return formatEnergy(value);
    case 'cost': return formatCost(value, currency);
    case 'price': return formatPrice(value, currency);
    case 'power': return formatPower(value);
    case 'hours': return hoursToDuration(value);
    case 'int': return String(Math.round(value));
    default: return String(value);
  }
}
export function deltaDirectionClass(metricKey, absDelta, lowerIsBetter) {
  if (absDelta == null || absDelta === 0) return 'stats-delta--neutral';
  const improved = lowerIsBetter ? absDelta < 0 : absDelta > 0;
  if (improved) return 'stats-delta--good';
  return 'stats-delta--bad';
}
export function formatDeltaHtml(delta, metric, currency) {
  if (!delta || (delta.abs == null && delta.pct == null)) {
    return '<span class="stats-delta stats-delta--neutral">—</span>';
  }
  const cls = deltaDirectionClass(metric.key, delta.abs, metric.lowerIsBetter);
  const absStr = delta.abs != null ? formatMetricValue(Math.abs(delta.abs), metric.format, currency) : '';
  const sign = delta.abs > 0 ? '+' : delta.abs < 0 ? '−' : '';
  const pctStr = delta.pct != null ? ` (${sign}${Math.abs(delta.pct).toFixed(1)}%)` : '';
  const display = delta.abs != null
    ? `${sign}${absStr}${pctStr}`
    : (delta.pct != null ? `${sign}${Math.abs(delta.pct).toFixed(1)}%` : '—');
  return `<span class="stats-delta ${cls}">${display}</span>`;
}
export function buildMonthComparisonTableHtml(comparisonData, currency) {
  if (!comparisonData?.months?.length) return '';
  const months = comparisonData.months;
  const stats = comparisonData.stats || {};
  const deltas = comparisonData.deltas || {};
  const monthHeaders = months.map((m) => `<th>${formatMonthKeyLabel(m)}</th>`).join('');
  const deltaHeaders = [];
  for (let i = 1; i < months.length; i += 1) {
    const prev = months[i - 1];
    const curr = months[i];
    const shortPrev = formatMonthKeyLabel(prev).split(' ')[0];
    const shortCurr = formatMonthKeyLabel(curr).split(' ')[0];
    deltaHeaders.push(`<th class="stats-delta-col">Δ ${shortCurr} vs ${shortPrev}</th>`);
  }
  const rows = MONTH_COMPARISON_METRICS.map((metric) => {
    const cells = months.map((m) => {
      const val = stats[m]?.[metric.key];
      return `<td class="mono-value">${formatMetricValue(val, metric.format, currency)}</td>`;
    }).join('');
    const deltaCells = [];
    for (let i = 1; i < months.length; i += 1) {
      const deltaKey = `${months[i]}_vs_${months[i - 1]}`;
      const delta = deltas[deltaKey]?.[metric.key];
      deltaCells.push(`<td class="stats-delta-col">${formatDeltaHtml(delta, metric, currency)}</td>`);
    }
    return `
      <tr>
        <td>${metric.label}</td>
        ${cells}
        ${deltaCells.join('')}
      </tr>`;
  }).join('');
  return `
    <table class="schedule-table stats-comparison-table stats-month-comparison-table">
      <thead>
        <tr>
          <th>Metric</th>
          ${monthHeaders}
          ${deltaHeaders.join('')}
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}
const CHIP_METRICS = [
  { key: 'total_charging_energy_kwh', label: 'Energy', format: 'energy', lowerIsBetter: false },
  { key: 'total_charging_cost', label: 'Cost', format: 'cost', lowerIsBetter: true },
  { key: 'avg_charging_price', label: 'Avg charging price', format: 'price', lowerIsBetter: true },
];
export function buildMonthComparisonChipsHtml(comparisonData, currency) {
  if (!comparisonData?.months || comparisonData.months.length < 2) return '';
  const months = comparisonData.months;
  const deltas = comparisonData.deltas || {};
  const chips = [];
  for (let i = 1; i < months.length; i += 1) {
    const deltaKey = `${months[i]}_vs_${months[i - 1]}`;
    const pairDeltas = deltas[deltaKey] || {};
    for (const metric of CHIP_METRICS) {
      const delta = pairDeltas[metric.key];
      if (!delta || delta.abs == null) continue;
      const cls = deltaDirectionClass(metric.key, delta.abs, metric.lowerIsBetter);
      const sign = delta.abs > 0 ? '+' : '−';
      const absStr = formatMetricValue(Math.abs(delta.abs), metric.format, currency);
      const pctStr = delta.pct != null ? ` (${sign}${Math.abs(delta.pct).toFixed(1)}%)` : '';
      const label = months.length === 2
        ? metric.label
        : `${metric.label} (${formatMonthKeyLabel(months[i]).split(' ')[0]})`;
      chips.push(`<span class="stats-summary-chip ${cls}">${label} ${sign}${absStr}${pctStr}</span>`);
    }
  }
  if (!chips.length) return '';
  return `<div class="stats-summary-chips">${chips.join('')}</div>`;
}
function buildChartLegend(months) {
  return `
    <div class="chart-legend stats-chart-legend">
      ${months.map((m, i) => `
        <span class="chart-legend__item">
          <span class="chart-legend__swatch" style="background:${MONTH_CHART_COLORS[i % MONTH_CHART_COLORS.length]}" aria-hidden="true"></span>
          ${formatMonthKeyLabel(m)}
        </span>
      `).join('')}
    </div>`;
}
function buildOverlayBarChart(months, statsByMonth, valueKey, title, formatter) {
  const W = 560;
  const H = 200;
  const padL = 44;
  const padR = 12;
  const padT = 20;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const allDays = new Set();
  months.forEach((m) => {
    (statsByMonth[m]?.daily_series || []).forEach((d) => {
      allDays.add(Number(d.date.split('-')[2]));
    });
  });
  const days = [...allDays].sort((a, b) => a - b);
  if (!days.length) {
    return `<p class="form-hint">No daily data for this chart.</p>`;
  }
  let maxVal = 0;
  months.forEach((m) => {
    (statsByMonth[m]?.daily_series || []).forEach((d) => {
      const v = Number(d[valueKey]);
      if (!Number.isNaN(v)) maxVal = Math.max(maxVal, v);
    });
  });
  if (maxVal <= 0) maxVal = 1;
  const xAt = (dayIdx) => padL + (dayIdx / Math.max(days.length - 1, 1)) * plotW;
  const yAt = (v) => padT + plotH - (v / maxVal) * plotH;
  const barGroupW = plotW / days.length;
  const barW = Math.max(2, (barGroupW / months.length) * 0.75);
  let grid = '';
  for (let i = 0; i <= 4; i += 1) {
    const y = padT + (plotH / 4) * i;
    grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${(padL + plotW).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${CHART_GRID_COLOR}" stroke-width="1"/>`;
  }
  let bars = '';
  days.forEach((day, dayIdx) => {
    const cx = padL + dayIdx * barGroupW + barGroupW / 2;
    months.forEach((m, mi) => {
      const series = statsByMonth[m]?.daily_series || [];
      const point = series.find((d) => Number(d.date.split('-')[2]) === day);
      const val = point ? Number(point[valueKey]) : 0;
      if (!val || Number.isNaN(val)) return;
      const x = cx - (barW * months.length) / 2 + mi * barW;
      const y = yAt(val);
      const h = padT + plotH - y;
      const color = MONTH_CHART_COLORS[mi % MONTH_CHART_COLORS.length];
      bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" fill="${color}" opacity="0.85"/>`;
    });
  });
  let xLabels = '';
  const labelStep = days.length > 15 ? 5 : days.length > 8 ? 2 : 1;
  days.forEach((day, dayIdx) => {
    if (dayIdx % labelStep !== 0 && dayIdx !== days.length - 1) return;
    const x = xAt(dayIdx);
    xLabels += `<text x="${x.toFixed(1)}" y="${(H - 6).toFixed(1)}" font-size="${CHART_FONT.tick}" fill="${CHART_TICK_COLOR}" text-anchor="middle">${day}</text>`;
  });
  return `
    <div class="stats-chart-block">
      <div class="stats-chart-block__title">${title}</div>
      ${buildChartLegend(months)}
      <svg class="chart-svg stats-daily-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${grid}
        ${bars}
        ${xLabels}
      </svg>
    </div>`;
}
function buildOverlayLineChart(months, statsByMonth, valueKey, title, formatter) {
  const W = 560;
  const H = 200;
  const padL = 44;
  const padR = 12;
  const padT = 20;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const allDays = new Set();
  months.forEach((m) => {
    (statsByMonth[m]?.daily_series || []).forEach((d) => {
      allDays.add(Number(d.date.split('-')[2]));
    });
  });
  const days = [...allDays].sort((a, b) => a - b);
  if (!days.length) {
    return `<p class="form-hint">No daily data for this chart.</p>`;
  }
  let maxVal = 0;
  months.forEach((m) => {
    (statsByMonth[m]?.daily_series || []).forEach((d) => {
      const v = Number(d[valueKey]);
      if (!Number.isNaN(v) && v != null) maxVal = Math.max(maxVal, v);
    });
  });
  if (maxVal <= 0) maxVal = 1;
  const xAt = (dayIdx) => padL + (dayIdx / Math.max(days.length - 1, 1)) * plotW;
  const yAt = (v) => padT + plotH - (v / maxVal) * plotH;
  let grid = '';
  for (let i = 0; i <= 4; i += 1) {
    const y = padT + (plotH / 4) * i;
    grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${(padL + plotW).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${CHART_GRID_COLOR}" stroke-width="1"/>`;
  }
  let lines = '';
  months.forEach((m, mi) => {
    const series = statsByMonth[m]?.daily_series || [];
    const color = MONTH_CHART_COLORS[mi % MONTH_CHART_COLORS.length];
    const points = days.map((day, dayIdx) => {
      const point = series.find((d) => Number(d.date.split('-')[2]) === day);
      const val = point?.[valueKey];
      if (val == null || Number.isNaN(Number(val))) return null;
      return { x: xAt(dayIdx), y: yAt(Number(val)) };
    }).filter(Boolean);
    if (points.length < 2) return;
    const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    lines += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" opacity="0.9"/>`;
  });
  let xLabels = '';
  const labelStep = days.length > 15 ? 5 : days.length > 8 ? 2 : 1;
  days.forEach((day, dayIdx) => {
    if (dayIdx % labelStep !== 0 && dayIdx !== days.length - 1) return;
    const x = xAt(dayIdx);
    xLabels += `<text x="${x.toFixed(1)}" y="${(H - 6).toFixed(1)}" font-size="${CHART_FONT.tick}" fill="${CHART_TICK_COLOR}" text-anchor="middle">${day}</text>`;
  });
  return `
    <div class="stats-chart-block">
      <div class="stats-chart-block__title">${title}</div>
      ${buildChartLegend(months)}
      <svg class="chart-svg stats-daily-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${grid}
        ${lines}
        ${xLabels}
      </svg>
    </div>`;
}
export function buildMonthComparisonChartsHtml(comparisonData, currency) {
  if (!comparisonData?.months?.length) return '';
  const months = comparisonData.months;
  const statsByMonth = comparisonData.stats || {};
  return `
    <div class="stats-charts-grid">
      ${buildOverlayBarChart(months, statsByMonth, 'charging_energy_kwh', 'Daily energy (kWh)', formatEnergy)}
      ${buildOverlayLineChart(months, statsByMonth, 'avg_price', 'Daily avg price', (v) => formatPrice(v, currency))}
    </div>`;
}
function buildNoPriceBannerHtml() {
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
export function buildStatisticsSkeletonHtml() {
  return `
    <div class="stats-page" data-stats-root>
      <div class="stats-page__header">
        <h2 class="stats-page__title">Statistics</h2>
        <p class="stats-page__subtitle">
          Charging energy, cost and price performance over recent activity and calendar months.
        </p>
      </div>
      <div data-stats-banner-slot></div>
      <section class="stats-section" aria-labelledby="stats-recent-heading">
        <div class="stats-section__head">
          <h3 class="stats-section__title" id="stats-recent-heading">Recent activity</h3>
          <p class="stats-section__hint">Sliding windows relative to now.</p>
        </div>
        <div data-stats-rolling-tabs></div>
        <div class="card card--named stats-detail-card" data-stats-rolling-detail-card>
          <div data-stats-rolling-detail-header></div>
          <div class="card-body" data-stats-rolling-detail-body></div>
        </div>
        <div data-stats-comparison-slot></div>
      </section>
      <section class="stats-section stats-section--monthly" aria-labelledby="stats-monthly-heading">
        <div class="stats-section__head">
          <h3 class="stats-section__title" id="stats-monthly-heading">Monthly history</h3>
          <p class="stats-section__hint">Full-month records from persisted daily rollups.</p>
        </div>
        <div class="stats-monthly-toolbar">
          <div data-stats-year-select-slot></div>
          <button type="button" class="btn-secondary stats-compare-toggle" data-stats-compare-toggle>Compare</button>
        </div>
        <div data-stats-month-grid-slot></div>
        <div data-stats-compare-bar-slot></div>
        <div class="card card--named stats-detail-card stats-detail-card--month" data-stats-month-detail-card hidden>
          <div data-stats-month-detail-header></div>
          <div class="card-body" data-stats-month-detail-body></div>
        </div>
        <div data-stats-month-comparison-slot></div>
      </section>
    </div>`;
}
export function resolveActivePeriodStats(statsData, selection) {
  if (!statsData) return null;
  if (selection.mode === 'month') {
    return resolveMonthStats(statsData, selection.month);
  }
  return statsData.periods?.[selection.rolling] || null;
}
function resolveActiveLabel(statsData, selection) {
  const stats = resolveActivePeriodStats(statsData, selection);
  return stats?.label || 'Statistics';
}
/**
 * Align selection with available stats periods without clobbering explicit user choices.
 * @param {object|null} statsData
 * @param {object} selection
 * @param {{ hasUserSelection?: boolean, lastUserRolling?: string|null }} [opts]
 */
export function normalizeSelection(statsData, selection, {
  hasUserSelection = false,
  lastUserRolling = null,
} = {}) {
  let { mode, rolling, month, year, compareMode, compareMonths } = { ...selection };
  if (!hasUserSelection && statsData?.default_period) {
    rolling = statsData.default_period;
  } else if (statsData?.periods && !statsData.periods[rolling] && !hasUserSelection) {
    rolling = statsData.default_period || rolling;
  }
  if (mode === 'month' && month && statsData) {
    const monthStats = resolveMonthStats(statsData, month);
    if (!monthStats) {
      mode = 'rolling';
      rolling = lastUserRolling || rolling;
    }
  }
  if (statsData) {
    const defaultYear = getDefaultYear(statsData);
    const years = statsData.years || [];
    if (!year || (years.length && !years.includes(Number(year)))) {
      year = defaultYear;
    }
  }
  if (!Array.isArray(compareMonths)) {
    compareMonths = [];
  }
  return {
    mode,
    rolling,
    month: month ?? null,
    year: year ?? new Date().getFullYear(),
    compareMode: Boolean(compareMode),
    compareMonths,
  };
}
export function loadPersistedSelection() {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(SELECTION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}
export function persistSelection(selection, hasUserSelection, lastUserRolling) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(SELECTION_STORAGE_KEY, JSON.stringify({
      mode: selection.mode,
      rolling: selection.rolling,
      month: selection.month,
      year: selection.year,
      compareMode: selection.compareMode,
      compareMonths: selection.compareMonths,
      hasUserSelection,
      lastUserRolling,
    }));
  } catch {
    // sessionStorage may be unavailable in private mode / harness
  }
}
function defaultSelection() {
  const persisted = loadPersistedSelection();
  if (persisted) {
    return {
      selection: {
        mode: persisted.mode || 'rolling',
        rolling: persisted.rolling || 'last_7d',
        month: persisted.month ?? null,
        year: persisted.year ?? new Date().getFullYear(),
        compareMode: Boolean(persisted.compareMode),
        compareMonths: Array.isArray(persisted.compareMonths) ? persisted.compareMonths : [],
      },
      hasUserSelection: Boolean(persisted.hasUserSelection),
      lastUserRolling: persisted.lastUserRolling || persisted.rolling || 'last_7d',
    };
  }
  return {
    selection: {
      mode: 'rolling',
      rolling: 'last_7d',
      month: null,
      year: new Date().getFullYear(),
      compareMode: false,
      compareMonths: [],
    },
    hasUserSelection: false,
    lastUserRolling: 'last_7d',
  };
}
export function renderStatistics(container, state, conn) {
  const defaults = defaultSelection();
  let selection = { ...defaults.selection };
  let hasUserSelection = defaults.hasUserSelection;
  let lastUserRolling = defaults.lastUserRolling;
  let statsData = null;
  let loading = true;
  let stale = false;
  let fetchGeneration = 0;
  let lastStatsFetchAt = 0;
  let refreshTimer = null;
  let interactionsWired = false;
  let clickHandler = null;
  let changeHandler = null;
  let monthComparisonData = null;
  let monthComparisonLoading = false;
  let monthComparisonError = null;
  let comparisonFetchGeneration = 0;
  function saveSelectionState() {
    persistSelection(selection, hasUserSelection, lastUserRolling);
  }
  function applySelectionFromStats() {
    if (!statsData) return;
    if (!hasUserSelection && statsData.default_period) {
      selection = normalizeSelection(statsData, {
        ...selection,
        rolling: statsData.default_period,
      }, { hasUserSelection: false, lastUserRolling });
    } else {
      selection = normalizeSelection(statsData, selection, {
        hasUserSelection,
        lastUserRolling,
      });
    }
    saveSelectionState();
  }
  function ensureSkeleton() {
    if (container.querySelector('[data-stats-root]')) return;
    container.innerHTML = buildStatisticsSkeletonHtml();
    wireInteractions();
  }
  function wireInteractions() {
    if (interactionsWired) return;
    interactionsWired = true;
    clickHandler = (event) => {
      const rollingBtn = event.target.closest('[data-rolling-period]');
      if (rollingBtn) {
        hasUserSelection = true;
        lastUserRolling = rollingBtn.dataset.rollingPeriod;
        selection = {
          ...selection,
          mode: 'rolling',
          rolling: lastUserRolling,
        };
        saveSelectionState();
        updateRollingTabActiveStates();
        updateRollingDetailCard();
        return;
      }
      const compareToggle = event.target.closest('[data-stats-compare-toggle]');
      if (compareToggle) {
        selection = {
          ...selection,
          compareMode: !selection.compareMode,
        };
        if (!selection.compareMode) {
          monthComparisonData = null;
          monthComparisonError = null;
        }
        saveSelectionState();
        updateCompareToggle();
        updateMonthGrid();
        updateCompareBar();
        updateMonthDetailCard();
        updateMonthComparisonView();
        return;
      }
      const monthCell = event.target.closest('[data-month-key]');
      if (monthCell && monthCell.dataset.hasData === 'true') {
        hasUserSelection = true;
        const monthKey = monthCell.dataset.monthKey;
        if (selection.compareMode) {
          selection = {
            ...selection,
            compareMonths: toggleCompareMonth(selection.compareMonths, monthKey),
          };
          saveSelectionState();
          updateMonthGrid();
          updateCompareBar();
          return;
        }
        selection = {
          ...selection,
          mode: 'month',
          month: monthKey,
        };
        saveSelectionState();
        updateMonthGrid();
        updateMonthDetailCard();
        return;
      }
      const removeBtn = event.target.closest('[data-remove-compare-month]');
      if (removeBtn) {
        const monthKey = removeBtn.dataset.removeCompareMonth;
        selection = {
          ...selection,
          compareMonths: selection.compareMonths.filter((m) => m !== monthKey),
        };
        monthComparisonData = null;
        monthComparisonError = null;
        saveSelectionState();
        updateMonthGrid();
        updateCompareBar();
        updateMonthComparisonView();
        return;
      }
      const runCompare = event.target.closest('[data-stats-run-compare]');
      if (runCompare) {
        fetchMonthComparison();
      }
    };
    changeHandler = (event) => {
      const yearSelect = event.target.closest('[data-stats-year-select]');
      if (yearSelect) {
        hasUserSelection = true;
        selection = {
          ...selection,
          year: Number(yearSelect.value),
        };
        saveSelectionState();
        updateMonthGrid();
      }
    };
    container.addEventListener('click', clickHandler);
    container.addEventListener('change', changeHandler);
  }
  function updateBanner() {
    const slot = container.querySelector('[data-stats-banner-slot]');
    if (!slot) return;
    slot.innerHTML = !state.has_price_entity ? buildNoPriceBannerHtml() : '';
  }
  function updateRollingTabs() {
    const slot = container.querySelector('[data-stats-rolling-tabs]');
    if (!slot) return;
    if (!statsData) {
      slot.innerHTML = '';
      return;
    }
    const existing = slot.querySelector('[data-rolling-period]');
    if (!existing) {
      slot.innerHTML = buildRollingPeriodTabsHtml(selection.rolling, statsData.periods || {});
      return;
    }
    updateRollingTabActiveStates();
  }
  function updateRollingTabActiveStates() {
    container.querySelectorAll('[data-rolling-period]').forEach((btn) => {
      const active = selection.mode === 'rolling' && btn.dataset.rollingPeriod === selection.rolling;
      btn.classList.toggle('stats-period-tabs__btn--active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }
  function updateYearSelector() {
    const slot = container.querySelector('[data-stats-year-select-slot]');
    if (!slot || !statsData) return;
    const years = statsData.years?.length ? statsData.years : [getDefaultYear(statsData)];
    const existing = slot.querySelector('[data-stats-year-select]');
    if (existing) {
      if (Number(existing.value) !== Number(selection.year)) {
        existing.value = String(selection.year);
      }
      const currentOptions = [...existing.options].map((o) => o.value);
      const newOptions = years.map(String);
      if (currentOptions.join(',') !== newOptions.join(',')) {
        slot.innerHTML = buildYearSelectorHtml(years, selection.year);
      }
      return;
    }
    slot.innerHTML = buildYearSelectorHtml(years, selection.year);
  }
  function updateCompareToggle() {
    const btn = container.querySelector('[data-stats-compare-toggle]');
    if (!btn) return;
    btn.classList.toggle('stats-compare-toggle--active', selection.compareMode);
    btn.setAttribute('aria-pressed', selection.compareMode ? 'true' : 'false');
    btn.textContent = selection.compareMode ? 'Done comparing' : 'Compare';
  }
  function updateMonthGrid() {
    const slot = container.querySelector('[data-stats-month-grid-slot]');
    if (!slot) return;
    if (!statsData) {
      slot.innerHTML = '';
      return;
    }
    const currency = currencySymbol(statsData || state);
    const html = buildMonthGridHtml({
      year: selection.year,
      monthsByYear: statsData.months_by_year || {},
      currentMonth: statsData.current_month,
      selectedMonth: selection.mode === 'month' ? selection.month : null,
      compareMode: selection.compareMode,
      compareMonths: selection.compareMonths,
      currency,
    });
    const existing = slot.querySelector('.stats-month-grid');
    if (existing) {
      existing.outerHTML = html;
      return;
    }
    slot.innerHTML = html;
  }
  function updateCompareBar() {
    const slot = container.querySelector('[data-stats-compare-bar-slot]');
    if (!slot) return;
    slot.innerHTML = buildCompareBarHtml(selection.compareMonths, selection.compareMode);
  }
  function buildUpdatedMeta() {
    if (!statsData?.generated_at) return stale ? 'Data may be outdated' : '';
    const base = `Updated ${formatTime(statsData.generated_at)}`;
    return stale ? `${base} · refresh pending` : base;
  }
  function updateRollingDetailCard() {
    const headerSlot = container.querySelector('[data-stats-rolling-detail-header]');
    const bodySlot = container.querySelector('[data-stats-rolling-detail-body]');
    const card = container.querySelector('[data-stats-rolling-detail-card]');
    if (!headerSlot || !bodySlot) return;
    const currency = currencySymbol(statsData || state);
    const rollingStats = statsData?.periods?.[selection.rolling] || null;
    const activeLabel = rollingStats?.label || statsData?.periods?.[selection.rolling]?.label || 'Recent activity';
    headerSlot.innerHTML = buildCardNameHtml(activeLabel, buildUpdatedMeta());
    if (card) card.classList.toggle('stats-detail-card--stale', stale);
    if (loading && !statsData) {
      bodySlot.innerHTML = '<p class="form-hint">Loading statistics…</p>';
      return;
    }
    bodySlot.innerHTML = buildPeriodDetailHtml(rollingStats, currency);
  }
  function updateMonthDetailCard() {
    const card = container.querySelector('[data-stats-month-detail-card]');
    const headerSlot = container.querySelector('[data-stats-month-detail-header]');
    const bodySlot = container.querySelector('[data-stats-month-detail-body]');
    if (!card || !headerSlot || !bodySlot) return;
    const show = selection.mode === 'month' && selection.month && !selection.compareMode;
    card.hidden = !show;
    if (!show) return;
    const currency = currencySymbol(statsData || state);
    const monthStats = resolveMonthStats(statsData, selection.month);
    const label = monthStats?.label || formatMonthKeyLabel(selection.month);
    headerSlot.innerHTML = buildCardNameHtml(label, buildUpdatedMeta());
    card.classList.toggle('stats-detail-card--stale', stale);
    if (loading && !statsData) {
      bodySlot.innerHTML = '<p class="form-hint">Loading statistics…</p>';
      return;
    }
    bodySlot.innerHTML = buildPeriodDetailHtml(monthStats, currency);
  }
  function updateComparisonTable() {
    const slot = container.querySelector('[data-stats-comparison-slot]');
    if (!slot) return;
    if (loading && !statsData) {
      slot.innerHTML = '';
      return;
    }
    if (!statsData) {
      slot.innerHTML = '';
      return;
    }
    const currency = currencySymbol(statsData || state);
    const rowsHtml = buildComparisonRowsHtml(statsData, currency);
    if (!rowsHtml) {
      slot.innerHTML = '';
      return;
    }
    const existingWrap = slot.querySelector('[data-stats-comparison-wrap]');
    const savedScrollLeft = existingWrap?.scrollLeft ?? 0;
    if (existingWrap) {
      const tbody = existingWrap.querySelector('tbody');
      if (tbody) {
        tbody.innerHTML = rowsHtml;
        existingWrap.scrollLeft = savedScrollLeft;
        return;
      }
    }
    slot.innerHTML = `
      <div class="card card--named stats-comparison-card">
        ${buildCardNameHtml('Period comparison', 'Rolling windows only')}
        <div class="card-body stats-comparison-wrap" data-stats-comparison-wrap>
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
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>`;
    const wrap = slot.querySelector('[data-stats-comparison-wrap]');
    if (wrap) wrap.scrollLeft = savedScrollLeft;
  }
  function updateMonthComparisonView() {
    const slot = container.querySelector('[data-stats-month-comparison-slot]');
    if (!slot) return;
    if (!monthComparisonData && !monthComparisonLoading && !monthComparisonError) {
      slot.innerHTML = '';
      return;
    }
    const currency = currencySymbol(statsData || state);
    const existingCard = slot.querySelector('[data-stats-month-comparison-card]');
    if (monthComparisonLoading) {
      if (existingCard) {
        const body = existingCard.querySelector('[data-stats-month-comparison-body]');
        if (body) body.innerHTML = '<p class="form-hint">Loading comparison…</p>';
        return;
      }
      slot.innerHTML = `
        <div class="card card--named stats-comparison-card" data-stats-month-comparison-card>
          ${buildCardNameHtml('Month comparison')}
          <div class="card-body" data-stats-month-comparison-body>
            <p class="form-hint">Loading comparison…</p>
          </div>
        </div>`;
      return;
    }
    if (monthComparisonError) {
      if (existingCard) {
        const body = existingCard.querySelector('[data-stats-month-comparison-body]');
        if (body) {
          body.innerHTML = `<p class="form-hint stats-comparison-error">${monthComparisonError}</p>`;
        }
        return;
      }
      slot.innerHTML = `
        <div class="card card--named stats-comparison-card" data-stats-month-comparison-card>
          ${buildCardNameHtml('Month comparison')}
          <div class="card-body" data-stats-month-comparison-body>
            <p class="form-hint stats-comparison-error">${monthComparisonError}</p>
          </div>
        </div>`;
      return;
    }
    if (!monthComparisonData) {
      slot.innerHTML = '';
      return;
    }
    const chips = buildMonthComparisonChipsHtml(monthComparisonData, currency);
    const table = buildMonthComparisonTableHtml(monthComparisonData, currency);
    const charts = buildMonthComparisonChartsHtml(monthComparisonData, currency);
    const bodyHtml = `
      ${chips}
      <div class="stats-comparison-wrap" data-stats-month-comparison-wrap>
        ${table}
      </div>
      ${charts}`;
    if (existingCard) {
      const body = existingCard.querySelector('[data-stats-month-comparison-body]');
      if (body) body.innerHTML = bodyHtml;
      return;
    }
    slot.innerHTML = `
      <div class="card card--named stats-comparison-card" data-stats-month-comparison-card>
        ${buildCardNameHtml('Month comparison')}
        <div class="card-body" data-stats-month-comparison-body>
          ${bodyHtml}
        </div>
      </div>`;
  }
  async function fetchMonthComparison() {
    if (selection.compareMonths.length < 2) return;
    const generation = ++comparisonFetchGeneration;
    monthComparisonLoading = true;
    monthComparisonError = null;
    updateMonthComparisonView();
    const result = await conn.getMonthComparison(selection.compareMonths);
    if (generation !== comparisonFetchGeneration) return;
    monthComparisonLoading = false;
    if (result && typeof result === 'object') {
      monthComparisonData = result;
      monthComparisonError = null;
    } else {
      monthComparisonData = null;
      monthComparisonError = 'Could not load month comparison. Try again.';
    }
    updateMonthComparisonView();
  }
  function repaintContent() {
    ensureSkeleton();
    updateBanner();
    updateRollingTabs();
    updateRollingDetailCard();
    updateComparisonTable();
    updateYearSelector();
    updateCompareToggle();
    updateMonthGrid();
    updateCompareBar();
    updateMonthDetailCard();
    if (monthComparisonData || monthComparisonLoading || monthComparisonError) {
      updateMonthComparisonView();
    }
  }
  async function fetchStats({ background = false, force = false } = {}) {
    const now = Date.now();
    if (!force && background && statsData && now - lastStatsFetchAt < STATS_REFRESH_MS) {
      return;
    }
    const generation = ++fetchGeneration;
    if (!background && !statsData) {
      loading = true;
      updateRollingDetailCard();
    }
    const result = await conn.getStatistics();
    if (generation !== fetchGeneration) return;
    lastStatsFetchAt = Date.now();
    if (result && typeof result === 'object') {
      statsData = result;
      stale = false;
      applySelectionFromStats();
    } else if (statsData) {
      stale = true;
    } else {
      stale = true;
    }
    loading = false;
    repaintContent();
  }
  function maybeRefreshStats() {
    const elapsed = Date.now() - lastStatsFetchAt;
    if (!statsData) {
      fetchStats({ force: true });
      return;
    }
    if (elapsed >= STATS_REFRESH_MS) {
      fetchStats({ background: true });
    } else {
      updateBanner();
      updateRollingDetailCard();
      updateMonthDetailCard();
    }
  }
  ensureSkeleton();
  fetchStats({ force: true });
  refreshTimer = setInterval(() => {
    if (statsData) fetchStats({ background: true });
  }, STATS_REFRESH_MS);
  return {
    update(newState) {
      state = newState;
      maybeRefreshStats();
    },
    destroy() {
      if (refreshTimer) {
        clearInterval(refreshTimer);
        refreshTimer = null;
      }
      if (clickHandler) {
        container.removeEventListener('click', clickHandler);
        clickHandler = null;
      }
      if (changeHandler) {
        container.removeEventListener('change', changeHandler);
        changeHandler = null;
      }
      interactionsWired = false;
      fetchGeneration += 1;
      comparisonFetchGeneration += 1;
      saveSelectionState();
    },
  };
}
