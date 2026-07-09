/**
 * Harness: configuration landing page (#configuration).
 * Run via: node tests/configuration.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assert, createContainer } from './harness/page-container.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function installDom() {
  function makeEl(tag) {
    const node = {
      tagName: tag,
      className: '',
      innerHTML: '',
      id: '',
      style: {},
      _children: [],
      appendChild(child) {
        this._children.push(child);
      },
      addEventListener() {},
      setAttribute() {},
      get outerHTML() {
        const cls = this.className ? ` class="${this.className}"` : '';
        const body = this.innerHTML || this._children.map((c) => c.outerHTML).join('');
        return `<${tag}${cls}>${body}</${tag}>`;
      },
    };
    return node;
  }

  globalThis.document = { createElement: makeEl };
  globalThis.window = {
    location: { pathname: '/ha-charging-assistant', hash: '#configuration' },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.requestAnimationFrame = (fn) => {
    fn();
    return 0;
  };
  globalThis.cancelAnimationFrame = () => {};
}

async function main() {
  installDom();
  globalThis.window.location.hash = '#configuration';

  const { renderConfiguration } = await import(
    pathToFileURL(join(WWW, 'js/pages/configuration.js')).href
  );

  const container = createContainer();
  container.appendChild = function appendChild(child) {
    this.innerHTML += child.outerHTML;
  };

  const state = {
    has_price_entity: true,
    has_soc_sensor: true,
    has_charger_entity: true,
    system_enabled: true,
  };
  const conn = {
    async getConfig() {
      return {
        ev_name: 'Test EV',
        battery_capacity: 75,
        charger_type: 'ac_3ph',
      };
    },
  };
  const hass = { states: {} };

  renderConfiguration(container, state, conn, hass, '');

  assert(
    globalThis.window.location.hash === '#configuration',
    'harness should target #configuration',
  );
  assert(container.innerHTML.includes('CONFIGURATION'), 'landing must show section header');
  assert(
    container.innerHTML.includes('config-landing-grid'),
    'landing must render configuration cards grid',
  );
  assert(
    container.innerHTML.includes('Vehicle &amp; Charger') || container.innerHTML.includes('Vehicle & Charger'),
    'landing must include vehicle card title',
  );
  assert(
    container.innerHTML.includes('Electricity Price'),
    'landing must include price card title',
  );
  assert(
    container.innerHTML.includes('config-landing-card'),
    'landing must render clickable configuration cards',
  );

  console.log('configuration harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
