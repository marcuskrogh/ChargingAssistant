# Heating Assistant Design Port — Status

**Overall status: COMPLETE**

All five work packages in `Docs/PLAN.md` are implemented, validated, and
cross-referenced against `Docs/PROGRESS.md`. Each maps directly to one of the
five central design decisions in the project brief. HeatingAssistant was used as
the read-only reference ("the guide"); only ChargingAssistant was modified, on
branch `claude/charging-assistant-design-port-n9be15`.

## Brief → work package → outcome

| Brief item | WP | Outcome |
|---|---|---|
| Navigation bar layout & menu setup | WP-B | Ported Heating's signature **live-bar**: the whole nav strip tints + an accent sweep animates along the bottom edge when `system_enabled`, with a `prefers-reduced-motion` guard. Charging's richer health strip is preserved (a sensible per-app divergence). Nav sizing/spacing aligned to Heating. |
| HA burger menu bar — sticky on scroll | WP-A | On ≤768px, `.shell` becomes the scroll container and `#top-bar` is `position:sticky; top:0; z-index:100`, with the same triple-layer elevation shadow, so the HA sidebar burger pins to the top while scrolling — matching Heating. |
| Plot building, text size, plot features | WP-C | Aligned the SVG charts to Heating's plot conventions: ~10px muted ticks in **JetBrains Mono**, `#6b7280` axis / faint grid tokens, a dashed **"NOW" vertical marker**, titled chart-card headers, and Heating's muted legend. Kept the lightweight SVG engine (no Chart.js) — deliberately *not identical where it doesn't make sense*. |
| Config in the UI config page, not the HA integration page | WP-D | The Configuration page is now the **editable home** for entities + vehicle/charger/economic params, persisted via an extended `update_config` WS (with live coordinator/battery-model re-apply + config-entry persistence). Removed all "go to Settings → Devices & Services → Configure" guidance. Reconciled the Tuning↔Configuration split: Configuration = system/sensor/economic params; Tuning = controller/MPC params only. |
| Tuning & identification — view effects of central decisions | WP-E | The Tuning page now shows an **"Effect on charging plan"** view (price plan + SoC trajectory, rendered identically to the overview via shared helpers) plus a **"Model effects"** panel surfacing central modelling inputs (capacity, efficiency, charger type, power limits, grid limit) alongside resulting plan KPIs. A Save → Recalculate → see-new-plan loop makes cause→effect explicit. |

## Design philosophy applied
Heating Assistant guided every decision; the two apps now share typography, the
live-bar nav, sticky HA top bar, plot conventions, the config-in-panel philosophy,
and effect-visualisation patterns — while keeping app-appropriate differences
(EV health strip vs heating run-button; charging-plan effects vs thermal
system-identification; lightweight SVG charts vs Chart.js).

## Files modified (this port)
- `custom_components/charging_assistant/const.py` — `PANEL_VERSION` 8 → 9 (cache-bust).
- `custom_components/charging_assistant/__init__.py` — extended `update_config` WS schema / map / live-refresh.
- `custom_components/charging_assistant/coordinator.py` — `update_config` applies vehicle/sensor fields; battery-model rebuild; `charger_type` in config.
- `custom_components/charging_assistant/config_flow.py` — docstring noting the panel is the editing surface (flow logic unchanged; setup intact).
- `www/charging-assistant-panel.js` — live-bar toggling in `_updateHeader`.
- `www/css/industrial.css` — sticky top-bar/scroll, live-bar tint+sweep, chart legend/axis parity.
- `www/js/chart-helpers.js` — `buildNowMarker`/`computeNowX`, font/colour tokens, `buildPlanForecastCharts`, `computePlanKpis`.
- `www/js/ha-connection.js` — `updateConfig()`.
- `www/js/pages/configuration.js` — editable config form via `updateConfig`.
- `www/js/pages/overview.js`, `price-forecast.js` — NOW marker, mono ticks, titled chart cards.
- `www/js/pages/tuning.js` — controller-only params + effect & model-effects views + recalc→re-render.
- `Docs/PLAN.md`, `Docs/PROGRESS.md`, `Docs/STATUS.md` — planning & tracking.

## Validation
- `node --check` passes on all panel JS; `python3 -m py_compile` passes on all changed `.py`.
- No circular imports (`chart-helpers` ← `utils`, one-way); CSS braces balanced (267/267).
- `PANEL_VERSION` bumped so the new frontend is served without stale-cache drift.

## Recommended manual verification in a running HA instance
- Mobile: scroll a long page → HA burger bar stays pinned with its shadow.
- Enable smart charging → nav strip tints and the accent sweep animates.
- Charts: NOW marker, mono ticks, titled cards, muted legend on Overview / Price Forecast / Tuning.
- Configuration page: edit an entity / battery capacity / charger type → Save → indicators update and survive a restart.
- Tuning: change a controller param → Save → Recalculate → effect charts + KPIs update.

## Follow-up candidates (out of scope, optional)
- Merge the two `@media (max-width: 768px)` blocks in `industrial.css` (cosmetic dedupe).
- Optional `ws_preview_tuning_forecast`-style preview to show pending-param effects *before* committing (currently recalculate-then-render).
- Optionally render history (`plot_history_hours`) so the NOW marker sits mid-chart like Heating's history+forecast plots.
</content>
