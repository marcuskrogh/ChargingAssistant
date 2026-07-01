/**
 * Faithful HA sidebar-navigation remount harness.
 *
 * Mirrors ha-panel-custom's mount sequence:
 *   createCustomPanelElement → setProperties({ hass, narrow, panel }) → appendChild
 * then teardown via removeChild (disconnectedCallback), and repeat with a fresh
 * element — the path that previously left a blank white page until F5.
 *
 * Also verifies the document-level import map is refreshed when the version tag
 * changes between visits (stale map regression).
 *
 * Run: node tests/panel_remount.harness.mjs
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
const headChildren = [];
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
    set innerHTML(v) {
      this._html = v;
    },
    get innerHTML() {
      return this._html ?? '';
    },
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
    this._connected = false;
    this.parentNode = null;
  }

  attachShadow() {
    return this.shadowRoot;
  }

  get isConnected() {
    return isConnected && this._connected && this.parentNode != null;
  }
}

class MockMenuButton extends MockElement {
  set hass(value) {
    this._hass = value;
  }
  set narrow(value) {
    this._narrow = value;
  }
}

const importMaps = new Map();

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
  currentScript: { src: '/ha-charging-assistant-panel/charging-assistant-panel.js?v=16' },
  head: {
    prepend(node) {
      headChildren.unshift(node);
    },
  },
  createElement(tag) {
    if (tag === 'ha-menu-button') {
      return new MockMenuButton();
    }
    if (tag === 'app-toolbar') {
      return new MockElement();
    }
    if (tag === 'script') {
      return {
        id: '',
        type: '',
        dataset: {},
        textContent: '',
        remove() {
          importMaps.delete(this.id);
        },
      };
    }
    return new MockElement();
  },
  getElementById(id) {
    return importMaps.get(id) ?? null;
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

// Track import-map script nodes by id.
const origCreateElement = globalThis.document.createElement;
globalThis.document.createElement = (tag) => {
  const el = origCreateElement(tag);
  if (tag === 'script') {
    const origSetter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'id');
    Object.defineProperty(el, 'id', {
      get() {
        return this._id ?? '';
      },
      set(v) {
        this._id = v;
        if (v) importMaps.set(v, this);
      },
    });
    Object.defineProperty(el, 'textContent', {
      get() {
        return this._text ?? '';
      },
      set(v) {
        this._text = v;
      },
    });
  }
  return el;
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
  }
  updateHass(hass) {
    this._hass = hass;
  }
  async getState() {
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

function installMockBoot(panel) {
  panel._boot = async function boot() {
    if (!this.isConnected || !this._hass) return;
    this._conn = new MockConnection(this._hass);
    this._router = new MockRouter();
    this._router._started = true;
    this.shadowRoot.innerHTML = '<div id="overview-page">OVERVIEW</div>';
    this._booting = false;
  };
}

function mountLikeHaPanelCustom(hass) {
  const panel = new PanelClass();
  installMockBoot(panel);
  panel.setProperties({ hass, narrow: false, panel: { title: 'Charging Assistant' } });
  const parent = { child: null };
  parent.appendChild = (child) => {
    parent.child = child;
    child.parentNode = parent;
    child._connected = true;
    child.connectedCallback();
  };
  parent.removeChild = (child) => {
    child.disconnectedCallback();
    child.parentNode = null;
    child._connected = false;
    parent.child = null;
  };
  parent.appendChild(panel);
  return { panel, parent };
}

async function bootWithMocks(panel) {
  panel._ensureBooted();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function testConstructorPlaceholderBeforeBoot() {
  const panel = new PanelClass();
  assert(
    panel.shadowRoot.innerHTML.includes('INITIALIZING'),
    'constructor must paint a placeholder so the host is never blank white',
  );
}

async function testSidebarRemountSequence() {
  hashListeners.clear();
  importMaps.clear();
  isConnected = true;

  const hass = { states: {}, connection: {} };

  const first = mountLikeHaPanelCustom(hass);
  await bootWithMocks(first.panel);
  assert(first.panel._router?._started, 'first visit must boot');
  assert(
    first.panel.shadowRoot.innerHTML.includes('overview-page'),
    'first visit must render a page',
  );

  first.parent.removeChild(first.panel);
  assert(first.panel._router === null, 'disconnect must tear down router');

  const second = mountLikeHaPanelCustom(hass);
  await bootWithMocks(second.panel);
  assert(second.panel._router?._started, 'second visit must boot without F5');
  assert(
    second.panel.shadowRoot.innerHTML.includes('overview-page'),
    'second visit must render a page',
  );
}

function testImportMapRefreshesOnVersionChange() {
  importMaps.clear();
  headChildren.length = 0;

  const src = readFileSync(PANEL_PATH, 'utf8');
  const ensureOnly = src.match(/function _ensureImportMap[\s\S]*?^}/m)?.[0];
  assert(ensureOnly, 'panel must export _ensureImportMap');

  const runEnsure = new Function(
    'document',
    'BASE_PATH',
    'IMPORT_MAP_ID',
    `${ensureOnly}\nreturn _ensureImportMap;`,
  )(globalThis.document, '/ha-charging-assistant-panel', 'charging-assistant-importmap');

  runEnsure('11');
  const first = globalThis.document.getElementById('charging-assistant-importmap');
  assert(first?.dataset?.version === '11', 'import map must record version 11');
  assert(first.textContent.includes('?v=11'), 'import map must tag v11 assets');

  runEnsure('17');
  const second = globalThis.document.getElementById('charging-assistant-importmap');
  assert(second?.dataset?.version === '17', 'import map must upgrade to version 17');
  assert(second.textContent.includes('?v=17'), 'import map must tag v17 assets');
  assert(!second.textContent.includes('?v=11'), 'stale v11 import map must be replaced');
}

async function main() {
  await testConstructorPlaceholderBeforeBoot();
  await testSidebarRemountSequence();
  testImportMapRefreshesOnVersionChange();
  console.log('panel remount harness: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
