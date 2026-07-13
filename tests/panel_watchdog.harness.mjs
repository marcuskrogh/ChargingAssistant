/**
 * Real-boot lifecycle harness for the Charging Assistant panel.
 *
 * Unlike panel_lifecycle.harness.mjs (which mocks _boot to assert the lifecycle
 * contract), this harness drives the REAL _boot() — real router.js, real boot
 * generation/watchdog logic — through failure modes that previously left the
 * panel stuck on "INITIALIZING…" and forced a manual page reload:
 *
 *   1. A dynamic import() that stalls on the first attempt (slow/hung asset).
 *      The boot watchdog must abandon the stalled attempt and retry.
 *   2. A coordinator getState() WebSocket call that never resolves. Because the
 *      panel renders first and fetches state in the background, the page must
 *      still paint.
 *   3. Navigate to the real schedule page and confirm it renders without
 *      PAGE ERROR (typed schedules + weekly timeline).
 *
 * Run: node tests/panel_watchdog.harness.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assert as sharedAssert } from './harness/assert.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

// ---- minimal DOM shim -------------------------------------------------------
const hashListeners = [];
const makeNode = (id) => ({
  id, innerHTML: '',
  classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
  appendChild() {}, setAttribute() {}, getAttribute() { return '#overview'; },
  addEventListener() {}, querySelector() { return makeNode('q'); }, querySelectorAll() { return []; },
});
const makeShadow = () => {
  let els = new Map();
  return {
    set innerHTML(_v) { els = new Map(); },
    get innerHTML() { return ''; },
    getElementById(id) { if (!els.has(id)) els.set(id, makeNode(id)); return els.get(id); },
    querySelector() { return null; }, querySelectorAll() { return []; },
  };
};
class Shim {
  constructor() { this._shadow = null; this._connectedFlag = false; }
  attachShadow() { this._shadow = makeShadow(); return this._shadow; }
  get shadowRoot() { return this._shadow; }
  get isConnected() { return this._connectedFlag; }
  appendChild() {} addEventListener() {} removeEventListener() {}
}
globalThis.HTMLElement = Shim;
globalThis.customElements = {
  _defs: new Map(),
  define(name, ctor) {
    this._defs.set(name, ctor);
  },
  get(name) {
    return this._defs.get(name);
  },
};
globalThis.document = { currentScript: { src: '/x?v=12' }, createElement() { return new Shim(); }, addEventListener() {} };
globalThis.window = {
  innerWidth: 1200,
  location: { pathname: '/ha-charging-assistant', hash: '' },
  addEventListener(t, fn) { if (t === 'hashchange') hashListeners.push(fn); },
  removeEventListener(t, fn) { const i = hashListeners.indexOf(fn); if (i >= 0) hashListeners.splice(i, 1); },
};

// ---- real router.js (with panel-hash stubs for the harness) -----------------
const routerSrc = readFileSync(join(WWW, 'js/router.js'), 'utf8')
  .replace(/import\s+\{[^}]+\}\s+from\s+['"]\.\/panel-hash\.js['"];\s*/, '')
  .replace(/export\s+class\s+Router/, 'class Router');
const Router = new Function(
  'isOnPanelRoute',
  'setPanelHash',
  `${routerSrc}\nreturn Router;`,
)(() => true, (hash) => { window.location.hash = hash; });

const stub = (name) => (contentEl) => { contentEl.innerHTML = `PAGE:${name}`; return { destroy() {}, update() {} }; };

// import() loader — controllable per scenario.
let importPlan = {};
globalThis.__imp = async (spec) => {
  if (spec.includes('/panel-hash.js')) {
    return {
      setPanelHash: (hash) => { window.location.hash = hash; },
      installPanelHashGuard: () => {},
      stripLeakedPanelHash: () => {},
      isPanelHash: () => true,
    };
  }
  if (spec.includes('/js/utils.js')) return { initToast: () => {} };
  if (spec.includes('/router.js')) {
    if (importPlan.hangRouterOnce && !importPlan._routerDone) { importPlan._routerDone = true; return new Promise(() => {}); }
    return { Router };
  }
  if (spec.includes('/ha-connection.js')) return { HAConnection: class { constructor() { return importPlan.conn; } } };
  if (spec.includes('/pages/overview.js')) return { renderOverview: stub('overview') };
  if (spec.includes('/pages/schedule.js')) {
    if (importPlan.useRealSchedule) {
      return import(pathToFileURL(join(WWW, 'js/pages/schedule.js')).href);
    }
    return { renderSchedule: stub('schedule') };
  }
  if (spec.includes('/chart-helpers.js')) {
    return import(pathToFileURL(join(WWW, 'js/chart-helpers.js')).href);
  }
  if (spec.includes('/pages/price-forecast.js')) return { renderPriceForecast: stub('price') };
  if (spec.includes('/pages/statistics.js')) return { renderStatistics: stub('statistics') };
  if (spec.includes('/pages/tuning.js')) return { renderTuning: stub('tuning') };
  if (spec.includes('/pages/configuration.js')) return { renderConfiguration: stub('config') };
  throw new Error('unknown import ' + spec);
};

