/**
 * ui-kpi.js — shared KPI card markup for panel pages.
 */

import { priceCurrencyLabel } from './utils.js';

function formatDisplayValue(value, formatValue) {
  if (value == null || value === '') return '—';
  return formatValue(value);
}

/**
 * @param {string} label
 * @param {*} value
 * @param {object} [opts]
 * @param {string} [opts.unit]
 * @param {string} [opts.valueClass]
 * @param {boolean} [opts.large]
 * @param {(v: *) => string} [opts.formatValue]
 */
export function buildKpiCard(label, value, {
  unit = '',
  valueClass = '',
  large = false,
  formatValue = (v) => v,
} = {}) {
  const sizeClass = large ? 'kpi-value--lg' : '';
  return `
    <div class="kpi-card">
      <div class="kpi-label">${label}</div>
      <div class="kpi-value ${valueClass} ${sizeClass}">${formatDisplayValue(value, formatValue)}</div>
      ${unit ? `<div class="kpi-unit">${unit}</div>` : ''}
    </div>`;
}

/**
 * @param {string} label
 * @param {*} value
 * @param {string} currency
 * @param {object} [opts]
 * @param {string} [opts.valueClass]
 * @param {boolean} [opts.large]
 */
export function buildPriceKpiCard(label, value, currency, { valueClass = '', large = false } = {}) {
  const formatPriceNumber = (v) => {
    const num = parseFloat(v);
    return Number.isNaN(num) ? '—' : num.toFixed(2);
  };
  return buildKpiCard(label, value, {
    unit: `${priceCurrencyLabel(currency)}/kWh`,
    valueClass,
    large,
    formatValue: formatPriceNumber,
  });
}
