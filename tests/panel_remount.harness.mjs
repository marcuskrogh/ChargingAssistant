/**
 * Faithful HA sidebar-navigation remount harness.
 *
 * Run: node tests/panel_remount.harness.mjs
 */
import { readFileSync } from 'node:fs';

import {
  MockConnection,
  MockRouter,
  setGlobalConnected,
  assert,
  bootWithMocks,
  hashListeners,
  headChildren,
  importMaps,
  installPanelGlobals,
  loadPanelClass,
  mountLikeHaPanelCustom,
  PANEL_PATH,
} from './harness/panel-dom.mjs';

installPanelGlobals({ panelVersion: '16', trackImportMaps: true, remountMode: true });
const PanelClass = loadPanelClass();

async function testConstructorPlaceholderBeforeBoot() {
  const panel = new PanelClass();
  assert(
    panel.shadowRoot.innerHTML.includes('INITIALIZING'),
    'constructor must paint a placeholder so the host is never blank white',
  );
}

async function testSidebarRemountSequence() {
  hashListeners.clear();
  importMaps.clear();
  setGlobalConnected(true);

  const hass = { states: {}, connection: {} };

  const first = mountLikeHaPanelCustom(PanelClass, hass);
  await bootWithMocks(first.panel);
  assert(first.panel._router?._started, 'first visit must boot');
  assert(
    first.panel.shadowRoot.innerHTML.includes('overview-page'),
    'first visit must render a page',
  );

  first.parent.removeChild(first.panel);
  assert(first.panel._router === null, 'disconnect must tear down router');

  const second = mountLikeHaPanelCustom(PanelClass, hass);
  await bootWithMocks(second.panel);
  assert(second.panel._router?._started, 'second visit must boot without F5');
  assert(
    second.panel.shadowRoot.innerHTML.includes('overview-page'),
    'second visit must render a page',
  );
}

function testImportMapRefreshesOnVersionChange() {
  importMaps.clear();
  headChildren.length = 0;

  const src = readFileSync(PANEL_PATH, 'utf8');
  const ensureOnly = src.match(/function _ensureImportMap[\s\S]*?^}/m)?.[0];
  assert(ensureOnly, 'panel must export _ensureImportMap');

  const runEnsure = new Function(
    'document',
    'BASE_PATH',
    'IMPORT_MAP_ID',
    `${ensureOnly}\nreturn _ensureImportMap;`,
  )(globalThis.document, '/ha-charging-assistant-panel', 'charging-assistant-importmap');

  runEnsure('11');
  const first = globalThis.document.getElementById('charging-assistant-importmap');
  assert(first?.dataset?.version === '11', 'import map must record version 11');
  assert(first.textContent.includes('?v=11'), 'import map must tag v11 assets');

  runEnsure('17');
  const second = globalThis.document.getElementById('charging-assistant-importmap');
  assert(second?.dataset?.version === '17', 'import map must upgrade to version 17');
  assert(second.textContent.includes('?v=17'), 'import map must tag v17 assets');
  assert(!second.textContent.includes('?v=11'), 'stale v11 import map must be replaced');
}

async function main() {
  await testConstructorPlaceholderBeforeBoot();
  await testSidebarRemountSequence();
  testImportMapRefreshesOnVersionChange();
  console.log('panel remount harness: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
