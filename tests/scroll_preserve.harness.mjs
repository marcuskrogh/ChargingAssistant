/**
 * Regression harness: background overview updates must not wipe slot structure
 * or collapse the timeline host (root cause of mobile scroll snapping).
 *
 * Run: node tests/scroll_preserve.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function createScrollableContainer() {
  const shell = {
    scrollTop: 420,
    querySelector(sel) {
      if (sel === '.shell') return this;
      return null;
    },
  };
  const shadowRoot = {
    querySelector(sel) {
      if (sel === '.shell') return shell;
      return null;
    },
  };
  return { shell, container: { getRootNode: () => shadowRoot } };
}

async function testWithPreservedScrollRestoresShellScrollTop() {
  const { withPreservedScroll } = await import(
    pathToFileURL(join(WWW, 'js/scroll-preserve.js')).href
  );
  const { shell, container } = createScrollableContainer();
  withPreservedScroll(container, () => {
    shell.scrollTop = 12;
  });
  assert(shell.scrollTop === 420, 'withPreservedScroll must restore shell scrollTop');
}

async function testOverviewInitialRenderUsesSlots() {
  const { renderOverview } = await import(
    pathToFileURL(join(WWW, 'js/pages/overview.js')).href
  );

  const container = {
    innerHTML: '',
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener() {},
    getRootNode() {
      return { querySelector: () => null };
    },
  };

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
    plug_status: { tone: 'ok', label: 'Plugged in', detail: 'Cable connected' },
    location_status: { tone: 'ok', label: 'At charger', detail: 'Home charger' },
    telemetry_status: { tone: 'ok', label: 'Car online', detail: 'Telemetry active' },
    activity_status: { tone: 'live', label: 'Smart idle', detail: 'Waiting for window' },
  };

  renderOverview(container, state, {
    async getState() {
      return state;
    },
    async setSmartCharging() {
      return {};
    },
  });

  for (const id of ['ov-hero-slot', 'ov-plan-slot', 'ov-secondary-slot', 'ov-banners-slot']) {
    assert(
      container.innerHTML.includes(`id="${id}"`),
      `overview initial render must include #${id}`,
    );
  }
  assert(
    container.innerHTML.includes('ov-timeline-host'),
    'overview initial render must include timeline host',
  );
}

async function testCreateResponsiveTimelineReservesHeightAndPaintsSync() {
  const { createResponsiveTimeline } = await import(
    pathToFileURL(join(WWW, 'js/chart-primitives.js')).href
  );

  const host = {
    style: {},
    innerHTML: '',
    clientWidth: 400,
    closest: () => null,
    parentElement: { clientWidth: 400 },
  };

  const ctrl = createResponsiveTimeline(host, (w) => `<svg data-w="${w}" height="200"></svg>`);
  assert(host.style.minHeight === '380px', 'timeline host must reserve min-height');
  assert(host.innerHTML.includes('<svg'), 'timeline must paint synchronously');
  ctrl.disconnect();
}

async function main() {
  await testWithPreservedScrollRestoresShellScrollTop();
  await testOverviewInitialRenderUsesSlots();
  await testCreateResponsiveTimelineReservesHeightAndPaintsSync();
  console.log('scroll preserve harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
