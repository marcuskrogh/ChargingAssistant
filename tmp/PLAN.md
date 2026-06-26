# Charging Assistant — Development Plan

## Overview

Develop a Home Assistant custom integration called **Charging Assistant** that applies Model Predictive Control (MPC) for smart EV home charging. The integration mirrors the design principles, colour scheme, and overall UX of **Heating Assistant** while addressing the EV smart charging problem domain.

## Design Principles (Inherited from Heating Assistant)

- **Dark industrial UI**: `--bg-primary: #1a1d23`, `--bg-card: #22262e`, accent `#00d4aa` (teal)
- **Custom HA panel**: registered as a side-panel, not lovelace cards
- **Shadow DOM web components**: `HaIndustrialPanel` pattern (class extends HTMLElement)
- **Module-based JS pages**: lazy-imported per route, plotly.js for charts
- **HA DataUpdateCoordinator backend**: async coordinator drives all updates
- **mbc package**: same `mbc` model-based control library for MPC + state estimation
- **Config flow**: minimal initial setup (just charger entity + basic info), rest via panel
- **Sensor-only HA entities** + buttons/numbers for user interaction
- **HACS compatible**: `hacs.json` + proper manifest

## EV Smart Charging Problem Formulation

### Physical Model
Linear discrete-time battery model:
```
SoC(k+1) = SoC(k) + η_c * P_c(k) * Δt / E_bat     (charging)
```
- State: `x = SoC` (State of Charge, 0–1)
- Control: `u = P_c` (charging power, kW)
- Parameters: `η_c` (charging efficiency), `E_bat` (battery capacity, kWh)
- Disturbances: `d = λ(k)` (electricity price, currency/kWh)

### MPC Objective Function
Minimize electricity cost subject to departure constraint:
```
J = Σ_{k=0}^{N-1} [ λ(k) * P_c(k) * Δt/3600 ]  +  ρ * max(0, SoC_target - SoC(N))²
```
Subject to:
- `0 ≤ P_c(k) ≤ P_max`  (charger power limits)
- `SoC_min ≤ SoC(k) ≤ SoC_max`  (battery state bounds)
- `SoC(N) ≥ SoC_target`  (departure SoC requirement, soft constraint)
- `P_c(k) = 0` when car not connected

### Horizon
The MPC horizon spans from **now to departure time**. Prices over the horizon come from the price entity forecast attributes (e.g. Nord Pool / Tibber).

### Research Basis
- MPC for EV smart charging: Halvgaard et al. (2012), "Economic Model Predictive Control for Building Climate Control"
- EV charging optimisation: Rivera et al. (2022), "Smart EV Charging Scheduling via MPC"
- Battery linear model: standard SoC integrator model, well-established for LP/QP formulation
- Price-based scheduling: LP formulation (linear objective + linear constraints = cheapest hours fill first), generalises to MPC for multi-step look-ahead with rolling horizon

---

## Work Packages

### WP1 — Repository Setup & Core Integration Skeleton
**Goal**: Scaffold the custom component with manifest, config flow, constants, and HA integration boilerplate. Mirror HeatingAssistant structure.

