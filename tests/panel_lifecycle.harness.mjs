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
  define() {},
};
globalThis.document = {
  currentScript: { src: '/ha-charging-assistant-panel/charging-assistant-panel.js?v=10' },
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
  `${panelSource}\nreturn HaChargingAssistantPanel;`,
);
const PanelClass = panelModule(globalThis.customElements, globalThis.HTMLElement);

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function countHashListeners() {
  return (hashListeners.get('hashchange') ?? []).length;
}

function installBootedPanel() {
  hashListeners.clear();
  isConnected = true;

  const panel = new PanelClass();
  panel._initialized = true;
  panel._hass = { states: {}, connection: {} };
  panel._menuButton = new MockMenuButton();
  panel._menuButton.hass = panel._hass;
  panel._conn = new MockConnection(panel._hass);
  panel._router = new MockRouter();
  panel._router.start();
  panel._pageFactories = { overview: () => ({ update() {}, destroy() {} }) };
  panel._onHashChange = () => panel._updateActiveNav();
  return panel;
}

function testResumePanelRetriesMissingRouter() {
  const panel = installBootedPanel();
  panel._router = null;
  let bootCalls = 0;
  panel._boot = async () => {
    bootCalls += 1;
    panel._router = new MockRouter();
    panel._router.start();
  };

  panel._resumePanel();
  assert(bootCalls === 1, '_resumePanel should retry boot when router is missing');
}

function testDisconnectClearsBootingSoReconnectCanRetry() {
  const panel = installBootedPanel();
  panel._router = null;
  panel._booting = true;
  panel._bootGeneration = 3;

  panel.disconnectedCallback();
  assert(panel._booting === false, 'disconnect should clear booting guard');
  assert(panel._bootGeneration === 4, 'disconnect should invalidate boot generation');
}

async function testReconnectRefreshesMenuAndRestartsRouter() {
  const panel = installBootedPanel();
  const router = panel._router;
  const menuButton = panel._menuButton;
  const initialFetchCount = panel._conn.fetchCount;

  isConnected = false;
  panel.disconnectedCallback();
  assert(!router._started, 'router should stop on disconnect');

  const refreshedHass = { states: { 'sensor.test': {} }, connection: {} };
  panel._hass = refreshedHass;
  isConnected = true;
  panel.connectedCallback();

  assert(router._started, 'router should restart on reconnect');
  assert(menuButton._hass === refreshedHass, 'menu button hass should refresh on reconnect');
  assert(countHashListeners() >= 1, 'hashchange listener should be reattached');
  assert(
    panel._conn.fetchCount > initialFetchCount,
    'reconnect should trigger a state refresh',
  );

  panel._stopPoll();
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

async function main() {
  testResumePanelRetriesMissingRouter();
  testDisconnectClearsBootingSoReconnectCanRetry();
  await testReconnectRefreshesMenuAndRestartsRouter();
  testSetPropertiesRoutesToSetters();
  console.log('panel lifecycle harness: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
