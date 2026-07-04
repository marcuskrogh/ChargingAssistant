/**
 * Shared DOM/globals for Charging Assistant panel Node harnesses.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assert } from './assert.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, '..', '..');
export const PANEL_PATH = join(
  ROOT,
  'custom_components/charging_assistant/www/charging-assistant-panel.js',
);

export const hashListeners = new Map();
export let isConnected = true;

export function setConnected(panel, connected) {
  isConnected = connected;
  if (panel) panel._connected = connected;
}

export function createShadowRoot() {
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

export class MockElement {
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
} = {}) {
  globalThis.HTMLElement = MockElement;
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
  globalThis.document = {
    currentScript: {
      src: `/ha-charging-assistant-panel/charging-assistant-panel.js?v=${panelVersion}`,
    },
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
    ...documentExtras,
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
}

export function loadPanelClass() {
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
  return PanelClass;
}

export { assert };
