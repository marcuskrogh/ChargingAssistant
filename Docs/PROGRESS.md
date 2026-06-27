## WP1 — Backend: Planning MPC When Unplugged
**Status:** COMPLETE
Coordinator now always builds price forecasts when a price entity is configured, runs MPC in planning mode while unplugged (full availability, zero applied power), preserves session counters on disconnect, and exposes `plugged_in`, `car_reachable`, and `price_now` in panel state. Unit tests added in `tests/test_coordinator.py`.

## WP2 — UI: Plug Status & Price on Overview
**Status:** COMPLETE
Nav bar shows **PLUGGED IN** / **NOT PLUGGED IN** (amber dot) instead of CONNECTED/AWAY, with a secondary **CAR OFFLINE** / **DATA LIVE** reachability badge. Overview hero uses `mode-strip--unplugged` with planning copy and next charge window; electricity price appears in secondary metrics via `formatPrice`. KPI engine exposes `pluggedIn`, `carReachable`, and `price_now`. Forecast cards and manual SoC input remain visible when unplugged; SoC bar stays greyed but populated.

## WP3 — UI: Smart Charging Power Button
**Status:** COMPLETE
Added `.power-btn` component in `industrial.css` (teal ON state with `power-pulse` glow). Overview hero shows `buildSmartChargingControl()` as primary action after mode strip; click calls `conn.setSmartCharging()` with toast feedback. Configuration page uses the same power button (replaces checkbox), fixes escaped template literal bug on status text, and disables enable when no price entity is configured.

## WP4 — Price Forecast Page Hardening
**Status:** COMPLETE
Price Forecast page renders stats and bar chart from `price_forecast` alone (no dependency on `power_forecast`). Subtitle clarifies electricity spot price (€/kWh); stats use Min/Now/Avg/Max labels with `price_now` for Now. Unplugged state shows **Recommended Plug-in Windows** title and plug-in guidance when no windows are planned; no-price banner notes forecasts remain available when unplugged once configured. Overview forecast card subtitle when unplugged reads "Electricity price & when to plug in".

## WP5 — Integration UX Polish
**Status:** COMPLETE
Configuration page adds a **System Status** summary card (plug status, car reachability, smart charging, advisory mode, current electricity price) using the compact left-border strip design. Entity checklist renamed to "Car Plugged-In Sensor" with inline copy clarifying unplugged ≠ away. Config-flow help text in `strings.json` and `translations/en.json` updated for `car_connected_sensor` to explain OFF means cable disconnected, schedules still compute when unplugged, and the panel shows NOT PLUGGED IN clearly.
