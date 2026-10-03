/**
 * Regression: Overview background refresh must not tear down an open
 * departure editor (native datetime picker) or occurrence overlay.
 * A successful Next Departure save must still close the editor, clear
 * "Saving...", and show the stored departure. A failed save must not.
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
      type: id === 'dep-time-input' ? 'datetime-local' : (id === 'dep-soc-input' ? 'number' : undefined),
      disabled: false,
      _listeners: {},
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
      addEventListener(type, fn) {
        (this._listeners[type] = this._listeners[type] || []).push(fn);
      },
      async click() {
        const fns = [...(this._listeners.click || [])];
        const event = { stopPropagation() {}, preventDefault() {} };
        for (const fn of fns) await fn(event);
      },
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
    socInput: nodes.get('dep-soc-input'),
    saveBtn: nodes.get('btn-save-departure'),
    cancelBtn: nodes.get('btn-cancel-departure'),
    secondaryHtml() { return nodes.get('ov-secondary-slot').innerHTML; },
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

  await testDepartureSaveClosesEditor(renderOverview);
  await testDepartureUpdateClosesEditor(renderOverview);
  await testDepartureSaveFailureStaysOpen(renderOverview);
  await testDepartureCancelClosesWithoutSaving(renderOverview);
  await testSetDeparturePropagatesWebsocketFailure();

  console.log('overview editor refresh harness: ok');
}

function installToastCapture() {
  const toasts = [];
  const previousDocument = globalThis.document;
  const previousSetTimeout = globalThis.setTimeout;
  globalThis.document = {
    createElement() {
      return { className: '', textContent: '', remove() {} };
    },
    body: {
      appendChild(node) { toasts.push({ className: node.className, textContent: node.textContent }); },
    },
    activeElement: null,
  };
  globalThis.setTimeout = () => 0;
  return {
    toasts,
    restore() {
      globalThis.document = previousDocument;
      globalThis.setTimeout = previousSetTimeout;
    },
  };
}

function departureConn(box) {
  return {
    async getState() {
      box.gets += 1;
      return baseState(box.current);
    },
    async setSmartCharging() { return {}; },
    async setDeparture(iso, soc) {
      box.sets.push({ iso, soc });
      if (box.fail === 'throw') throw new Error('set_departure_failed');
      if (box.fail === 'null') return null;
      box.current = { ...box.current, departure_time: iso, target_soc_pct: soc };
      return { ok: true };
    },
  };
}

function renderEmptyDeparture(renderOverview, conn) {
  const dom = createOverviewTestDom();
  const page = renderOverview(dom.container, baseState({ departure_time: null, target_soc_pct: 80 }), conn);
  assert(dom.secondaryHtml().includes('No departure set'), 'empty overview must offer to set a departure');
  dom.departureForm.style.display = 'block';
  dom.timeInput.value = '2026-10-04T16:36';
  dom.socInput.value = '100';
  dom.setActive(dom.timeInput);
  return { dom, page };
}

async function testDepartureSaveClosesEditor(renderOverview) {
  const toasts = installToastCapture();
  try {
    const box = { current: { departure_time: null, target_soc_pct: 80 }, sets: [], gets: 0, fail: null };
    const { dom } = renderEmptyDeparture(renderOverview, departureConn(box));
    const writesBefore = dom.writes.secondary;

    await dom.saveBtn.click();

    assert(box.sets.length === 1, 'save must send one set_departure command');
    const savedAt = new Date(box.sets[0].iso);
    assert(savedAt.getFullYear() === 2026 && savedAt.getMonth() === 9 && savedAt.getDate() === 4, 'saved date');
    assert(savedAt.getHours() === 16 && savedAt.getMinutes() === 36, 'saved local time');
    assert(box.sets[0].soc === 100, 'saved target SoC');
    assert(box.gets === 1, 'successful save must refresh panel state once');
    assert(dom.writes.secondary > writesBefore, 'successful save must rebuild the overview while the editor was open');
    assert(dom.departureForm.style.display === 'none', 'successful save must close the departure editor');
    assert(dom.saveBtn.disabled === false, 'successful save must clear the saving disabled state');
    assert(dom.saveBtn.textContent === 'Save', 'successful save must restore the Save label');
    const html = dom.secondaryHtml();
    assert(!html.includes('No departure set'), 'overview must show the saved departure without a reload');
    assert(html.includes('&rarr; 100%'), 'overview must show the saved target SoC');
    assert(html.includes('id="btn-save-departure">Save'), 'rebuilt card must render an idle Save button');
    assert(!html.includes('Saving...'), 'rebuilt card must not stay on Saving...');
    assert(
      toasts.toasts.some((t) => t.textContent === 'Departure time saved.'),
      'successful save must confirm',
    );
    assert(dom.timeInput === dom.container.getRootNode().activeElement, 'focused picker must not be required to blur for the save to finish');
  } finally {
    toasts.restore();
  }
}

async function testDepartureUpdateClosesEditor(renderOverview) {
  const toasts = installToastCapture();
  try {
    const existing = new Date(Date.now() + 21 * 3600 * 1000 + 5 * 60 * 1000).toISOString();
    const box = {
      current: { departure_time: existing, target_soc_pct: 80 },
      sets: [],
      gets: 0,
      fail: null,
    };
    const conn = departureConn(box);
    const dom = createOverviewTestDom();
    const page = renderOverview(dom.container, baseState(box.current), conn);
    assert(
      !dom.secondaryHtml().includes('No departure set'),
      'an existing departure must already be on the card',
    );

    dom.departureForm.style.display = 'block';
    dom.timeInput.value = '2026-10-10T16:36';
    dom.socInput.value = '100';
    dom.saveBtn.textContent = 'Save';
    dom.setActive(dom.timeInput);
    const writesBefore = dom.writes.secondary;
    page.update(baseState({ ...box.current, session_energy: 1 }));
    assert(
      dom.writes.secondary === writesBefore,
      'editing an existing departure must keep the overview from rebuilding',
    );
    assert(dom.departureForm.style.display === 'block', 'the editor stays open while the new time is edited');
    assert(dom.saveBtn.textContent === 'Save', 'a background refresh must not leave the button on Saving...');

    await dom.saveBtn.click();

    assert(box.sets.length === 1, 'updating a departure must send one set_departure command');
    const savedAt = new Date(box.sets[0].iso);
    assert(savedAt.getFullYear() === 2026 && savedAt.getMonth() === 9 && savedAt.getDate() === 10, 'updated date');
    assert(savedAt.getHours() === 16 && savedAt.getMinutes() === 36, 'updated local time');
    assert(box.sets[0].soc === 100, 'updated target SoC');
    assert(box.gets === 1, 'a successful update must refresh panel state once');
    assert(dom.writes.secondary > writesBefore, 'a successful update must rebuild the card that was held open');
    assert(dom.departureForm.style.display === 'none', 'a successful update must close the editor');
    assert(dom.saveBtn.disabled === false, 'a successful update must re-enable Save');
    assert(dom.saveBtn.textContent === 'Save', 'a successful update must clear Saving...');
    const html = dom.secondaryHtml();
    assert(html.includes('value="2026-10-10T16:36"'), 'the rebuilt card must store the updated departure');
    assert(html.includes('&rarr; 100%'), 'the rebuilt card must show the updated target SoC');
    assert(html.includes('id="btn-save-departure">Save'), 'the rebuilt card must render an idle Save button');
    assert(!html.includes('Saving...'), 'the rebuilt card must not stay on Saving...');
    assert(
      toasts.toasts.some((t) => t.textContent === 'Departure time saved.'),
      'a successful update must confirm',
    );
  } finally {
    toasts.restore();
  }
}

async function testDepartureSaveFailureStaysOpen(renderOverview) {
  const toasts = installToastCapture();
  try {
    for (const fail of ['throw', 'null']) {
      toasts.toasts.length = 0;
      const box = { current: { departure_time: null, target_soc_pct: 80 }, sets: [], gets: 0, fail };
      const { dom, page } = renderEmptyDeparture(renderOverview, departureConn(box));
      const writesBefore = dom.writes.secondary;

      await dom.saveBtn.click();

      assert(box.sets.length === 1, `${fail} failure must still attempt the write`);
      assert(box.gets === 0, `${fail} failure must not refresh as if the save worked`);
      assert(dom.writes.secondary === writesBefore, `${fail} failure must not rebuild the overview`);
      assert(dom.departureForm.style.display === 'block', `${fail} failure must leave the editor open`);
      assert(dom.saveBtn.disabled === false, `${fail} failure must re-enable Save`);
      assert(dom.saveBtn.textContent === 'Save', `${fail} failure must clear Saving...`);
      assert(dom.secondaryHtml().includes('No departure set'), `${fail} failure must not show a departure that was not stored`);
      assert(
        toasts.toasts.some((t) => t.className.includes('toast--error') && t.textContent === 'Failed to save departure.'),
        `${fail} failure must show an error`,
      );
      assert(
        !toasts.toasts.some((t) => t.textContent === 'Departure time saved.'),
        `${fail} failure must not be treated as success`,
      );

      page.update(baseState({ departure_time: null, session_energy: 1 }));
      assert(dom.writes.secondary === writesBefore, 'open editor must still survive a background refresh after a failed save');
    }
  } finally {
    toasts.restore();
  }
}

async function testDepartureCancelClosesWithoutSaving(renderOverview) {
  const box = { current: { departure_time: null, target_soc_pct: 80 }, sets: [], gets: 0, fail: null };
  const { dom } = renderEmptyDeparture(renderOverview, departureConn(box));
  const writesBefore = dom.writes.secondary;
  await dom.cancelBtn.click();
  assert(dom.departureForm.style.display === 'none', 'cancel must close the departure editor');
  assert(box.sets.length === 0, 'cancel must not write a departure');
  assert(dom.writes.secondary === writesBefore, 'cancel must not rebuild the overview by itself');
}

async function testSetDeparturePropagatesWebsocketFailure() {
  const { HAConnection } = await import(
    pathToFileURL(join(WWW, 'js/ha-connection.js')).href,
  );
  const previousWarn = console.warn;
  console.warn = () => {};
  try {
    const failing = new HAConnection({
      async callWS() { throw new Error('set_departure_failed'); },
    });
    let threw = false;
    try {
      await failing.setDeparture('2026-10-04T14:36:00.000Z', 100);
    } catch (err) {
      threw = err?.message === 'set_departure_failed';
    }
    assert(threw, 'setDeparture must reject when the websocket command fails');

    let sent = null;
    const ok = new HAConnection({
      async callWS(msg) { sent = msg; return { ok: true }; },
    });
    const result = await ok.setDeparture('2026-10-04T14:36:00.000Z', 100);
    assert(result?.ok === true, 'setDeparture must return the websocket result');
    assert(sent?.type === 'charging_assistant/set_departure', 'setDeparture must call charging_assistant/set_departure');
    assert(sent?.departure_time === '2026-10-04T14:36:00.000Z', 'setDeparture must send the departure time');
    assert(sent?.target_soc === 100, 'setDeparture must send the target SoC');
  } finally {
    console.warn = previousWarn;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
