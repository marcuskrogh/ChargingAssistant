/**
 * Harness: electricity price forecast page (#price-forecast).
 * Run via: node tests/price_forecast.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assert } from './harness/page-container.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function installDom() {
  globalThis.window = {
    location: { pathname: '/ha-charging-assistant', hash: '#price-forecast' },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.requestAnimationFrame = (fn) => {
    fn();
    return 0;
  };
  globalThis.cancelAnimationFrame = () => {};
}

function createPriceForecastContainer() {
  let html = '';
  return {
    get innerHTML() {
      return html;
    },
    set innerHTML(v) {
      html = v;
    },
    querySelector(sel) {
      if (sel === '.pf-chart-host' && html.includes('pf-chart-host')) {
        return {
          innerHTML: '',
          style: {},
          parentElement: { clientWidth: 800 },
          closest(cls) {
            if (cls === '.card-body') return { clientWidth: 800 };
            return null;
          },
        };
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener() {},
    removeEventListener() {},
    getRootNode() {
      return { querySelector: () => null };
    },
  };
}

async function main() {
  installDom();
  globalThis.window.location.hash = '#price-forecast';

  const { renderPriceForecast } = await import(
    pathToFileURL(join(WWW, 'js/pages/price-forecast.js')).href
  );

  const container = createPriceForecastContainer();
  const state = {
    currency: 'EUR',
    has_price_entity: true,
    plugged_in: true,
    car_connected: true,
    price_now: 0.12,
    update_interval_s: 1800,
    plot_forecast_hours: 12,
    plot_history_hours: 24,
    plan_start: '2024-06-15T08:00:00+00:00',
    price_forecast: [0.12, 0.11, 0.10, 0.09, 0.08, 0.07],
    power_forecast: [0, 3.6, 3.6, 0, 0, 0],
    history: [],
  };
  const conn = {
    async getState() {
      return state;
    },
  };

  renderPriceForecast(container, state, conn);

  assert(
    globalThis.window.location.hash === '#price-forecast',
    'harness should target #price-forecast',
  );
  assert(
    container.innerHTML.includes('Electricity Price Forecast'),
    'page title must render',
  );
  assert(container.innerHTML.includes('kpi-grid'), 'price KPI row must render');
  assert(container.innerHTML.includes('pf-chart-card'), 'price chart card must render');
  assert(container.innerHTML.includes('pf-windows-card'), 'charging windows card must render');
  assert(
    container.innerHTML.includes('Planned Charging Windows'),
    'plugged-in windows title must render',
  );
  assert(container.innerHTML.includes('pf-chart-host'), 'chart host must render when prices exist');

  console.log('price forecast harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
