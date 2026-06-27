# Charging Assistant — Unplugged UX & Transparency Plan

## Goal

Address user feedback that the panel becomes largely empty when the car is at home but **not plugged in**. The car may still report SoC and other data via Home Assistant, yet the UI shows **AWAY** and hides forecasts, prices, and schedules. The system should remain fully informative in this state, clearly distinguish **plugged in vs not plugged in**, and present smart charging control with a simple HeatingAssistant-style on/off button.

## Design Inspiration (HeatingAssistant)

- Teal accent (`#00d4aa`) with pulsing live indicators when active
- Transparent / glass-like status strips
- Large, obvious **ON / OFF** power control — not a small checkbox buried in settings
- System state readable at a glance

## Root Cause

| Layer | Problem |
|---|---|
| **Backend** | `coordinator.py` skips MPC entirely when `car_connected` is false, so `price_forecast`, `power_forecast`, and `soc_forecast` are empty |
| **Backend** | Price forecast is only built inside the smart-charging branch |
| **UI** | Nav bar labels unplugged as **AWAY**, conflating "not plugged in" with "car left home" |
| **UI** | No electricity price on the overview hero when unplugged |
| **UI** | Smart charging toggle is a small checkbox on the Configuration page only |
| **UI** | `configuration.js` has a template-literal bug showing raw `${...}` for status text |

## UX Principles

1. **Plug status first** — Most important signal: is the cable connected?
2. **Keep computing** — If SoC/price data exists, populate all derivable fields
3. **Plan when unplugged** — MPC runs in planning mode; hardware command stays at 0 kW
4. **HA reachability is informational** — Car API offline should warn, not halt the app
5. **Simple smart charging control** — One obvious ON/OFF button, always visible on Overview

---

## Work Packages

### WP1 — Backend: Planning MPC When Unplugged
**Files:** `coordinator.py`, `tests/test_coordinator.py` (new)

**Changes:**
- Always build electricity price forecast when a price entity is configured
- Run MPC when smart charging is enabled **even if the car is not plugged in**
- Use full availability (`[True] * horizon`) for planning; zero out the **applied** charging power when unplugged
- Preserve last session energy/cost when unplugged (do not reset counters)
- Expose enriched panel state:
  - `plugged_in` (alias for `car_connected`, clearer for UI)
  - `car_reachable` — SoC sensor returns valid data OR manual SoC is set
  - `price_now` — current electricity price (€/kWh)

**Success:** Unplugged car with live SoC still receives full `price_forecast`, `power_forecast`, `soc_forecast` in panel state.

---

### WP2 — UI: Plug Status & Price on Overview
**Files:** `charging-assistant-panel.js`, `overview.js`, `kpi-engine.js`, `industrial.css`

**Changes:**
- Nav indicator: **PLUGGED IN** / **NOT PLUGGED IN** (replace AWAY / CONNECTED)
- Add secondary nav badge for car HA reachability (informational dot + label)
- Hero mode strip: **NOT PLUGGED IN** with planning message (not CAR AWAY)
- Add **Electricity Price** metric to hero secondary row (always when price data exists)
- New mode class `mode-strip--unplugged` with amber styling

**Success:** User immediately sees plug status and current electricity price without scrolling.

---

### WP3 — UI: Smart Charging Power Button
**Files:** `overview.js`, `configuration.js`, `industrial.css`

**Changes:**
- Add `.power-btn` component — large ON/OFF button with teal glow + pulse when enabled (HeatingAssistant pattern)
- Place power button prominently on Overview hero (primary action)
- Replace Configuration page checkbox with the same power button
- Fix `configuration.js` escaped template literal bug for status text
- Show clear system state label: **SMART CHARGING ON** / **SMART CHARGING OFF**

**Success:** One-tap smart charging toggle on Overview; Configuration page matches.

---

### WP4 — Price Forecast Page Hardening
**Files:** `price-forecast.js`, `overview.js`

**Changes:**
- Ensure page renders price chart/stats from `price_forecast` even when `power_forecast` is empty
- Clarify copy: electricity price (€/kWh), not session charging cost
- When unplugged, label charging windows as **"Recommended plug-in windows"**

**Success:** Price Forecast page is useful with unplugged car; no empty charts when price data exists.

---

### WP5 — Integration UX Polish
**Files:** `configuration.js`, `strings.json`, `translations/en.json`

**Changes:**
- Configuration page: status summary card (plugged in, car reachable, smart charging, advisory mode)
- Improve entity checklist copy for transparency
- Clarify config-flow help text: unplugged ≠ away; schedule still computed

**Success:** Configuration page explains system state clearly; integration strings match new behaviour.

---

## Sequencing

1. **WP1** — Backend foundation (all UI depends on populated data)
2. **WP2** — Overview plug status & price display
3. **WP3** — Smart charging power button
4. **WP4** — Price forecast page
5. **WP5** — Integration UX polish

## File Change Summary

| File | WP |
|---|---|
| `coordinator.py` | WP1 |
| `tests/test_coordinator.py` | WP1 |
| `charging-assistant-panel.js` | WP2 |
| `overview.js` | WP2, WP3, WP4 |
| `kpi-engine.js` | WP2 |
| `price-forecast.js` | WP4 |
| `configuration.js` | WP3, WP5 |
| `industrial.css` | WP2, WP3 |
| `strings.json`, `translations/en.json` | WP5 |
