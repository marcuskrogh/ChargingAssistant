/**
 * Regression harness: coordinator state arriving after first paint must refresh
 * the active page (reload / boot used to leave empty {} KPIs until navigation).
 *
 * Run: node tests/panel_state_refresh.harness.mjs
 */
import {
  MockConnection,
  MockRouter,
  assert,
  hashListeners,
  installPanelGlobals,
  loadPanelClass,
  setConnected,
} from './harness/panel-dom.mjs';

installPanelGlobals({ panelVersion: '16' });

// Accelerate long timers (the panel's 500ms state retry and this file's own
// waits): equal clamped delays keep their creation order, so the retry still
// fires before the awaited checkpoint below, just without the real wait.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) =>
  realSetTimeout(fn, ms >= 100 ? 1 : ms, ...args);

const PanelClass = loadPanelClass();

async function testStateUpdateRerendersCurrentPage() {
  hashListeners.clear();
  setConnected(null, true);

  const panel = new PanelClass();
  panel._hass = { states: {}, connection: {} };
  panel._conn = new MockConnection(panel._hass, {
    getState(calls) {
      if (calls === 1) return {};
      return {
        system_enabled: true,
        has_price_entity: true,
        plugged_in: true,
        car_connected: true,
        car_reachable: true,
        price_forecast: [0.1],
        ev_name: 'Test EV',
      };
    },
  });
  panel._router = new MockRouter({ fireOnStart: true });
  panel._router.start();

  let renderCount = 0;
  panel._pageFactories = {
    overview: (container) => {
      renderCount += 1;
      const plugged = Boolean(panel._state.plugged_in ?? panel._state.car_connected);
      container.innerHTML = plugged
        ? '<div id="overview-live">PLUGGED</div>'
        : '<div id="overview-stale">STALE</div>';
      return null;
    },
  };

  await panel._renderPage('overview');
  assert(renderCount === 1, 'initial render should happen once');
  assert(
    panel.shadowRoot.getElementById('content').innerHTML.includes('overview-stale'),
    'first paint must use empty boot state',
  );

  await panel._fetchState();
  assert(renderCount === 1, 'empty first fetch must not re-render');
  assert(panel._stateLoaded === false, 'empty fetch must not mark state loaded');

  await new Promise((resolve) => setTimeout(resolve, 600));
  assert(renderCount === 2, 'retry after meaningful state must re-render page');
  assert(
    panel.shadowRoot.getElementById('content').innerHTML.includes('overview-live'),
    'page must show live coordinator state after fetch',
  );
  assert(panel._stateLoaded === true, 'meaningful state must mark loaded');
}

async function testHeaderWaitsForMeaningfulState() {
  const panel = new PanelClass();
  panel._state = {};
  panel._stateLoaded = false;
  assert(panel._resolveHealthStatus() === 'connecting', 'header must stay connecting until state loads');

  panel._state = {
    plugged_in: true,
    car_connected: true,
    car_reachable: true,
    has_price_entity: true,
    system_enabled: true,
    price_forecast: [0.1],
  };
  panel._stateLoaded = true;
  assert(panel._resolveHealthStatus() === 'ok', 'header must reflect loaded state');
}

async function main() {
  await testStateUpdateRerendersCurrentPage();
  await testHeaderWaitsForMeaningfulState();
  console.log('panel state refresh harness: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