**Files to create**:
- `hacs.json`
- `.gitignore`
- `requirements.txt`
- `custom_components/charging_assistant/__init__.py` (skeleton: async_setup_entry, panel registration, version bumping)
- `custom_components/charging_assistant/manifest.json`
- `custom_components/charging_assistant/const.py` (all domain constants)
- `custom_components/charging_assistant/config_flow.py` (step: select charger entity + EV name)
- `custom_components/charging_assistant/strings.json` (UI strings)
- `custom_components/charging_assistant/icon.svg` (EV charging themed, same teal #00d4aa)

**Design decisions**:
- Domain: `charging_assistant`
- Config flow asks: EV name, charger switch/number entity, SoC sensor entity, battery capacity (kWh), max charge power (kW)
- All other settings (departure times, price entity, MPC tuning) via panel

---

### WP2 — EV Battery Model & MPC Controller
**Goal**: Implement the physical battery model and MPC controller using the `mbc` package, mirroring the structure of `thermal_model.py` and `controller.py` from HeatingAssistant.

**Files to create**:
- `custom_components/charging_assistant/battery_model.py` — Linear discrete SoC integrator model. Wraps `mbc` LinearModel. Parameters: `eta_c` (efficiency), `E_bat` (capacity kWh), `dt` (step seconds).
- `custom_components/charging_assistant/controller.py` — MPC controller. Builds and solves the LP/QP OCP using `mbc`. Accepts price forecast, current SoC, departure time, target SoC. Returns optimal charging power schedule.
- `custom_components/charging_assistant/electricity_price.py` — Adapted from HeatingAssistant. Reads price entity, extracts forecast from attributes (Nord Pool / Tibber format), handles tariffs/surcharges.

**MPC formulation**:
- LP with linear cost (price × power × dt) and linear constraints
- Soft constraint on departure SoC (penalised slack)
- Zero-order hold on charging power between steps
- Horizon = steps from now to departure time (capped at 48h)

---

### WP3 — Coordinator & HA Entities
**Goal**: Implement the DataUpdateCoordinator that drives all updates, and all HA entity platforms.

**Files to create**:
- `custom_components/charging_assistant/coordinator.py` — Main async coordinator. Runs every `update_interval` seconds. Reads current SoC, car connected state, price, weather. Calls controller. Sends charging command. Publishes forecast payload to sensors.
- `custom_components/charging_assistant/sensor.py` — Sensors: current SoC (mirror), charging power, optimal charge power (MPC output), estimated cost (session), estimated savings vs uncontrolled, next charge window, system summary, price forecast JSON sensor, charge schedule JSON sensor.
- `custom_components/charging_assistant/switch.py` — Enable/disable smart charging switch.
- `custom_components/charging_assistant/number.py` — Target SoC (%), min SoC (%), grid import limit (kW).
- `custom_components/charging_assistant/datetime.py` — Next departure time datetime entity.
- `custom_components/charging_assistant/button.py` — "Force charge now" button, "Recalculate schedule" button.
- `custom_components/charging_assistant/services.yaml` — Service definitions.

---

### WP4 — Frontend Panel: Core Infrastructure
**Goal**: Create the custom industrial panel (shadow DOM web component + CSS + routing) mirroring HeatingAssistant's `industrial-dashboard.js` and `industrial.css`.

**Files to create**:
- `custom_components/charging_assistant/www/charging-assistant-panel.js` — Main panel entry point. Same `HaIndustrialPanel` pattern, renamed to `HaChargingAssistantPanel`. Nav links: OVERVIEW, SCHEDULE, PRICE FORECAST, TUNING, CONFIGURATION.
- `custom_components/charging_assistant/www/css/industrial.css` — Copy and adapt from HeatingAssistant. Same colour scheme, same component styles. Update branding string to "CHARGING ASSISTANT".
- `custom_components/charging_assistant/www/js/ha-connection.js` — Copy from HeatingAssistant (generic HA WS helper).
- `custom_components/charging_assistant/www/js/router.js` — Copy from HeatingAssistant (hash-based router).
- `custom_components/charging_assistant/www/js/discovery.js` — Adapted: discovers charging assistant sensors instead of rooms.
- `custom_components/charging_assistant/www/js/utils.js` — Copy from HeatingAssistant (formatting utilities).
- `custom_components/charging_assistant/www/js/kpi-engine.js` — Adapted for charging KPIs (cost savings, session energy, etc.).
- `custom_components/charging_assistant/www/charging-assistant-icons.js` — EV-themed SVG icons.

---

### WP5 — Frontend Panel: Pages
**Goal**: Create all five dashboard pages tailored to the EV charging problem domain.

**Pages**:
1. **`pages/overview.js`** — System overview:
   - Big SoC gauge (0–100%)
   - Car connected / charging / idle state badge
   - Current charge power (kW)
   - Next departure: date/time + target SoC
   - Time-series chart: SoC history + MPC forecast, charging power, electricity price overlay
   - Session KPI cards: session energy (kWh), session cost, estimated savings vs. uncontrolled charge
   - START/STOP smart charging button

2. **`pages/schedule.js`** — Charging schedule:
   - Editable departure times (repeating schedule by weekday, one-shot override)
   - Target SoC slider per departure
   - Visual timeline: price bars + planned charge windows highlighted
   - Minimum SoC floor setting

3. **`pages/price-forecast.js`** — Price forecast:
   - Bar chart of hourly prices (next 48h)
   - Planned charge windows overlaid (teal fill)
   - Current price indicator
   - Cheapest N-hour windows highlighted
   - Price statistics (mean, min, max, current)

4. **`pages/tuning-controller.js`** — MPC tuning:
   - Update interval slider
   - Horizon (hours) slider
   - Departure SoC penalty weight
   - Price net tariff / spot surcharge inputs
   - Grid import limit
   - Live display of last solve time and OCP status

5. **`pages/configuration.js`** — Configuration:
   - EV settings: battery capacity, max charge power, efficiency
   - Charger entity binding
   - SoC sensor entity binding
   - Price entity binding
   - Car connected binary sensor binding
   - Charger type (AC single-phase, AC three-phase, DC fast)

---

### WP6 — Tests, Documentation & Polish
**Goal**: Basic test suite, README, and final polish.

**Files to create**:
- `tests/__init__.py`
- `tests/test_battery_model.py` — Unit tests for SoC model (integration step, efficiency, bounds)
- `tests/test_controller.py` — Unit tests for MPC (basic schedule with known prices, departure constraint)
- `tests/test_electricity_price.py` — Unit tests for price parsing
- `tests/conftest.py` — pytest fixtures
- `pytest.ini` — pytest config
- `README.md` — Full README with installation, setup, architecture
- `research/EV_CHARGING_MPC_REFERENCES.md` — Curated list of academic references for the model and control design

---

## File Structure (Final)

```
ChargingAssistant/
├── hacs.json
├── .gitignore
├── requirements.txt
├── pytest.ini
├── README.md
├── tmp/
│   ├── PLAN.md
│   ├── PROGRESS.md
│   └── STATUS.md
├── research/
│   └── EV_CHARGING_MPC_REFERENCES.md
├── tests/
│   ├── __init__.py
│   ├── conftest.py
│   ├── test_battery_model.py
│   ├── test_controller.py
│   └── test_electricity_price.py
└── custom_components/
    └── charging_assistant/
        ├── __init__.py
        ├── manifest.json
        ├── const.py
        ├── config_flow.py
        ├── strings.json
        ├── services.yaml
        ├── icon.svg
        ├── battery_model.py
        ├── controller.py
        ├── coordinator.py
        ├── electricity_price.py
        ├── sensor.py
        ├── switch.py
        ├── number.py
        ├── datetime.py
        ├── button.py
        └── www/
            ├── charging-assistant-panel.js
            ├── charging-assistant-icons.js
            ├── css/
            │   └── industrial.css
            ├── vendor/
            │   └── plotly.min.js
            └── js/
                ├── ha-connection.js
                ├── router.js
                ├── discovery.js
                ├── utils.js
                ├── kpi-engine.js
                └── pages/
                    ├── overview.js
                    ├── schedule.js
                    ├── price-forecast.js
                    ├── tuning-controller.js
                    └── configuration.js
```

---

## Execution Sequence

1. **WP1** — Repository Setup & Core Integration Skeleton  
2. **WP2** — EV Battery Model & MPC Controller  
3. **WP3** — Coordinator & HA Entities  
4. **WP4** — Frontend Panel: Core Infrastructure  
5. **WP5** — Frontend Panel: Pages  
6. **WP6** — Tests, Documentation & Polish  

Each work package is sequential — later packages depend on earlier ones.
