/**
 * Regression harness: both custom-panel entry scripts share HA's global scope.
 *
 * Before the IIFE fix, visiting Charging Assistant then Heating Assistant (or
 * re-running the same entry script) threw:
 *   SyntaxError: Identifier 'BASE_PATH' has already been declared
 *
 * Run: node tests/panel_global_scope.harness.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PANEL_PATH = join(
  ROOT,
  'custom_components/charging_assistant/www/charging-assistant-panel.js',
);

// Minimal stand-in for another integration's classic entry script (old pattern).
const OTHER_PANEL_ENTRY = `
const BASE_PATH = '/ha-industrial-panel';
const PANEL_VERSION = '86';
const BOOT_WATCHDOG_MS = 6000;
class OtherPanel extends HTMLElement {}
if (!customElements.get('other-panel')) {
  customElements.define('other-panel', OtherPanel);
}
`;

globalThis.customElements = {
  _defs: new Map(),
  define(name, ctor) {
    this._defs.set(name, ctor);
  },
  get(name) {
    return this._defs.get(name);
  },
};
globalThis.HTMLElement = class {};
globalThis.document = {
  currentScript: { src: '/ha-charging-assistant-panel/charging-assistant-panel.js?v=18' },
  head: { prepend() {} },
  createElement() {
    return { id: '', type: '', dataset: {}, textContent: '', remove() {} };
  },
  getElementById() {
    return null;
  },
};
globalThis.window = {
  innerWidth: 1200,
  location: { hash: '#overview', pathname: '/ha-charging-assistant' },
  addEventListener() {},
  removeEventListener() {},
};

const panelSource = readFileSync(PANEL_PATH, 'utf8');

function execScript(source) {
  const fn = new Function(
    'customElements',
    'HTMLElement',
    'document',
    'window',
    source,
  );
  fn(
    globalThis.customElements,
    globalThis.HTMLElement,
    globalThis.document,
    globalThis.window,
  );
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function testPanelLoadsTwice() {
  execScript(panelSource);
  assert(
    globalThis.customElements.get('ha-charging-assistant-panel'),
    'first load must register the custom element',
  );
  execScript(panelSource);
  assert(
    globalThis.customElements.get('ha-charging-assistant-panel'),
    'second load must keep the custom element registered',
  );
}

function testPanelLoadsAfterOtherPanelGlobals() {
  execScript(OTHER_PANEL_ENTRY);
  execScript(panelSource);
  assert(
    globalThis.customElements.get('ha-charging-assistant-panel'),
    'panel must load after another entry script occupied BASE_PATH in global scope',
  );
  execScript(panelSource);
}

function testChargingThenOtherThenCharging() {
  execScript(panelSource);
  execScript(OTHER_PANEL_ENTRY);
  execScript(panelSource);
  assert(
    globalThis.customElements.get('ha-charging-assistant-panel'),
    'round-trip across panels must not break registration',
  );
}

testPanelLoadsTwice();
testPanelLoadsAfterOtherPanelGlobals();
testChargingThenOtherThenCharging();
console.log('panel global scope harness: ok');
