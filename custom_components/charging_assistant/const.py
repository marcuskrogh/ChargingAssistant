"""Constants for the Charging Assistant integration."""

DOMAIN = "charging_assistant"
NAME = "Charging Assistant"

# ---------------------------------------------------------------------------
# Config entry keys
# ---------------------------------------------------------------------------
CONF_EV_NAME = "ev_name"                          # User-facing name for the EV
CONF_CHARGER_ENTITY = "charger_entity"            # HA entity_id for charger switch/number
CONF_SOC_SENSOR = "soc_sensor"                    # HA sensor entity_id for battery SoC (%)
CONF_BATTERY_CAPACITY = "battery_capacity"        # kWh, usable battery capacity
CONF_MAX_CHARGE_POWER = "max_charge_power"        # kW, maximum AC charging power
CONF_MIN_CHARGE_POWER = "min_charge_power"        # kW, minimum charging power (0 = off)
CONF_CHARGE_EFFICIENCY = "charge_efficiency"      # 0-1, AC->battery charging efficiency
CONF_CAR_CONNECTED_SENSOR = "car_connected_sensor"  # binary_sensor: car plugged in
CONF_AT_HOME_SENSOR = "at_home_sensor"              # binary_sensor or device_tracker: car at home
CONF_CAR_ONLINE_SENSOR = "car_online_sensor"        # legacy
CONF_CAR_LINK_SOURCE = "car_link_source"            # legacy
CONF_CAR_TELEMETRY_LINK_SENSOR = "car_telemetry_link_sensor"  # binary_sensor: car telemetry connected
CONF_CAR_TELEMETRY_STALE_SECONDS = "car_telemetry_stale_seconds"
CONF_CHARGER_TYPE = "charger_type"               # "ac_16a" | "ac_32a"

# Electricity price
CONF_PRICE_ENTITY = "price_entity"               # HA sensor with spot price + forecast attrs
CONF_PRICE_NET_TARIFF = "price_net_tariff"       # Fixed grid/net tariff (same unit/kWh)
CONF_PRICE_SPOT_SURCHARGE = "price_spot_surcharge"  # Fixed surcharge/tax on spot price
CONF_CURRENCY = "currency"                       # Optional currency symbol override (auto-detect if empty)

# MPC Controller
CONF_HORIZON = "horizon"                         # MPC horizon (steps)
CONF_UPDATE_INTERVAL = "update_interval"         # seconds between coordinator updates
CONF_DEPARTURE_PENALTY = "departure_penalty"     # rho: penalty on missing SoC at departure
CONF_TIME_PENALTY = "time_penalty"               # eps: tie-break cost favouring earlier charging
CONF_GRID_LIMIT = "grid_limit"                   # kW: max grid import limit (0 = unlimited)
CONF_PLOT_HISTORY_HOURS = "plot_history_hours"   # hours of history shown in UI
CONF_PLOT_FORECAST_HOURS = "plot_forecast_hours" # hours of forecast shown in UI

# Persisted runtime state
CONF_TARGET_SOC = "target_soc"                   # % target SoC at departure
CONF_MIN_SOC = "min_soc"                         # % minimum SoC at scheduled away/departure
CONF_CAR_MAX_SOC = "car_max_soc"                 # % hard ceiling for planning and for the car limit write
CONF_CHARGE_LIMIT_ENTITY = "charge_limit_entity"  # optional number/input_number written with the active target
CONF_DEPARTURE_TIME = "departure_time"           # ISO datetime string for next departure
CONF_SESSION_ENERGY = "session_energy_kwh"       # persisted in-session charging energy
CONF_SESSION_COST = "session_cost"               # persisted in-session charging cost
CONF_MANUAL_SOC = "manual_soc_pct"               # advisory-mode manual SoC override
CONF_FORCE_CHARGE_UNTIL = "force_charge_until"   # ISO datetime when force-charge ends
CONF_PERSISTED_SCHEDULES = "persisted_schedules" # list of recurring departure schedules
CONF_SMART_CHARGING_ENABLED = "smart_charging_enabled"  # bool: MPC enabled

# ---------------------------------------------------------------------------
# Departure schedule keys
# ---------------------------------------------------------------------------
CONF_SCHEDULE_NAME = "name"
CONF_SCHEDULE_ID = "id"               # stable uuid string
CONF_SCHEDULE_TYPE = "type"             # "departure" | "away"
CONF_SCHEDULE_RECURRING = "recurring"   # bool: recurring vs one-off (departure only)
CONF_SCHEDULE_DATETIME = "datetime"     # ISO local datetime for one-off departure
CONF_SCHEDULE_DAYS = "days"           # list of weekday integers (0=Mon ... 6=Sun)
CONF_SCHEDULE_TIME = "time"           # "HH:MM" departure time
CONF_SCHEDULE_TARGET_SOC = "target_soc"  # % target SoC for this departure
CONF_SCHEDULE_ENABLED = "enabled"    # bool: whether this schedule entry is active
CONF_SCHEDULE_AWAY_START = "away_start"  # optional "HH:MM" start of away/unavailable window
CONF_SCHEDULE_AWAY_END = "away_end"      # optional "HH:MM" end of away/unavailable window
CONF_SCHEDULE_DEPARTURE_AT_START = "departure_at_start"  # away: target SoC at away_start (else min)
CONF_PERSISTED_SKIP_DATES = "persisted_skip_dates"  # legacy: YYYY-MM-DD whole-day skips
CONF_PERSISTED_SCHEDULE_SKIPS = "persisted_schedule_skips"  # per-schedule skip exceptions
CONF_PERSISTED_SCHEDULE_OVERRIDES = "persisted_schedule_overrides"  # per-occurrence field overrides

