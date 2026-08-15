# Charging Assistant

> MPC-Based EV Smart Charging for Home Assistant

[![HACS](https://img.shields.io/badge/HACS-Custom-orange.svg)](https://hacs.xyz)
[![HA version](https://img.shields.io/badge/Home%20Assistant-2024.1%2B-blue.svg)](https://www.home-assistant.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Introduction

Charging Assistant is a Home Assistant custom integration that computes the optimal EV charging schedule in real time using Model Predictive Control (MPC). It continuously solves an optimisation problem over a rolling 24-hour horizon to minimise your electricity bill while guaranteeing your car reaches its target state of charge by the time you need to leave.

At each update cycle the controller formulates a Linear Programme (LP) over 48 half-hour steps using live spot prices from your configured electricity price sensor. The LP is solved by [HiGHS](https://highs.dev/) — one of the world's fastest open-source LP solvers — in under 5 milliseconds. The battery state of charge is modelled as a linear discrete-time integrator, which keeps the problem convex and guarantees a globally optimal solution.

Key features include price-aware smart charging that shifts energy consumption to the cheapest hours, a configurable departure time with a soft SoC constraint so the car is ready when you need it, recurring weekly departure schedules (per weekday, per target SoC), a manual force-charge override, and a full industrial-style panel UI built as a shadow DOM web component with live SVG charts — all integrated natively into Home Assistant.

## Features

- **Electricity spot price optimisation** — supports Nord Pool, Energi Data Service, Tibber, and any generic HA sensor with hourly price attributes
- **Linear Programme via HiGHS** — globally optimal schedule, typical solve time under 5 ms
- **Departure SoC constraint** — soft constraint with large penalty ensures the target SoC is reached by departure time even under price pressure
- **Recurring weekly schedules** — set a departure time and target SoC for each day of the week; the integration picks the next applicable departure automatically
- **Force-charge override** — immediately charge at maximum power for a configurable duration, bypassing the optimiser
- **HA entities** — 5 sensors, 1 switch, 3 numbers, 2 buttons, 1 datetime entity; all follow standard HA conventions
- **Industrial dark panel UI** — custom lovelace panel with unified history→forecast timeline, 48-hour price forecast bar chart with charge window overlay, schedule editor, MPC tuning page, and editable configuration
- **Zero cloud dependency** — all computation happens locally inside HA; no external API calls required

## Installation

### Via HACS (recommended)

1. Open HACS in your Home Assistant instance.
2. Click the three-dot menu in the top-right corner and select **Custom repositories**.
3. Add `marcuskrogh/ChargingAssistant` with category **Integration**.
4. Search for "Charging Assistant" in HACS and click **Download**.
5. Restart Home Assistant.

### Manual

1. Download or clone this repository.
2. Copy the `custom_components/charging_assistant/` directory to your Home Assistant configuration directory so that it sits at `<config>/custom_components/charging_assistant/`.
3. Restart Home Assistant.

### Adding the integration

1. Go to **Settings → Devices & Services → Add Integration**.
2. Search for **Charging Assistant** and follow the configuration flow.

## Configuration

### Config flow fields

| Field | Description | Example |
|---|---|---|
| EV name | Display name shown in the panel | `Tesla Model 3` |
| Charger entity | Switch or number entity that controls the charger | `switch.easee_charger` |
| SoC sensor | Entity reporting battery state of charge (0–100 %) | `sensor.tesla_battery` |
| Car connected sensor | Optional binary sensor; charging is disabled when `off` | `binary_sensor.tesla_plugged_in` |
| Car telemetry link sensor | Optional binary sensor; `on` when live car telemetry is available | `binary_sensor.model_y_telemetry_link` |

See [Car telemetry link sensors](#car-telemetry-link-sensors) below for how to create the link binary sensor in YAML.
| Battery capacity (kWh) | Usable battery capacity | `75` |
| Home charger rating | Wallbox circuit: 16 A (11 kW, three-phase) or 32 A (22 kW, three-phase) | `16 A (11 kW)` |
| Max charge power (kW) | Planning limit — wallbox rating, or lower if the car charges slower | `11` |

### Options (reconfigurable after setup)

| Option | Description | Default |
|---|---|---|
| Price entity | HA entity with spot price attributes | — |
| Grid tariff (€/kWh) | Fixed network tariff added to spot price | `0.0` |
| Horizon (steps) | Number of MPC steps (each 30 min) | `48` |
| Update interval (s) | How often the MPC is re-solved | `300` |

## Electricity Price Sensors

Charging Assistant reads spot prices from a standard HA entity. The following integrations are supported out of the box:

**Nord Pool HACS integration**
```yaml
sensor.nordpool_kwh_dk2_dkk_3_10_025
```
Attributes used: `raw_today` (list of `{start, value}` dicts) and `raw_tomorrow`.

**Energi Data Service**
```yaml
sensor.energi_data_service
```
Attributes used: `raw_today` / `raw_tomorrow` with `{hour, price}` dicts, or `today` / `tomorrow` plain lists.

**Tibber**
```yaml
sensor.tibber_price_total
```
Attributes used: `today` and `tomorrow` lists of `{total, startsAt}` dicts.

**Generic sensor**

Any numeric sensor whose state is the current spot price [€/kWh] will work as a fallback — the integration uses the same price for all future steps.

## Car telemetry link sensors

Charging Assistant expects a **binary_sensor** that is `on` when live car telemetry is available and `off` when the car is out of range or data is stale. Different car integrations expose different raw signals (BLE RSSI, API connectivity, last-updated timestamps), so you create this binary sensor yourself in Home Assistant — typically as a **template** entity in YAML.

Configure the resulting entity under **Configuration → Sensors & Entities → Car telemetry link** in the panel (or leave empty to fall back to SoC freshness only).

### Tesla Bluetooth (HACS `tesla_ble`)

The integration exposes a **BLE Signal** diagnostic (`sensor.*_ble_signal`) that becomes `unavailable` when the car leaves Bluetooth range. Use a **trigger** template so the link sensor re-evaluates whenever the BLE signal updates (a plain state template only changes `last_updated` when the binary flips on/off, which can leave it stuck `on` for hours while still in range):

```yaml
# configuration.yaml (or packages/ev.yaml)
template:
  - trigger:
      - platform: state
        entity_id: sensor.model_y_ble_signal
    binary_sensor:
      - name: "Model Y Telemetry Link"
        unique_id: model_y_telemetry_link
        device_class: connectivity
        state: >
          {{ trigger.to_state.state not in ['unavailable', 'unknown', 'none'] }}
```

Replace `sensor.model_y_ble_signal` with your BLE Signal entity from Developer Tools.

Charging Assistant trusts the link sensor's `on`/`off` state directly — it does not apply a separate staleness timeout to that entity. Encode freshness in the template when your upstream signal can freeze while still reporting `on`.

### Generic: SoC freshness fallback

If your car integration keeps publishing SoC but stops updating when away, use `last_updated`:

```yaml
template:
  - binary_sensor:
      - name: "EV Telemetry Link"
        unique_id: ev_telemetry_link
        device_class: connectivity
        state: >
          {% set soc = states('sensor.ev_battery_level') %}
          {% if soc in ['unavailable', 'unknown', 'none'] %}
            false
          {% else %}
            {{ (now() - states.sensor.ev_battery_level.last_updated).total_seconds() < 1800 }}
          {% endif %}
```

Adjust the entity id and `1800` seconds (30 minutes) to match your setup. Match the same threshold in the panel's **Link/SoC stale after** setting if you rely on this pattern.

### Integrations with an explicit online sensor

If your car integration already exposes a connectivity binary sensor, point Charging Assistant at it directly — no template needed.

## Control Problem

At each update the following LP is solved over N steps (default N = 48):

```
minimise   sum_{k=0}^{N-1} c_k * P_c(k) * dt/3600  +  rho * slack

subject to
    SoC(k+1) = SoC(k) + eta_c * P_c(k) * dt / (E_bat * 3600)   [battery dynamics]
    0        <= SoC(k+1) <= SoC_max                              [physical SoC bounds]
    0        <= P_c(k)   <= P_max                                 [charger limits]
    SoC(k_dep) + slack   >= SoC_target,   slack >= 0             [soft departure / away constraint]
```

Where:
- `c_k` = spot price + grid tariff at step k [€/kWh]
- `eta_c` = AC-to-battery charging efficiency (typical: 0.92)
- `E_bat` = usable battery capacity [kWh]
- `dt` = step duration [s] (default: 1800 s = 30 min)
- `rho` = departure penalty (default: 10 000) — ensures the constraint is met unless physically impossible
- `slack` = SoC shortfall at departure [fraction]; penalised heavily so the constraint is effectively hard
- Configured **Minimum SoC** is applied as a soft target at scheduled away/departure starts (not as a hard per-step floor), so idle periods stay price-aware

The LP has N+1 decision variables (N power setpoints + 1 slack) and is solved by HiGHS via the `highspy` Python binding in a single call.

## Entities

| Entity | Type | Description |
|---|---|---|
| `sensor.{ev}_soc` | Sensor | Current battery SoC [%], mirrored from configured sensor |
| `sensor.{ev}_optimal_power` | Sensor | Optimal charging power for the current step [kW] |
| `sensor.{ev}_session_energy` | Sensor | Energy delivered in the current charging session [kWh] |
| `sensor.{ev}_session_cost` | Sensor | Estimated cost of the current session [€] |
| `sensor.{ev}_system_summary` | Sensor | JSON summary: schedule, next departure, MPC status |
| `switch.{ev}_smart_charging` | Switch | Enable / disable the MPC controller |
| `number.{ev}_target_soc` | Number | Target SoC to reach at departure [%] |
| `number.{ev}_min_soc` | Number | Minimum SoC at scheduled away/departure start [%] |
| `number.{ev}_grid_limit` | Number | Maximum grid import power limit [kW] |
| `button.{ev}_force_charge` | Button | Force immediate max-power charge for configured duration |
| `button.{ev}_recalculate` | Button | Trigger an immediate MPC re-solve |
| `datetime.{ev}_departure_time` | Datetime | Next departure time (used for the SoC constraint) |

## Panel

A custom lovelace panel is registered at `/ha-charging-assistant`. It is a shadow DOM web component (`HaChargingAssistantPanel`) built with vanilla JavaScript and an industrial dark design system.

| Page | Description |
|---|---|
| **Overview** | KPI cards (SoC, power, session cost), unified history→forecast timeline (stacked price + SoC bar), departure setter, force-charge button |
| **Schedule** | Typed departure and away schedules with a 7-day timeline — add recurring or one-off departures (time + target SoC) and away windows separately; per-occurrence skip from Overview |
| **Price Forecast** | 48-hour spot price bar chart with the planned charge window overlaid; cheapest-window statistics and hourly breakdown table |
| **Tuning** | MPC parameter controls: horizon, departure penalty, tariffs, SoC bounds; live MPC status display showing last solve time and solver status |
| **Configuration** | Editable vehicle, sensor, price, target, and display settings; smart charging toggle, session reset, integration version and system information |

## Contributing

Contributions are welcome. Please open an issue first to discuss proposed changes. When submitting a pull request:

1. Run the test suite and ensure all tests pass:
   ```bash
   bash scripts/run-tests.sh
   ```
   Or install deps manually (`pip install -r requirements.txt -r requirements_test.txt`) and run `pytest -m 'not system'`.
2. Follow the existing code style (no external formatters are mandated).

Pull requests to `main` are validated by GitHub Actions (hassfest + pytest with coverage).

## License

MIT License — see [LICENSE](LICENSE) for details.

Copyright (c) 2024 Marcus Krogh
