# Progress Log

## WP1 — Repository Setup & Core Integration Skeleton
**Status**: COMPLETE
**Files created**:
- hacs.json
- .gitignore
- requirements.txt
- custom_components/charging_assistant/manifest.json
- custom_components/charging_assistant/const.py
- custom_components/charging_assistant/config_flow.py
- custom_components/charging_assistant/strings.json
- custom_components/charging_assistant/__init__.py
- custom_components/charging_assistant/services.yaml
- custom_components/charging_assistant/icon.svg

**Notes**: Integration skeleton complete. Domain is `charging_assistant`. Config flow collects EV name, charger entity, SoC sensor, car connected sensor, battery capacity, max charge power, and charger type. Panel registered at `/ha-charging-assistant`. WebSocket API handlers for `charging_assistant/get_state`, `charging_assistant/set_departure`, `charging_assistant/set_smart_charging`, `charging_assistant/get_config`, `charging_assistant/update_config`, `charging_assistant/get_schedules`, `charging_assistant/save_schedules` are registered.

## WP2 — EV Battery Model & MPC Controller
**Status**: COMPLETE
**Files created**:
- custom_components/charging_assistant/battery_model.py
- custom_components/charging_assistant/controller.py
- custom_components/charging_assistant/electricity_price.py

**Notes**: 
- BatteryModel: linear SoC integrator, dt-parameterised, supports step() and predict()
- EVChargingController: LP formulation via HiGHS. N+1 decision vars (N powers + 1 slack). Soft departure SoC constraint via penalty term. Greedy fallback on solver failure.
- electricity_price.py: adapted from HeatingAssistant. Supports Nord Pool, EDS, Tibber, generic sensors. Zero-order hold alignment to MPC steps.

## WP3 — Coordinator & HA Entities
**Status**: COMPLETE
**Files created**:
- custom_components/charging_assistant/coordinator.py
- custom_components/charging_assistant/sensor.py
- custom_components/charging_assistant/switch.py
- custom_components/charging_assistant/number.py
- custom_components/charging_assistant/button.py
- custom_components/charging_assistant/datetime.py

**Notes**: 
- ChargingAssistantCoordinator: reads SoC + car-connected + price, runs MPC LP, sends charging command (switch: on/off, number: set value), tracks session energy/cost.
- Platforms: 5 sensors (SoC, optimal power, session energy, session cost, system summary), 1 switch (smart charging enable), 3 numbers (target SoC, min SoC, grid limit), 2 buttons (force charge, recalculate), 1 datetime (departure time).

## WP4 — Frontend Panel: Core Infrastructure
**Status**: COMPLETE
**Files created**:
- custom_components/charging_assistant/www/charging-assistant-panel.js
- custom_components/charging_assistant/www/css/industrial.css
- custom_components/charging_assistant/www/js/ha-connection.js
- custom_components/charging_assistant/www/js/router.js
- custom_components/charging_assistant/www/js/utils.js
- custom_components/charging_assistant/www/js/kpi-engine.js
- custom_components/charging_assistant/www/charging-assistant-icons.js

**Notes**:
- Shadow DOM web component HaChargingAssistantPanel with nav: OVERVIEW | SCHEDULE | PRICE FORECAST | TUNING | CONFIGURATION
- Full industrial dark design system CSS with teal #00d4aa accent
- HAConnection class wraps all 7 WebSocket commands
- Hash-based SPA router, utils, KPI engine, icon registry
