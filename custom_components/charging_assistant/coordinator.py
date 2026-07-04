"""Data-update coordinator for the Charging Assistant integration."""
from __future__ import annotations

import asyncio
import logging
from collections import deque
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import (
    async_track_state_change_event,
    async_track_time_change,
)
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from homeassistant.util import dt as ha_dt

from .config_persistence import persist_entry_fields
from .config_validation import normalize_config_value
from .const import (
    ATTR_CAR_CONNECTED,
    ATTR_CHARGING_POWER,
    ATTR_OCP_STATUS,
    ATTR_OPTIMAL_POWER,
    ATTR_SESSION_COST,
    ATTR_SESSION_ENERGY,
    ATTR_SOC,
    ATTR_SOLVE_TIME_MS,
    ATTR_SYSTEM_ENABLED,
    CONF_BATTERY_CAPACITY,
    CONF_CAR_CONNECTED_SENSOR,
    CHARGER_TYPE_MAX_POWER_KW,
    CONF_CHARGE_EFFICIENCY,
    CONF_CHARGER_ENTITY,
    CONF_CHARGER_TYPE,
    CONF_DEPARTURE_PENALTY,
    CONF_TIME_PENALTY,
    CONF_EV_NAME,
    CONF_GRID_LIMIT,
    CONF_HORIZON,
    CONF_MAX_CHARGE_POWER,
    CONF_MIN_CHARGE_POWER,
    CONF_CAR_MAX_SOC,
    CONF_MIN_SOC,
    CONF_PERSISTED_SCHEDULES,
    CONF_PERSISTED_SKIP_DATES,
    CONF_PERSISTED_SCHEDULE_SKIPS,
    CONF_SCHEDULE_AWAY_END,
    CONF_SCHEDULE_AWAY_START,
    CONF_SCHEDULE_DATETIME,
    CONF_SCHEDULE_DAYS,
    CONF_SCHEDULE_DEPARTURE_AT_START,
    CONF_SCHEDULE_ENABLED,
    CONF_SCHEDULE_ID,
    CONF_SCHEDULE_RECURRING,
    CONF_SCHEDULE_TARGET_SOC,
    CONF_SCHEDULE_TIME,
    CONF_SCHEDULE_TYPE,
    CONF_PLOT_FORECAST_HOURS,
    CONF_PLOT_HISTORY_HOURS,
    CONF_PRICE_ENTITY,
    CONF_PRICE_NET_TARIFF,
    CONF_PRICE_SPOT_SURCHARGE,
    CONF_CURRENCY,
    CONF_DEPARTURE_TIME,
    CONF_FORCE_CHARGE_UNTIL,
    CONF_MANUAL_SOC,
    CONF_SESSION_COST,
    CONF_SESSION_ENERGY,
    CONF_SMART_CHARGING_ENABLED,
    CONF_SOC_SENSOR,
    CONF_TARGET_SOC,
    CONF_UPDATE_INTERVAL,
    DEFAULT_BATTERY_CAPACITY,
    DEFAULT_CHARGE_EFFICIENCY,
    DEFAULT_CHARGER_TYPE,
    DEFAULT_DEPARTURE_PENALTY,
    DEFAULT_TIME_PENALTY,
    DEFAULT_GRID_LIMIT,
    DEFAULT_HORIZON,
    DEFAULT_MAX_CHARGE_POWER,
    DEFAULT_MIN_CHARGE_POWER,
    DEFAULT_CAR_MAX_SOC,
    DEFAULT_MIN_SOC,
    DEFAULT_PLOT_FORECAST_HOURS,
    DEFAULT_PLOT_HISTORY_HOURS,
    DEFAULT_PRICE_NET_TARIFF,
    DEFAULT_CURRENCY,
    DEFAULT_PRICE_SPOT_SURCHARGE,
    DEFAULT_SMART_CHARGING_ENABLED,
    DEFAULT_TARGET_SOC,
    DEFAULT_UPDATE_INTERVAL,
    DOMAIN,
    HISTORY_BUFFER_SIZE,
    LEARNING_MIN_COVERAGE,
    LEARNING_MIN_DAYS,
    LEARNING_TRAIN_HOUR,
    LEARNING_TRAIN_MINUTE,
    SCHEDULE_TYPE_AWAY,
    SCHEDULE_TYPE_DEPARTURE,
)
from .battery_model import BatteryModel
from .controller import EVChargingController, MPCConfig, MPCSolution
from .electricity_price import build_price_forecast, extract_currency
from .history_store import PlotHistoryStore
from .presence_log import PresenceLog, PresenceModelStore, parse_event_ts
from .schedule_learner import MODEL_VERSION, suggest_schedules, train_model
from .statistics import compute_all_period_stats, local_date_str, merge_daily_rollups, rollup_history_to_daily
from .statistics_store import DailyStatisticsStore
from .schedule_model import (
    is_schedule_skipped,
    migrate_schedules,
    migrate_skip_dates,
    needs_migration,
    schedule_occurrences,
    validate_schedule,
)
from .time_utils import parse_iso_timestamp

_LOGGER = logging.getLogger(__name__)


def _floor_to_grid(now: datetime, dt_s: float) -> datetime:
    """Snap ``now`` down to the most recent fixed wall-clock grid boundary.

    Anchored to local midnight so MPC horizon steps always land on 00:00,
    00:15, 00:30, ... (or whole hours, depending on ``dt_s``) regardless of
    when the update actually runs — e.g. right after a Home Assistant
    restart that lands mid-interval. Electricity prices, departure windows
    and availability windows all live on this same fixed grid.
    """
    if dt_s <= 0:
        return now
    local = now.astimezone()
    midnight = local.replace(hour=0, minute=0, second=0, microsecond=0)
    elapsed = (local - midnight).total_seconds()
    floored = elapsed - (elapsed % dt_s)
    grid_local = midnight + timedelta(seconds=floored)
    return grid_local.astimezone(now.tzinfo) if now.tzinfo else grid_local


