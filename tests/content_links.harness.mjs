/**
 * Regression harness: in-content panel links (e.g. the overview's
 * "View full price forecast" → #price-forecast, or schedule Edit links →
 * #schedule/edit/<id>) must navigate the SPA router. In Home Assistant the
 * frontend intercepts plain anchor clicks before the browser applies the
 * hash, so the panel wires a delegated click handler on the content element
 * (_wireContentLinks) that routes panel hashes explicitly — this harness
 * drives that handler with fake click events.
 *
 * Run: node tests/content_links.harness.mjs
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

function makeClassList() {
  const set = new Set();
  return {
    toggle(name, force) {
      if (force === undefined) {
        if (set.has(name)) { set.delete(name); return false; }
        set.add(name);
        return true;
      }
      if (force) set.add(name); else set.delete(name);
      return set.has(name);
    },
    remove(name) { set.delete(name); },
    add(name) { set.add(name); },
    contains(name) { return set.has(name); },
  };
}

function createShadowRoot() {
  const elements = new Map();
  const makeNode = (id) => {
    const listeners = {};
    return {
      innerHTML: '',
      id,
      _listeners: listeners,
      appendChild() {},
      classList: makeClassList(),
      setAttribute() {},
      addEventListener(type, fn) {
        (listeners[type] = listeners[type] || []).push(fn);
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
    };
  };
  return {
    innerHTML: '',
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeNode(id));
      return elements.get(id);
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
  };
}

class MockElement {
  constructor() {
    this.shadowRoot = createShadowRoot();
    this._connected = true;
  }
  attachShadow() { return this.shadowRoot; }
  get isConnected() { return this._connected; }
  appendChild() {}
  addEventListener() {}
  removeEventListener() {}
}

class MockMenuButton extends MockElement {
  set hass(v) { this._hass = v; }
  set narrow(v) { this._narrow = v; }
}

const definedElements = new Map();
globalThis.HTMLElement = MockElement;
globalThis.customElements = {
  define(name, ctor) { definedElements.set(name, ctor); },
  get(name) { return definedElements.get(name); },
};
globalThis.document = {
  currentScript: { src: '/ha-charging-assistant-panel/charging-assistant-panel.js?v=18' },
  head: { prepend() {} },
  createElement(tag) {
    if (tag === 'ha-menu-button') return new MockMenuButton();
    if (tag === 'script') return { dataset: {}, remove() {} };
    return new MockElement();
  },
  getElementById() { return null; },
  body: { appendChild() {} },
};

let currentHash = '';
globalThis.window = {
  innerWidth: 1200,
  location: {
    get hash() { return currentHash; },
    set hash(v) {
      const normalized = v.startsWith('#') ? v : `#${v}`;
      if (currentHash === normalized) return;
      currentHash = normalized;
      (hashListeners.get('hashchange') || []).forEach((fn) => fn());
    },
    pathname: '/ha-charging-assistant',
    search: '',
  },
  addEventListener(type, fn) {
    const list = hashListeners.get(type) ?? [];
    list.push(fn);
    hashListeners.set(type, list);
  },
  removeEventListener(type, fn) {
    const list = hashListeners.get(type) ?? [];
    hashListeners.set(type, list.filter((l) => l !== fn));
  },
};

const WWW_DIR = join(ROOT, 'custom_components/charging_assistant/www');
const patchedSource = readFileSync(PANEL_PATH, 'utf8').replace(
  "const BASE_PATH = '/ha-charging-assistant-panel';",
  `const BASE_PATH = ${JSON.stringify(`file://${WWW_DIR}`)};`,
);

const runPanelSource = new Function('customElements', 'HTMLElement', 'document', 'window', patchedSource);
runPanelSource(globalThis.customElements, globalThis.HTMLElement, globalThis.document, globalThis.window);

const PanelClass = globalThis.customElements.get('ha-charging-assistant-panel');
if (!PanelClass) {
  throw new Error('panel script must register ha-charging-assistant-panel');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/** Build a fake click event on an anchor with the given href. */
function fakeAnchorClick(href, overrides = {}) {
  const anchor = {
    tagName: 'A',
    getAttribute(name) { return name === 'href' ? href : null; },
  };
  let prevented = false;
  return {
    event: {
      button: 0,
      defaultPrevented: false,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      target: { closest: (sel) => (sel.startsWith('a') ? anchor : null) },
      preventDefault() { prevented = true; },
      ...overrides,
    },
    wasPrevented: () => prevented,
  };
}

async function main() {
  const panel = new PanelClass();
  panel._hass = {
    states: {},
    connection: { sendMessagePromise: async () => ({}) },
  };
  panel.connectedCallback();
  await new Promise((r) => setTimeout(r, 50));

  assert(panel._router, 'router must exist after boot');

  // Stub out the page factories; this harness only asserts routing.
  panel._pageFactories = Object.fromEntries(
    ['overview', 'schedule', 'price-forecast', 'statistics', 'tuning', 'configuration'].map(
      (key) => [key, (container) => { container.innerHTML = `page-${key}`; return null; }],
    ),
  );
  await panel._renderPage(panel._router.currentPage || 'overview');
  assert(panel._router.currentPage === 'overview', 'boot must land on overview');

  const content = panel.shadowRoot.getElementById('content');
  const clickHandlers = content._listeners.click || [];
  assert(clickHandlers.length > 0, 'content element must have a delegated click handler');
  const fire = (evt) => clickHandlers.forEach((fn) => fn(evt));

  // 1. Plain click on "#price-forecast" navigates and prevents default.
  const c1 = fakeAnchorClick('#price-forecast');
  fire(c1.event);
  await new Promise((r) => setTimeout(r, 20));
  assert(c1.wasPrevented(), 'panel-hash link click must preventDefault');
  assert(
    panel._router.currentPage === 'price-forecast',
    `clicking #price-forecast must route there, got '${panel._router.currentPage}'`,
  );

  // 2. Sub-routed link "#schedule/edit/<id>" routes with the sub-path intact.
  const c2 = fakeAnchorClick('#schedule/edit/abc-123');
  fire(c2.event);
  await new Promise((r) => setTimeout(r, 20));
  assert(
    panel._router.currentPage === 'schedule',
    `clicking #schedule/edit/<id> must route to schedule, got '${panel._router.currentPage}'`,
  );
  assert(
    panel._router.getSubRoute() === 'edit/abc-123',
    `sub-route must be preserved, got '${panel._router.getSubRoute()}'`,
  );

  // 3. Non-panel hashes and modified clicks are left alone.
  const c3 = fakeAnchorClick('#domain=hue');
  fire(c3.event);
  assert(!c3.wasPrevented(), 'non-panel hash must not be intercepted');

  const c4 = fakeAnchorClick('#overview', { ctrlKey: true });
  fire(c4.event);
  assert(!c4.wasPrevented(), 'ctrl-click must not be intercepted');

  console.log('content links harness: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
