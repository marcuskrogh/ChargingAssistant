/**
 * Regression harness: coordinator state arriving after first paint must refresh
 * the active page (reload / boot used to leave empty {} KPIs until navigation).
 *
 * Run: node tests/panel_state_refresh.harness.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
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
const definedElements = new Map();
globalThis.customElements = {
  define(name, ctor) {
    definedElements.set(name, ctor);
  },
  get(name) {
    return definedElements.get(name);
  },
};
globalThis.document = {
  currentScript: { src: '/ha-charging-assistant-panel/charging-assistant-panel.js?v=16' },
  head: { prepend() {} },
  createElement(tag) {
    if (tag === 'ha-menu-button') {
      return new MockMenuButton();
    }
    if (tag === 'app-toolbar') {
      return new MockElement();
    }
    return new MockElement();
  },
  getElementById() {
    return null;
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
    this._callbacks = [];
  }
  start() {
    this._started = true;
    for (const cb of this._callbacks) cb('overview');
  }
  stop() {
    this._started = false;
  }
  onNavigate(cb) {
    this._callbacks.push(cb);
  }
  get currentPage() {
    return this._currentPage;
  }
}

class MockConnection {
  constructor(hass) {
    this._hass = hass;
    this._calls = 0;
  }
  updateHass(hass) {
    this._hass = hass;
  }
  async getState() {
    this._calls += 1;
    if (this._calls === 1) {
      return {};
    }
    return {
      system_enabled: true,
      has_price_entity: true,
      plugged_in: true,
      car_connected: true,
      car_reachable: true,
      price_forecast: [0.1],
      ev_name: 'Test EV',
    };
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

async function testStateUpdateRerendersCurrentPage() {
  hashListeners.clear();
  isConnected = true;

  const panel = new PanelClass();
  panel._hass = { states: {}, connection: {} };
  panel._conn = new MockConnection(panel._hass);
  panel._router = new MockRouter();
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
