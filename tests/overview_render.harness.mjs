/**
 * Regression harness: overview page must render when charge windows exist.
 * Run via: node tests/overview_render.harness.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function createContainer() {
  const listeners = new Map();
  return {
    innerHTML: '',
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener(type, fn) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
  };
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function testOverviewRendersChargeWindowsWithCurrency() {
  const { renderOverview } = await import(
    pathToFileURL(join(WWW, 'js/pages/overview.js')).href
  );

  const container = createContainer();
  const state = {
    currency: 'kr',
    plugged_in: true,
    car_connected: true,
    car_reachable: true,
    system_enabled: true,
    has_price_entity: true,
    has_soc_sensor: true,
    soc: 55,
    min_soc_pct: 20,
    target_soc_pct: 80,
    horizon: 6,
    update_interval_s: 1800,
    price_forecast: [0.12, 0.11, 0.15, 0.10, 0.09, 0.08],
    power_forecast: [0, 3.6, 3.6, 0, 3.6, 0],
    soc_forecast: [55, 62, 70, 78, 80, 80],
    price_now: 0.12,
  };
  const conn = {
    async getState() {
      return state;
    },
    async setSmartCharging() {
      return {};
    },
  };

  renderOverview(container, state, conn);

  assert(
    container.innerHTML.includes('charge-window'),
    'overview should render charge windows when forecast has charging blocks',
  );
  // Match the block class only ("charge-window" / "charge-window <modifier>"),
  // not BEM children like charge-window__day.
  const windowCount = (container.innerHTML.match(/class="charge-window[\s"]/g) || []).length;
  assert(
    windowCount === 2,
    `overview should render all charging windows (expected 2, got ${windowCount})`,
  );
  assert(
    container.innerHTML.includes('kr'),
    'overview should include the resolved currency label in charge windows',
  );
  assert(
    !container.innerHTML.includes('PAGE ERROR'),
    'overview render must not fail when currency is used in charge windows',
  );
}

async function main() {
  await testOverviewRendersChargeWindowsWithCurrency();
  console.log('overview render harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