SCHEDULE_TYPE_DEPARTURE = "departure"
SCHEDULE_TYPE_AWAY = "away"

# ---------------------------------------------------------------------------
# Charger types — Danish home Type 2 AC wallbox circuit ratings.
# 16 A three-phase = 11 kW; 32 A three-phase = 22 kW. DC and Schuko/plug
# chargers are not home options here.
# ---------------------------------------------------------------------------
CHARGER_TYPE_AC_16A = "ac_16a"    # 3-phase 16 A (11 kW)
CHARGER_TYPE_AC_32A = "ac_32a"    # 3-phase 32 A (22 kW)
CHARGER_TYPES = (CHARGER_TYPE_AC_16A, CHARGER_TYPE_AC_32A)

DEFAULT_CHARGER_TYPE = CHARGER_TYPE_AC_16A

# Physical power ceiling per circuit rating (kW). The effective charging
# power used by the battery model is min(max_charge_power, this ceiling).
# Mirrored by CHARGER_TYPES in www/js/pages/configuration.js.
CHARGER_TYPE_MAX_POWER_KW = {
    CHARGER_TYPE_AC_16A: 11.0,
    CHARGER_TYPE_AC_32A: 22.0,
}

CHARGER_TYPE_LABELS = {
    CHARGER_TYPE_AC_16A: "16 A (11 kW)",
    CHARGER_TYPE_AC_32A: "32 A (22 kW)",
}

CHARGER_TYPE_SELECT_OPTIONS = tuple(
    {"value": key, "label": CHARGER_TYPE_LABELS[key]} for key in CHARGER_TYPES
)

# Previous selector used 1-phase / 3-phase / DC. Accept those keys on load
# and over the websocket for one release, then map them onto 16 A / 32 A.
CHARGER_TYPE_LEGACY = ("ac_1ph", "ac_3ph", "dc")
CHARGER_TYPE_ACCEPTED = CHARGER_TYPES + CHARGER_TYPE_LEGACY


def normalize_charger_type(value, max_charge_power=None) -> str:
    """Map a stored or submitted charger_type onto ac_16a / ac_32a."""
    raw = str(value or "").strip()
    if raw in CHARGER_TYPES:
        return raw

    cap_16a = CHARGER_TYPE_MAX_POWER_KW[CHARGER_TYPE_AC_16A]
    power = None
    if max_charge_power is not None and max_charge_power != "":
        try:
            power = float(max_charge_power)
        except (TypeError, ValueError):
            power = None

    if raw == "ac_3ph":
        # Three-phase + ≤11 kW is the common Danish 16 A install.
        if power is not None and power > cap_16a + 1e-9:
            return CHARGER_TYPE_AC_32A
        return CHARGER_TYPE_AC_16A
    if raw == "ac_1ph":
        return CHARGER_TYPE_AC_16A
    if raw == "dc":
        return CHARGER_TYPE_AC_32A
    return DEFAULT_CHARGER_TYPE


# ---------------------------------------------------------------------------
# Defaults
# ---------------------------------------------------------------------------
DEFAULT_BATTERY_CAPACITY = 60.0        # kWh (representative mid-range EV)
DEFAULT_MAX_CHARGE_POWER = 11.0        # kW (AC 3-phase 16 A)
DEFAULT_MIN_CHARGE_POWER = 0.0         # kW (can turn off completely)
DEFAULT_CHARGE_EFFICIENCY = 0.92       # 92% AC->battery efficiency (typical onboard charger)
DEFAULT_TARGET_SOC = 80.0             # % default target SoC
DEFAULT_MIN_SOC = 20.0                # % minimum SoC to maintain
DEFAULT_CAR_MAX_SOC = 100.0           # % car's internal charge limit (100 = no limit configured)
DEFAULT_DEPARTURE_PENALTY = 10000.0   # large penalty to enforce departure constraint
DEFAULT_TIME_PENALTY = 1e-5           # currency/kWh per hour of delay; breaks price ties
DEFAULT_GRID_LIMIT = 0.0              # kW (0 = unlimited)
DEFAULT_HORIZON = 48                  # 48 steps = 24h at 30-min steps
DEFAULT_UPDATE_INTERVAL = 1800        # 30 minutes between MPC solves
DEFAULT_PRICE_NET_TARIFF = 0.0
DEFAULT_PRICE_SPOT_SURCHARGE = 0.0
DEFAULT_CURRENCY = ""                          # empty = auto-detect from price entity
DEFAULT_SMART_CHARGING_ENABLED = True
DEFAULT_CAR_TELEMETRY_STALE_SECONDS = 1800  # 30 min without SoC update => offline
DEFAULT_PLOT_HISTORY_HOURS = 12.0
DEFAULT_PLOT_FORECAST_HOURS = 24.0

