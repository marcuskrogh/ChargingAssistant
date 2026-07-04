/**
 * Regression harness: clicking each in-panel nav link (OVERVIEW / SCHEDULE /
 * PRICE FORECAST / TUNING / CONFIGURATION) must route to that exact page and
 * mark only that link active — including after navigating through several
 * pages in sequence. Guards against the router silently falling back to
 * 'overview' for a page it should have matched.
 *
 * Run: node tests/panel_nav_clicks.harness.mjs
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

class FakeAnchor {
  constructor(href) {
    this._href = href;
    this.classList = makeClassList();
    this._listeners = {};
  }
  getAttribute(name) { return name === 'href' ? this._href : null; }
  setAttribute() {}
  addEventListener(type, fn) {
    (this._listeners[type] = this._listeners[type] || []).push(fn);
  }
  click() {
    (this._listeners.click || []).forEach((fn) => fn({ preventDefault() {} }));
  }
}

const NAV_HREFS = ['#overview', '#schedule', '#price-forecast', '#statistics', '#tuning', '#configuration'];

function createShadowRoot() {
  const elements = new Map();
  const links = NAV_HREFS.map((href) => new FakeAnchor(href));
  const makeNode = (id) => ({
    innerHTML: '',
    id,
    appendChild() {},
    classList: makeClassList(),
    setAttribute() {},
    addEventListener() {},
    // The real page modules query into the content container before this
    // harness swaps in stub factories (boot renders 'overview' once for
    // real); no-op so that first, discarded render doesn't throw.
    querySelector() { return null; },
    querySelectorAll() { return []; },
  });
  return {
    _links: links,
    innerHTML: '',
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeNode(id));
      return elements.get(id);
    },
    querySelectorAll(sel) {
      return sel === '.panel-nav__link' ? links : [];
    },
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

// Route BASE_PATH-prefixed dynamic imports straight to the real files on disk
// (no query-string cache-busting needed for a same-process test run).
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

async function main() {
  const panel = new PanelClass();
  panel._hass = {
    states: {},
    connection: {
      // Boot fetches panel state once; keep it trivial and let the
      // stubbed-out page factories below take over for the actual
      // page-render assertions this harness cares about.
      sendMessagePromise: async () => ({}),
    },
  };
  panel.connectedCallback();
  await new Promise((r) => setTimeout(r, 50));

  assert(panel._router, 'router must exist after boot');

  // Replace the real page modules with trivial stubs so this harness stays
  // focused on router/click-navigation correctness (page-render correctness
  // is covered separately by overview_render/schedule_page/etc harnesses).
  const renderCounts = {};
  panel._pageFactories = Object.fromEntries(
    NAV_HREFS.map((href) => {
      const key = href.slice(1);
      renderCounts[key] = 0;
      return [key, (container) => {
        renderCounts[key] += 1;
        container.innerHTML = `<div id="page-${key}">${key}</div>`;
        return null;
      }];
    }),
  );
  await panel._renderPage(panel._router.currentPage || 'overview');

  // Boot succeeded and, absent any prior hash, landed on overview.
  assert(panel._router.currentPage === 'overview', 'boot with no hash must default to overview');

  const findLink = (href) => panel.shadowRoot._links.find((l) => l._href === href);

  // Click through a realistic sequence, ending back on tuning, and assert the
  // router + active-link state matches the clicked page every single time.
  const sequence = ['#schedule', '#tuning', '#price-forecast', '#statistics', '#configuration', '#tuning', '#overview', '#tuning'];
  for (const href of sequence) {
    findLink(href).click();
    await new Promise((r) => setTimeout(r, 20));
    const expectedKey = href.slice(1);
    assert(
      panel._router.currentPage === expectedKey,
      `clicking ${href} must set router.currentPage to '${expectedKey}', got '${panel._router.currentPage}'`,
    );
    assert(
      window.location.hash === href,
      `clicking ${href} must set window.location.hash to '${href}', got '${window.location.hash}'`,
    );
    const activeHrefs = panel.shadowRoot._links.filter((l) => l.classList.contains('panel-nav__link--active')).map((l) => l._href);
    assert(
      activeHrefs.length === 1 && activeHrefs[0] === href,
      `clicking ${href} must mark exactly that link active, got [${activeHrefs.join(', ')}]`,
    );
    const content = panel.shadowRoot.getElementById('content');
    assert(
      content.innerHTML.includes(`page-${expectedKey}`),
      `clicking ${href} must render the '${expectedKey}' page, got: ${content.innerHTML}`,
    );
  }

  // Tuning was clicked 3 times in the sequence above — each click must have
  // triggered its own render, never silently reusing/falling back to overview.
  assert(renderCounts.tuning === 3, `expected 3 tuning renders, got ${renderCounts.tuning}`);

  console.log('panel nav clicks harness: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