class ChargingAssistantCoordinator(DataUpdateCoordinator):
    """Coordinator that runs the MPC each update cycle."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        data = dict(entry.data)
        options = dict(entry.options)

        def _get(key, default):
            return options.get(key, data.get(key, default))

        self._entry = entry
        self._ev_name: str = str(_get(CONF_EV_NAME, "EV"))
        self._charger_entity: str = str(_get(CONF_CHARGER_ENTITY, ""))
        self._soc_sensor: str = str(_get(CONF_SOC_SENSOR, ""))
        self._car_connected_sensor: str = str(_get(CONF_CAR_CONNECTED_SENSOR, ""))
        self._price_entity: str = str(_get(CONF_PRICE_ENTITY, ""))
        self._price_net_tariff: float = float(_get(CONF_PRICE_NET_TARIFF, DEFAULT_PRICE_NET_TARIFF))
        self._price_spot_surcharge: float = float(_get(CONF_PRICE_SPOT_SURCHARGE, DEFAULT_PRICE_SPOT_SURCHARGE))
        self._currency: str = str(_get(CONF_CURRENCY, DEFAULT_CURRENCY) or "")
        self._battery_capacity: float = float(_get(CONF_BATTERY_CAPACITY, DEFAULT_BATTERY_CAPACITY))
        self._max_charge_power: float = float(_get(CONF_MAX_CHARGE_POWER, DEFAULT_MAX_CHARGE_POWER))
        self._min_charge_power: float = float(_get(CONF_MIN_CHARGE_POWER, DEFAULT_MIN_CHARGE_POWER))
        self._charge_efficiency: float = float(_get(CONF_CHARGE_EFFICIENCY, DEFAULT_CHARGE_EFFICIENCY))
        self._charger_type: str = str(_get(CONF_CHARGER_TYPE, DEFAULT_CHARGER_TYPE))
        self._horizon: int = int(_get(CONF_HORIZON, DEFAULT_HORIZON))
        self._update_interval_s: int = int(_get(CONF_UPDATE_INTERVAL, DEFAULT_UPDATE_INTERVAL))
        self._departure_penalty: float = float(_get(CONF_DEPARTURE_PENALTY, DEFAULT_DEPARTURE_PENALTY))
        self._time_penalty: float = float(_get(CONF_TIME_PENALTY, DEFAULT_TIME_PENALTY))
        self._grid_limit: float = float(_get(CONF_GRID_LIMIT, DEFAULT_GRID_LIMIT))
        self._target_soc_pct: float = float(_get(CONF_TARGET_SOC, DEFAULT_TARGET_SOC))
        self._min_soc_pct: float = float(_get(CONF_MIN_SOC, DEFAULT_MIN_SOC))
        self._car_max_soc_pct: float = float(_get(CONF_CAR_MAX_SOC, DEFAULT_CAR_MAX_SOC))
        self._smart_charging_enabled: bool = bool(_get(CONF_SMART_CHARGING_ENABLED, DEFAULT_SMART_CHARGING_ENABLED))
        raw_schedules = list(_get(CONF_PERSISTED_SCHEDULES, []) or [])
        migrated = False
        if needs_migration(raw_schedules):
            self._schedules: List[Dict] = migrate_schedules(raw_schedules)
            migrated = True
        else:
            self._schedules = [validate_schedule(s) for s in raw_schedules]
        raw_skips = _get(CONF_PERSISTED_SCHEDULE_SKIPS, None)
        self._schedule_skip_dates: List[str] = list(_get(CONF_PERSISTED_SKIP_DATES, []) or [])
        if raw_skips is not None:
            self._schedule_skips: List[Dict] = list(raw_skips)
        elif self._schedule_skip_dates:
            schedule_ids = [s[CONF_SCHEDULE_ID] for s in self._schedules if CONF_SCHEDULE_ID in s]
            self._schedule_skips = migrate_skip_dates(self._schedule_skip_dates, schedule_ids)
            migrated = True
        else:
            self._schedule_skips = []
        self._needs_persist_migration = migrated
        self._plot_history_hours: float = float(_get(CONF_PLOT_HISTORY_HOURS, DEFAULT_PLOT_HISTORY_HOURS))
        self._plot_forecast_hours: float = float(_get(CONF_PLOT_FORECAST_HOURS, DEFAULT_PLOT_FORECAST_HOURS))

        # Runtime state — seed from live sensors when available so first MPC solve
        # and panel plots do not briefly use the 50 % placeholder.
        self._current_soc_pct: float = 50.0
        self._soc_seeded_from_sensor: bool = False
        self._manual_soc_pct: Optional[float] = None  # user-supplied override when no SoC sensor
        self._car_connected: bool = False
        if self._soc_sensor:
            try:
                soc_state = hass.states.get(self._soc_sensor)
                if soc_state is not None and soc_state.state not in ("unknown", "unavailable"):
                    self._current_soc_pct = float(np.clip(float(soc_state.state), 0.0, 100.0))
                    self._soc_seeded_from_sensor = True
            except (ValueError, TypeError):
                pass
        if self._car_connected_sensor:
            plug_state = hass.states.get(self._car_connected_sensor)
            if plug_state is not None and plug_state.state not in ("unknown", "unavailable"):
                self._car_connected = plug_state.state == "on"
        self._current_price: Optional[float] = None
        self._price_forecast: List[float] = []
        self._last_solution: Optional[MPCSolution] = None
        self._departure_time: Optional[datetime] = None
        self._force_charge_until: Optional[datetime] = None
        self._session_energy_kwh: float = float(_get(CONF_SESSION_ENERGY, 0.0) or 0.0)
        self._session_cost: float = float(_get(CONF_SESSION_COST, 0.0) or 0.0)
        self._session_start_soc: Optional[float] = None

        dep_raw = _get(CONF_DEPARTURE_TIME, None)
        if dep_raw:
            dep = parse_iso_timestamp(dep_raw)
            if dep is not None:
                if dep.tzinfo is None:
                    dep = dep.replace(tzinfo=ha_dt.now().tzinfo)
                if dep > ha_dt.now():
                    self._departure_time = dep

        force_raw = _get(CONF_FORCE_CHARGE_UNTIL, None)
        if force_raw:
            force_until = parse_iso_timestamp(force_raw)
            if force_until is not None:
                if force_until.tzinfo is None:
                    force_until = force_until.replace(tzinfo=ha_dt.now().tzinfo)
                if force_until > ha_dt.now():
                    self._force_charge_until = force_until

        manual_soc = _get(CONF_MANUAL_SOC, None)
        if manual_soc is not None and not self._soc_sensor:
            try:
                self._manual_soc_pct = float(manual_soc)
                self._current_soc_pct = self._manual_soc_pct
            except (TypeError, ValueError):
                pass
        self._history: deque = deque(maxlen=HISTORY_BUFFER_SIZE)
        self._history_store = PlotHistoryStore(hass, entry.entry_id)
        self._daily_stats: Dict[str, Dict[str, Any]] = {}
        self._statistics_store = DailyStatisticsStore(hass, entry.entry_id)
        self._unsub_price_entity: Optional[Callable[[], None]] = None

        # Self-learning schedule prediction: long-horizon plugged-in log plus
        # the nightly-trained weekly presence model.
        self._presence_log = PresenceLog(hass, entry.entry_id)
        self._presence_model_store = PresenceModelStore(hass, entry.entry_id)
        self._presence_model: Optional[Dict[str, Any]] = None
        self._unsub_presence_sensor: Optional[Callable[[], None]] = None
        self._unsub_presence_heartbeat: Optional[Callable[[], None]] = None
        self._unsub_nightly_training: Optional[Callable[[], None]] = None

        # Build battery model and MPC controller
        self._battery = self._build_battery()
        self._controller = EVChargingController(MPCConfig(
            horizon=self._horizon,
            departure_penalty=self._departure_penalty,
            grid_limit_kw=self._grid_limit,
            time_penalty=self._time_penalty,
        ))

        super().__init__(
            hass,
            _LOGGER,
            name=f"charging_assistant_{entry.entry_id}",
            update_interval=timedelta(seconds=self._update_interval_s),
        )
        if self._needs_persist_migration:
            self._persist_runtime_state()

    # ------------------------------------------------------------------
    # Properties
    # ------------------------------------------------------------------

    @property
    def advisory_mode(self) -> bool:
        """True when no charger entity is configured — MPC runs but no hardware is controlled."""
        return not bool(self._charger_entity)

    # ------------------------------------------------------------------
    # Entity listeners
    # ------------------------------------------------------------------

    async def async_load_persisted_state(self) -> None:
        """Restore plot history from HA storage before the first coordinator refresh."""
        loaded = await self._history_store.async_load()
        if loaded:
            self._history = deque(loaded, maxlen=HISTORY_BUFFER_SIZE)
            # The SoC sensor may not be available yet at construction time (e.g. on a
            # full Home Assistant restart, before other integrations have loaded). In
            # that case fall back to the last persisted reading instead of the 50 %
            # placeholder, so the first post-restart history point continues the trend
            # rather than dropping to a false midpoint.
            if not self._soc_seeded_from_sensor:
                last_soc = loaded[-1].get("soc")
                if isinstance(last_soc, (int, float)):
                    self._current_soc_pct = float(last_soc)
        await self._presence_log.async_load()
        self._presence_model = await self._presence_model_store.async_load()
        self._daily_stats = await self._statistics_store.async_load()
        self._rebuild_daily_statistics()

    def _rebuild_daily_statistics(self) -> None:
        """Backfill daily rollups for dates missing from persisted storage."""
        now = ha_dt.now()
        today = local_date_str(now)
        from_history = rollup_history_to_daily(
            list(self._history),
            charge_efficiency=self._charge_efficiency,
            default_dt_s=float(self._update_interval_s),
            exclude_dates={today},
        )
        missing = {
            date: bucket
            for date, bucket in from_history.items()
            if date not in self._daily_stats
        }
        if missing:
            self._daily_stats = merge_daily_rollups(self._daily_stats, missing)

    def _update_daily_statistics(self, now: datetime) -> None:
        """Refresh today's rollup from the history buffer and persist."""
        today = local_date_str(now)
        from_history = rollup_history_to_daily(
            list(self._history),
            charge_efficiency=self._charge_efficiency,
            default_dt_s=float(self._update_interval_s),
            exclude_dates=set(),
        )
        if today in from_history:
            self._daily_stats[today] = from_history[today]
        self._statistics_store.async_schedule_save(self._daily_stats)

    async def async_save_persisted_state(self) -> None:
        """Flush runtime and store-backed state (called on integration unload)."""
        self._persist_entry_state()
        await self._history_store.async_save_now(list(self._history))
        await self._presence_log.async_save_now()
        await self._statistics_store.async_save_now(self._daily_stats)

    async def async_setup_listeners(self) -> None:
        """Register entity listeners so late-loading integrations are picked up."""
        self._async_setup_price_entity_listener()
        self._async_setup_presence_listener()
        self._async_setup_presence_heartbeat()
        self._async_setup_nightly_training()

    def async_shutdown_listeners(self) -> None:
        """Remove entity listeners on unload."""
        if self._unsub_price_entity:
            self._unsub_price_entity()
            self._unsub_price_entity = None
        if self._unsub_presence_sensor:
            self._unsub_presence_sensor()
            self._unsub_presence_sensor = None
        if self._unsub_presence_heartbeat:
            self._unsub_presence_heartbeat()
            self._unsub_presence_heartbeat = None
        if self._unsub_nightly_training:
            self._unsub_nightly_training()
            self._unsub_nightly_training = None

    def _async_setup_price_entity_listener(self) -> None:
        """Refresh when the configured price entity becomes available or changes."""
        if self._unsub_price_entity:
            self._unsub_price_entity()
            self._unsub_price_entity = None

        if not self._price_entity:
            return

        @callback
        def _on_price_entity_changed(event) -> None:
            new_state = event.data.get("new_state")
            if new_state is None or new_state.state in ("unknown", "unavailable"):
                return
            self.hass.async_create_task(self.async_refresh())

        self._unsub_price_entity = async_track_state_change_event(
            self.hass,
            [self._price_entity],
            _on_price_entity_changed,
        )

    def _async_setup_presence_listener(self) -> None:
        """Record plugged-in transitions the moment the sensor flips."""
        if self._unsub_presence_sensor:
            self._unsub_presence_sensor()
            self._unsub_presence_sensor = None

        if not self._car_connected_sensor:
            return

        @callback
        def _on_plugged_changed(event) -> None:
            new_state = event.data.get("new_state")
            if new_state is None or new_state.state in ("unknown", "unavailable"):
                return
            self._presence_log.record(new_state.state == "on", ha_dt.now())

        self._unsub_presence_sensor = async_track_state_change_event(
            self.hass,
            [self._car_connected_sensor],
            _on_plugged_changed,
        )

    def _async_setup_presence_heartbeat(self) -> None:
        """Sample the plugged-in state on the locked quarter-hour grid.

        The heartbeat runs at exactly 00:00, 00:15, 00:30, ... wall-clock —
        the same fixed grid the learner reconstructs and predicts on —
        independent of the (configurable) MPC update cadence. Only real
        sensor readings are logged, so HA-offline periods stay visible as
        gaps instead of being extrapolated.
        """
        if self._unsub_presence_heartbeat:
            return

        @callback
        def _on_presence_heartbeat(_now) -> None:
            sample = self._read_presence_sample()
            if sample is not None:
                self._presence_log.record(sample, ha_dt.now())

        self._unsub_presence_heartbeat = async_track_time_change(
            self.hass,
            _on_presence_heartbeat,
            minute=[0, 15, 30, 45],
            second=0,
        )

    def _async_setup_nightly_training(self) -> None:
        """Retrain the presence model every night so it tracks schedule dynamics."""
        if self._unsub_nightly_training:
            return

        @callback
        def _on_nightly_training(_now) -> None:
            self.hass.async_create_task(self.async_train_presence_model())

        self._unsub_nightly_training = async_track_time_change(
            self.hass,
            _on_nightly_training,
            hour=LEARNING_TRAIN_HOUR,
            minute=LEARNING_TRAIN_MINUTE,
            second=0,
        )

    async def async_schedule_price_retry(self) -> None:
        """Retry loading prices after startup when the upstream integration loads late."""
        if not self._price_entity or self._price_forecast:
            return

        for delay in (15, 30, 60, 120):
            await asyncio.sleep(delay)
            if self._price_forecast:
                return
            state = self.hass.states.get(self._price_entity)
            if state is None or state.state in ("unknown", "unavailable"):
                continue
            await self.async_refresh()
            if self._price_forecast:
                return

    # ------------------------------------------------------------------
    # Build helpers
    # ------------------------------------------------------------------

    def _effective_max_charge_power(self) -> float:
        """Configured max charging power, capped at the physical limit of the
        selected charger connection type (AC 1-phase / 3-phase / DC)."""
        cap = CHARGER_TYPE_MAX_POWER_KW.get(self._charger_type, float("inf"))
        return min(self._max_charge_power, cap)

    def _build_battery(self) -> BatteryModel:
        return BatteryModel(
            capacity_kwh=self._battery_capacity,
            charge_efficiency=self._charge_efficiency,
            dt=float(self._update_interval_s),
            soc_min=self._min_soc_pct / 100.0,
            soc_max=self._car_max_soc_pct / 100.0,
            max_charge_power_kw=self._effective_max_charge_power(),
            min_charge_power_kw=self._min_charge_power,
            soc=self._current_soc_pct / 100.0,
        )

    # ------------------------------------------------------------------
    # Main update loop
    # ------------------------------------------------------------------

    async def _async_update_data(self) -> Dict[str, Any]:
        """Called by HA every update_interval seconds."""
        now = ha_dt.now()
        dt_s = float(self._update_interval_s)

        # Anchor the MPC horizon to the fixed wall-clock grid (00:00, 00:15,
        # 00:30, ...) instead of "now", so prices, departures and the
        # published schedule always line up with real grid boundaries even
        # when this update fires off-grid (e.g. right after a restart).
        grid_start = _floor_to_grid(now, dt_s)
        elapsed_in_slot = max(0.0, (now - grid_start).total_seconds())
        first_step_seconds = dt_s - elapsed_in_slot
        if first_step_seconds <= 0.0 or first_step_seconds > dt_s:
            first_step_seconds = dt_s

        # Self-correct the update cadence onto the grid: the next refresh is
        # scheduled for exactly the next grid boundary, after which ticks
        # stay aligned (first_step_seconds == dt_s) until interrupted again.
        self.update_interval = timedelta(seconds=first_step_seconds)

        # 1. Read sensors
        self._current_soc_pct = self._read_soc()
        self._car_connected = self._read_car_connected()
        self._battery.soc = self._current_soc_pct / 100.0
        self._battery.soc_min = self._min_soc_pct / 100.0

        # 2. Build price forecast whenever a price entity is configured
        adder: float = self._price_net_tariff + self._price_spot_surcharge
        if self._price_entity:
            price_state = self.hass.states.get(self._price_entity)
            new_forecast = build_price_forecast(
                price_state,
                now=grid_start,
                horizon=self._horizon,
                dt_s=dt_s,
                adder=adder,
            )
            if new_forecast:
                self._price_forecast = new_forecast
                self._current_price = self._price_forecast[0]
            elif not self._price_forecast:
                self._price_forecast = []

        # 3. Check force-charge override (only when plugged in)
        force_charging = (
            self._car_connected
            and self._force_charge_until is not None
            and now < self._force_charge_until
        )

        # 4. Compute optimal charging power (applied to hardware)
        optimal_power_kw: float = 0.0

        if self._car_connected and force_charging:
            optimal_power_kw = self._max_charge_power
        elif self._smart_charging_enabled:
            departure_constraints = self._compute_departure_constraints(now, grid_start)
            avail = self._compute_availability(now, grid_start)

            try:
                solution = self._controller.solve(
                    soc_current=self._battery.soc,
                    battery_model=self._battery,
                    prices=self._price_forecast,
                    availability=avail,
                    departure_step=None,
                    target_soc=self._target_soc_pct / 100.0,
                    soc_min=self._min_soc_pct / 100.0,
                    soc_max=self._car_max_soc_pct / 100.0,
                    departure_constraints=departure_constraints,
                    first_step_seconds=first_step_seconds,
                )
                self._last_solution = solution
                if self._car_connected:
                    optimal_power_kw = (
                        solution.optimal_power_kw[0] if solution.optimal_power_kw else 0.0
                    )
            except Exception as exc:
                _LOGGER.error("Charging Assistant MPC failed: %s", exc)
                optimal_power_kw = 0.0
        elif self._car_connected:
            # Dumb mode: charge at max if battery not full
            if self._current_soc_pct < (self._target_soc_pct - 0.5):
                optimal_power_kw = self._max_charge_power
            else:
                optimal_power_kw = 0.0

        # 5. Apply charging command (no-op in advisory mode)
        if self._car_connected:
            await self._apply_charging_power(optimal_power_kw)
            # Track session energy and cost over the actual elapsed duration
            # until the next grid boundary (may be shorter than a full
            # interval right after an off-grid restart).
            dt_h = first_step_seconds / 3600.0
            self._session_energy_kwh += optimal_power_kw * dt_h * self._charge_efficiency
            if self._current_price is not None and optimal_power_kw > 0:
                self._session_cost += optimal_power_kw * dt_h * self._current_price

        # 6. Store history point
        self._history.append({
            "t": now.isoformat(),
            "soc": self._current_soc_pct,
            "power": optimal_power_kw,
            "car_connected": self._car_connected,
            "price": self._current_price,
        })
        self._history_store.async_schedule_save(list(self._history))
        self._update_daily_statistics(now)

        return self._build_data_dict(optimal_power_kw, now, grid_start)

    def _build_data_dict(
        self, optimal_power_kw: float, now: datetime, grid_start: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        sol = self._last_solution
        # Surface a clear status when smart charging is on but no price source is configured
        if self._smart_charging_enabled and not self._price_entity:
            ocp_status = "no_price_data"
        else:
            ocp_status = sol.status if sol else "idle"
        upcoming = self._resolve_upcoming_departures(now)
        schedule_occs = self._schedule_occurrences_for_panel(now)
        return {
            ATTR_SOC: self._current_soc_pct,
            ATTR_CAR_CONNECTED: self._car_connected,
            ATTR_OPTIMAL_POWER: round(optimal_power_kw, 3),
            ATTR_CHARGING_POWER: round(optimal_power_kw, 3),
            ATTR_SYSTEM_ENABLED: self._smart_charging_enabled,
            ATTR_SESSION_ENERGY: round(self._session_energy_kwh, 3),
            ATTR_SESSION_COST: round(self._session_cost, 4),
            ATTR_SOLVE_TIME_MS: round(sol.solve_time_ms, 1) if sol else 0.0,
            ATTR_OCP_STATUS: ocp_status,
            "departure_time": self._departure_time.isoformat() if self._departure_time else None,
            "target_soc_pct": self._target_soc_pct,
            "min_soc_pct": self._min_soc_pct,
            "force_charging": self._force_charge_until is not None and now < self._force_charge_until,
            "soc_forecast": sol.soc_trajectory if sol else [],
            "power_forecast": sol.optimal_power_kw if sol else [],
            "price_forecast": self._price_forecast,
            "history": list(self._history),
            "upcoming_departures": upcoming,
            "today_schedule_occurrences": schedule_occs,
            "plan_start": (grid_start or now).isoformat(),
        }

    # ------------------------------------------------------------------
    # HA entity reads/writes
    # ------------------------------------------------------------------

    def _read_soc(self) -> float:
        """Read SoC sensor, return percent (0-100). Falls back to manual override then last known."""
        if self._soc_sensor:
            state = self.hass.states.get(self._soc_sensor)
            if state is not None and state.state not in ("unknown", "unavailable"):
                try:
                    return float(np.clip(float(state.state), 0.0, 100.0))
                except (ValueError, TypeError):
                    pass
        # No sensor or read failed — use manual override if set, else hold last known
        if self._manual_soc_pct is not None:
            return self._manual_soc_pct
        return self._current_soc_pct

    def _is_car_reachable(self) -> bool:
        """True when SoC is available from a sensor or manual override."""
        if self._manual_soc_pct is not None:
            return True
        if self._soc_sensor:
            state = self.hass.states.get(self._soc_sensor)
            if state is not None and state.state not in ("unknown", "unavailable"):
                try:
                    float(state.state)
                    return True
                except (ValueError, TypeError):
                    pass
        return False

    def _read_car_connected(self) -> bool:
        """Read car-connected binary sensor. Assumes connected when no sensor is configured."""
        if not self._car_connected_sensor:
            return True
        state = self.hass.states.get(self._car_connected_sensor)
        if state is None or state.state in ("unknown", "unavailable"):
            return self._car_connected
        return state.state == "on"

    def _read_presence_sample(self) -> Optional[bool]:
        """Current plugged-in state for the learner, or None when unknown.

        Unlike ``_read_car_connected`` this never falls back to an assumed or
        last-known value — the presence log must only contain real readings.
        """
        if not self._car_connected_sensor:
            return None
        state = self.hass.states.get(self._car_connected_sensor)
        if state is None or state.state in ("unknown", "unavailable"):
            return None
        return state.state == "on"

    async def _apply_charging_power(self, power_kw: float) -> None:
        """Send charging command to the charger entity. Silent no-op in advisory mode."""
        if not self._charger_entity:
            return
        domain = self._charger_entity.split(".")[0]
        try:
            if domain == "switch":
                if power_kw > 0.01:
                    await self.hass.services.async_call("switch", "turn_on", {"entity_id": self._charger_entity})
                else:
                    await self.hass.services.async_call("switch", "turn_off", {"entity_id": self._charger_entity})
            elif domain in ("number", "input_number"):
                val = float(np.clip(power_kw, 0.0, self._max_charge_power))
                await self.hass.services.async_call(
                    domain, "set_value",
                    {"entity_id": self._charger_entity, "value": round(val, 2)},
                )
        except Exception as exc:
            _LOGGER.warning("Charging Assistant: failed to apply charging command: %s", exc)

    # ------------------------------------------------------------------
    # Departure helpers
    # ------------------------------------------------------------------

    def _compute_departure_step(self, now: datetime) -> Optional[int]:
        """Legacy single-departure step index (kept for compatibility)."""
        constraints = self._compute_departure_constraints(now)
        if not constraints:
            return None
        return constraints[0][0]

    def _horizon_end(self, now: datetime, grid_start: Optional[datetime] = None) -> datetime:
        anchor = grid_start if grid_start is not None else now
        return anchor + timedelta(seconds=self._update_interval_s * self._horizon)

    def _schedule_departure_target_pct(self, sched: Dict[str, Any]) -> float:
        """Resolve the target SoC for a schedule entry.

        Recurring departures and away windows with departure-at-start use the
        integration's configured target SoC. One-off departures may optionally
        override it with a per-trip target_soc.
        """
        if sched.get(CONF_SCHEDULE_TYPE) == SCHEDULE_TYPE_AWAY:
            return self._target_soc_pct
        if not sched.get(CONF_SCHEDULE_RECURRING, True):
            raw = sched.get(CONF_SCHEDULE_TARGET_SOC)
            if raw is not None:
                return float(raw)
        return self._target_soc_pct

    def _away_start_specs(self) -> List[Tuple[str, List[int], str, float]]:
        """Away window starts that need an MPC SoC constraint at ``away_start``.

        With ``departure_at_start``, the optimizer plans toward the configured
        target SoC. Otherwise it plans for at least the configured minimum SoC
        when the car leaves for the away period.
        """
        specs: List[Tuple[str, List[int], str, float]] = []
        for sched in self._schedules:
            if not sched.get(CONF_SCHEDULE_ENABLED, True):
                continue
            if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_AWAY:
                continue
            time_str = sched.get(CONF_SCHEDULE_AWAY_START)
            if not time_str:
                continue
            if sched.get(CONF_SCHEDULE_DEPARTURE_AT_START, False):
                target_pct = self._target_soc_pct
            else:
                target_pct = self._min_soc_pct
            specs.append((
                sched.get(CONF_SCHEDULE_ID, ""),
                sched.get(CONF_SCHEDULE_DAYS, list(range(7))),
                str(time_str),
                float(target_pct),
            ))
        return specs

    def _resolve_departures_in_horizon(
        self, now: datetime, grid_start: Optional[datetime] = None,
    ) -> List[Tuple[datetime, float, str]]:
        """All departure occurrences within the MPC horizon, sorted by time."""
        horizon_end = self._horizon_end(now, grid_start)
        results: List[Tuple[datetime, float, str]] = []

        if self._departure_time is not None:
            if self._departure_time > now:
                if self._departure_time <= horizon_end:
                    results.append((
                        self._departure_time,
                        self._target_soc_pct / 100.0,
                        "manual",
                    ))
            else:
                self._departure_time = None
                self._persist_entry_state()

        if not self._schedules:
            results.sort(key=lambda x: x[0])
            return results

        max_days = int(self._horizon * self._update_interval_s / 86400) + 2
        for sched in self._schedules:
            if not sched.get(CONF_SCHEDULE_ENABLED, True):
                continue
            if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_DEPARTURE:
                continue
            schedule_id = sched.get(CONF_SCHEDULE_ID, "")
            target = self._schedule_departure_target_pct(sched) / 100.0

            if not sched.get(CONF_SCHEDULE_RECURRING, True):
                dt_str = sched.get(CONF_SCHEDULE_DATETIME)
                if not dt_str:
                    continue
                try:
                    candidate = datetime.fromisoformat(dt_str)
                except (ValueError, TypeError):
                    continue
                if candidate.tzinfo is None and now.tzinfo is not None:
                    candidate = candidate.replace(tzinfo=now.tzinfo)
                if candidate <= now or candidate > horizon_end:
                    continue
                if self._is_schedule_skipped(schedule_id, candidate):
                    continue
                results.append((candidate, target, schedule_id))
                continue

            days = sched.get(CONF_SCHEDULE_DAYS, sched.get("days", list(range(7))))
            time_str = sched.get(CONF_SCHEDULE_TIME, sched.get("time", "07:00"))
            parsed = self._parse_hhmm(time_str)
            if parsed is None:
                continue
            h, m = parsed
            for offset in range(max_days):
                candidate = (now + timedelta(days=offset)).replace(
                    hour=h, minute=m, second=0, microsecond=0,
                )
                if candidate <= now:
                    continue
                if candidate > horizon_end:
                    break
                if candidate.weekday() not in days:
                    continue
                if self._is_schedule_skipped(schedule_id, candidate):
                    continue
                results.append((candidate, target, schedule_id))

        # Away window starts: target SoC or minimum SoC depending on flag.
        for schedule_id, days, time_str, target_pct in self._away_start_specs():
            parsed = self._parse_hhmm(time_str)
            if parsed is None:
                continue
            h, m = parsed
            for offset in range(max_days):
                candidate = (now + timedelta(days=offset)).replace(
                    hour=h, minute=m, second=0, microsecond=0,
                )
                if candidate <= now:
                    continue
                if candidate > horizon_end:
                    break
                if candidate.weekday() not in days:
                    continue
                if self._is_schedule_skipped(schedule_id, candidate):
                    continue
                results.append((candidate, target_pct / 100.0, schedule_id))

        results.sort(key=lambda x: x[0])
        return results

    def _compute_departure_constraints(
        self, now: datetime, grid_start: Optional[datetime] = None,
    ) -> List[Tuple[int, float]]:
        """Map resolved departures to MPC step indices and target SoC fractions.

        Step indices are measured from ``grid_start`` (the fixed wall-clock
        grid boundary), not ``now``, so a departure lands in the same slot
        regardless of exactly when within the current interval the solve runs.

        A terminal constraint at the horizon end is always included so the
        optimizer plans toward the configured target SoC within the window,
        even when nearer schedule constraints exist.
        """
        anchor = grid_start if grid_start is not None else now
        departures = self._resolve_departures_in_horizon(now, grid_start)
        dt_s = float(self._update_interval_s)
        by_step: Dict[int, float] = {}
        for dep_dt, target, _ in departures:
            delta_s = (dep_dt - anchor).total_seconds()
            if delta_s <= 0:
                continue
            step = min(int(delta_s / dt_s), self._horizon)
            if step >= 1:
                by_step[step] = max(by_step.get(step, 0.0), target)

        terminal_target = self._target_soc_pct / 100.0
        by_step[self._horizon] = max(by_step.get(self._horizon, 0.0), terminal_target)

        return sorted(by_step.items())

    def _resolve_upcoming_departures(self, now: datetime) -> List[Dict[str, Any]]:
        """Departures within the next 7 days for panel display."""
        window_end = now + timedelta(days=7)
        upcoming: List[Dict[str, Any]] = []

        if self._departure_time is not None and now < self._departure_time <= window_end:
            upcoming.append({
                "schedule_id": "manual",
                "datetime": self._departure_time.isoformat(),
                "target_soc": self._target_soc_pct,
                "recurring": False,
            })

        max_days = 8
        for sched in self._schedules:
            if not sched.get(CONF_SCHEDULE_ENABLED, True):
                continue
            if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_DEPARTURE:
                continue
            schedule_id = sched.get(CONF_SCHEDULE_ID, "")
            target = self._schedule_departure_target_pct(sched)
            recurring = bool(sched.get(CONF_SCHEDULE_RECURRING, True))

            if not recurring:
                dt_str = sched.get(CONF_SCHEDULE_DATETIME)
                if not dt_str:
                    continue
                try:
                    candidate = datetime.fromisoformat(dt_str)
                except (ValueError, TypeError):
                    continue
                if candidate.tzinfo is None and now.tzinfo is not None:
                    candidate = candidate.replace(tzinfo=now.tzinfo)
                if candidate <= now or candidate > window_end:
                    continue
                if self._is_schedule_skipped(schedule_id, candidate):
                    continue
                upcoming.append({
                    "schedule_id": schedule_id,
                    "datetime": candidate.isoformat(),
                    "target_soc": target,
                    "recurring": False,
                })
                continue

            days = sched.get(CONF_SCHEDULE_DAYS, list(range(7)))
            time_str = sched.get(CONF_SCHEDULE_TIME, "07:00")
            parsed = self._parse_hhmm(time_str)
            if parsed is None:
                continue
            h, m = parsed
            for offset in range(max_days):
                candidate = (now + timedelta(days=offset)).replace(
                    hour=h, minute=m, second=0, microsecond=0,
                )
                if candidate <= now:
                    continue
                if candidate > window_end:
                    break
                if candidate.weekday() not in days:
                    continue
                if self._is_schedule_skipped(schedule_id, candidate):
                    continue
                upcoming.append({
                    "schedule_id": schedule_id,
                    "datetime": candidate.isoformat(),
                    "target_soc": target,
                    "recurring": True,
                })

        # Away window starts within the upcoming window.
        away_schedules = {
            s.get(CONF_SCHEDULE_ID, ""): s
            for s in self._schedules
            if s.get(CONF_SCHEDULE_ENABLED, True)
            and s.get(CONF_SCHEDULE_TYPE) == SCHEDULE_TYPE_AWAY
        }
        for schedule_id, days, time_str, target_pct in self._away_start_specs():
            sched = away_schedules.get(schedule_id, {})
            departure_at_start = bool(sched.get(CONF_SCHEDULE_DEPARTURE_AT_START, False))
            parsed = self._parse_hhmm(time_str)
            if parsed is None:
                continue
            h, m = parsed
            for offset in range(max_days):
                candidate = (now + timedelta(days=offset)).replace(
                    hour=h, minute=m, second=0, microsecond=0,
                )
                if candidate <= now:
                    continue
                if candidate > window_end:
                    break
                if candidate.weekday() not in days:
                    continue
                if self._is_schedule_skipped(schedule_id, candidate):
                    continue
                entry: Dict[str, Any] = {
                    "schedule_id": schedule_id,
                    "datetime": candidate.isoformat(),
                    "target_soc": target_pct,
                    "recurring": True,
                    "away_start": True,
                }
                if departure_at_start:
                    entry["away_departure"] = True
                else:
                    entry["away_minimum"] = True
                upcoming.append(entry)

        upcoming.sort(key=lambda x: x["datetime"])
        return upcoming

    def _schedule_occurrences_for_panel(self, now: datetime) -> List[Dict[str, Any]]:
        """Expanded schedule occurrences for today through 7 days ahead."""
        result: List[Dict[str, Any]] = []
        for sched in self._schedules:
            result.extend(schedule_occurrences(sched, now, 7))
        result.sort(key=lambda x: (x.get("date", ""), x.get("schedule_id", "")))
        return result

    def _away_window_bounds(
        self, sched: Dict, dt: datetime,
    ) -> Optional[Tuple[datetime, datetime]]:
        """Return (start, end) datetimes for the away occurrence containing dt."""
        away_start = sched.get(CONF_SCHEDULE_AWAY_START) or sched.get("away_start")
        away_end = sched.get(CONF_SCHEDULE_AWAY_END) or sched.get("away_end")
        if not away_start or not away_end:
            return None
        start_parsed = self._parse_hhmm(away_start)
        end_parsed = self._parse_hhmm(away_end)
        if start_parsed is None or end_parsed is None:
            return None

        sh, sm = start_parsed
        eh, em = end_parsed
        day = dt.replace(hour=0, minute=0, second=0, microsecond=0)

        if sh * 60 + sm <= eh * 60 + em:
            win_start = day.replace(hour=sh, minute=sm)
            win_end = day.replace(hour=eh, minute=em)
            if win_start <= dt < win_end:
                return win_start, win_end
        else:
            # Overnight window: e.g. 22:00 – 06:00
            win_end_today = day.replace(hour=eh, minute=em)
            win_start_today = day.replace(hour=sh, minute=sm)
            if dt < win_end_today:
                win_start = (day - timedelta(days=1)).replace(hour=sh, minute=sm)
                return win_start, win_end_today
            if dt >= win_start_today:
                win_end = (day + timedelta(days=1)).replace(hour=eh, minute=em)
                return win_start_today, win_end
        return None

    def _dt_in_away_window(self, sched: Dict, dt: datetime) -> bool:
        return self._away_window_bounds(sched, dt) is not None

    @staticmethod
    def _parse_hhmm(time_str: str) -> Optional[tuple]:
        """Parse 'HH:MM' into (hour, minute) or None."""
        try:
            parts = str(time_str).split(":")
            return int(parts[0]), int(parts[1])
        except (ValueError, AttributeError, IndexError):
            return None

    def _is_schedule_skipped_on_date(self, dt: datetime) -> bool:
        """Legacy global skip check (backward compat when only old skip dates exist)."""
        return dt.strftime("%Y-%m-%d") in self._schedule_skip_dates

    def _is_schedule_skipped(self, schedule_id: str, dt: datetime) -> bool:
        date_str = dt.strftime("%Y-%m-%d")
        if schedule_id and is_schedule_skipped(schedule_id, date_str, self._schedule_skips):
            return True
        return self._is_schedule_skipped_on_date(dt)

    def _is_charging_allowed_at(self, dt: datetime, now: datetime) -> bool:
        """False when dt falls inside an active away window."""
        for sched in self._schedules:
            if not sched.get(CONF_SCHEDULE_ENABLED, True):
                continue
            if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_AWAY:
                continue
            schedule_id = sched.get(CONF_SCHEDULE_ID, "")
            weekday = dt.weekday()
            days = sched.get(CONF_SCHEDULE_DAYS, sched.get("days", list(range(7))))
            if weekday not in days:
                continue
            if schedule_id and self._is_schedule_skipped(schedule_id, dt):
                continue
            elif not schedule_id and self._is_schedule_skipped_on_date(dt):
                continue

            bounds = self._away_window_bounds(sched, dt)
            if bounds is None:
                continue
            away_start, away_end = bounds

            if now < away_start:
                return False
            if now >= away_end:
                continue
            if self._car_connected and now <= dt < away_end:
                continue
            return False
        return True

    def _compute_availability(
        self, now: datetime, grid_start: Optional[datetime] = None,
    ) -> List[bool]:
        """Per-horizon-step mask: False when charging is blocked by an away window.

        Step timestamps are measured from ``grid_start`` (the fixed grid
        boundary) so they line up with the same slots used by the LP and
        the departure constraints.
        """
        anchor = grid_start if grid_start is not None else now
        dt_s = self._update_interval_s
        return [
            self._is_charging_allowed_at(anchor + timedelta(seconds=i * dt_s), now)
            for i in range(self._horizon)
        ]

    def _resolve_next_departure(self, now: datetime) -> Optional[datetime]:
        if self._departure_time is not None:
            if self._departure_time > now:
                return self._departure_time
            else:
                self._departure_time = None
                self._persist_entry_state()

        if not self._schedules:
            return None

        best: Optional[datetime] = None
        for sched in self._schedules:
            if not sched.get(CONF_SCHEDULE_ENABLED, True):
                continue
            if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_DEPARTURE:
                continue
            schedule_id = sched.get(CONF_SCHEDULE_ID, "")

            if not sched.get(CONF_SCHEDULE_RECURRING, True):
                dt_str = sched.get(CONF_SCHEDULE_DATETIME)
                if not dt_str:
                    continue
                try:
                    candidate = datetime.fromisoformat(dt_str)
                except (ValueError, TypeError):
                    continue
                if candidate.tzinfo is None and now.tzinfo is not None:
                    candidate = candidate.replace(tzinfo=now.tzinfo)
                if candidate <= now:
                    continue
                if self._is_schedule_skipped(schedule_id, candidate):
                    continue
                if best is None or candidate < best:
                    best = candidate
                continue

            days = sched.get(CONF_SCHEDULE_DAYS, sched.get("days", list(range(7))))
            time_str = sched.get(CONF_SCHEDULE_TIME, sched.get("time", "07:00"))
            parsed = self._parse_hhmm(time_str)
            if parsed is None:
                continue
            h, m = parsed
            for offset in range(8):
                candidate = (now + timedelta(days=offset)).replace(
                    hour=h, minute=m, second=0, microsecond=0
                )
                if candidate <= now:
                    continue
                if candidate.weekday() not in days:
                    continue
                if self._is_schedule_skipped(schedule_id, candidate):
                    continue
                if best is None or candidate < best:
                    best = candidate
                break

        for schedule_id, days, time_str, _target in self._away_start_specs():
            parsed = self._parse_hhmm(time_str)
            if parsed is None:
                continue
            h, m = parsed
            for offset in range(8):
                candidate = (now + timedelta(days=offset)).replace(
                    hour=h, minute=m, second=0, microsecond=0
                )
                if candidate <= now:
                    continue
                if candidate.weekday() not in days:
                    continue
                if self._is_schedule_skipped(schedule_id, candidate):
                    continue
                if best is None or candidate < best:
                    best = candidate
                break
        return best

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def set_smart_charging(self, enabled: bool) -> None:
        self._smart_charging_enabled = enabled
        self._persist_entry_state()

    def set_departure(self, departure_time_str: str, target_soc_pct: float) -> None:
        try:
            dt = datetime.fromisoformat(departure_time_str)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=ha_dt.now().tzinfo)
            self._departure_time = dt
        except (ValueError, TypeError) as exc:
            _LOGGER.warning("Charging Assistant: invalid departure time '%s': %s", departure_time_str, exc)
        self._target_soc_pct = float(np.clip(target_soc_pct, 0.0, self._car_max_soc_pct))
        self._persist_entry_state()

    def force_charge(self, duration_minutes: int) -> None:
        now = ha_dt.now()
        if duration_minutes <= 0:
            self._force_charge_until = now + timedelta(hours=24)
        else:
            self._force_charge_until = now + timedelta(minutes=duration_minutes)
        self._persist_entry_state()

    def cancel_force_charge(self) -> None:
        self._force_charge_until = None
        self._persist_entry_state()

    def set_manual_soc(self, soc_pct: float) -> None:
        """Manually set the current SoC when no SoC sensor is configured."""
        self._manual_soc_pct = float(np.clip(soc_pct, 0.0, 100.0))
        self._current_soc_pct = self._manual_soc_pct
        self._battery.soc = self._manual_soc_pct / 100.0
        self._persist_entry_state()

    def reset_session(self) -> None:
        """Reset session energy and cost counters."""
        self._session_energy_kwh = 0.0
        self._session_cost = 0.0
        self._session_start_soc = None
        self._persist_entry_state()

    def get_schedules(self) -> List[Dict]:
        return [validate_schedule(s) for s in self._schedules]

    def get_schedule_skips(self) -> List[Dict]:
        return list(self._schedule_skips)

    def get_schedule_skip_dates(self) -> List[str]:
        return list(self._schedule_skip_dates)

    def save_schedules(self, schedules: List[Dict]) -> None:
        self._schedules = [validate_schedule(s) for s in schedules]
        self._persist_runtime_state()

    def skip_schedule_for_date(self, date_str: str) -> None:
        """Skip all schedules for a calendar day (legacy global API)."""
        for sched in self._schedules:
            sid = sched.get(CONF_SCHEDULE_ID)
            if sid and not is_schedule_skipped(sid, date_str, self._schedule_skips):
                self._schedule_skips.append({"schedule_id": sid, "date": date_str})
        if date_str not in self._schedule_skip_dates:
            self._schedule_skip_dates.append(date_str)
            self._schedule_skip_dates.sort()
        self._schedule_skips.sort(key=lambda x: (x["date"], x["schedule_id"]))
        self._persist_runtime_state()

    def resume_schedule_for_date(self, date_str: str) -> None:
        """Re-enable all schedules for a previously skipped day (legacy global API)."""
        self._schedule_skips = [
            s for s in self._schedule_skips if s.get("date") != date_str
        ]
        if date_str in self._schedule_skip_dates:
            self._schedule_skip_dates.remove(date_str)
        self._persist_runtime_state()

    def skip_schedule_occurrence(self, schedule_id: str, date_str: str) -> None:
        """Skip a single schedule occurrence on a calendar day."""
        if not is_schedule_skipped(schedule_id, date_str, self._schedule_skips):
            self._schedule_skips.append({"schedule_id": schedule_id, "date": date_str})
            self._schedule_skips.sort(key=lambda x: (x["date"], x["schedule_id"]))
            self._persist_runtime_state()

    def resume_schedule_occurrence(self, schedule_id: str, date_str: str) -> None:
        """Re-enable a single schedule occurrence on a calendar day."""
        before = len(self._schedule_skips)
        self._schedule_skips = [
            s for s in self._schedule_skips
            if not (s.get("schedule_id") == schedule_id and s.get("date") == date_str)
        ]
        if len(self._schedule_skips) != before:
            self._persist_runtime_state()

    # ------------------------------------------------------------------
    # Self-learning schedule prediction
    # ------------------------------------------------------------------

    async def async_train_presence_model_if_stale(self, max_age_hours: float = 24.0) -> None:
        """Train at startup when the persisted model is missing or outdated."""
        model = self._presence_model
        if model and model.get("version") == MODEL_VERSION:
            trained_at = parse_event_ts(model.get("trained_at"))
            if trained_at is not None:
                age_h = (ha_dt.now() - trained_at).total_seconds() / 3600.0
                if age_h < max_age_hours:
                    return
        try:
            await self.async_train_presence_model()
        except Exception as exc:
            _LOGGER.warning("Charging Assistant: startup model training failed: %s", exc)

    async def async_train_presence_model(self) -> Dict[str, Any]:
        """Retrain the weekly presence model from the event log and persist it."""
        events = self._presence_log.events()
        now = ha_dt.now()
        model = await self.hass.async_add_executor_job(train_model, events, now)
        self._presence_model = model
        await self._presence_model_store.async_save(model)
        _LOGGER.debug(
            "Charging Assistant: presence model trained (status=%s, samples=%s)",
            model.get("status"),
            model.get("num_samples"),
        )
        return model

    def get_learned_schedule(self) -> Dict[str, Any]:
        """Learned-schedule payload for the panel: model status + suggestions."""
        model = self._presence_model
        suggestions: List[Dict[str, Any]] = []
        if model and model.get("ready"):
            suggestions = suggest_schedules(model, target_soc=self._target_soc_pct)
        return {
            "available": bool(self._car_connected_sensor),
            "model": model,
            "suggestions": suggestions,
            "log": self._presence_log.stats(ha_dt.now()),
            "min_days": LEARNING_MIN_DAYS,
            "min_coverage": LEARNING_MIN_COVERAGE,
        }

    def _persist_entry_state(self) -> None:
        """Write schedules and runtime UI state back to the config entry."""
        persist_entry_fields(self.hass, self._entry, {
            CONF_PERSISTED_SCHEDULES: list(self._schedules),
            CONF_PERSISTED_SCHEDULE_SKIPS: list(self._schedule_skips),
            CONF_PERSISTED_SKIP_DATES: list(self._schedule_skip_dates),
            CONF_DEPARTURE_TIME: (
                self._departure_time.isoformat() if self._departure_time else None
            ),
            CONF_SESSION_ENERGY: round(self._session_energy_kwh, 3),
            CONF_SESSION_COST: round(self._session_cost, 4),
            CONF_SMART_CHARGING_ENABLED: self._smart_charging_enabled,
            CONF_TARGET_SOC: self._target_soc_pct,
            CONF_MANUAL_SOC: self._manual_soc_pct,
            CONF_FORCE_CHARGE_UNTIL: (
                self._force_charge_until.isoformat() if self._force_charge_until else None
            ),
        })

    def _persist_runtime_state(self) -> None:
        """Backward-compatible alias for schedule persistence callers."""
        self._persist_entry_state()

    def get_config(self) -> Dict[str, Any]:
        return {
            "ev_name": self._ev_name,
            "battery_capacity": self._battery_capacity,
            "max_charge_power": self._max_charge_power,
            "min_charge_power": self._min_charge_power,
            "charge_efficiency": self._charge_efficiency,
            "charger_type": self._charger_type,
            "charger_entity": self._charger_entity,
            "soc_sensor": self._soc_sensor,
            "car_connected_sensor": self._car_connected_sensor,
            "price_entity": self._price_entity,
            "price_net_tariff": self._price_net_tariff,
            "price_spot_surcharge": self._price_spot_surcharge,
            "currency": self._currency,
            "target_soc": self._target_soc_pct,
            "min_soc": self._min_soc_pct,
            "car_max_soc": self._car_max_soc_pct,
            "grid_limit": self._grid_limit,
            "departure_penalty": self._departure_penalty,
            "time_penalty": self._time_penalty,
            "update_interval": self._update_interval_s,
            "horizon": self._horizon,
            "plot_history_hours": self._plot_history_hours,
            "plot_forecast_hours": self._plot_forecast_hours,
        }

    def update_config(self, updates: Dict[str, Any]) -> None:
        mapping = {
            "price_entity": ("_price_entity", str),
            "price_net_tariff": ("_price_net_tariff", float),
            "price_spot_surcharge": ("_price_spot_surcharge", float),
            "currency": ("_currency", str),
            "target_soc": ("_target_soc_pct", float),
            "min_soc": ("_min_soc_pct", float),
            "car_max_soc": ("_car_max_soc_pct", float),
            "grid_limit": ("_grid_limit", float),
            "departure_penalty": ("_departure_penalty", float),
            "time_penalty": ("_time_penalty", float),
            "update_interval": ("_update_interval_s", int),
            "horizon": ("_horizon", int),
            "plot_history_hours": ("_plot_history_hours", float),
            "plot_forecast_hours": ("_plot_forecast_hours", float),
            # Vehicle / sensor configuration (managed from the panel)
            "ev_name": ("_ev_name", str),
            "charger_entity": ("_charger_entity", str),
            "soc_sensor": ("_soc_sensor", str),
            "car_connected_sensor": ("_car_connected_sensor", str),
            "battery_capacity": ("_battery_capacity", float),
            "max_charge_power": ("_max_charge_power", float),
            "min_charge_power": ("_min_charge_power", float),
            "charge_efficiency": ("_charge_efficiency", float),
            "charger_type": ("_charger_type", str),
        }
        # Fields that require a fresh battery model when changed
        # (charger_type caps the effective max charging power)
        battery_keys = {
            "battery_capacity", "max_charge_power", "min_charge_power",
            "charge_efficiency", "min_soc", "car_max_soc", "update_interval",
            "charger_type",
        }
        rebuild_battery = False
        reschedule_interval = False
        rebind_price_listener = False
        rebind_presence_listener = False
        for key, value in updates.items():
            if key in mapping:
                attr, cast = mapping[key]
                normalized = normalize_config_value(key, value)
                setattr(self, attr, cast(normalized))
                if key in battery_keys:
                    rebuild_battery = True
                if key == "update_interval":
                    reschedule_interval = True
                if key == "price_entity":
                    rebind_price_listener = True
                if key == "car_connected_sensor":
                    rebind_presence_listener = True

        # Entity-ID changes (charger/SoC/plugged-in) take effect automatically:
        # the read helpers resolve them live from the updated attributes on the
        # next refresh. Battery capacity / power limits / efficiency / SoC bounds
        # are baked into the BatteryModel, so rebuild it to apply them.
        if rebuild_battery:
            self._battery = self._build_battery()
        else:
            self._battery.soc_max = self._car_max_soc_pct / 100.0

        if reschedule_interval:
            self.update_interval = timedelta(seconds=self._update_interval_s)

        if rebind_price_listener:
            self._async_setup_price_entity_listener()

        if rebind_presence_listener:
            self._async_setup_presence_listener()

        self._controller.update_config(
            horizon=self._horizon,
            departure_penalty=self._departure_penalty,
            grid_limit_kw=self._grid_limit,
            time_penalty=self._time_penalty,
        )

    def _read_current_price(self) -> Optional[float]:
        """Read the current electricity price from the configured entity."""
        if self._price_forecast:
            return self._price_forecast[0]
        if not self._price_entity:
            return self._current_price
        state = self.hass.states.get(self._price_entity)
        if state is None or state.state in ("unknown", "unavailable"):
            return self._current_price
        try:
            return max(0.0, float(state.state) + self._price_net_tariff + self._price_spot_surcharge)
        except (ValueError, TypeError):
            attrs = getattr(state, "attributes", None) or {}
            current = attrs.get("current_price")
            if current is not None:
                try:
                    return max(0.0, float(current) + self._price_net_tariff + self._price_spot_surcharge)
                except (ValueError, TypeError):
                    pass
            return self._current_price

    def _get_currency(self) -> str:
        """Return the display currency symbol (config override or auto-detect)."""
        if self._currency:
            return self._currency
        if self._price_entity:
            state = self.hass.states.get(self._price_entity)
            return extract_currency(state)
        return "€"

    @staticmethod
    def _anchor_soc_forecast_at_live(
        forecast: List[float],
        live_soc: Optional[float],
    ) -> List[float]:
        """Shift MPC SoC trajectory so its start matches live sensor SoC."""
        if not forecast or live_soc is None:
            return forecast
        delta = live_soc - forecast[0]
        if abs(delta) <= 0.5:
            return forecast
        return [float(np.clip(v + delta, 0.0, 100.0)) for v in forecast]

    def _soc_forecast_for_panel(self, live_soc: Optional[float] = None) -> List[float]:
        """Convert MPC SoC trajectory (0–1 fractions) to panel percent values."""
        data = self.data or {}
        raw = data.get("soc_forecast", [])
        if not raw:
            return [live_soc] if live_soc is not None else []
        values = [float(v) for v in raw]
        if max(values) <= 1.0:
            values = [v * 100.0 for v in values]
        return self._anchor_soc_forecast_at_live(values, live_soc)

    def _history_for_panel(
        self,
        history: List[Dict[str, Any]],
        live_soc: Optional[float],
    ) -> List[Dict[str, Any]]:
        """Append a NOW point at live SoC so plots bridge correctly on restart/reload."""
        if live_soc is None:
            return list(history)
        data = self.data or {}
        result = list(history)
        result.append({
            "t": ha_dt.now().isoformat(),
            "soc": live_soc,
            "power": float(data.get(ATTR_OPTIMAL_POWER, 0.0)),
            "car_connected": self._read_car_connected(),
            "price": self._read_current_price(),
        })
        return result

    def get_panel_state(self) -> Dict[str, Any]:
        data = self.data or {}
        live_soc = self._read_soc()
        live_plugged = self._read_car_connected()
        live_price = self._read_current_price()
        currency = self._get_currency()
        return {
            "soc": live_soc,
            "car_connected": live_plugged,
            "plugged_in": live_plugged,
            "car_reachable": self._is_car_reachable(),
            "price_now": live_price if live_price is not None else data.get("price_forecast", [None])[0] if data.get("price_forecast") else None,
            "currency": currency,
            "optimal_power": data.get(ATTR_OPTIMAL_POWER, 0.0),
            "session_energy": data.get(ATTR_SESSION_ENERGY, 0.0),
            "session_cost": data.get(ATTR_SESSION_COST, 0.0),
            "system_enabled": self._smart_charging_enabled,
            "solve_time_ms": data.get(ATTR_SOLVE_TIME_MS, 0.0),
            "ocp_status": data.get(ATTR_OCP_STATUS, "idle"),
            "departure_time": data.get("departure_time"),
            "target_soc_pct": data.get("target_soc_pct", self._target_soc_pct),
            "min_soc_pct": data.get("min_soc_pct", self._min_soc_pct),
            "car_max_soc_pct": self._car_max_soc_pct,
            "force_charging": data.get("force_charging", False),
            "soc_forecast": self._soc_forecast_for_panel(live_soc),
            "power_forecast": data.get("power_forecast", []),
            "price_forecast": data.get("price_forecast", []),
            "history": self._history_for_panel(data.get("history", list(self._history)), live_soc),
            "plan_start": data.get("plan_start"),
            "update_interval_s": self._update_interval_s,
            "horizon": self._horizon,
            "plot_history_hours": self._plot_history_hours,
            "plot_forecast_hours": self._plot_forecast_hours,
            "battery_capacity_kwh": self._battery_capacity,
            # Effective power (configured max capped by the charger connection
            # type) — what the optimizer actually plans with.
            "max_charge_power_kw": self._effective_max_charge_power(),
            "ev_name": self._ev_name,
            # Advisory mode flags
            "advisory_mode": self.advisory_mode,
            "has_soc_sensor": bool(self._soc_sensor),
            "has_charger_entity": bool(self._charger_entity),
            "has_car_connected_sensor": bool(self._car_connected_sensor),
            "has_price_entity": bool(self._price_entity),
            "manual_soc_set": self._manual_soc_pct is not None,
            "schedules": self.get_schedules(),
            "schedule_skips": list(self._schedule_skips),
            "schedule_skip_dates": list(self._schedule_skip_dates),
            "upcoming_departures": data.get("upcoming_departures", self._resolve_upcoming_departures(ha_dt.now())),
            "today_schedule_occurrences": data.get(
                "today_schedule_occurrences",
                self._schedule_occurrences_for_panel(ha_dt.now()),
            ),
        }

    def get_statistics(self) -> Dict[str, Any]:
        """Return aggregated charging statistics for all panel periods."""
        data = self.data or {}
        history = list(data.get("history", self._history))
        return compute_all_period_stats(
            now=ha_dt.now(),
            history=history,
            daily_rollups=self._daily_stats,
            charge_efficiency=self._charge_efficiency,
            default_dt_s=float(self._update_interval_s),
            currency=self._get_currency(),
            has_price_entity=bool(self._price_entity),
        )
