# Progress Log

_Tracking implementation against `Docs/PLAN.md`._

## WP1 — Design System Foundation
**Status:** COMPLETE

Loaded Roboto via Google Fonts in the panel shell (`_renderShell`). Updated `--font-sans` to `'Roboto', 'Noto', sans-serif` with `:host` inheritance. Replaced pure Material status colours with muted industrial tokens (sage `#6b9e7a`, warm sand `#c9a227`, coral `#c75c5c`) and aligned `--good-bg` / `--warning-bg` / `--alarm-bg` rgba backgrounds. Added chart tokens (`--chart-zone-cheap`, `--chart-zone-normal`, `--chart-zone-expensive`, `--chart-price-line`, `--chart-charging-highlight`). Fixed `.chart-svg text` to use `var(--font-sans)`.

## WP2 — SoC Bar & Label Polish
**Status:** COMPLETE

Widened SoC bar min/target markers to 3px and added `soc-bar__marker--min` / `soc-bar__marker--target` classes using `--alarm` and `--warning` tokens. Enlarged `.soc-bar__labels` and `.soc-bar__label` to 13px with `font-weight: 600`. Updated label modifier colours to semantic tokens. Replaced inline marker background colours in `buildHeroStatus()` with the new CSS classes.

## WP3 — Nav Status Indicator Redesign
**Status:** COMPLETE

Replaced the plug-status + "DATA LIVE" badge with a single priority-based system health strip in `_updateHeader()`. Shows CONNECTING, NO PRICE DATA, CAR OFFLINE, NOT PLUGGED IN, or ALL SYSTEMS OK using distinct dot, label, and tinted container styles (`live-dot--ok/warning/error/connecting`, `panel-nav__health--*`). Removed the secondary reachability badge.

## WP4 — Smart Charging Control Redesign
**Status:** COMPLETE

Replaced the centre triple-stack power control with a compact `.smart-charging-bar` (label left, 40px inline ON/OFF pill right, teal glow when on). Integrated the toggle inline with the hero mode strip via `.hero-mode-row` flex layout. Updated the Configuration page to use the same compact control and removed redundant status text.

## WP5 — Price Chart Overhaul
**Status:** COMPLETE

Renamed the overview forecast card to "Price and Charging Plan". Added shared `buildPriceStepLine`, `buildChargingBands`, and `buildPriceChartLegend` helpers; zone backgrounds now use `--chart-zone-*` tokens at ~0.03–0.04 opacity. Both overview and price-forecast pages render piecewise-constant price step curves with teal charging-interval bands and a `.chart-legend` row (replacing inline teal-dot hints).

## WP6 — Battery Trajectory Redesign
**Status:** COMPLETE

Extracted `buildSocTrajectoryChart()` into chart-helpers.js. Battery chart height increased to 200px with left Y-axis ticks at 0/min/target/100%, teal charging bands from `power_forecast`, filled `--chart-soc` trajectory line, and thicker dashed min/target reference lines with left-side labels using `--alarm` and `--warning`. Title updated to "Battery Level" with horizon subtitle; added `.chart-mini__header` / `__subtitle` styles.

## WP7 — App-wide Colour Consistency Pass
**Status:** COMPLETE

Replaced all hardcoded Material primaries (`#f44336`, `#ff9800`, `#4caf50`, `#ffc107`) and matching rgba backgrounds across overview, price-forecast, configuration, tuning, schedule, and the panel shell with WP1 design tokens. Added shared `.banner-advisory`, `.banner-error`, `.toast--success` / `.toast--error`, `.card--manual-soc`, and `.mono-value` utility classes in `industrial.css`. Toasts now use CSS classes instead of inline colours; advisory/error banners and price stats rows use semantic `.text-green` / `.text-red` / `.text-amber` classes.
