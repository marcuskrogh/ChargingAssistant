# Progress Log — Heating Assistant Design Port

_Tracking implementation against `Docs/PLAN.md` (structural design port). Phase 0
(cosmetic pass: fonts, palette, chart tokens, health strip, step curves) was
completed and merged previously and is the baseline for this work._

| WP | Area (brief #) | Status |
|----|----------------|--------|
| WP-A | Sticky HA top bar & scroll (#2) | COMPLETE |
| WP-B | Nav bar layout & live-bar (#1) | COMPLETE |
| WP-C | Plot design conventions (#3) | COMPLETE |
| WP-D | Config into UI page (#4) | COMPLETE |
| WP-E | Tuning/modelling effects (#5) | COMPLETE |

---

## WP-A — Sticky HA top bar & scroll

Status: COMPLETE

Changes (all in `custom_components/charging_assistant/www/css/industrial.css`):

- `#top-bar` triple-layer elevation `box-shadow` (lines ~99-102): already present
  matching Heating; no change needed.
- Added to the existing `@media (max-width: 768px)` block (~line 979): made
  `.shell` the scroll container (`height:100dvh; overflow-y:auto;
  -webkit-overflow-scrolling:touch`) and set `#top-bar { position:sticky; top:0;
  z-index:100 }`, with a comment explaining why `.shell` must own the scroll so
  sticky resolves correctly inside the shadow DOM (mirrors Heating's intent).
- `.content { padding: 16px }` on mobile was already present in that block — left
  as-is (matches Heating).

Caveats:

- No JS change needed — existing `.shell > #top-bar` markup already supports
  sticky.
- z-index layering verified coherent: desktop `#top-bar` stays at 10 (above
  page content, below sticky 100); chart/soc-bar local z-indexes are 0/1/2;
  toasts use `position:fixed; z-index:9999` and intentionally overlay the bar.
- Edits were added to the first of two `@media (max-width: 768px)` blocks; the
  second ("Responsive additions") block was left untouched.

## WP-B — Nav bar layout & live-bar

Status: COMPLETE

CSS (`custom_components/charging_assistant/www/css/industrial.css`, inserted
after the base `.panel-nav` block ~line 120):

- Ported Heating's live-bar states faithfully using Charging's existing
  `var(--accent)` token (confirmed `--accent: #00d4aa`):
  - `.panel-nav--live`: teal gradient tint over `var(--bg-card)`,
    `inset 0 -2px 0 0 var(--accent)` accent border + soft glow.
  - `.panel-nav--live::after` + `@keyframes live-sweep` (3.2s linear infinite):
    accent sweep tracing the bottom edge.
  - `.panel-nav--stopped`: resets bottom border to `var(--border)`.
  - `@media (prefers-reduced-motion: reduce)` guard disables the sweep.
- Base `.panel-nav` already had `position:relative` + the background/border/
  box-shadow `transition` (from WP-A baseline), so no change needed there — the
  `::after` sweep and tint resolve correctly.

JS (`custom_components/charging_assistant/www/charging-assistant-panel.js`,
in `_updateHeader()` ~line 367):

- Toggles `panel-nav--live` / `panel-nav--stopped` on `#panel-nav`.
- "Live" = `this._stateLoaded && Boolean(this._state.system_enabled)` —
  Charging's analogue of Heating's `system_enabled`. Before state loads the bar
  is treated as not-live/stopped (short-circuits on `_stateLoaded`, so
  `this._state.system_enabled` is only read once state exists).
- Existing health-strip logic (`_resolveHealthStatus` → indicator/dot/label)
  left fully intact; live-bar and health strip are complementary.

Caveats:

- Live-bar tint coexists with the health pill (independent signals) and the
  sticky top-bar (WP-A) — neither regressed; live-bar lives on the nav strip,
  health pill on the right, sticky behaviour on `#top-bar`.
- Layout kept Charging's brand-first nav order (acceptable divergence) to avoid
  disturbing the responsive grid collapse. Base bar padding/min-height, link and
  toggle ("PAGES") sizing already matched Heating; left brand cosmetics
  (logo 28px, name 12px/700) as-is per "prioritise the live-bar over
  micro-spacing".
- Verified: `node --check` on the JS passes; CSS braces balanced (267/267).
</content>

---

## WP-C — Plot design conventions

Status: COMPLETE

Aligned Charging's hand-rolled SVG charts to Heating's plot look & feel. The
lightweight SVG engine is unchanged — no Chart.js. Changes match across the
overview (price plan + SoC trajectory) and price-forecast charts.

### `www/js/chart-helpers.js`
- Reconciled `CHART_FONT` from the old larger scale (tick 13 / axis 12 /
  small 11 / legend 12) down toward Heating's ~10px rendered ticks. New values
  are tick/axis/small/legend = 11 (viewBox units) and `now` = 10. See viewBox
  reasoning below.
- Added `CHART_TICK_COLOR` (`var(--text-dim,#6b7280)`) and `CHART_GRID_COLOR`
  (`var(--border,#363b44)`) so all charts pull muted axis/grid colours from the
  same tokens, matching Heating's `#6b7280` ticks and faint `rgba(54,59,68,…)`
  grid.
- Added reusable `buildNowMarker({ nowX, yTop, yBottom, xMin, xMax })` — dashed
  vertical line (`stroke-dasharray="4,4"`, `rgba(108,122,137,0.6)`, width 1) plus
  a small centered `NOW` label (10px, `rgba(108,122,137,0.8)`) above the plot.
  Returns `''` when `nowX` is null/NaN or outside `[xMin,xMax]` (off-horizon →
  draws nothing). Mirrors Heating's `nowLinePlugin()`.
- Added `computeNowX({ startMs, stepSeconds, n, xLeft, xRight })` — maps the
  current time to an x-pixel via the page's own index→pixel mapping (see below).
- `buildSocTrajectoryChart`: now accepts `nowX`; draws the NOW marker behind the
  trajectory (after gridlines). Numeric y-tick text (`NN%`) now uses
  `font-family:var(--font-mono)` and `CHART_TICK_COLOR`.

### `www/js/pages/overview.js` (`buildForecastChart`)
- Imports `CHART_TICK_COLOR`, `buildNowMarker`, `computeNowX`.
- Computes `startMs = Date.now()` and `nowX = computeNowX(...)` once; passes
  `nowX` to both the price SVG (drawn behind the price line) and the SoC chart.
- Numeric ticks (price y-ticks, time x-labels) now render in JetBrains Mono via
  `var(--font-mono)` with `CHART_TICK_COLOR`; new-day x-labels use
  `--text-secondary`. The `avg` line/label and tick colours moved off hardcoded
  hexes onto tokens.
- The inner "Price" title was promoted to the same `chart-mini__header` /
  `chart-mini__title` + `chart-mini__subtitle` (`${currency}/kWh`) convention the
  SoC chart already uses, so both mini-charts share a titled header. (The outer
  card already supplies the Heating-style titled card.)

### `www/js/pages/price-forecast.js` (`buildPriceChart`)
- Imports `CHART_TICK_COLOR`, `CHART_GRID_COLOR`, `buildNowMarker`,
  `computeNowX`.
- Computes `nowX` and inserts the NOW marker behind the price line.
- Numeric y-ticks and x time-labels now use `var(--font-mono)` + tick token;
  gridlines and avg line use the grid/secondary tokens; y-axis unit label uses
  the tick token. Chart already lives in a `.card` with `.card-header` (titled
  card), so no structural change needed.

### `www/css/industrial.css`
- `.chart-legend` recoloured to Heating's muted legend: `font-size:10px`,
  `color: var(--text-secondary)` (was 11px / `--text-dim`). Line swatch for the
  price line already existed (`.chart-legend__swatch--line`).

### viewBox font-sizing reasoning
The SVG charts declare a `viewBox` (W≈560 overview / 580 price-forecast) and
render at the card content width, so the browser scales every unit by
`renderedWidth / W`. On a typical card (~500–540px) that scale is ~0.9, so a
viewBox `font-size` of **11 renders at ~10px** — matching Heating's Chart.js
ticks. Forcing a literal 10 would render ~9px and look too small once scaled,
so 11 was chosen deliberately rather than copying Heating's raw number. This is
documented inline above `CHART_FONT`.

### How NOW x is computed
Both pages build their forecast arrays with `buildTimeLabels(n, dtSeconds)`,
which defaults its start to `new Date()` — i.e. **index 0 = now**, index `i` =
`now + i*dtSeconds`. `computeNowX` takes `startMs` (the interval start, =
`Date.now()` at render), `stepSeconds`, `n`, and the page's `xLeft`/`xRight`
functions. It computes the fractional index `frac = (Date.now() - startMs) /
(stepSeconds*1000)`, returns `null` if `frac` is outside `[0,n]`, otherwise
linearly maps `frac` across `xLeft(0) … xRight(n-1)`. Since the arrays start at
now, the marker normally sits at the left edge of the plot (frac≈0); it shifts
right if a future start is ever passed, and disappears if now is beyond the
horizon.

### Caveats / verify
- Because forecasts start at "now", the NOW line renders at/near the left axis.
  This is correct and matches Heating's "line at Date.now()" semantics, but it
  hugs the y-axis — confirm that reads well visually.
- viewBox→pixel scale depends on actual card width; on very wide or very narrow
  viewports rendered tick size will drift from 10px (inherent to scalable SVG
  text). Worth a quick eyeball at desktop and mobile widths.
- Chart semantics (step curves, zones, charging bands, SoC trajectory) were not
  touched — visual conventions + NOW marker only.
- Verified: `node --check` passes on all three JS files; CSS braces balanced
  (267/267). WP-A (sticky), WP-B (live-bar) and Phase 0 colours/fonts untouched;
  PANEL_VERSION not bumped.

## WP-D — Config into UI page

Status: COMPLETE

Made the panel Configuration page the central place to configure the app,
mirroring Heating's split (Configuration = system/sensors/economics; Tuning =
controller). The HA "Configure" dialog is no longer the editing surface.

Backend — `custom_components/charging_assistant/__init__.py`:

- Imported the vehicle/sensor `CONF_*` keys + `CHARGER_TYPES`.
- Extended the `charging_assistant/update_config` WS schema, `update_keys` list
  and `_UPDATE_CONFIG_CONF_MAP` to also accept and persist: `ev_name`,
  `charger_entity`, `soc_sensor`, `car_connected_sensor`, `battery_capacity`,
  `max_charge_power`, `min_charge_power`, `charge_efficiency`, `charger_type`.
  Strings validated as `str`; numbers `vol.Coerce(float)`; `charger_type`
  constrained with `vol.In(CHARGER_TYPES)`. All pre-existing keys unchanged.
- Added `await c.async_refresh()` after `update_config` so changes apply live
  (sensors re-read, `has_*` flags + advisory mode recomputed, MPC re-solved).

Backend — `custom_components/charging_assistant/coordinator.py`:

- Added `_charger_type` attribute (read from entry/options, default
  `DEFAULT_CHARGER_TYPE`) and exposed it in `get_config()` (was previously
  absent from get_config entirely).
- Rewrote `update_config()`: extended the field mapping with the nine new
  vehicle/sensor fields. Entity-ID fields (`charger_entity`, `soc_sensor`,
  `car_connected_sensor`) take effect automatically because the read helpers
  resolve them live from the updated attributes on the next refresh. Fields
  baked into the `BatteryModel` (`battery_capacity`, `max_charge_power`,
  `min_charge_power`, `charge_efficiency`, `min_soc`, `car_max_soc`) trigger a
  `self._battery = self._build_battery()` rebuild; otherwise the existing
  lightweight `soc_max` poke is kept. Controller is updated as before.

Connection — `custom_components/charging_assistant/www/js/ha-connection.js`:

- Added `async updateConfig(updates)` wrapping
  `charging_assistant/update_config` with the same try/catch + warn style.

Configuration page — `www/js/pages/configuration.js`:

- Replaced the read-only "Vehicle & Integration" info card with an editable
  form (sections: Vehicle, Sensors & entities, Economics, Charge targets, Plot
  ranges). Text inputs for entity IDs (with the existing ✓/○ indicator dot),
  number inputs for vehicle/economic/SoC/plot params, and a `<select>` for
  charger type (options from `CHARGER_TYPES`). Pre-filled from
  `getConfig()`/state. "Save" sends only changed/non-empty fields via
  `conn.updateConfig()`, shows the existing toast, and re-renders.
- Removed the "Settings → Devices & Services → Charging Assistant → Configure"
  guidance from both the main card and the advisory banner. The advisory banner
  now says to configure the missing entities right here on the page.
- Smart Charging control card and Session reset card kept working unchanged.

Tuning page — `www/js/pages/tuning.js`:

- Reduced `FIELDS` to controller/MPC params only: `horizon`,
  `update_interval`, `departure_penalty`, and added `grid_limit` (kW).
- Save handler now calls `conn.updateConfig()` instead of raw `sendCommand`.

Config flow — `custom_components/charging_assistant/config_flow.py`:

- Docstring only: noted the flow remains for initial setup/reconfigure but is no
  longer the primary editing surface. No flow logic changed (setup intact).

Fields moved Tuning → Configuration:

- `price_entity`, `currency`, `price_net_tariff`, `price_spot_surcharge`,
  `target_soc`, `min_soc`, `car_max_soc`, `plot_history_hours`,
  `plot_forecast_hours`. (`grid_limit` was added to Tuning as a controller
  param.) No field is editable on both pages.

Caveats:

- Entity pickers: text inputs are used (HA entity-selector components are not
  available inside this lightweight panel), matching the approach noted in the
  brief; current value + helper text shown.
- Changing entity IDs / vehicle params applies live without a restart via the
  added `async_refresh`; a battery rebuild on capacity/power/efficiency/SoC
  changes ensures the MPC uses the new model immediately.
- `node --check` passes on configuration.js, tuning.js, ha-connection.js;
  `py_compile` passes on __init__.py, coordinator.py, config_flow.py.
  PANEL_VERSION not bumped; charts/Phase 0/WP-A/B/C untouched.

## WP-E — Tuning & modelling effects

Status: COMPLETE

Goal: let users SEE the effect of central tuning/modelling decisions on the
charging plan, mirroring Heating's Tuning forecast preview and System-
Identification "effect of the model" views.

Approach: **recalculate-then-render** — no new backend preview WS was added
(conservative; backend untouched). The effect view visualises the plan the
current parameters produce, reusing existing forecasts + `recalculate` +
`getState`.

`custom_components/charging_assistant/www/js/chart-helpers.js`:

- Added `buildPlanForecastCharts(state)` — extracts the overview's stacked
  price-plan + SoC-trajectory rendering into a shared helper so Tuning's effect
  charts are pixel-identical to the overview (same index→time→pixel mapping,
  same WP-C helpers: `priceZoneThresholds`, `buildPriceZoneBackground`,
  `buildChargingBands`, `buildPriceStepLine`, `buildPriceChartLegend`,
  `buildSocTrajectoryChart`, `buildNowMarker`/`computeNowX`, mono ticks, muted
  axis/grid). Returns a muted placeholder when no forecast is present.
- Added `computePlanKpis(state)` — derives plan KPIs from the forecast arrays:
  planned energy added (Σ power·dt), estimated cost (Σ power·dt·price), final
  SoC (last `soc_forecast`), and target-reached time (first index where the
  trajectory meets `target_soc_pct`). Any KPI that can't be computed returns
  null and is omitted gracefully.
- Added `import { currencySymbol, buildTimeLabels } from './utils.js'` (no
  circular dependency — utils does not import chart-helpers).
- Overview's existing `buildForecastChart` was left untouched (no regression).

`custom_components/charging_assistant/www/js/pages/tuning.js`:

- **Effect on charging plan** panel (`buildEffectPanel`): titled chart-card
  rendering `buildPlanForecastCharts(state)` (price plan + charging windows +
  SoC trajectory with NOW marker), with the hint "Save parameters, then
  Recalculate to see the effect on the plan below."
- **Recalculate-to-see-effect flow:** "Recalculate Now" now calls
  `conn.recalculate()`, then `conn.getState()`, then re-renders only the effect
  section (`#tuning-effect-section`) from the fresh state via `rerenderEffect`.
  Save toast also nudges the user to recalculate. Save merges the saved values
  into the local `config` so the Model-effects inputs stay in sync.
- **Model effects** panel (`buildModelEffectsPanel`): Charging's analogue of
  Heating's System-Identification view. Left column surfaces the central
  modelling inputs (battery capacity, charge efficiency [0–1 rendered as %],
  charger type, max/min charge power, grid import limit) read from
  `getConfig()` with state fallbacks; right column shows resulting plan KPIs
  from `computePlanKpis`. Inputs/KPIs that are unavailable are omitted. Links
  to the Configuration page (`#configuration`) with "Adjust these on the
  Configuration page; recalculate to see the effect."
- Existing MPC Status panel, Active Values panel and the controller-param form
  (`horizon`, `update_interval`, `departure_penalty`, `grid_limit`) all kept
  fully working; no config fields re-added to Tuning (WP-D split preserved).

Caveats:

- No backend preview command — the plan shown reflects the last committed
  recalculation, not an uncommitted preview. This is the pragmatic low-risk
  path called for in the brief.
- KPIs surfaced: planned energy added, estimated cost, target-reached time,
  final SoC. Modelling inputs surfaced: battery capacity, charge efficiency,
  charger type, max/min charge power, grid import limit.
- `node --check` passes on chart-helpers.js and tuning.js. PANEL_VERSION not
  bumped; no `.py` changed; Phase 0 / WP-A/B/C/D untouched.

---

## Overview page redesign — modern EV insight & unified timeline (2026-06-29)

Full visual redesign of the Overview page, run as a managed research → design →
implementation → testing effort. Artifacts under `Docs/redesign/`
(`RESEARCH.md`, `DESIGN_SPEC.md`, `qa/` screenshots + preview harness).

Changes:

- **Unified timeline** (`chart-helpers.js` `buildUnifiedTimeline`): a single
  inline-SVG chart on one continuous time axis — recent `history` (previously
  unused) left of a NOW divider, the forecast plan to the right. Layers: a
  restrained price step-line backdrop with a single highlighted cheapest
  window, past + future charging bands, Min/Target reference lines, the SoC
  line (solid history → dashed forecast continuation), a "reaches target at
  HH:MM" callout and a departure marker. Degrades to forecast-only (NOW at the
  left edge) when `history` is absent. New helpers `buildTimelineLegend` and
  `cheapestWindowStartMs`.
- **Consolidated hero** (`overview.js`): one status/mode line plus a
  plain-language KPI answer row (ready by, est. cost, saving vs now, cheapest
  window, price now, energy to target) selected per app state. The redundant
  SYSTEM STATUS box and the dead gauge/schedule-table builders were removed.
- **Concise plan summary** replacing the long charge-window pill list, linking
  to the Price Forecast page; collapsible session card split out.
- All colours moved onto design tokens (no inline hex); supporting `.ov-*`
  classes added to `industrial.css`. Render-then-wire entry point and every
  interactive behaviour preserved.

Testing: new 12-state regression harness `tests/overview_states.harness.mjs`
(wired into pytest); existing `overview_render` harness + pytest stay green;
panel lifecycle/watchdog harnesses pass. Headless Chromium screenshots across
states confirm the redesign renders cleanly with no horizontal overflow down to
360px. `PANEL_VERSION` bumped 12 → 13 to cache-bust the frontend.
