/**
 * Minimal DOM harness for Charging Assistant panel sidebar-navigation lifecycle.
 * Run via: node tests/panel_lifecycle.harness.mjs
 */
import {
  MockConnection,
  MockElement,
  MockMenuButton,
  MockRouter,
  assert,
  hashListeners,
  installPanelGlobals,
  loadPanelClass,
  setConnected,
} from './harness/panel-dom.mjs';

installPanelGlobals({ panelVersion: '11' });
const PanelClass = loadPanelClass();

function testSetHassBeforeConnectDefersBootUntilConnected() {
  hashListeners.clear();
  setConnected(new MockElement(), false);

  const panel = new PanelClass();
  setConnected(panel, false);
  let bootCalls = 0;
  panel._boot = async () => {
    bootCalls += 1;
    panel._router = new MockRouter();
    panel._router.start();
  };

  panel.hass = { states: {}, connection: {} };
  assert(bootCalls === 0, 'set hass before connect must not boot');

  setConnected(panel, true);
  panel.connectedCallback();
  assert(bootCalls === 1, 'connectedCallback should boot once hass is available');
}

function testDisconnectClearsBootingAndNullsRefs() {
  hashListeners.clear();
  setConnected(new MockElement(), true);

  const panel = new PanelClass();
  setConnected(panel, true);
  panel._hass = { states: {}, connection: {} };
  panel._menuButton = new MockMenuButton();
  panel._conn = new MockConnection(panel._hass);
  panel._router = new MockRouter();
  panel._router.start();
  panel._booting = true;
  panel._bootGeneration = 3;

  panel.disconnectedCallback();
  assert(panel._booting === false, 'disconnect should clear booting guard');
  assert(panel._bootGeneration === 4, 'disconnect should invalidate boot generation');
  assert(panel._router === null, 'disconnect should null router');
  assert(panel._conn === null, 'disconnect should null connection');
  assert(panel._menuButton === null, 'disconnect should null menu button');
}

async function testFreshElementBootsAfterSidebarNavigation() {
  hashListeners.clear();
  setConnected(new MockElement(), false);

  const panel = new PanelClass();
  setConnected(panel, false);
  const hass = { states: {}, connection: {} };

  panel.setProperties({ hass, narrow: false, panel: { title: 'Charging Assistant' } });
  assert(!panel._router, 'properties before connect must not create router');

  let bootCompleted = false;
  panel._boot = async () => {
    panel._conn = new MockConnection(hass);
    panel._router = new MockRouter();
    panel._router.start();
    panel._menuButton = new MockMenuButton();
    panel._menuButton.hass = hass;
    bootCompleted = true;
  };

  setConnected(panel, true);
  panel.connectedCallback();
  assert(bootCompleted, 'fresh element should boot from connectedCallback');
  assert(panel._router?._started, 'router should start after boot');
}

function testSetPropertiesRoutesToSetters() {
  const panel = new PanelClass();
  let hassSeen = null;
  let narrowSeen = null;
  let panelSeen = null;

  Object.defineProperty(panel, 'hass', {
    set(value) {
      hassSeen = value;
    },
    configurable: true,
  });
  Object.defineProperty(panel, 'narrow', {
    set(value) {
      narrowSeen = value;
    },
    configurable: true,
  });
  Object.defineProperty(panel, 'panel', {
    set(value) {
      panelSeen = value;
    },
    configurable: true,
  });

  panel.setProperties({
    hass: { id: 1 },
    narrow: true,
    panel: { title: 'Charging Assistant' },
  });

  assert(hassSeen?.id === 1, 'setProperties should forward hass');
  assert(narrowSeen === true, 'setProperties should forward narrow');
  assert(panelSeen?.title === 'Charging Assistant', 'setProperties should forward panel');
}

function testEnsureBootCalledFromSetPropertiesWhenConnected() {
  hashListeners.clear();
  setConnected(new MockElement(), true);

  const panel = new PanelClass();
  setConnected(panel, true);
  let bootCalls = 0;
  panel._boot = async () => {
    bootCalls += 1;
  };
  panel.setProperties({ hass: { states: {} }, narrow: false, panel: {} });
  assert(bootCalls >= 1, 'setProperties after connect must trigger _ensureBooted');
}

function testStaleBootingFlagUnblocksReconnect() {
  hashListeners.clear();
  setConnected(new MockElement(), true);

  const panel = new PanelClass();
  setConnected(panel, true);
  panel._hass = { states: {}, connection: {} };
  panel._booting = true;
  panel._router = null;

  let bootCalls = 0;
  panel._boot = async () => {
    bootCalls += 1;
    panel._router = new MockRouter();
  };

  panel._ensureBooted();
  assert(panel._booting === false || panel._router, 'stale booting must be cleared or boot completes');
  assert(bootCalls === 1, '_ensureBooted must retry boot when _booting was stale');
}

function testDisconnectStripsLeakedPanelHash() {
  hashListeners.clear();
  setConnected(new MockElement(), true);

  const panel = new PanelClass();
  setConnected(panel, true);
  let stripCalls = 0;
  panel._stripLeakedPanelHash = () => {
    stripCalls += 1;
  };
  panel.disconnectedCallback();
  assert(stripCalls === 1, 'disconnect must strip leaked panel hash');
}

async function testAsyncPageRenderDoesNotOverwriteNewerNavigation() {
  hashListeners.clear();
  setConnected(new MockElement(), true);

  const panel = new PanelClass();
  setConnected(panel, true);
  panel._hass = { states: {}, connection: {} };
  panel._conn = new MockConnection(panel._hass);
  panel._pageFactories = {
    tuning: (container) => new Promise((resolve) => {
      setTimeout(() => {
        container.innerHTML = '<div id="stale-tuning">TUNING</div>';
        resolve(null);
      }, 20);
    }),
    overview: (container) => {
      container.innerHTML = '<div id="overview-page">OVERVIEW</div>';
      return null;
    },
  };

  const contentEl = panel.shadowRoot.getElementById('content');
  panel._renderPage('tuning');
  panel._renderPage('overview');
  await new Promise((resolve) => setTimeout(resolve, 40));

  assert(
    contentEl.innerHTML.includes('overview-page'),
    'overview must remain visible after stale async tuning render completes',
  );
  assert(
    !contentEl.innerHTML.includes('stale-tuning'),
    'stale async tuning render must not overwrite overview',
  );
}

async function main() {
  testSetHassBeforeConnectDefersBootUntilConnected();
  testDisconnectClearsBootingAndNullsRefs();
  await testFreshElementBootsAfterSidebarNavigation();
  testSetPropertiesRoutesToSetters();
  testEnsureBootCalledFromSetPropertiesWhenConnected();
  testStaleBootingFlagUnblocksReconnect();
  testDisconnectStripsLeakedPanelHash();
  await testAsyncPageRenderDoesNotOverwriteNewerNavigation();
  console.log('panel lifecycle harness: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
