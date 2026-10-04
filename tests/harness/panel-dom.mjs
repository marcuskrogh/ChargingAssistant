/**
 * Shared DOM/globals for Charging Assistant panel Node harnesses.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assert, waitUntil } from './assert.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, '..', '..');
export const PANEL_PATH = join(
  ROOT,
  'custom_components/charging_assistant/www/charging-assistant-panel.js',
);

export const hashListeners = new Map();
export const importMaps = new Map();
export const headChildren = [];
export let isConnected = true;
export let currentHash = '#overview';

export function makeClassList() {
  const set = new Set();
  return {
    toggle(name, force) {
      if (force === undefined) {
        if (set.has(name)) {
          set.delete(name);
          return false;
        }
        set.add(name);
        return true;
      }
      if (force) set.add(name);
      else set.delete(name);
      return set.has(name);
    },
    remove(name) {
      set.delete(name);
    },
    add(name) {
      set.add(name);
    },
    contains(name) {
      return set.has(name);
    },
  };
}

export class FakeAnchor {
  constructor(href) {
    this._href = href;
    this.classList = makeClassList();
    this._listeners = {};
  }

  getAttribute(name) {
    return name === 'href' ? this._href : null;
  }

  setAttribute() {}

  addEventListener(type, fn) {
    (this._listeners[type] = this._listeners[type] || []).push(fn);
  }

  click() {
    (this._listeners.click || []).forEach((fn) => fn({ preventDefault() {} }));
  }
}

export const NAV_HREFS = [
  '#overview',
  '#schedule',
  '#price-forecast',
  '#statistics',
  '#tuning',
  '#configuration',
];

export function setConnected(panel, connected) {
  isConnected = connected;
  if (panel) panel._connected = connected;
}

export function setGlobalConnected(connected) {
  isConnected = connected;
}

export function createShadowRoot({ navLinks = false } = {}) {
  const elements = new Map();
  const links = navLinks ? NAV_HREFS.map((href) => new FakeAnchor(href)) : [];
  const makeNode = (id) => ({
    innerHTML: '',
    id,
    appendChild() {},
    classList: makeClassList(),
    setAttribute() {},
    addEventListener() {},
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  });
  return {
    _links: links,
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
    querySelectorAll(sel) {
      if (navLinks && sel === '.panel-nav__link') return links;
      return [];
    },
    querySelector() {
      return null;
    },
  };
}

export class MockElement {
  constructor({ navLinks = false, connected = true, requireParentNode = false } = {}) {
    this.shadowRoot = createShadowRoot({ navLinks });
    this._connected = connected;
    this._requireParentNode = requireParentNode;
    this.parentNode = null;
  }

  attachShadow() {
    return this.shadowRoot;
  }

  get isConnected() {
    if (!isConnected || !this._connected) return false;
    if (this._requireParentNode) return this.parentNode != null;
    return true;
  }

  appendChild() {}
  addEventListener() {}
  removeEventListener() {}
}

export class MockMenuButton extends MockElement {
  set hass(value) {
    this._hass = value;
  }
  set narrow(value) {
    this._narrow = value;
  }
}

export class MockRouter {
  constructor({ currentPage = 'overview', fireOnStart = false } = {}) {
    this._started = false;
    this._currentPage = currentPage;
    this._callbacks = [];
    this._fireOnStart = fireOnStart;
  }

  start() {
    this._started = true;
    if (this._fireOnStart) {
      for (const cb of this._callbacks) cb(this._currentPage);
    }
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

export class MockConnection {
  constructor(hass, { getState } = {}) {
    this._hass = hass;
    this.fetchCount = 0;
    this._calls = 0;
    this._getState = getState;
  }

  updateHass(hass) {
    this._hass = hass;
  }

  async getState() {
    this.fetchCount += 1;
    this._calls += 1;
    if (this._getState) {
      return this._getState(this._calls);
    }
    return { system_enabled: true, has_price_entity: true, price_forecast: [0.1] };
  }
}

export function installPanelGlobals({
  panelVersion = '11',
  documentExtras = {},
  trackImportMaps = false,
  reactiveHash = false,
  navLinks = false,
  remountMode = false,
} = {}) {
  hashListeners.clear();
  if (trackImportMaps) {
    importMaps.clear();
    headChildren.length = 0;
  }
  if (reactiveHash) {
    currentHash = '';
  }

  class HarnessElement extends MockElement {
    constructor() {
      super({
        navLinks,
        connected: !remountMode,
        requireParentNode: remountMode,
      });
    }
  }

  globalThis.HTMLElement = HarnessElement;
  const definedElements = new Map();
  globalThis.customElements = {
    _defs: definedElements,
    define(name, ctor) {
      definedElements.set(name, ctor);
    },
    get(name) {
      return definedElements.get(name);
    },
  };

  const baseDocument = {
    currentScript: {
      src: `/ha-charging-assistant-panel/charging-assistant-panel.js?v=${panelVersion}`,
    },
    head: {
      prepend(node) {
        if (trackImportMaps) headChildren.unshift(node);
      },
    },
    createElement(tag) {
      if (tag === 'ha-menu-button') {
        return new MockMenuButton();
      }
      if (tag === 'app-toolbar') {
        return new MockElement();
      }
      if (trackImportMaps && tag === 'script') {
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
      if (tag === 'script') {
        return { dataset: {}, remove() {} };
      }
      return new MockElement({ navLinks });
    },
    getElementById(id) {
      if (trackImportMaps) return importMaps.get(id) ?? null;
      return null;
    },
    body: { appendChild() {} },
    ...documentExtras,
  };

  if (trackImportMaps) {
    const origCreateElement = baseDocument.createElement.bind(baseDocument);
    baseDocument.createElement = (tag) => {
      const el = origCreateElement(tag);
      if (tag === 'script') {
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
  }

  globalThis.document = baseDocument;

  const location = reactiveHash
    ? {
        get hash() {
          return currentHash;
        },
        set hash(v) {
          const normalized = v.startsWith('#') ? v : `#${v}`;
          if (currentHash === normalized) return;
          currentHash = normalized;
          (hashListeners.get('hashchange') || []).forEach((fn) => fn());
        },
        pathname: '/ha-charging-assistant',
        search: '',
      }
    : { hash: '#overview' };

  globalThis.window = {
    innerWidth: 1200,
    location,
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
}

export function loadPanelClass({ patchBasePath = false } = {}) {
  let panelSource = readFileSync(PANEL_PATH, 'utf8');
  if (patchBasePath) {
    const wwwDir = join(ROOT, 'custom_components/charging_assistant/www');
    panelSource = panelSource.replace(
      "const BASE_PATH = '/ha-charging-assistant-panel';",
      `const BASE_PATH = ${JSON.stringify(`file://${wwwDir}`)};`,
    );
  }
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
  return PanelClass;
}

export function mountLikeHaPanelCustom(PanelClass, hass) {
  const panel = new PanelClass();
  panel._boot = async function boot() {
    if (!this.isConnected || !this._hass) return;
    this._conn = new MockConnection(this._hass);
    this._router = new MockRouter();
    this._router._started = true;
    this.shadowRoot.innerHTML = '<div id="overview-page">OVERVIEW</div>';
    this._booting = false;
  };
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

export async function bootWithMocks(panel) {
  panel._ensureBooted();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

export { assert, waitUntil };
