/**
 * Regression harness: in-panel nav links must route to the correct page.
 *
 * Run: node tests/panel_nav_clicks.harness.mjs
 */
import {
  NAV_HREFS,
  assert,
  installPanelGlobals,
  loadPanelClass,
} from './harness/panel-dom.mjs';

installPanelGlobals({ panelVersion: '18', reactiveHash: true, navLinks: true });
const PanelClass = loadPanelClass({ patchBasePath: true });

async function main() {
  const panel = new PanelClass();
  panel._hass = {
    states: {},
    connection: {
      sendMessagePromise: async () => ({}),
    },
  };
  panel.connectedCallback();
  await new Promise((r) => setTimeout(r, 50));

  assert(panel._router, 'router must exist after boot');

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

  assert(panel._router.currentPage === 'overview', 'boot with no hash must default to overview');

  const findLink = (href) => panel.shadowRoot._links.find((l) => l._href === href);

  const sequence = [
    '#schedule',
    '#tuning',
    '#price-forecast',
    '#statistics',
    '#configuration',
    '#tuning',
    '#overview',
    '#tuning',
  ];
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
    const activeHrefs = panel.shadowRoot._links
      .filter((l) => l.classList.contains('panel-nav__link--active'))
      .map((l) => l._href);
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

  assert(renderCounts.tuning === 3, `expected 3 tuning renders, got ${renderCounts.tuning}`);

  console.log('panel nav clicks harness: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
