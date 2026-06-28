# Charging Assistant — Heating Assistant Design Port Plan

> **Guiding integration:** Heating Assistant is the reference ("the guide").
> All design decisions flow **from** Heating Assistant **into** Charging Assistant.
> Goal: the two UIs should feel clearly connected, **without** being identical
> where the apps genuinely differ (an EV charger is not a multi-room thermal model).
>
> Only the **ChargingAssistant** repo is modified. HeatingAssistant is read-only reference.

---

## Analysis summary — how Heating Assistant is built (the design source)

Files studied (HeatingAssistant):
- `www/industrial-dashboard.js` — panel shell, nav, live-bar, HA top bar
- `www/css/industrial.css` — shell/top-bar/nav/sticky/chart styling
- `www/js/components/time-series-chart.js` — Chart.js plot conventions
- `www/js/pages/{configuration,tuning-controller,system-identification}.js`
- `config_flow.py` (+ docstring) and `__init__.py` websocket/service surface

### The five central design decisions (per project brief)

| # | Area | Heating Assistant (source of truth) | Charging Assistant (current) | Gap |
|---|------|-------------------------------------|------------------------------|-----|
| 1 | **Nav bar layout & menu** | `links \| brand \| fill \| controls(live-indicator + ⏻ run) \| toggle`. The **whole second bar is a "live-bar"**: `panel-nav--live/--stopped` tint + animated accent sweep signal run state. Burger "PAGES" toggle; grid collapse ≤1024px. | `brand \| links \| fill \| controls(health strip) \| toggle`. No live-bar tint/animation. Health strip is a good charging-specific addition. | Port the **live-bar** tint+sweep; align element order/sizing; align responsive collapse. Keep health strip (sensible divergence). |
| 2 | **HA burger menu sticky** | `#top-bar` has elevation shadow; on ≤768px `.shell` becomes the scroll container and `#top-bar` is `position:sticky; top:0; z-index:100` so the HA sidebar burger sticks while scrolling. | `#top-bar` is `position:relative; z-index:10`, **never sticky**; no `.shell` scroll container. | Port sticky top-bar + shell scroll container + elevation shadow + z-index layering. |
| 3 | **Plot building, text size, features** | Chart.js `TimeSeriesChart` with shared `CHART_DEFAULTS`: 10px ticks, **JetBrains Mono** numeric ticks/values, muted axis `#6b7280` + faint grid, legend top/end point-style line `#9aa0a8`, **"NOW" dashed vertical marker**, experiment/charging bands, `.chart-container` card + title, dual-axis. | Hand-rolled SVG (`chart-helpers.js`), different font scale (13/12), no NOW marker, no consistent legend/axis styling, no chart-card title convention. | **Align the SVG charts to Heating's plot conventions** (fonts, NOW marker, axis/grid colours, legend, chart-card title). Keep the lightweight SVG engine — a full Chart.js swap would make the apps identical where it doesn't make sense. |
| 4 | **Config in UI page, not HA integration page** | `config_flow` docstring: *"Initial setup… limited to site location. All other configuration… is managed from the panel."* Configuration page is **editable** and persists via services (`update_system_config`, `update_system_params`, …). | Entities live in the **HA integration config flow**; Configuration page is **read-only** and tells users *"go to Settings → Devices & Services → Configure"*. `update_config` WS already exists but the page never calls it. Config is fragmented across the integration dialog + Tuning page. | Make the **Configuration page the editable home of config** (entities + vehicle/charger/price params) via `update_config`; slim the integration config flow to essentials; stop directing users to the HA Configure dialog. |
| 5 | **Tuning & identification — see effects** | Tuning page previews the **effect** of controller params on forecasts (`ws_preview_tuning_forecast`). System-Identification page visualises the **effect of modelling decisions** (model fit, trajectory). | Tuning page is a bare param form + solver status — **no effect visualisation**. No identification/modelling-effect view. | Add **effect visualisation** to Tuning (resulting charging plan / SoC trajectory) and a **modelling-effects** view (battery-model / efficiency / grid-limit impact on the planned trajectory). |

### Phase 0 — already completed (prior cosmetic pass, merged)
Typography (Roboto + JetBrains Mono), muted sage/sand/coral palette, chart zone
tokens, SoC-bar polish, health-strip nav indicator, step price curves, redesigned
SoC trajectory, app-wide colour audit. This plan **builds on** that foundation and
addresses the deeper **structural** design decisions above.

---

## Work packages

> Each WP is implemented in `/home/user/ChargingAssistant`. After each WP the
> subagent appends a dated entry to `Docs/PROGRESS.md`. Git commit/push/PR and the
> `PANEL_VERSION` cache-bust bump (`const.py`, currently `"8"`) are handled centrally
> at the end so the panel and submodules never version-drift.

### WP-A — Sticky HA top bar & scroll behaviour  → brief #2
**Files:** `www/css/industrial.css`, (verify) `charging-assistant-panel.js`
- Add elevation shadow to `#top-bar` matching Heating (`box-shadow` triple layer).
- On ≤768px: make `.shell` the scroll container (`height:100dvh; overflow-y:auto; -webkit-overflow-scrolling:touch`) and `#top-bar { position:sticky; top:0; z-index:100 }`.
- Reconcile z-index layering (top-bar above content/charts).
- **Success:** scrolling a long page on mobile keeps the HA burger bar pinned to the top, with an elevation shadow, exactly like Heating.