// ---- load the real panel, lowering the watchdog for a fast test -------------
let src = readFileSync(join(WWW, 'charging-assistant-panel.js'), 'utf8');
src = src.replace(/\bimport\(/g, '__imp(');
src = src.replace(/BOOT_WATCHDOG_MS = \d+/, 'BOOT_WATCHDOG_MS = 120');
const panelBoot = new Function('customElements', 'HTMLElement', 'document', 'window', src);
panelBoot(
  globalThis.customElements,
  globalThis.HTMLElement,
  globalThis.document,
  globalThis.window,
);
const Panel = globalThis.customElements.get('ha-charging-assistant-panel');
if (!Panel) {
  throw new Error('panel script must register ha-charging-assistant-panel');
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const content = (el) => el.shadowRoot.getElementById('content').innerHTML;
const okConn = { updateHass() {}, async getState() { return { system_enabled: true }; } };
const hangConn = { updateHass() {}, async getState() { return new Promise(() => {}); } };
const hass = { states: {}, connection: {}, callWS: async () => ({}), callService: async () => {} };

const typedSchedules = [
  {
    id: 'dep-watchdog-1',
    type: 'departure',
    enabled: true,
    recurring: true,
    days: [0, 1, 2, 3, 4],
    time: '07:30',
    target_soc: 85,
  },
  {
    id: 'away-watchdog-1',
    type: 'away',
    enabled: true,
    days: [0, 1, 2, 3, 4],
    away_start: '09:00',
    away_end: '17:00',
  },
];
const scheduleConn = {
  updateHass() {},
  async getState() { return { system_enabled: true, schedule_skips: [] }; },
  async getSchedules() { return typedSchedules; },
  async saveSchedules() { return {}; },
};

function mount() { const el = new Panel(); el.setProperties({ panel: {}, hass, narrow: false }); el._connectedFlag = true; el.connectedCallback(); return el; }
function assert(cond, msg) {
  try {
    sharedAssert(cond, msg);
  } catch {
    console.error('FAIL:', msg);
    process.exit(1);
  }
}

async function main() {
  // Scenario 1: first router import stalls -> watchdog retries -> renders.
  importPlan = { hangRouterOnce: true, conn: okConn };
  const el1 = mount();
  await wait(60);
  assert(!el1._router && content(el1) === '', 'expected stalled boot before watchdog fires');
  await wait(250);
  assert(content(el1).startsWith('PAGE:'), 'watchdog must recover a stalled boot');
  assert(!el1._booting, 'booting guard must be released after recovery');

  // Scenario 2: getState() hangs forever -> render-first still paints.
  importPlan = { conn: hangConn };
  const el2 = mount();
  await flush(); await flush();
  assert(content(el2).startsWith('PAGE:'), 'page must render even when getState() never resolves');
  assert(!!el2._router, 'router must exist despite hung WebSocket');

  // Scenario 3: real schedule page with typed schedules must not PAGE ERROR.
  importPlan = { useRealSchedule: true, conn: scheduleConn };
  const el3 = mount();
  await flush(); await flush();
  await wait(50);
  assert(!!el3._router, 'router must exist before schedule navigation');
  el3._router.navigate('schedule');
  for (const fn of hashListeners) fn();
  await flush(); await flush();
  await wait(100);
  const scheduleHtml = content(el3);
  assert(!scheduleHtml.includes('PAGE ERROR'), 'schedule page must render without PAGE ERROR');
  assert(
    scheduleHtml.includes('sch-timeline') || scheduleHtml.includes('Schedules'),
    'schedule page should paint timeline or header',
  );

  console.log('charging watchdog harness: ok');
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
