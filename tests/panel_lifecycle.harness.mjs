/**
 * Minimal DOM harness for Charging Assistant panel sidebar-navigation lifecycle.
 * Run via: node tests/panel_lifecycle.harness.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const PANEL_PATH = join(
  ROOT,
  'custom_components/charging_assistant/www/charging-assistant-panel.js',
);

const hashListeners = new Map();
let isConnected = true;

function createShadowRoot() {
  const elements = new Map();
  const makeNode = (id) => ({
    innerHTML: '',
    id,
    appendChild() {},
    classList: {
      _classes: new Set(),
      toggle(name, force) {
        if (force === undefined) {
          if (this._classes.has(name)) this._classes.delete(name);
          else this._classes.add(name);
        } else if (force) {
          this._classes.add(name);
        } else {
          this._classes.delete(name);
        }
        return this._classes.has(name);
      },
      remove(name) {
        this._classes.delete(name);
      },
    },
    setAttribute() {},
    addEventListener() {},
  });
  return {
    innerHTML: '',
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, makeNode(id));
      }
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    },
  };
}

class MockElement {
  constructor() {
    this.shadowRoot = createShadowRoot();
    this._connected = true;
  }

  attachShadow() {
    return this.shadowRoot;
  }

  get isConnected() {
    return isConnected && this._connected;
  }

  appendChild() {}
  addEventListener() {}
  removeEventListener() {}
}

class MockMenuButton extends MockElement {
  set hass(value) {
    this._hass = value;
  }
  set narrow(value) {
    this._narrow = value;
  }
}

globalThis.HTMLElement = MockElement;
globalThis.customElements = {
  _defs: new Map(),
  define(name, ctor) {
    this._defs.set(name, ctor);
  },
  get(name) {
    return this._defs.get(name);
  },
};
globalThis.document = {
  currentScript: { src: '/ha-charging-assistant-panel/charging-assistant-panel.js?v=11' },
  createElement(tag) {
    if (tag === 'ha-menu-button') {
      return new MockMenuButton();
    }
    if (tag === 'app-toolbar') {
      return new MockElement();
    }
    return new MockElement();
  },
};
globalThis.window = {
  innerWidth: 1200,
  location: { hash: '#overview' },
  addEventListener(type, fn) {
    const list = hashListeners.get(type) ?? [];
    list.push(fn);
    hashListeners.set(type, list);
  },
  removeEventListener(type, fn) {
    const list = hashListeners.get(type) ?? [];
    hashListeners.set(
      type,
      list.filter((listener) => listener !== fn),
    );
  },
};

class MockRouter {
  constructor() {
    this._started = false;
    this._currentPage = 'overview';
  }
  start() {
    this._started = true;
  }
  stop() {
    this._started = false;
  }
  onNavigate() {}
  get currentPage() {
    return this._currentPage;
  }
}

class MockConnection {
  constructor(hass) {
    this._hass = hass;
    this.fetchCount = 0;
  }
  updateHass(hass) {
    this._hass = hass;
  }
  async getState() {
    this.fetchCount += 1;
    return { system_enabled: true, has_price_entity: true, price_forecast: [0.1] };
  }
}

const panelSource = readFileSync(PANEL_PATH, 'utf8');
const panelModule = new Function(
  'customElements',
  'HTMLElement',
  'document',
  'window',
  panelSource,
);
panelModule(
  globalThis.customElements,
  globalThis.HTMLElement,
  globalThis.document,
  globalThis.window,
);
const PanelClass = globalThis.customElements.get('ha-charging-assistant-panel');
if (!PanelClass) {
  throw new Error('panel script must register ha-charging-assistant-panel');
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function setConnected(panel, connected) {
  isConnected = connected;
  panel._connected = connected;
}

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

  // HA sets properties before appendChild.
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
