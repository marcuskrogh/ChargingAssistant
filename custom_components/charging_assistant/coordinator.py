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
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from homeassistant.util import dt as ha_dt

from .config_persistence import persist_entry_fields
from .config_runtime import apply_config_updates, build_config_snapshot, build_entity_io_kwargs
from .const import (
    ATTR_CAR_CONNECTED,
    ATTR_OCP_STATUS,
    ATTR_OPTIMAL_POWER,
    ATTR_SESSION_COST,
    ATTR_SESSION_ENERGY,
    ATTR_SOC,
    ATTR_SOLVE_TIME_MS,
    ATTR_SYSTEM_ENABLED,
    CONF_BATTERY_CAPACITY,
    CONF_CAR_CONNECTED_SENSOR,
    CONF_AT_HOME_SENSOR,
    CONF_CAR_LINK_SOURCE,
    CONF_CAR_ONLINE_SENSOR,
    CONF_CAR_TELEMETRY_LINK_SENSOR,
    CONF_CAR_TELEMETRY_STALE_SECONDS,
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
    CONF_CHARGE_LIMIT_ENTITY,
    CONF_MIN_SOC,
    CONF_PERSISTED_SCHEDULES,
    CONF_PERSISTED_SKIP_DATES,
    CONF_PERSISTED_SCHEDULE_SKIPS,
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
    DEFAULT_CAR_TELEMETRY_STALE_SECONDS,
    DEFAULT_TARGET_SOC,
    DEFAULT_UPDATE_INTERVAL,
    history_buffer_size,
    normalize_charger_type,
)
from .battery_model import BatteryModel
from .controller import EVChargingController, MPCConfig, MPCSolution
from .electricity_price import build_price_forecast
from .entity_io import EntityIO
from .history_store import PlotHistoryStore
from .presence_orchestrator import PresenceOrchestrator
from .schedule_store import ScheduleStore
from .statistics import (
    compute_all_period_stats,
    compute_month_comparison,
    local_date_str,
    merge_daily_rollups,
    rollup_history_to_daily,
)
from .statistics_store import DailyStatisticsStore, update_current_month_rollup
from .schedule_engine import (
    ScheduleEngineConfig,
    compute_availability as engine_compute_availability,
    compute_departure_constraints as engine_compute_departure_constraints,
    resolve_upcoming_departures as engine_resolve_upcoming_departures,
)
from .schedule_model import schedule_occurrences
from .panel_state import build_panel_state
from .time_utils import floor_to_grid, parse_iso_timestamp

