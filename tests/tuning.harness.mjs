/**
 * Harness: controller tuning page (#tuning).
 * Run via: node tests/tuning.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assert, createContainer } from './harness/page-container.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function installDom() {
  globalThis.document = {
    createElement() {
      return {
        innerHTML: '',
        style: {},
        addEventListener() {},
        appendChild() {},
        querySelector() {
          return null;
        },
        closest() {
          return null;
        },
      };
    },
  };
  globalThis.window = {
    location: { pathname: '/ha-charging-assistant', hash: '#tuning' },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.requestAnimationFrame = (fn) => {
    fn();
    return 0;
  };
  globalThis.cancelAnimationFrame = () => {};
}

function createTuningContainer() {
  let html = '';
  return {
    get innerHTML() {
      return html;
    },
    set innerHTML(v) {
      html = v;
    },
    querySelector(sel) {
      if (sel === '#tuning-effect-charts' && html.includes('tuning-effect-charts')) {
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
      if (sel === '#tuning-model-effects-slot') {
        return { innerHTML: '' };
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
  globalThis.window.location.hash = '#tuning';

  const { renderTuning } = await import(
    pathToFileURL(join(WWW, 'js/pages/tuning.js')).href
  );

  const container = createTuningContainer();
  const state = {
    currency: 'EUR',
    system_enabled: true,
    ocp_status: 'optimal',
    solve_time_ms: 12.5,
    horizon: 12,
    update_interval_s: 1800,
    target_soc_pct: 80,
    min_soc_pct: 20,
    battery_capacity_kwh: 75,
    max_charge_power_kw: 11,
    price_forecast: [0.12, 0.11, 0.10],
    power_forecast: [0, 3.6, 0],
    soc_forecast: [55, 65, 75],
    plan_start: '2024-06-15T08:00:00+00:00',
  };
  const conn = {
    async getConfig() {
      return {
        horizon: 12,
        update_interval: 1800,
        departure_penalty: 1000,
        time_penalty: 0.00001,
        grid_limit: 0,
        battery_capacity: 75,
        charge_efficiency: 0.92,
        charger_type: 'ac_32a',
      };
    },
    async saveConfig() {
      return {};
    },
    async recalculate() {
      return state;
    },
  };

  await renderTuning(container, state, conn);

  assert(globalThis.window.location.hash === '#tuning', 'harness should target #tuning');
  assert(container.innerHTML.includes('Controller Tuning'), 'page title must render');
  assert(container.innerHTML.includes('tuning-form'), 'MPC parameter form must render');
  assert(container.innerHTML.includes('MPC Parameters'), 'parameter card must render');
  assert(container.innerHTML.includes('btn-save-tuning'), 'save button must render');
  assert(container.innerHTML.includes('btn-recalculate'), 'recalculate button must render');
  assert(container.innerHTML.includes('MPC Status'), 'status card must render');
  assert(container.innerHTML.includes('Effect on charging plan'), 'effect panel must render');

  console.log('tuning harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
