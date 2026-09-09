/**
 * Regression: Overview background refresh must not tear down an open
 * departure editor (native datetime picker) or occurrence overlay.
 *
 * Run: node tests/overview_editor_refresh.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assert } from './harness/assert.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function makeClassList() {
  const set = new Set();
  return {
    add: (name) => { set.add(name); },
    remove: (name) => { set.delete(name); },
    contains: (name) => set.has(name),
    toggle(name, force) {
      if (force === true) set.add(name);
      else if (force === false) set.delete(name);
      else if (set.has(name)) set.delete(name);
      else set.add(name);
      return set.has(name);
    },
  };
}

function createOverviewTestDom() {
  const writes = { secondary: 0 };
  const nodes = new Map();
  const extras = [];

  function resolve(sel) {
    if (!sel) return null;
    if (sel === '#ov-status-slot .ov-status-bar' || sel === '.ov-status-bar') {
      return nodes.get('ov-status-bar');
    }
    if (sel === '.ov-timeline-host') return nodes.get('ov-timeline-host');
    if (sel.startsWith('#')) {
      const id = sel.slice(1);
      return extras.find((el) => el.id === id) || nodes.get(id) || null;
    }
    return null;
  }

  function makeNode(id) {
    const node = {
      id,
      style: { display: id === 'departure-form' || id === 'session-details-panel' ? 'none' : '' },
      classList: makeClassList(),
      className: '',
      dataset: {},
      value: '',
      textContent: '',
      type: id === 'dep-time-input' ? 'datetime-local' : undefined,
      _html: '',
      get innerHTML() { return this._html; },
      set innerHTML(v) {
        this._html = String(v);
        if (id === 'ov-secondary-slot') writes.secondary += 1;
      },
      querySelector: resolve,
      querySelectorAll(sel) {
        const found = resolve(sel);
        return found ? [found] : [];
      },
      addEventListener() {},
      setAttribute() {},
      getAttribute() { return null; },
      appendChild(child) {
        extras.push(child);
        return child;
      },
      closest: () => null,
      clientWidth: 400,
      parentElement: { clientWidth: 400 },
    };
    nodes.set(id, node);
    return node;
  }

  [
    'ov-overview-root', 'ov-status-slot', 'ov-status-bar', 'ov-main-slot',
    'ov-banners-slot', 'ov-hero-slot', 'ov-manual-soc-slot', 'ov-plan-slot',
    'ov-secondary-slot', 'ov-timeline-host', 'departure-form', 'dep-time-input',
    'dep-soc-input', 'btn-edit-departure', 'btn-edit-departure-empty',
    'btn-cancel-departure', 'btn-save-departure', 'btn-toggle-session',
    'session-details-panel', 'soc-slider', 'soc-number-input', 'btn-set-soc',
    'btn-force-charge',
  ].forEach(makeNode);

  let activeElement = null;
  const shadowRoot = {
    querySelector: () => null,
    get activeElement() { return activeElement; },
  };

  const container = {
    innerHTML: '',
    querySelector: resolve,
    querySelectorAll(sel) {
      const found = resolve(sel);
      return found ? [found] : [];
    },
    addEventListener() {},
    appendChild(child) {
      extras.push(child);
      return child;
    },
    getRootNode() { return shadowRoot; },
  };

  return {
    container,
    writes,
    departureForm: nodes.get('departure-form'),
    timeInput: nodes.get('dep-time-input'),
    extras,
    setActive(el) { activeElement = el; },
  };
}

function baseState(overrides = {}) {
  return {
    currency: 'kr',
    plugged_in: true,
    car_connected: true,
    car_reachable: true,
    system_enabled: true,
    has_price_entity: true,
    has_soc_sensor: true,
    soc: 55,
    min_soc_pct: 20,
    target_soc_pct: 80,
    horizon: 6,
    update_interval_s: 1800,
    price_forecast: [0.12, 0.11, 0.15, 0.10, 0.09, 0.08],
    power_forecast: [0, 3.6, 3.6, 0, 3.6, 0],
    soc_forecast: [55, 62, 70, 78, 80, 80],
    price_now: 0.12,
    departure_time: new Date(Date.now() + 5 * 3600 * 1000).toISOString(),
    ...overrides,
  };
}

async function main() {
  const { renderOverview } = await import(
    pathToFileURL(join(WWW, 'js/pages/overview.js')).href,
  );

  const conn = {
    async getState() { return baseState(); },
    async setSmartCharging() { return {}; },
    async setDeparture() { return {}; },
  };

  const dom = createOverviewTestDom();
  const page = renderOverview(dom.container, baseState(), conn);
  assert(typeof page.update === 'function', 'overview must expose update()');

  page.update(baseState({ session_energy: 1.1 }));
  const afterIdle = dom.writes.secondary;
  assert(afterIdle >= 1, 'idle background update must patch the secondary slot');

  dom.departureForm.style.display = 'block';
  dom.timeInput.value = '2026-09-10T07:30';
  page.update(baseState({ session_energy: 2.2 }));
  assert(
    dom.writes.secondary === afterIdle,
    'open departure editor must not be rebuilt on background refresh',
  );
  assert(
    dom.departureForm.style.display === 'block',
    'departure form must stay open across background refresh',
  );
  assert(
    dom.timeInput.value === '2026-09-10T07:30',
    'in-progress datetime value must be preserved',
  );

  dom.departureForm.style.display = 'none';
  const overlay = {
    id: 'occurrence-edit-overlay-slot',
    remove() {
      const idx = dom.extras.indexOf(this);
      if (idx >= 0) dom.extras.splice(idx, 1);
    },
  };
  dom.container.appendChild(overlay);
  const afterClosedForm = dom.writes.secondary;
  page.update(baseState({ session_energy: 3.3 }));
  assert(
    dom.writes.secondary === afterClosedForm,
    'open occurrence overlay must not rebuild overview editors',
  );

  overlay.remove();
  page.update(baseState({ session_energy: 4.4 }));
  assert(
    dom.writes.secondary > afterClosedForm,
    'background update must resume after editors close',
  );

  console.log('overview editor refresh harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