_LOGGER = logging.getLogger(__name__)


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
        self._at_home_sensor: str = str(_get(CONF_AT_HOME_SENSOR, ""))
        self._car_telemetry_link_sensor: str = str(
            _get(CONF_CAR_TELEMETRY_LINK_SENSOR, "")
            or _get(CONF_CAR_LINK_SOURCE, "")
            or _get(CONF_CAR_ONLINE_SENSOR, "")
        )
        self._car_telemetry_stale_seconds: int = int(
            _get(CONF_CAR_TELEMETRY_STALE_SECONDS, DEFAULT_CAR_TELEMETRY_STALE_SECONDS)
        )
        self._price_entity: str = str(_get(CONF_PRICE_ENTITY, ""))
        self._price_net_tariff: float = float(_get(CONF_PRICE_NET_TARIFF, DEFAULT_PRICE_NET_TARIFF))
        self._price_spot_surcharge: float = float(_get(CONF_PRICE_SPOT_SURCHARGE, DEFAULT_PRICE_SPOT_SURCHARGE))
        self._currency: str = str(_get(CONF_CURRENCY, DEFAULT_CURRENCY) or "")
        self._battery_capacity: float = float(_get(CONF_BATTERY_CAPACITY, DEFAULT_BATTERY_CAPACITY))
        self._max_charge_power: float = float(_get(CONF_MAX_CHARGE_POWER, DEFAULT_MAX_CHARGE_POWER))
        self._min_charge_power: float = float(_get(CONF_MIN_CHARGE_POWER, DEFAULT_MIN_CHARGE_POWER))
        self._charge_efficiency: float = float(_get(CONF_CHARGE_EFFICIENCY, DEFAULT_CHARGE_EFFICIENCY))
        self._charger_type: str = normalize_charger_type(
            _get(CONF_CHARGER_TYPE, DEFAULT_CHARGER_TYPE),
            self._max_charge_power,
        )
        self._horizon: int = int(_get(CONF_HORIZON, DEFAULT_HORIZON))
        self._update_interval_s: int = int(_get(CONF_UPDATE_INTERVAL, DEFAULT_UPDATE_INTERVAL))
        self._departure_penalty: float = float(_get(CONF_DEPARTURE_PENALTY, DEFAULT_DEPARTURE_PENALTY))
        self._time_penalty: float = float(_get(CONF_TIME_PENALTY, DEFAULT_TIME_PENALTY))
        self._grid_limit: float = float(_get(CONF_GRID_LIMIT, DEFAULT_GRID_LIMIT))
        self._target_soc_pct: float = float(_get(CONF_TARGET_SOC, DEFAULT_TARGET_SOC))
        self._min_soc_pct: float = float(_get(CONF_MIN_SOC, DEFAULT_MIN_SOC))
        self._car_max_soc_pct: float = float(_get(CONF_CAR_MAX_SOC, DEFAULT_CAR_MAX_SOC))
        self._charge_limit_entity: str = str(_get(CONF_CHARGE_LIMIT_ENTITY, "") or "").strip()
        self._smart_charging_enabled: bool = bool(_get(CONF_SMART_CHARGING_ENABLED, DEFAULT_SMART_CHARGING_ENABLED))
        self._schedule_store = ScheduleStore.from_entry_data(_get)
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
        self._history_buffer_size = history_buffer_size(float(self._update_interval_s))
        self._history: deque = deque(maxlen=self._history_buffer_size)
        self._history_store = PlotHistoryStore(hass, entry.entry_id)
        self._entities = EntityIO(
            hass,
            soc_sensor=self._soc_sensor,
            car_connected_sensor=self._car_connected_sensor,
            at_home_sensor=self._at_home_sensor,
            car_telemetry_link_sensor=self._car_telemetry_link_sensor,
            charger_entity=self._charger_entity,
            charge_limit_entity=self._charge_limit_entity,
            price_entity=self._price_entity,
            price_net_tariff=self._price_net_tariff,
            price_spot_surcharge=self._price_spot_surcharge,
            max_charge_power=self._max_charge_power,
            currency=self._currency,
        )
        self._daily_stats: Dict[str, Dict[str, Any]] = {}
        self._monthly_stats: Dict[str, Dict[str, Any]] = {}
        self._statistics_store = DailyStatisticsStore(hass, entry.entry_id)
        self._unsub_price_entity: Optional[Callable[[], None]] = None
        self._unsub_car_link_source: Optional[Callable[[], None]] = None
        self._unsub_car_connected_sensor: Optional[Callable[[], None]] = None
        self._unsub_charge_limit: Optional[Callable[[], None]] = None

        # Self-learning schedule prediction: long-horizon plugged-in log plus
        # the nightly-trained weekly presence model.
        self._presence = PresenceOrchestrator(
            hass,
            entry.entry_id,
            car_connected_sensor=self._car_connected_sensor,
            target_soc_pct=self._target_soc_pct,
        )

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
        if self._schedule_store.needs_persist_migration:
            self._persist_entry_state()
        self._presence.set_read_presence_sample(self._read_presence_sample)

    def _ensure_history_buffer_size(self) -> None:
        """Resize the in-memory history deque when the update interval changes."""
        capacity = history_buffer_size(float(self._update_interval_s))
        if capacity == self._history_buffer_size and self._history.maxlen == capacity:
            return
        self._history_buffer_size = capacity
        self._history = deque(self._history, maxlen=capacity)

    # ------------------------------------------------------------------

    @property
    def advisory_mode(self) -> bool:
        """True when no charger entity is configured — MPC runs but no hardware is controlled."""
        return not bool(self._charger_entity)

    # Backward-compatible aliases used by tests and panel_state.
    @property
    def _schedules(self) -> List[Dict]:
        return self._schedule_store.schedules

    @_schedules.setter
    def _schedules(self, value: List[Dict]) -> None:
        self._schedule_store.schedules = value

    @property
    def _schedule_skips(self) -> List[Dict]:
        return self._schedule_store.schedule_skips

    @_schedule_skips.setter
    def _schedule_skips(self, value: List[Dict]) -> None:
        self._schedule_store.schedule_skips = value

    @property
    def _schedule_skip_dates(self) -> List[str]:
        return self._schedule_store.schedule_skip_dates

    @_schedule_skip_dates.setter
    def _schedule_skip_dates(self, value: List[str]) -> None:
        self._schedule_store.schedule_skip_dates = value

    @property
    def _schedule_overrides(self) -> List[Dict]:
        return self._schedule_store.schedule_overrides

    @_schedule_overrides.setter
    def _schedule_overrides(self, value: List[Dict]) -> None:
        self._schedule_store.schedule_overrides = value

    @property
    def _presence_log(self):
        return self._presence.log

    @property
    def _presence_model_store(self):
        return self._presence.model_store

    @property
    def _presence_model(self) -> Optional[Dict[str, Any]]:
        return self._presence.model

    @_presence_model.setter
    def _presence_model(self, value: Optional[Dict[str, Any]]) -> None:
        self._presence.model = value

    # ------------------------------------------------------------------
    # Entity listeners
    # ------------------------------------------------------------------

    async def async_load_persisted_state(self) -> None:
        """Restore plot history from HA storage before the first coordinator refresh."""
        loaded = await self._history_store.async_load(maxlen=self._history_buffer_size)
        if loaded:
            self._history = deque(loaded, maxlen=self._history_buffer_size)
            # The SoC sensor may not be available yet at construction time (e.g. on a
            # full Home Assistant restart, before other integrations have loaded). In
            # that case fall back to the last persisted reading instead of the 50 %
            # placeholder, so the first post-restart history point continues the trend
            # rather than dropping to a false midpoint.
            if not self._soc_seeded_from_sensor:
                last_soc = loaded[-1].get("soc")
                if isinstance(last_soc, (int, float)):
                    self._current_soc_pct = float(last_soc)
        await self._presence.async_load()
        self._daily_stats, self._monthly_stats = await self._statistics_store.async_load()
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
            self._monthly_stats = update_current_month_rollup(
                self._daily_stats, self._monthly_stats, now=now,
            )
            self._statistics_store.async_schedule_save(self._daily_stats, self._monthly_stats)

    def _update_daily_statistics(self, now: datetime) -> None:
        """Refresh rollups from the history buffer and persist completed days."""
        today = local_date_str(now)
        from_history = rollup_history_to_daily(
            list(self._history),
            charge_efficiency=self._charge_efficiency,
            default_dt_s=float(self._update_interval_s),
            exclude_dates=set(),
        )
        dirty = False
        if today in from_history:
            self._daily_stats[today] = from_history[today]
            dirty = True
        for date, bucket in from_history.items():
            if date == today or date in self._daily_stats:
                continue
            self._daily_stats[date] = bucket
            dirty = True
        if dirty:
            self._monthly_stats = update_current_month_rollup(
                self._daily_stats, self._monthly_stats, now=now,
            )
            self._statistics_store.async_schedule_save(self._daily_stats, self._monthly_stats)

    async def async_save_persisted_state(self) -> None:
        """Flush runtime and store-backed state (called on integration unload)."""
        self._persist_entry_state()
        await self._history_store.async_save_now(list(self._history))
        await self._presence.async_save_now()
        await self._statistics_store.async_save_now(self._daily_stats, self._monthly_stats)

    async def async_setup_listeners(self) -> None:
        """Register entity listeners so late-loading integrations are picked up."""
        self._async_setup_price_entity_listener()
        self._async_setup_car_link_source_listener()
        self._async_setup_car_connected_listener()
        self._async_setup_charge_limit_listener()
        self._presence.setup_listeners()

    def async_shutdown_listeners(self) -> None:
        """Remove entity listeners on unload."""
        if self._unsub_price_entity:
            self._unsub_price_entity()
            self._unsub_price_entity = None
        if self._unsub_car_link_source:
            self._unsub_car_link_source()
            self._unsub_car_link_source = None
        if self._unsub_car_connected_sensor:
            self._unsub_car_connected_sensor()
            self._unsub_car_connected_sensor = None
        if self._unsub_charge_limit:
            self._unsub_charge_limit()
            self._unsub_charge_limit = None
        self._presence.shutdown_listeners()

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

    def _async_setup_car_link_source_listener(self) -> None:
        """Refresh derived car-link entities when link inputs change."""
        if self._unsub_car_link_source:
            self._unsub_car_link_source()
            self._unsub_car_link_source = None

        tracked: List[str] = []
        if self._car_telemetry_link_sensor:
            tracked.append(self._car_telemetry_link_sensor)
        elif self._soc_sensor:
            tracked.append(self._soc_sensor)
        if not tracked:
            return

        @callback
        def _on_car_link_inputs_changed(event) -> None:
            self.async_update_listeners()

        self._unsub_car_link_source = async_track_state_change_event(
            self.hass,
            tracked,
            _on_car_link_inputs_changed,
        )

    def _async_setup_car_connected_listener(self) -> None:
        """React immediately when the car is plugged in or unplugged."""
        if self._unsub_car_connected_sensor:
            self._unsub_car_connected_sensor()
            self._unsub_car_connected_sensor = None

        if not self._car_connected_sensor:
            return

        @callback
        def _on_car_connected_changed(event) -> None:
            new_state = event.data.get("new_state")
            if new_state is None or new_state.state in ("unknown", "unavailable"):
                return
            if new_state.state == "on":
                self.hass.async_create_task(self.async_refresh())
            else:
                self.hass.async_create_task(self._async_handle_car_disconnected())

        self._unsub_car_connected_sensor = async_track_state_change_event(
            self.hass,
            [self._car_connected_sensor],
            _on_car_connected_changed,
        )

    def _async_setup_charge_limit_listener(self) -> None:
        """Replan when the car reports a new charge limit.

        The planner keeps the old ceiling until the entity state shows the
        value we wrote. ESPHome/BLE often publishes that state after the
        service call returns, so this listener is what lifts the cap without
        waiting for the next interval.
        """
        if self._unsub_charge_limit:
            self._unsub_charge_limit()
            self._unsub_charge_limit = None

        if not self._charge_limit_entity:
            return

        @callback
        def _on_charge_limit_changed(event) -> None:
            new_state = event.data.get("new_state")
            if new_state is None or new_state.state in ("unknown", "unavailable"):
                return
            self.hass.async_create_task(self.async_refresh())

        self._unsub_charge_limit = async_track_state_change_event(
            self.hass,
            [self._charge_limit_entity],
            _on_charge_limit_changed,
        )

    async def _async_handle_car_disconnected(self) -> None:
        """Stop charging immediately when the cable is unplugged."""
        self._car_connected = False
        await self._apply_charging_power(0.0)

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
        """Configured max charging power, capped at the wallbox circuit rating
        (16 A = 11 kW, 32 A = 22 kW)."""
        cap = CHARGER_TYPE_MAX_POWER_KW.get(
            self._charger_type, CHARGER_TYPE_MAX_POWER_KW[DEFAULT_CHARGER_TYPE]
        )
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

    def _charge_limit_command_pct(self, now: datetime, grid_start: datetime) -> float:
        """SoC percent to write on the car, capped by the configured ceiling.

        The car's charge limit is a ceiling for the whole plugged-in session,
        so the command is the highest SoC the current horizon asks for — the
        default target, a manual departure, or a one-off/override that is
        higher — and never above ``car_max_soc``.
        """
        ceiling = float(self._car_max_soc_pct)
        best = float(self._target_soc_pct)
        if self._smart_charging_enabled:
            constraints, _cleared = engine_compute_departure_constraints(
                self._schedule_engine_config(),
                now,
                grid_start,
                self._departure_time,
            )
            for _step, fraction in constraints:
                best = max(best, float(fraction) * 100.0)
        return float(min(max(best, 0.0), ceiling))

    def _planner_soc_max_fraction(self, reachable_pct: Optional[float]) -> float:
        """Planner ceiling. No charge-limit entity keeps ``car_max_soc``."""
        ceiling = float(self._car_max_soc_pct) / 100.0
        if reachable_pct is None:
            return ceiling
        return min(ceiling, max(0.0, float(reachable_pct)) / 100.0)

    async def _sync_car_charge_limit(
        self,
        now: datetime,
        grid_start: datetime,
    ) -> Optional[float]:
        return await self._entities.sync_charge_limit(
            self._charge_limit_command_pct(now, grid_start),
            plugged_in=self._car_connected,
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
        grid_start = floor_to_grid(now, dt_s)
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

        # 3. Align the car's own charge limit, then plan only as high as the
        #    limit the car currently reports. Unset entity: identical to before.
        reachable_pct = await self._sync_car_charge_limit(now, grid_start)
        soc_max = self._planner_soc_max_fraction(reachable_pct)
        self._battery.soc_max = soc_max
        limit_tightened = soc_max < (self._car_max_soc_pct / 100.0) - 1e-6

        # 4. Check force-charge override (only when plugged in)
        force_charging = (
            self._car_connected
            and self._force_charge_until is not None
            and now < self._force_charge_until
        )

        # 5. Compute optimal charging power (applied to hardware)
        optimal_power_kw: float = 0.0

        if self._car_connected and force_charging:
            optimal_power_kw = self._max_charge_power
        elif self._smart_charging_enabled:
            departure_constraints = self._compute_departure_constraints(now, grid_start)
            avail = self._compute_availability(now, grid_start)
            target_soc = self._target_soc_pct / 100.0
            if limit_tightened:
                target_soc = min(target_soc, soc_max)
                departure_constraints = [
                    (step, min(float(target), soc_max))
                    for step, target in departure_constraints
                ]

            try:
                solution = self._controller.solve(
                    soc_current=self._battery.soc,
                    battery_model=self._battery,
                    prices=self._price_forecast,
                    availability=avail,
                    target_soc=target_soc,
                    soc_min=self._min_soc_pct / 100.0,
                    soc_max=soc_max,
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
            # Dumb mode: charge at max until the active goal. A configured
            # charge-limit entity that still reports a lower ceiling holds
            # the goal down until that write is visible on the entity.
            goal_pct = float(self._target_soc_pct)
            if reachable_pct is not None:
                goal_pct = min(goal_pct, float(reachable_pct), float(self._car_max_soc_pct))
            if self._current_soc_pct < (goal_pct - 0.5):
                optimal_power_kw = self._max_charge_power
            else:
                optimal_power_kw = 0.0

        # 6. Apply charging command (no-op in advisory mode)
        applied_power_kw = (
            self._entities.effective_charging_power(optimal_power_kw)
            if self._car_connected
            else 0.0
        )
        await self._apply_charging_power(applied_power_kw)
        if self._car_connected and applied_power_kw > 0:
            # Track session energy and cost over the actual elapsed duration
            # until the next grid boundary (may be shorter than a full
            # interval right after an off-grid restart).
            dt_h = first_step_seconds / 3600.0
            self._session_energy_kwh += applied_power_kw * dt_h * self._charge_efficiency
            if self._current_price is not None:
                self._session_cost += applied_power_kw * dt_h * self._current_price

        # 7. Store history point
        self._history.append({
            "t": now.isoformat(),
            "soc": self._current_soc_pct,
            "power": applied_power_kw,
            "car_connected": self._car_connected,
            "price": self._current_price,
        })
        self._history_store.async_schedule_save(list(self._history))
        self._update_daily_statistics(now)

        return self._build_data_dict(applied_power_kw, now, grid_start)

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
            "power_forecast": self._entities.binarize_power_schedule(
                sol.optimal_power_kw if sol else []
            ),
            "price_forecast": self._price_forecast,
            "history": list(self._history),
            "upcoming_departures": upcoming,
            "today_schedule_occurrences": schedule_occs,
            "plan_start": (grid_start or now).isoformat(),
        }

    # ------------------------------------------------------------------
    # HA entity reads/writes (delegated to entity_io)
    # ------------------------------------------------------------------

    def _read_soc(self) -> float:
        return self._entities.read_soc(
            current_soc_pct=self._current_soc_pct,
            manual_soc_pct=self._manual_soc_pct,
        )

    def _read_car_connected(self) -> bool:
        return self._entities.read_car_connected(last_known=self._car_connected)

    def _read_presence_sample(self) -> Optional[bool]:
        return self._entities.read_presence_sample()

    async def _apply_charging_power(self, power_kw: float) -> None:
        await self._entities.apply_charging_power(power_kw)

    def _read_current_price(self) -> Optional[float]:
        return self._entities.read_current_price(
            price_forecast=self._price_forecast,
            current_price=self._current_price,
        )

    def _get_currency(self) -> str:
        return self._entities.get_currency()

    # ------------------------------------------------------------------
    # Departure helpers (delegated to schedule_engine)
    # ------------------------------------------------------------------

    def _schedule_engine_config(self) -> ScheduleEngineConfig:
        return ScheduleEngineConfig(
            schedules=self._schedules,
            schedule_skips=self._schedule_skips,
            schedule_skip_dates=self._schedule_skip_dates,
            schedule_overrides=self._schedule_overrides,
            target_soc_pct=self._target_soc_pct,
            min_soc_pct=self._min_soc_pct,
            horizon=self._horizon,
            update_interval_s=self._update_interval_s,
            car_connected=self._car_connected,
        )

    def _clear_manual_departure_if_needed(self, cleared: bool) -> None:
        if cleared and self._departure_time is not None:
            self._departure_time = None
            self._persist_entry_state()

    def _compute_departure_constraints(
        self, now: datetime, grid_start: Optional[datetime] = None,
    ) -> List[Tuple[int, float]]:
        constraints, cleared = engine_compute_departure_constraints(
            self._schedule_engine_config(),
            now,
            grid_start,
            self._departure_time,
        )
        self._clear_manual_departure_if_needed(cleared)
        return constraints

    def _resolve_upcoming_departures(self, now: datetime) -> List[Dict[str, Any]]:
        return engine_resolve_upcoming_departures(
            self._schedule_engine_config(),
            now,
            self._departure_time,
        )

    def _schedule_occurrences_for_panel(self, now: datetime) -> List[Dict[str, Any]]:
        """Expanded schedule occurrences for today through 7 days ahead."""
        result: List[Dict[str, Any]] = []
        overrides = self._schedule_overrides
        for sched in self._schedules:
            result.extend(schedule_occurrences(sched, now, 7, overrides))
        result.sort(key=lambda x: (x.get("date", ""), x.get("schedule_id", "")))
        return result

    def _compute_availability(
        self, now: datetime, grid_start: Optional[datetime] = None,
    ) -> List[bool]:
        return engine_compute_availability(
            self._schedule_engine_config(), now, grid_start,
        )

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
        self._persist_entry_state()

    def get_schedules(self) -> List[Dict]:
        return self._schedule_store.get_schedules()

    def get_schedule_skips(self) -> List[Dict]:
        return self._schedule_store.get_schedule_skips()

    def get_schedule_skip_dates(self) -> List[str]:
        return self._schedule_store.get_schedule_skip_dates()

    def get_schedule_overrides(self) -> List[Dict]:
        return self._schedule_store.get_schedule_overrides()

    def save_schedules(self, schedules: List[Dict]) -> None:
        self._schedule_store.save_schedules(schedules)
        self._persist_entry_state()

    def skip_schedule_for_date(self, date_str: str) -> None:
        self._schedule_store.skip_schedule_for_date(date_str)
        self._persist_entry_state()

    def resume_schedule_for_date(self, date_str: str) -> None:
        self._schedule_store.resume_schedule_for_date(date_str)
        self._persist_entry_state()

    def skip_schedule_occurrence(self, schedule_id: str, date_str: str) -> None:
        if self._schedule_store.skip_schedule_occurrence(schedule_id, date_str):
            self._persist_entry_state()

    def resume_schedule_occurrence(self, schedule_id: str, date_str: str) -> None:
        if self._schedule_store.resume_schedule_occurrence(schedule_id, date_str):
            self._persist_entry_state()

    def set_schedule_occurrence_override(self, override: Dict[str, Any]) -> None:
        self._schedule_store.set_schedule_occurrence_override(override)
        self._persist_entry_state()

    def clear_schedule_occurrence_override(self, schedule_id: str, date_str: str) -> None:
        if self._schedule_store.clear_schedule_occurrence_override(schedule_id, date_str):
            self._persist_entry_state()

    # ------------------------------------------------------------------
    # Self-learning schedule prediction (delegated to presence_orchestrator)
    # ------------------------------------------------------------------

    async def async_train_presence_model_if_stale(self, max_age_hours: float = 24.0) -> None:
        await self._presence.async_train_presence_model_if_stale(max_age_hours)

    async def async_train_presence_model(self) -> Dict[str, Any]:
        return await self._presence.async_train_presence_model()

    def get_learned_schedule(self) -> Dict[str, Any]:
        self._presence.update_target_soc_pct(self._target_soc_pct)
        return self._presence.get_learned_schedule()

    def _persist_entry_state(self) -> None:
        """Write schedules and runtime UI state back to the config entry."""
        persist_entry_fields(self.hass, self._entry, {
            **self._schedule_store.persist_fields(),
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

    def get_config(self) -> Dict[str, Any]:
        return build_config_snapshot(self)

    def update_config(self, updates: Dict[str, Any]) -> None:
        effects = apply_config_updates(self, updates)

        if effects.rebuild_battery:
            self._battery = self._build_battery()
        else:
            self._battery.soc_max = self._car_max_soc_pct / 100.0

        if effects.reschedule_interval:
            self.update_interval = timedelta(seconds=self._update_interval_s)
            self._ensure_history_buffer_size()

        if effects.rebind_price_listener:
            self._async_setup_price_entity_listener()

        if effects.rebind_car_link_listener:
            self._async_setup_car_link_source_listener()

        if effects.rebind_charge_limit_listener:
            self._async_setup_charge_limit_listener()

        if effects.rebind_presence_listener:
            self._presence.update_car_connected_sensor(self._car_connected_sensor)
            self._presence.setup_listeners()
            self._async_setup_car_connected_listener()

        self._controller.update_config(
            horizon=self._horizon,
            departure_penalty=self._departure_penalty,
            grid_limit_kw=self._grid_limit,
            time_penalty=self._time_penalty,
        )

        self._presence.update_target_soc_pct(self._target_soc_pct)
        self._entities.update_config(**build_entity_io_kwargs(self))

    def get_panel_state(self) -> Dict[str, Any]:
        """Return the panel-facing coordinator snapshot."""
        return build_panel_state(self)

    def get_statistics(self) -> Dict[str, Any]:
        """Return aggregated charging statistics for all panel periods."""
        data = self.data or {}
        history = list(data.get("history", self._history))
        return compute_all_period_stats(
            now=ha_dt.now(),
            history=history,
            daily_rollups=self._daily_stats,
            monthly_rollups=self._monthly_stats,
            charge_efficiency=self._charge_efficiency,
            default_dt_s=float(self._update_interval_s),
            currency=self._get_currency(),
            has_price_entity=bool(self._price_entity),
        )

    def get_month_comparison(self, months: List[str]) -> Dict[str, Any]:
        """Return month-over-month comparison stats for the panel."""
        return compute_month_comparison(
            months,
            now=ha_dt.now(),
            daily_rollups=self._daily_stats,
            monthly_rollups=self._monthly_stats,
        )
