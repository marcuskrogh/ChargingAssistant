/**
 * Overview Add popup stays mounted across refresh, saves a schedule, and
 * does not leave the overview. The inline departure editor is gone.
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

function makeEl(tag) {
  const el = {
    tag,
    id: '',
    className: '',
    classList: makeClassList(),
    dataset: {},
    style: { display: '' },
    value: '',
    checked: false,
    type: '',
    disabled: false,
    textContent: '',
    children: [],
    _listeners: {},
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    },
    async click() {
      const event = {
        stopPropagation() {},
        preventDefault() {},
        currentTarget: this,
        target: this,
      };
      for (const fn of [...(this._listeners.click || [])]) await fn(event);
    },
  };
  el.querySelector = (sel) => query(el, sel)[0] || null;
  el.querySelectorAll = (sel) => query(el, sel);
  return el;
}

function walk(el, out = []) {
  for (const child of el.children) {
    out.push(child);
    walk(child, out);
  }
  return out;
}

function query(root, sel) {
  const wantChecked = sel.endsWith(':checked');
  const base = wantChecked ? sel.slice(0, -':checked'.length) : sel;
  return walk(root).filter((el) => {
    if (wantChecked && !el.checked) return false;
    if (base.startsWith('#')) return el.id === base.slice(1);
    if (base.startsWith('.')) return el.classList.contains(base.slice(1));
    return el.tag === base;
  });
}

function parseFragment(html) {
  const root = makeEl('div');
  const tagRe = /<([a-z0-9-]+)([^>]*)>|<\/([a-z0-9-]+)>/gi;
  const stack = [root];
  const voidTags = new Set(['input', 'br', 'img', 'hr']);
  let match;
  while ((match = tagRe.exec(html))) {
    if (match[3]) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const el = makeEl(match[1].toLowerCase());
    const attrs = match[2] || '';
    const id = /id="([^"]*)"/.exec(attrs);
    if (id) el.id = id[1];
    const cls = /class="([^"]*)"/.exec(attrs);
    if (cls) {
      el.className = cls[1];
      cls[1].split(/\s+/).filter(Boolean).forEach((name) => el.classList.add(name));
    }
    const value = /value="([^"]*)"/.exec(attrs);
    if (value) el.value = value[1];
    if (/(?:^|\s)checked(?:\s|=|>|$)/.test(attrs)) el.checked = true;
    const type = /type="([^"]*)"/.exec(attrs);
    if (type) el.type = type[1];
    const dataDay = /data-day="([^"]*)"/.exec(attrs);
    if (dataDay) el.dataset.day = dataDay[1];
    stack[stack.length - 1].children.push(el);
    if (!voidTags.has(el.tag) && !attrs.trimEnd().endsWith('/')) stack.push(el);
  }
  return root;
}

function createOverviewTestDom() {
  const writes = { secondary: 0, next: 0 };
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
      style: { display: id === 'session-details-panel' ? 'none' : '' },
      classList: makeClassList(),
      className: '',
      dataset: {},
      value: '',
      textContent: '',
      disabled: false,
      _listeners: {},
      _html: '',
      get innerHTML() { return this._html; },
      set innerHTML(v) {
        this._html = String(v);
        if (id === 'ov-secondary-slot') writes.secondary += 1;
        if (id === 'ov-next-schedules-slot') writes.next += 1;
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
        const event = {
          stopPropagation() {},
          preventDefault() {},
          currentTarget: this,
          target: this,
        };
        for (const fn of [...(this._listeners.click || [])]) await fn(event);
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
    'ov-next-schedules-slot', 'ov-secondary-slot', 'ov-timeline-host',
    'btn-ov-add-away', 'btn-ov-add-departure',
    'btn-toggle-session', 'session-details-panel', 'soc-slider', 'soc-number-input',
    'btn-set-soc', 'btn-force-charge',
  ].forEach(makeNode);

  const host = makeNode('ov-schedule-add-host');
  host._root = null;
  host.querySelector = (sel) => (host._root ? host._root.querySelector(sel) : null);
  host.querySelectorAll = (sel) => (host._root ? host._root.querySelectorAll(sel) : []);
  Object.defineProperty(host, 'innerHTML', {
    get() { return host._html; },
    set(v) {
      host._html = String(v);
      host._root = v ? parseFragment(v) : null;
    },
  });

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
    host,
    addAway: nodes.get('btn-ov-add-away'),
    addDeparture: nodes.get('btn-ov-add-departure'),
    nextHtml() { return nodes.get('ov-next-schedules-slot').innerHTML; },
    heroHtml() { return nodes.get('ov-hero-slot').innerHTML; },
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
    schedules: [],
    ...overrides,
  };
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

function scheduleConn(box) {
  return {
    async getState() {
      box.gets += 1;
      return baseState({ schedules: box.schedules, ...box.current });
    },
    async setSmartCharging() { return {}; },
    async getSchedules() {
      box.getschedules += 1;
      if (box.getFail) return null;
      return box.schedules.slice();
    },
    async saveSchedules(schedules) {
      box.saves.push(schedules);
      if (box.fail) return null;
      box.schedules = schedules.map((s) => ({ ...s }));
      return { ok: true };
    },
  };
}

async function main() {
  const { renderOverview } = await import(
    pathToFileURL(join(WWW, 'js/pages/overview.js')).href,
  );

  const conn = scheduleConn({
    schedules: [], saves: [], gets: 0, getschedules: 0, fail: false, getFail: false, current: {},
  });
  const dom = createOverviewTestDom();
  const page = renderOverview(dom.container, baseState(), conn);
  assert(typeof page.update === 'function', 'overview must expose update()');
  assert(dom.heroHtml().includes('ov-hero'), 'hero is on the overview');
  assert(!dom.nextHtml().includes('departure-form'), 'inline editor is not mounted');
  assert(!dom.heroHtml().includes('departure-form'), 'hero does not include the old departure editor');

  page.update(baseState({ session_energy: 1.1 }));
  const afterIdle = dom.writes.secondary;
  assert(afterIdle >= 1, 'idle background update must patch the overview');

  await dom.addDeparture.click();
  assert(dom.host.innerHTML.includes('sch-config-overlay'), 'Add departure opens the schedule popup');
  assert(dom.host.innerHTML.includes('Add departure'), 'popup title matches the schedules add form');
  assert(dom.host.innerHTML.includes('sch-config-datetime'), 'popup has the departure date field');
  assert(dom.host.innerHTML.includes('sch-config-recurring'), 'popup has the recurring field');
  assert(dom.host.innerHTML.includes('sch-config-custom-target'), 'popup has the optional target field');
  assert(!dom.host.innerHTML.includes('sch-config-delete'), 'overview add has no delete');
  assert(dom.heroHtml().includes('ov-hero'), 'Add stays on the overview');
  const datetime = dom.host.querySelector('.sch-config-datetime');
  datetime.value = '2026-10-04T16:36';
  page.update(baseState({ session_energy: 2.2 }));
  assert(dom.writes.secondary === afterIdle, 'open add popup must not be rebuilt on background refresh');
  assert(dom.host.querySelector('.sch-config-datetime').value === '2026-10-04T16:36', 'in-progress departure value must be preserved');

  const overlay = {
    id: 'occurrence-edit-overlay-slot',
    remove() {
      const idx = dom.extras.indexOf(this);
      if (idx >= 0) dom.extras.splice(idx, 1);
    },
  };
  dom.host.innerHTML = '';
  dom.container.appendChild(overlay);
  const afterClosedForm = dom.writes.secondary;
  page.update(baseState({ session_energy: 3.3 }));
  assert(dom.writes.secondary === afterClosedForm, 'open occurrence overlay must not rebuild overview editors');
  overlay.remove();
  page.update(baseState({ session_energy: 4.4 }));
  assert(dom.writes.secondary > afterClosedForm, 'background update must resume after editors close');

  await testDepartureAddSavesOnOverview(renderOverview);
  await testAwayAddUsesScheduleFields(renderOverview);
  await testAddSaveFailureStaysOpen(renderOverview);
  await testAddCancelClosesWithoutSaving(renderOverview);
  await testAddValidationDoesNotSave(renderOverview);
  await testSetDeparturePropagatesWebsocketFailure();

  console.log('overview editor refresh harness: ok');
}

function upcomingLocalDeparture() {
  const when = new Date();
  when.setDate(when.getDate() + 21);
  when.setHours(16, 36, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  const value = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T16:36`;
  return { when, value };
}

async function testDepartureAddSavesOnOverview(renderOverview) {
  const toasts = installToastCapture();
  try {
    const kept = { id: 'away-keep', type: 'away', enabled: true, days: [0], away_start: '08:00', away_end: '16:00' };
    const box = {
      schedules: [kept], saves: [], gets: 0, getschedules: 0, fail: false, getFail: false, current: {},
    };
    const departure = upcomingLocalDeparture();
    const dom = createOverviewTestDom();
    renderOverview(dom.container, baseState({ schedules: box.schedules }), scheduleConn(box));
    await dom.addDeparture.click();
    dom.host.querySelector('.sch-config-datetime').value = departure.value;
    const writesBefore = dom.writes.next;
    await dom.host.querySelector('.sch-config-save').click();

    assert(box.saves.length === 1, 'save must send the schedule list');
    assert(box.saves[0].some((s) => s.id === 'away-keep'), 'save must keep existing schedules');
    const saved = box.saves[0].find((s) => s.type === 'departure');
    assert(saved, 'save must append a departure schedule');
    assert(saved.recurring === false, 'the schedules add draft is a one-off until recurring is checked');
    const savedAt = new Date(saved.datetime);
    assert(
      savedAt.getFullYear() === departure.when.getFullYear()
        && savedAt.getMonth() === departure.when.getMonth()
        && savedAt.getDate() === departure.when.getDate(),
      'saved date',
    );
    assert(savedAt.getHours() === 16 && savedAt.getMinutes() === 36, 'saved local time');
    assert(box.gets === 1, 'successful save must refresh panel state once');
    assert(dom.writes.next > writesBefore, 'successful save must rebuild the next-item sections');
    assert(dom.host.innerHTML === '', 'successful save must close the popup');
    assert(dom.heroHtml().includes('ov-hero'), 'save must not navigate away from the overview');
    assert(dom.nextHtml().includes(`href="#schedule/edit/${saved.id}"`), 'the new departure becomes the next item link');
    assert(dom.nextHtml().includes('16:36'), 'the next departure summary shows the saved time');
    assert(
      toasts.toasts.some((t) => t.textContent === 'Schedule saved.'),
      'successful save must confirm',
    );
  } finally {
    toasts.restore();
  }
}

async function testAwayAddUsesScheduleFields(renderOverview) {
  const toasts = installToastCapture();
  try {
    const box = {
      schedules: [], saves: [], gets: 0, getschedules: 0, fail: false, getFail: true, current: {},
    };
    const dom = createOverviewTestDom();
    const state = baseState({
      schedules: [{ id: 'dep-keep', type: 'departure', enabled: true, recurring: true, days: [1], time: '07:00' }],
    });
    box.schedules = state.schedules.slice();
    renderOverview(dom.container, state, scheduleConn(box));
    await dom.addAway.click();
    const html = dom.host.innerHTML;
    assert(html.includes('Add away schedule'), 'away popup uses the schedules add title');
    assert(html.includes('sch-config-away-start') && html.includes('sch-config-away-end'), 'away popup has from and until');
    assert(html.includes('sch-config-dep-at-start'), 'away popup has departure at start');
    assert(!html.includes('sch-config-delete'), 'away add has no remove');
    await dom.host.querySelector('.sch-config-save').click();
    const saved = box.saves[0].find((s) => s.type === 'away');
    assert(saved.away_start === '08:00' && saved.away_end === '16:00', 'away save uses the schedule form defaults');
    assert(saved.days.length === 5, 'away save keeps the weekday selection');
    assert(box.saves[0].some((s) => s.id === 'dep-keep'), 'a failed schedule reload falls back to the overview list');
  } finally {
    toasts.restore();
  }
}

async function testAddSaveFailureStaysOpen(renderOverview) {
  const toasts = installToastCapture();
  try {
    const box = {
      schedules: [], saves: [], gets: 0, getschedules: 0, fail: true, getFail: false, current: {},
    };
    const dom = createOverviewTestDom();
    const page = renderOverview(dom.container, baseState(), scheduleConn(box));
    await dom.addDeparture.click();
    const writesBefore = dom.writes.secondary;
    await dom.host.querySelector('.sch-config-save').click();
    assert(box.saves.length === 1, 'a failed save must still attempt the write');
    assert(box.gets === 0, 'a failed save must not refresh as if it worked');
    assert(dom.host.querySelector('.sch-config-overlay'), 'a failed save must leave the popup open');
    assert(dom.writes.secondary === writesBefore, 'a failed save must not rebuild the overview');
    const saveBtn = dom.host.querySelector('.sch-config-save');
    assert(saveBtn.disabled === false && saveBtn.textContent === 'Save', 'a failed save must restore Save');
    assert(
      toasts.toasts.some((t) => t.className.includes('toast--error') && t.textContent === 'Failed to save schedule.'),
      'a failed save must show an error',
    );
    page.update(baseState({ session_energy: 1 }));
    assert(dom.writes.secondary === writesBefore, 'open popup must still survive a background refresh after a failed save');
  } finally {
    toasts.restore();
  }
}

async function testAddCancelClosesWithoutSaving(renderOverview) {
  const box = {
    schedules: [], saves: [], gets: 0, getschedules: 0, fail: false, getFail: false, current: {},
  };
  const dom = createOverviewTestDom();
  renderOverview(dom.container, baseState(), scheduleConn(box));
  await dom.addAway.click();
  await dom.host.querySelector('.sch-config-cancel').click();
  assert(dom.host.innerHTML === '', 'cancel must close the popup');
  assert(box.saves.length === 0, 'cancel must not write a schedule');
}

async function testAddValidationDoesNotSave(renderOverview) {
  const toasts = installToastCapture();
  try {
    const box = {
      schedules: [], saves: [], gets: 0, getschedules: 0, fail: false, getFail: false, current: {},
    };
    const dom = createOverviewTestDom();
    renderOverview(dom.container, baseState(), scheduleConn(box));
    await dom.addDeparture.click();
    dom.host.querySelector('.sch-config-datetime').value = '';
    await dom.host.querySelector('.sch-config-save').click();
    assert(box.saves.length === 0, 'invalid add must not write a schedule');
    assert(dom.host.querySelector('.sch-config-overlay'), 'invalid add must keep the popup open');
    assert(
      toasts.toasts.some((t) => t.textContent === 'Departure date and time are required.'),
      'invalid add must explain what is missing',
    );
  } finally {
    toasts.restore();
  }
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
