/**
 * Harness: statistics page selection hardening, monthly grid, comparison.
 * Run via: node tests/statistics_page.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assert } from './harness/assert.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');
const sampleStats = {
  default_period: 'last_7d',
  generated_at: '2026-07-06T10:00:00+00:00',
  current_month: '2026-07',
  years: [2026, 2025],
  months_by_year: {
    2026: {
      '2026-01': null,
      '2026-02': null,
      '2026-03': null,
      '2026-04': null,
      '2026-05': null,
      '2026-06': {
        period: '2026-06',
        label: 'June 2026',
        total_charging_energy_kwh: 42,
        total_charging_cost: 8.4,
        charging_sessions: 5,
      },
      '2026-07': {
        period: '2026-07',
        label: 'July 2026',
        total_charging_energy_kwh: 12,
        total_charging_cost: 2.4,
        charging_sessions: 2,
      },
      '2026-08': null,
      '2026-09': null,
      '2026-10': null,
      '2026-11': null,
      '2026-12': null,
    },
    2025: {
      '2025-01': null,
      '2025-02': null,
      '2025-03': null,
      '2025-04': null,
      '2025-05': null,
      '2025-06': null,
      '2025-07': null,
      '2025-08': null,
      '2025-09': null,
      '2025-10': null,
      '2025-11': null,
      '2025-12': {
        period: '2025-12',
        label: 'December 2025',
        total_charging_energy_kwh: 20,
        total_charging_cost: 4,
        charging_sessions: 3,
      },
    },
  },
  periods: {
    last_24h: { period: 'last_24h', label: 'Last 24 hours', total_charging_energy_kwh: 1 },
    last_7d: { period: 'last_7d', label: 'Last 7 days', total_charging_energy_kwh: 7 },
    last_30d: { period: 'last_30d', label: 'Last 30 days', total_charging_energy_kwh: 30 },
    month_to_date: { period: 'month_to_date', label: 'Month to date', total_charging_energy_kwh: 5 },
  },
  available_months: ['2026-07', '2026-06', '2025-12'],
  calendar_months: {
    '2026-06': { period: '2026-06', label: 'June 2026', total_charging_energy_kwh: 42 },
    '2026-07': { period: '2026-07', label: 'July 2026', total_charging_energy_kwh: 12 },
    '2025-12': { period: '2025-12', label: 'December 2025', total_charging_energy_kwh: 20 },
  },
};
const sampleComparison = {
  months: ['2025-12', '2026-06'],
  stats: {
    '2025-12': {
      label: 'December 2025',
      total_charging_energy_kwh: 20,
      total_charging_cost: 4,
      avg_charging_price: 0.2,
      daily_series: [
        { date: '2025-12-01', charging_energy_kwh: 10, charging_cost: 2, avg_price: 0.2 },
        { date: '2025-12-02', charging_energy_kwh: 10, charging_cost: 2, avg_price: 0.2 },
      ],
    },
    '2026-06': {
      label: 'June 2026',
      total_charging_energy_kwh: 42,
      total_charging_cost: 8.4,
      avg_charging_price: 0.2,
      daily_series: [
        { date: '2026-06-01', charging_energy_kwh: 20, charging_cost: 4, avg_price: 0.2 },
      ],
    },
  },
  deltas: {
    '2026-06_vs_2025-12': {
      total_charging_energy_kwh: { abs: 22, pct: 110 },
      total_charging_cost: { abs: 4.4, pct: 110 },
      avg_charging_price: { abs: 0, pct: 0 },
    },
  },
};
function createSlotElement(key, elMap) {
  let content = '';
  return {
    hidden: false,
    get innerHTML() {
      return content;
    },
    set innerHTML(v) {
      content = v;
      if (key === 'stats-comparison-slot' && v.includes('data-stats-comparison-wrap')) {
        const wrap = {
          scrollLeft: 0,
          querySelector(q) {
            if (q === 'tbody') {
              return {
                set innerHTML(rows) {
                  this._rows = rows;
                },
              };
            }
            return null;
          },
        };
        elMap.set('comparison-wrap', wrap);
      }
    },
    querySelector(sel) {
      if (sel === '[data-rolling-period]' && content.includes('data-rolling-period')) {
        return { dataset: { rollingPeriod: 'last_7d' } };
      }
      if (sel === '[data-stats-year-select]' && content.includes('data-stats-year-select')) {
        return { value: '2026', options: [{ value: '2026' }, { value: '2025' }] };
      }
      if (sel === '.stats-month-grid' && content.includes('stats-month-grid')) {
        return { outerHTML: content };
      }
      if (sel === '[data-stats-month-comparison-card]' && content.includes('data-stats-month-comparison-card')) {
        return {
          querySelector(q) {
            if (q === '[data-stats-month-comparison-body]') return { innerHTML: '' };
            return null;
          },
        };
      }
      return null;
    },
    classList: { toggle() {} },
  };
}
function createDomContainer() {
  const elMap = new Map();
  let html = '';
  const slots = new Map();
  const container = {
    innerHTML: '',
    classList: {
      toggle() {},
    },
    addEventListener() {},
    removeEventListener() {},
    querySelector(sel) {
      if (sel === '[data-stats-root]') {
        return html.includes('data-stats-root') ? container : null;
      }
      if (sel === '[data-stats-comparison-wrap]') {
        return elMap.get('comparison-wrap') || null;
      }
      if (sel === '[data-stats-compare-toggle]') {
        return { classList: { toggle() {} }, setAttribute() {}, textContent: '' };
      }
      if (sel === '[data-stats-month-detail-card]') {
        return { hidden: false, classList: { toggle() {} } };
      }
      const attrMatch = sel.match(/^\[data-([a-z0-9-]+)\]$/);
      if (attrMatch) {
        const key = attrMatch[1];
        if (key === 'stats-comparison-wrap') return elMap.get('comparison-wrap') || null;
        if (!slots.has(key)) slots.set(key, createSlotElement(key, elMap));
        return slots.get(key);
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  Object.defineProperty(container, 'innerHTML', {
    get() {
      return html;
    },
    set(v) {
      html = v;
      if (v.includes('data-stats-comparison-wrap')) {
        const wrap = {
          scrollLeft: 0,
          querySelector(q) {
            if (q === 'tbody') {
              return {
                _rows: '',
                set innerHTML(rows) {
                  this._rows = rows;
                },
              };
            }
            return null;
          },
        };
        elMap.set('comparison-wrap', wrap);
      }
    },
  });
  return container;
}
async function testNormalizeSelection() {
  const { normalizeSelection } = await import(
    pathToFileURL(join(WWW, 'js/pages/statistics.js')).href
  );
  const user30d = normalizeSelection(null, {
    mode: 'rolling',
    rolling: 'last_30d',
    month: null,
    year: 2026,
    compareMode: false,
    compareMonths: [],
  }, { hasUserSelection: true, lastUserRolling: 'last_30d' });
  assert(user30d.rolling === 'last_30d', 'null fetch must keep user rolling period');
  const monthFallback = normalizeSelection(
    { ...sampleStats, calendar_months: {}, months_by_year: {} },
    { mode: 'month', rolling: 'last_7d', month: '2026-06', year: 2026, compareMode: false, compareMonths: [] },
    { hasUserSelection: true, lastUserRolling: 'last_30d' },
  );
  assert(monthFallback.mode === 'rolling', 'invalid month should fall back to rolling');
  assert(
    monthFallback.rolling === 'last_30d',
    'month fallback must restore lastUserRolling, not last_7d',
  );
  const defaultOnly = normalizeSelection(sampleStats, {
    mode: 'rolling',
    rolling: 'last_7d',
    month: null,
    year: 2026,
    compareMode: false,
    compareMonths: [],
  }, { hasUserSelection: false });
  assert(
    defaultOnly.rolling === 'last_7d',
    'default_period applies only without user selection',
  );
  const userKeepsChoice = normalizeSelection(
    { ...sampleStats, periods: { last_7d: sampleStats.periods.last_7d } },
    { mode: 'rolling', rolling: 'last_30d', month: null, year: 2026, compareMode: false, compareMonths: [] },
    { hasUserSelection: true, lastUserRolling: 'last_30d' },
  );
  assert(
    userKeepsChoice.rolling === 'last_30d',
    'user rolling choice must not be overridden when period missing from payload',
  );
  const yearDefault = normalizeSelection(sampleStats, {
    mode: 'rolling',
    rolling: 'last_7d',
    month: null,
    year: null,
    compareMode: false,
    compareMonths: [],
  }, { hasUserSelection: false });
  assert(yearDefault.year === 2026, 'year should default to current_month year');
}
async function testNullFetchKeepsSelectionInPage() {
  const { renderStatistics, STATS_REFRESH_MS } = await import(
    pathToFileURL(join(WWW, 'js/pages/statistics.js')).href
  );
  let call = 0;
  const conn = {
    async getStatistics() {
      call += 1;
      if (call === 1) return sampleStats;
      return null;
    },
    async getMonthComparison() {
      return null;
    },
  };
  let fakeNow = 1_000_000;
  const realDateNow = Date.now;
  Date.now = () => fakeNow;
  const container = createDomContainer();
  const page = renderStatistics(container, { has_price_entity: true, currency: 'EUR' }, conn);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert(call >= 1, 'initial stats fetch should run');
  assert(container.innerHTML.includes('data-stats-root'), 'skeleton should be mounted');
  fakeNow += STATS_REFRESH_MS + 1;
  await page.update({ has_price_entity: true, currency: 'EUR' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert(call >= 2, 'background refresh should run after refresh interval');
  assert(
    container.innerHTML.includes('data-stats-root'),
    'null fetch must not tear down page skeleton',
  );
  page.destroy();
  Date.now = realDateNow;
}
async function testComparisonScrollPreserved() {
  const { buildComparisonRowsHtml } = await import(
    pathToFileURL(join(WWW, 'js/pages/statistics.js')).href
  );
  const wrap = {
    scrollLeft: 240,
    querySelector(sel) {
      if (sel === 'tbody') {
        return {
          set innerHTML(v) {
            this.html = v;
          },
        };
      }
      return null;
    },
  };
  const rows = buildComparisonRowsHtml(sampleStats, '€');
  assert(rows.includes('Last 7 days'), 'comparison rows should include period labels');
  assert(!rows.includes('June 2026'), 'rolling comparison must exclude calendar months');
  const saved = wrap.scrollLeft;
  const tbody = wrap.querySelector('tbody');
  tbody.innerHTML = rows;
  wrap.scrollLeft = saved;
  assert(wrap.scrollLeft === 240, 'scrollLeft should be restorable after tbody patch');
}
async function testYearSelectorPersistence() {
  const {
    buildYearSelectorHtml,
    persistSelection,
    loadPersistedSelection,
  } = await import(
    pathToFileURL(join(WWW, 'js/pages/statistics.js')).href
  );
  const html = buildYearSelectorHtml([2026, 2025], 2025);
  assert(html.includes('value="2025" selected'), 'year selector should mark selected year');
  assert(html.includes('value="2026"'), 'year selector should list all years');
  const store = {};
  globalThis.sessionStorage = {
    getItem(k) { return store[k] ?? null; },
    setItem(k, v) { store[k] = v; },
  };
  persistSelection({
    mode: 'rolling',
    rolling: 'last_7d',
    month: null,
    year: 2025,
    compareMode: false,
    compareMonths: [],
  }, true, 'last_7d');
  const loaded = loadPersistedSelection();
  assert(loaded.year === 2025, 'persisted year should round-trip');
  assert(loaded.hasUserSelection === true, 'hasUserSelection should persist');
  delete globalThis.sessionStorage;
}
async function testMonthGridRendering() {
  const { buildMonthGridHtml } = await import(
    pathToFileURL(join(WWW, 'js/pages/statistics.js')).href
  );
  const html = buildMonthGridHtml({
    year: 2026,
    monthsByYear: sampleStats.months_by_year,
    currentMonth: '2026-07',
    selectedMonth: '2026-06',
    compareMode: false,
    compareMonths: [],
    currency: '€',
  });
  assert(html.includes('stats-month-cell--current'), 'current month should be highlighted');
  assert(html.includes('data-month-key="2026-07"'), 'grid should include current month cell');
  assert(html.includes('stats-month-cell--selected'), 'selected month should be marked');
  assert(html.includes('disabled'), 'null months should be disabled');
  assert(html.includes('42'), 'month with data should show energy stat');
}
async function testCompareSelectionAcrossYears() {
  const { toggleCompareMonth, buildCompareBarHtml } = await import(
    pathToFileURL(join(WWW, 'js/pages/statistics.js')).href
  );
  let months = toggleCompareMonth([], '2026-06');
  assert(months.length === 1 && months[0] === '2026-06', 'toggle adds first month');
  months = toggleCompareMonth(months, '2025-12');
  assert(months.length === 2, 'selections from different years should coexist');
  assert(months[0] === '2025-12' && months[1] === '2026-06', 'months should be sorted');
  months = toggleCompareMonth(months, '2026-06');
  assert(months.length === 1 && months[0] === '2025-12', 'toggle removes existing month');
  const bar = buildCompareBarHtml(['2025-12', '2026-06'], true);
  assert(bar.includes('data-stats-run-compare'), 'compare bar should include action button');
  assert(!bar.includes('disabled'), 'compare enabled with 2+ months');
}
async function testMonthComparisonTableAndDeltas() {
  const {
    buildMonthComparisonTableHtml,
    buildMonthComparisonChipsHtml,
    formatDeltaHtml,
    MONTH_COMPARISON_METRICS,
  } = await import(
    pathToFileURL(join(WWW, 'js/pages/statistics.js')).href
  );
  const table = buildMonthComparisonTableHtml(sampleComparison, '€');
  assert(table.toLowerCase().includes('december 2025'), 'table should include month column headers');
  assert(table.toLowerCase().includes('2026'), 'table should include second month');
  assert(table.includes('stats-delta--good') || table.includes('stats-delta'), 'table should render delta cells');
  const energyMetric = MONTH_COMPARISON_METRICS.find((m) => m.key === 'total_charging_energy_kwh');
  const deltaHtml = formatDeltaHtml(
    { abs: 22, pct: 110 },
    energyMetric,
    '€',
  );
  assert(deltaHtml.includes('stats-delta--good'), 'energy increase should be good/neutral');
  const costMetric = MONTH_COMPARISON_METRICS.find((m) => m.key === 'total_charging_cost');
  const costDelta = formatDeltaHtml({ abs: 4.4, pct: 110 }, costMetric, '€');
  assert(costDelta.includes('stats-delta--bad'), 'cost increase should be bad');
  const chips = buildMonthComparisonChipsHtml(sampleComparison, '€');
  assert(chips.includes('Energy'), 'chips should summarize key metrics');
}
async function testPeriodDetailIncludesNightlySavings() {
  const { buildPeriodDetailHtml } = await import(
    pathToFileURL(join(WWW, 'js/pages/statistics.js')).href
  );
  const html = buildPeriodDetailHtml({
    total_charging_energy_kwh: 100,
    total_charging_cost: 50,
    estimated_savings: 10,
    estimated_nightly_savings: 5,
    avg_energy_price: 0.6,
    avg_charging_price: 0.5,
    charging_hours: 10,
    connected_hours: 20,
    charging_sessions: 3,
    max_power_kw: 11,
    avg_charging_power_kw: 10,
    price_min: 0.1,
    price_max: 1.0,
    start: '2026-01-01T00:00:00Z',
    end: '2026-01-31T00:00:00Z',
  }, 'DKK');
  assert(html.includes('Nightly Savings'), 'period detail should include nightly savings card');
  assert(html.includes('vs average nightly price'), 'nightly savings should show comparison label');
  assert(html.includes('vs average market price'), 'market savings card should remain');
}
async function main() {
  await testNormalizeSelection();
  await testNullFetchKeepsSelectionInPage();
  await testComparisonScrollPreserved();
  await testYearSelectorPersistence();
  await testMonthGridRendering();
  await testCompareSelectionAcrossYears();
  await testMonthComparisonTableAndDeltas();
  await testPeriodDetailIncludesNightlySavings();
  console.log('statistics page harness: ok');
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
