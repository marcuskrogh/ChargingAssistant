# Unplugged UX & Smart Charging — Status

**Overall status: COMPLETE**

All 5 work packages from `Docs/PLAN.md` have been implemented and cross-checked against `Docs/PROGRESS.md`.

## Summary

The integration now treats **not plugged in** as a planning state, not an empty/away state. When the car is in the carport with live SoC data but the cable is disconnected, the MPC still computes schedules, price forecasts populate all pages, and the UI clearly shows **NOT PLUGGED IN** rather than **AWAY**.

## Changes by Work Package

| WP | Area | Key deliverable |
|---|---|---|
| WP1 | Backend | MPC runs in planning mode when unplugged; price forecast always built; session counters preserved |
| WP2 | Overview + Nav | PLUGGED IN / NOT PLUGGED IN labels; car reachability badge; electricity price on hero |
| WP3 | Controls | HeatingAssistant-style ON/OFF power button on Overview and Configuration |
| WP4 | Price Forecast | Page works from price data alone; unplugged copy for recommended plug-in windows |
| WP5 | Integration UX | System Status card on Configuration; clarified config-flow help text |

## Files Modified

| File | Change |
|---|---|
| `coordinator.py` | Planning MPC when unplugged; enriched panel state |
| `tests/test_coordinator.py` | New unit tests (4 passing) |
| `charging-assistant-panel.js` | Plug status + car reachability nav badges |
| `overview.js` | Unplugged hero, price metric, smart charging power button |
| `price-forecast.js` | Price-only rendering, unplugged copy |
| `configuration.js` | System Status card, power button, template bug fix |
| `kpi-engine.js` | `pluggedIn`, `carReachable`, `priceNow` KPIs |
| `industrial.css` | `mode-strip--unplugged`, `power-btn`, nav badge styles |
| `strings.json`, `translations/en.json` | Clarified plugged-in sensor help text |

## Test Results

```
tests/test_coordinator.py — 4 passed
tests/test_electricity_price.py — 16 passed
```

(Other test modules require Home Assistant runtime and were not executed in this environment.)

## User Feedback Addressed

- Car at home but unplugged no longer shows empty UI or misleading AWAY status
- Electricity price visible on overview and price forecast pages
- All calculable forecasts populated while unplugged; applied charging power stays 0 kW
- Plugged-in state is the primary status signal
- Car HA reachability shown as informational only
- Smart charging toggle is a clear ON/OFF button inspired by HeatingAssistant
- Integration configuration copy improved for transparency