# ---------------------------------------------------------------------------
# Coordinator/controller timing
# ---------------------------------------------------------------------------
HISTORY_BUFFER_SIZE = 336            # 7 days x 48 steps/day at 30-min steps (minimum floor)
STATISTICS_RETENTION_DAYS = 400      # daily rollup retention (~13 months)

SECONDS_PER_DAY = 24 * 3600
HISTORY_BUFFER_DAYS = 7


def history_buffer_size(update_interval_s: float) -> int:
    """Return history deque capacity covering at least ``HISTORY_BUFFER_DAYS`` at the given interval."""
    import math

    interval = max(float(update_interval_s), 1.0)
    return max(HISTORY_BUFFER_SIZE, math.ceil(HISTORY_BUFFER_DAYS * SECONDS_PER_DAY / interval))

# ---------------------------------------------------------------------------
# Self-learning schedule prediction (presence logging + weekly model)
# ---------------------------------------------------------------------------
# Sample and classifier grid: LOCKED to 15-minute wall-clock slots
# (00:00, 00:15, 00:30, ...). This is not configurable — the presence
# heartbeat, dataset reconstruction, model, and heatmap all share it.
PRESENCE_SLOT_MINUTES = 15
PRESENCE_SLOTS_PER_DAY = 24 * 60 // PRESENCE_SLOT_MINUTES   # 96
PRESENCE_SLOTS_PER_WEEK = 7 * PRESENCE_SLOTS_PER_DAY        # 672
PRESENCE_RETENTION_DAYS = 90                   # raw event log retention
PRESENCE_MAX_EVENTS = 20000                    # hard cap on stored events
PRESENCE_MAX_GAP_S = 2 * 3600                  # slot unknown when last event older than this
LEARNING_MIN_DAYS = 14.0                       # readiness: minimum observed data span
LEARNING_MIN_COVERAGE = 0.25                   # readiness: min fraction of weekly slots observed
LEARNING_RECENCY_HALF_LIFE_DAYS = 21.0         # observation weight halves every 3 weeks
LEARNING_BANDWIDTHS_HOURS = (0.75, 1.5, 3.0)   # kernel bandwidth CV grid
LEARNING_PRIOR_WEIGHT = 2.0                    # pseudo-evidence pulling p toward 0.5
# Away decision boundary. Strictly greater-than: unobserved slots sit exactly
# at the 0.5 prior, and the kernel-smoothed probability crosses 0.5 at the
# true block edge, so 0.5 recovers exact window boundaries.
LEARNING_AWAY_THRESHOLD = 0.5
LEARNING_MIN_BLOCK_SLOTS = 4                   # drop away runs shorter than 1 h
LEARNING_MERGE_GAP_SLOTS = 4                   # merge away runs separated by < 1 h
LEARNING_TRAIN_HOUR = 2                        # nightly retrain at 02:15 local time
LEARNING_TRAIN_MINUTE = 15

# ---------------------------------------------------------------------------
# Services
# ---------------------------------------------------------------------------
SERVICE_SET_SMART_CHARGING = "set_smart_charging"
SERVICE_SET_DEPARTURE = "set_departure"
SERVICE_FORCE_CHARGE = "force_charge"
SERVICE_RECALCULATE = "recalculate_schedule"

# ---------------------------------------------------------------------------
# Panel / frontend
# ---------------------------------------------------------------------------
PANEL_URL_PATH = "ha-charging-assistant"
PANEL_STATIC_PATH = "/ha-charging-assistant-panel"
PANEL_COMPONENT_NAME = "ha-charging-assistant-panel"
PANEL_JS_FILE = "/ha-charging-assistant-panel/charging-assistant-panel.js"
PANEL_ICON_JS = "/ha-charging-assistant-panel/charging-assistant-icons.js"
PANEL_VERSION = "43"   # bump on every frontend change

# ---------------------------------------------------------------------------
# Sensor attribute / state keys
# ---------------------------------------------------------------------------
ATTR_SOC = "soc"
ATTR_OPTIMAL_POWER = "optimal_power"
ATTR_SESSION_ENERGY = "session_energy"
ATTR_SESSION_COST = "session_cost"
ATTR_SYSTEM_ENABLED = "system_enabled"
ATTR_CAR_CONNECTED = "car_connected"
ATTR_SOLVE_TIME_MS = "solve_time_ms"
ATTR_OCP_STATUS = "ocp_status"

# Switch chargers are on/off only: any planned power above this threshold
# commands full max power; at or below turns the charger off.
CHARGER_SWITCH_ON_THRESHOLD_KW = 0.01
