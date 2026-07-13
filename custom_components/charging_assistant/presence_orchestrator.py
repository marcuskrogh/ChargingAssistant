"""Presence logging, model training, and learned-schedule suggestions."""
from __future__ import annotations

import logging
from typing import Any, Callable, Dict, List, Optional

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import (
    async_track_state_change_event,
    async_track_time_change,
)
from homeassistant.util import dt as ha_dt

from .const import LEARNING_MIN_COVERAGE, LEARNING_MIN_DAYS, LEARNING_TRAIN_HOUR, LEARNING_TRAIN_MINUTE
from .presence_log import PresenceLog, PresenceModelStore
from .schedule_learner import MODEL_VERSION, suggest_schedules, train_model
from .time_utils import parse_iso_timestamp

_LOGGER = logging.getLogger(__name__)

__all__ = ("PresenceOrchestrator",)


class PresenceOrchestrator:
    """Self-learning schedule prediction: event log, nightly training, panel payload."""

    def __init__(
        self,
        hass: HomeAssistant,
        entry_id: str,
        *,
        car_connected_sensor: str = "",
        target_soc_pct: float = 80.0,
        read_presence_sample: Optional[Callable[[], Optional[bool]]] = None,
    ) -> None:
        self.hass = hass
        self.car_connected_sensor = car_connected_sensor
        self._target_soc_pct = target_soc_pct
        self._read_presence_sample = read_presence_sample
        self._presence_log = PresenceLog(hass, entry_id)
        self._presence_model_store = PresenceModelStore(hass, entry_id)
        self._presence_model: Optional[Dict[str, Any]] = None
        self._unsub_presence_sensor: Optional[Callable[[], None]] = None
        self._unsub_presence_heartbeat: Optional[Callable[[], None]] = None
        self._unsub_nightly_training: Optional[Callable[[], None]] = None

    @property
    def log(self) -> PresenceLog:
        return self._presence_log

    @property
    def model_store(self) -> PresenceModelStore:
        return self._presence_model_store

    @property
    def model(self) -> Optional[Dict[str, Any]]:
        return self._presence_model

    @model.setter
    def model(self, value: Optional[Dict[str, Any]]) -> None:
        self._presence_model = value

    def update_target_soc_pct(self, target_soc_pct: float) -> None:
        self._target_soc_pct = target_soc_pct

    def update_car_connected_sensor(self, car_connected_sensor: str) -> None:
        self.car_connected_sensor = car_connected_sensor

    def set_read_presence_sample(
        self, read_presence_sample: Callable[[], Optional[bool]],
    ) -> None:
        self._read_presence_sample = read_presence_sample

    async def async_load(self) -> None:
        await self._presence_log.async_load()
        self._presence_model = await self._presence_model_store.async_load()

    async def async_save_now(self) -> None:
        await self._presence_log.async_save_now()

    def setup_listeners(self) -> None:
        self._async_setup_presence_listener()
        self._async_setup_presence_heartbeat()
        self._async_setup_nightly_training()

    def shutdown_listeners(self) -> None:
        if self._unsub_presence_sensor:
            self._unsub_presence_sensor()
            self._unsub_presence_sensor = None
        if self._unsub_presence_heartbeat:
            self._unsub_presence_heartbeat()
            self._unsub_presence_heartbeat = None
        if self._unsub_nightly_training:
            self._unsub_nightly_training()
            self._unsub_nightly_training = None

    def _async_setup_presence_listener(self) -> None:
        """Record plugged-in transitions the moment the sensor flips."""
        if self._unsub_presence_sensor:
            self._unsub_presence_sensor()
            self._unsub_presence_sensor = None

        if not self.car_connected_sensor:
            return

        @callback
        def _on_plugged_changed(event) -> None:
            new_state = event.data.get("new_state")
            if new_state is None or new_state.state in ("unknown", "unavailable"):
                return
            self._presence_log.record(new_state.state == "on", ha_dt.now())

        self._unsub_presence_sensor = async_track_state_change_event(
            self.hass,
            [self.car_connected_sensor],
            _on_plugged_changed,
        )

    def _async_setup_presence_heartbeat(self) -> None:
        """Sample the plugged-in state on the locked quarter-hour grid."""
        if self._unsub_presence_heartbeat:
            return

        @callback
        def _on_presence_heartbeat(_now) -> None:
            if self._read_presence_sample is None:
                return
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

    async def async_train_presence_model_if_stale(self, max_age_hours: float = 24.0) -> None:
        """Train at startup when the persisted model is missing or outdated."""
        model = self._presence_model
        if model and model.get("version") == MODEL_VERSION:
            trained_at = parse_iso_timestamp(model.get("trained_at"))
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
            "available": bool(self.car_connected_sensor),
            "model": model,
            "suggestions": suggestions,
            "log": self._presence_log.stats(ha_dt.now()),
            "min_days": LEARNING_MIN_DAYS,
            "min_coverage": LEARNING_MIN_COVERAGE,
        }