### WP-B — Nav bar layout & "live-bar" concept  → brief #1
**Files:** `charging-assistant-panel.js`, `www/css/industrial.css`
- Port Heating's **live-bar**: `.panel-nav--live` (teal gradient tint + `inset` accent + glow) and the animated `::after` `live-sweep` keyframe; `.panel-nav--stopped`; `prefers-reduced-motion` guard. Drive it from `system_enabled` (and/or actively-charging) in `_updateHeader`.
- Align nav element ordering/sizing, brand logo size, link styling, and the "PAGES" toggle to Heating; align the responsive grid collapse breakpoint/behaviour (≤1024px grid layout).
- Keep the richer health strip (charging-specific divergence) but make it coexist with the live-bar visual.
- **Success:** when smart charging is enabled/active the whole nav strip tints and an accent sweep animates along the bottom edge, matching Heating's signature live-bar; nav layout/sizing reads as the same family.

### WP-C — Plot design conventions parity  → brief #3
**Files:** `www/js/chart-helpers.js`, `www/js/pages/overview.js`, `www/js/pages/price-forecast.js`, `www/css/industrial.css`
- Reconcile chart text sizes to Heating's scale (ticks ~10px, axis labels, **JetBrains Mono** for all numeric ticks/values); update `CHART_FONT`.
- Add a **"NOW" vertical dashed marker** to time-based charts (price plan, SoC trajectory), mirroring Heating's `nowLinePlugin` (dashed `rgba(108,122,137,…)`, "NOW" label).
- Adopt Heating's `.chart-container` card + `.chart-container__title` convention and muted axis/grid colours (`#6b7280`, faint `rgba(54,59,68,…)` grid).
- Align the legend styling to Heating (muted `#9aa0a8`, line point-style, top/end placement).
- **Success:** Charging's plots use the same typography, axis/grid colours, NOW marker, titled chart-card, and legend style as Heating, while remaining lightweight SVG.

### WP-D — Configuration moved into the UI Config page  → brief #4
**Files:** `www/js/pages/configuration.js`, `www/js/ha-connection.js`, `custom_components/charging_assistant/__init__.py` (extend `update_config` WS + `_UPDATE_CONFIG_CONF_MAP`), `coordinator.py` (`update_config`), `config_flow.py` (slim), `tuning.js` (move pure-config fields out)
- Add `updateConfig(updates)` to `ha-connection.js`.
- Extend the `update_config` WS schema + coordinator + config-entry persistence to cover the entity IDs (charger/SoC/plugged-in/price) and vehicle params (name, battery capacity, charge power, efficiency, charger type) currently only settable in the config flow.
- Convert the Configuration page from read-only to an **editable form** (entity pickers + number/text inputs) that persists via `updateConfig`; remove the "go to Settings → Devices & Services → Configure" guidance.
- Reduce the HA integration `config_flow` to essential first-run setup (mirroring Heating's "panel is the source of truth") — keep reconfigure working but make the panel the primary editing surface.
- Reconcile fields between Tuning and Configuration: **config** (entities, price tariff/surcharge/currency, plot hours, SoC targets) lives in **Configuration**; **Tuning** keeps controller/MPC params only.
- **Success:** a user can configure entities and vehicle/price parameters entirely from the panel's Configuration page; the integration dialog is no longer the required path.

### WP-E — Tuning & modelling effect visualisation  → brief #5
**Files:** `www/js/pages/tuning.js`, `www/js/chart-helpers.js`, optionally `custom_components/charging_assistant/__init__.py` (preview WS) and a new modelling section/page
- Add an **effect view** to the Tuning page: render the resulting charging plan / SoC trajectory / price-window plan produced by the current parameters (reusing the WP-C charts), so the user sees the impact of tuning decisions in-page (recalculate-then-show, or a lightweight preview WS mirroring Heating's `ws_preview_tuning_forecast`).
- Add a **modelling-effects** section showing how central modelling decisions (battery capacity, efficiency, grid limit, charger type) shape the planned trajectory — Charging's analogue to Heating's System-Identification "see the effect of the model" page.
- **Success:** changing a tuning/modelling parameter lets the user immediately see its effect on the plan, mirroring Heating's "view effects of central tuning/modelling decisions" experience.

---

## Sequencing & dependencies
1. **WP-A** (sticky/scroll) — isolated CSS/shell foundation.
2. **WP-B** (nav live-bar) — shell + CSS; independent of A but shares the shell file.
3. **WP-C** (plot conventions) — chart foundation; **WP-E depends on it**.
4. **WP-D** (config into UI page) — backend + Configuration page; largest backend change.
5. **WP-E** (tuning/modelling effects) — uses WP-C charts; do last.

## Central integration step (after all WPs)
- Bump `PANEL_VERSION` in `const.py` (`"8"` → next) to cache-bust the frontend.
- Verify imports/paths; commit, push to `claude/charging-assistant-design-port-n9be15`, open PR.

## Tracking
- `Docs/PROGRESS.md` — appended per WP by each subagent.
- `Docs/STATUS.md` — final cross-reference against this plan.
</content>
</invoke>
