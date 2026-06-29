/**
 * Harness for panel-hash.js — ensures panel hashes never leak onto other HA routes.
 * Run: node tests/panel_hash.harness.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const hashModule = await import(
  pathToFileURL(join(ROOT, 'custom_components/charging_assistant/www/js/panel-hash.js')).href
);

const {
  PANEL_ROUTE,
  isOnPanelRoute,
  isPanelHash,
  setPanelHash,
  stripLeakedPanelHash,
  installPanelHashGuard,
} = hashModule;

const hashListeners = [];
const popstateListeners = [];
let replaceStateCalls = [];

globalThis.history = {
  state: null,
  replaceState(state, _title, url) {
    replaceStateCalls.push(url);
    globalThis.window.location.href = url;
    const hashIdx = url.indexOf('#');
    globalThis.window.location.hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
    globalThis.window.location.pathname = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
    globalThis.history.state = state;
  },
};

globalThis.window = {
  location: {
    pathname: PANEL_ROUTE,
    search: '',
    hash: '#overview',
    href: `${PANEL_ROUTE}#overview`,
  },
  addEventListener(type, fn) {
    if (type === 'hashchange') hashListeners.push(fn);
    if (type === 'popstate') popstateListeners.push(fn);
  },
  removeEventListener() {},
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function resetLocation(pathname, hash = '') {
  globalThis.window.location.pathname = pathname;
  globalThis.window.location.search = '';
  globalThis.window.location.hash = hash;
  globalThis.window.location.href = `${pathname}${hash}`;
  replaceStateCalls = [];
}

function testIsOnPanelRoute() {
  resetLocation(PANEL_ROUTE, '#overview');
  assert(isOnPanelRoute(), 'panel route must match exact path');
  resetLocation('/config/integrations', '#domain=charging_assistant');
  assert(!isOnPanelRoute(), 'integrations route must not be panel route');
}

function testIsPanelHash() {
  assert(isPanelHash('#configuration'), 'configuration is a panel hash');
  assert(isPanelHash('#schedule/edit/uuid'), 'schedule sub-route is a panel hash');
  assert(!isPanelHash('#domain=charging_assistant'), 'HA integration hash is not panel hash');
  assert(!isPanelHash(''), 'empty hash is not a panel hash');
}

function testSetPanelHashOnlyOnPanelRoute() {
  resetLocation(PANEL_ROUTE, '#overview');
  setPanelHash('#configuration');
  assert(window.location.hash === '#configuration', 'setPanelHash must write on panel route');

  resetLocation('/config/integrations', '#domain=charging_assistant');
  setPanelHash('#configuration');
  assert(
    window.location.hash === '#domain=charging_assistant',
    'setPanelHash must not overwrite HA integration hash off-panel',
  );
}

function testStripLeakedPanelHash() {
  resetLocation('/config/integrations', '#configuration');
  stripLeakedPanelHash();
  assert(replaceStateCalls.length === 1, 'strip must call replaceState');
  assert(replaceStateCalls[0] === '/config/integrations', 'strip must remove leaked hash');
  assert(window.location.hash === '', 'hash must be cleared after strip');

  resetLocation('/config/integrations', '#domain=charging_assistant');
  stripLeakedPanelHash();
  assert(
    window.location.hash === '#domain=charging_assistant',
    'strip must not remove non-panel hashes',
  );
}

function testInstallPanelHashGuardOnHashChange() {
  resetLocation(PANEL_ROUTE, '#overview');
  installPanelHashGuard();
  resetLocation('/config/integrations', '#tuning');
  for (const fn of hashListeners) fn();
  assert(window.location.hash === '', 'guard must strip leaked hash on hashchange');
}

async function main() {
  testIsOnPanelRoute();
  testIsPanelHash();
  testSetPanelHashOnlyOnPanelRoute();
  testStripLeakedPanelHash();
  testInstallPanelHashGuardOnHashChange();
  console.log('panel hash harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
