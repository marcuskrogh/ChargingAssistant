/**
 * QA preview builder — renders the REAL renderOverview() output for a set of
 * representative states into standalone HTML files that link the REAL
 * industrial.css. industrial.css scopes design tokens under :host (shadow DOM);
 * for the standalone preview we re-emit that token block on :root so colours
 * resolve faithfully.
 *
 * Output: one <state>.html per state under Docs/redesign/qa/.
 * Run: node Docs/redesign/qa/build_previews.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..', '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');
const CSS_PATH = join(WWW, 'css/industrial.css');

// Mock container that records innerHTML and provides null-safe query stubs.
function createContainer() {
  return {
    innerHTML: '',
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
}
const conn = {
  async getState() { return {}; },
  async setSmartCharging() { return {}; },
  async sendCommand() { return {}; },
  async setDeparture() { return {}; },
};

// ── Fixtures ────────────────────────────────────────────────────────────────
const dt = 1800; // 30 min
const HOUR = 3600 * 1000;

// ~8 history points climbing toward now (SoC 42 → 55, charging the last few).
function climbingHistory(endSoc = 55, startSoc = 42, points = 8) {
  const now = Date.now();
  const arr = [];
  for (let i = points - 1; i >= 0; i--) {
    const ms = now - i * (dt * 1000);
    const frac = (points - 1 - i) / (points - 1);
    const soc = startSoc + (endSoc - startSoc) * frac;
    const power = frac > 0.4 ? 3.6 : 0; // charging in the recent half
    arr.push({ t: new Date(ms).toISOString(), soc: Math.round(soc), power, car_connected: true });
  }
  return arr;
}

const baseForecast = {
  price_forecast: [0.18, 0.12, 0.09, 0.08, 0.11, 0.22, 0.31, 0.25, 0.14, 0.10, 0.09, 0.13],
  power_forecast: [0, 0, 3.6, 3.6, 3.6, 0, 0, 0, 0, 3.6, 3.6, 0],
  soc_forecast: [55, 55, 62, 70, 78, 80, 80, 80, 80, 86, 92, 92],
};

const common = {
  currency: 'kr',
  car_reachable: true,
  has_price_entity: true,
  has_soc_sensor: true,
  has_charger_entity: true,
  has_car_connected_sensor: true,
  min_soc_pct: 20,
  target_soc_pct: 80,
  car_max_soc_pct: 100,
  horizon: 12,
  update_interval_s: dt,
  battery_capacity_kwh: 60,
  max_charge_power_kw: 7.4,
  ev_name: 'Tesla Model 3',
  price_now: 0.18,
  session_energy: 8.4,
  session_cost: 1.92,
  departure_time: new Date(Date.now() + 5 * HOUR).toISOString(),
};

const states = {
  'plugged-charging': {
    ...common, ...baseForecast,
    plugged_in: true, car_connected: true, system_enabled: true,
    optimal_power: 3.6, soc: 55, force_charging: false,
    history: climbingHistory(55, 42),
  },
  'unplugged': {
    ...common, ...baseForecast,
    plugged_in: false, car_connected: false, system_enabled: true,
    optimal_power: 0, soc: 68, force_charging: false,
    departure_time: null,
  },
  'advisory': {
    ...common, ...baseForecast,
    plugged_in: true, car_connected: true, system_enabled: true,
    advisory_mode: true, has_charger_entity: false,
    optimal_power: 0, soc: 50, force_charging: false,
    history: climbingHistory(50, 44),
  },
  'no-soc-sensor': {
    ...common, ...baseForecast,
    plugged_in: true, car_connected: true, system_enabled: true,
    has_soc_sensor: false, manual_soc_set: true,
    optimal_power: 3.6, soc: 45, force_charging: false,
  },
  'no-forecast': {
    ...common,
    plugged_in: true, car_connected: true, system_enabled: true,
    optimal_power: 0, soc: 62, force_charging: false,
    price_forecast: [], power_forecast: [], soc_forecast: [],
    history: climbingHistory(62, 55),
  },
};

// ── CSS token block: mirror :host onto :root for standalone preview ──────────
const cssRaw = readFileSync(CSS_PATH, 'utf8');
// Extract the :host { ... } block and re-emit it as :root so tokens resolve.
const hostMatch = cssRaw.match(/:host\s*\{([\s\S]*?)\}/);
const hostBody = hostMatch ? hostMatch[1] : '';
const rootTokens = `:root, body {${hostBody}}`;

function page(title, bodyHtml, widthNote) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="../../../custom_components/charging_assistant/www/css/industrial.css">
<style>
${rootTokens}
html, body { background: var(--bg-primary); color: var(--text-primary); font-family: var(--font-sans); }
body { padding: 16px; }
.content { max-width: 960px; margin: 0 auto; }
.qa-banner { font: 12px var(--font-mono); color: var(--text-dim); margin-bottom: 10px; }
</style>
</head>
<body>
<div class="qa-banner">QA PREVIEW — ${title} ${widthNote || ''}</div>
<div class="content">${bodyHtml}</div>
</body>
</html>`;
}

const { renderOverview } = await import(pathToFileURL(join(WWW, 'js/pages/overview.js')).href);

const manifest = [];
for (const [name, state] of Object.entries(states)) {
  const c = createContainer();
  renderOverview(c, state, conn);
  const html = c.innerHTML;
  // Sanity assertions also enforced by the regression harness.
  const ok = html.includes('charge-window') && html.includes('kr') && !html.includes('PAGE ERROR') && html.length > 500;
  const out = join(__dirname, `preview-${name}.html`);
  writeFileSync(out, page(name, html));
  manifest.push({ name, ok, len: html.length, file: `preview-${name}.html` });
  console.log(`${ok ? 'OK ' : 'BAD'}  preview-${name}.html  (${html.length} bytes)`);
}
writeFileSync(join(__dirname, 'previews.manifest.json'), JSON.stringify(manifest, null, 2));
console.log('Wrote', manifest.length, 'preview files + manifest.');
