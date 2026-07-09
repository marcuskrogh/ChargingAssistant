"""Unit tests for panel_state serialization helpers."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

pytestmark = pytest.mark.unit

from tests.support.bootstrap import make_state
from datetime import datetime, timezone

from custom_components.charging_assistant.panel_state import (
    _next_charge_time_label,
    anchor_soc_forecast_at_live,
    build_panel_state,
    history_for_panel,
    soc_forecast_for_panel,
    today_savings,
)

NOW = datetime(2024, 6, 15, 10, 0, 0, tzinfo=timezone.utc)


def test_anchor_soc_forecast_at_live_no_shift_when_close():
    forecast = [50.0, 55.0, 60.0]
    assert anchor_soc_forecast_at_live(forecast, 50.2) == forecast


def test_anchor_soc_forecast_at_live_shifts_and_clips():
    forecast = [40.0, 45.0, 50.0]
    anchored = anchor_soc_forecast_at_live(forecast, 55.0)
    assert anchored == [55.0, 60.0, 65.0]


def test_anchor_soc_forecast_at_live_clips_to_100():
    forecast = [90.0, 95.0]
    anchored = anchor_soc_forecast_at_live(forecast, 98.0)
    assert anchored[0] == 98.0
    assert anchored[1] == 100.0


def test_soc_forecast_for_panel_converts_fractions(coordinator):
    coordinator.data = {"soc_forecast": [0.5, 0.6, 0.7]}
    # Anchors first point at live SoC (55 vs 50) and shifts the trajectory.
    assert soc_forecast_for_panel(coordinator, live_soc=55.0) == [55.0, 65.0, 75.0]


def test_history_for_panel_appends_now_point(coordinator):
    coordinator.data = {"optimal_power": 7.4}
    coordinator._read_car_connected = MagicMock(return_value=True)
    coordinator._read_current_price = MagicMock(return_value=0.15)
    history = [{"t": "2024-06-15T07:00:00+00:00", "soc": 50.0, "power": 0.0}]
    result = history_for_panel(coordinator, history, live_soc=62.0)
    assert len(result) == 2
    assert result[-1]["soc"] == 62.0
    assert result[-1]["power"] == 7.4
    assert result[-1]["car_connected"] is True
    assert result[-1]["price"] == 0.15


def test_build_panel_state_includes_core_fields(coordinator):
    coordinator.data = {
        "soc_forecast": [0.5, 0.55],
        "power_forecast": [7.4, 0.0],
        "price_forecast": [0.12, 0.13],
        "history": [],
        "optimal_power": 7.4,
        "session_energy": 3.0,
        "session_cost": 0.45,
        "ocp_status": "optimal",
        "solve_time_ms": 5.0,
        "plan_start": "2024-06-15T08:00:00+00:00",
    }
    coordinator._read_soc = MagicMock(return_value=52.0)
    coordinator._read_current_price = MagicMock(return_value=0.12)
    coordinator._get_currency = MagicMock(return_value="EUR")
    coordinator._resolve_upcoming_departures = MagicMock(return_value=[])
    coordinator._schedule_occurrences_for_panel = MagicMock(return_value=[])
    coordinator.get_schedules = MagicMock(return_value=[])
    coordinator.get_schedule_skips = MagicMock(return_value=[])
    coordinator.get_schedule_skip_dates = MagicMock(return_value=[])
    coordinator._smart_charging_enabled = True
    coordinator._target_soc_pct = 80.0
    coordinator._min_soc_pct = 20.0
    coordinator._car_max_soc_pct = 100.0
    coordinator._force_charge_until = None
    coordinator._departure_time = None
    coordinator._update_interval_s = 1800
    coordinator._horizon = 12
    coordinator._plot_history_hours = 24.0
    coordinator._plot_forecast_hours = 12.0
    coordinator._battery_capacity = 75.0
    coordinator._effective_max_charge_power = MagicMock(return_value=11.0)
    coordinator._ev_name = "Test EV"
    coordinator._soc_sensor = "sensor.ev_soc"
    coordinator._charger_entity = "switch.ev_charger"
    coordinator._car_connected_sensor = "binary_sensor.car_plugged_in"
    coordinator._price_entity = "sensor.electricity_price"
    coordinator._manual_soc_pct = None
    coordinator._price_forecast = [0.12]
    coordinator._history = []
    coordinator._car_connected = True
    coordinator.hass.states.get.side_effect = lambda entity_id: {
        "binary_sensor.car_plugged_in": make_state("binary_sensor.car_plugged_in", "on"),
        "sensor.ev_soc": make_state("sensor.ev_soc", "52"),
        "sensor.electricity_price": make_state("sensor.electricity_price", "0.12"),
        "switch.ev_charger": make_state("switch.ev_charger", "on"),
    }.get(entity_id)

    state = build_panel_state(coordinator)
    assert state["soc"] == 52.0
    assert state["car_connected"] is True
    assert state["plug_status"]["label"] == "Plugged in"
    assert state["location_status"]["label"] == "At charger"
    assert state["activity_status"]["label"] == "Charging"
    assert state["currency"] == "EUR"
    assert state["optimal_power"] == 7.4
    assert state["soc_forecast"][0] == 52.0
    assert state["soc_forecast"][1] == pytest.approx(57.0)
    assert state["ev_name"] == "Test EV"
    assert state["has_price_entity"] is True


def test_today_savings_none_without_price_entity(coordinator):
    coordinator._price_entity = ""
    coordinator._update_interval_s = 1800
    coordinator._price_forecast = [0.12]
    coordinator._session_energy_kwh = 1.0
    coordinator._session_cost = 0.1
    data = {
        "power_forecast": [3.6],
        "price_forecast": [0.10],
        "session_energy": 1.0,
        "session_cost": 0.1,
    }
    assert today_savings(coordinator, data) is None


def test_today_savings_with_price_entity(coordinator):
    coordinator._price_entity = "sensor.electricity_price"
    coordinator._update_interval_s = 1800
    coordinator._price_forecast = [0.10, 0.12]
    coordinator._session_energy_kwh = 2.0
    coordinator._session_cost = 0.30
    data = {
        "power_forecast": [3.6, 0.0],
        "price_forecast": [0.10, 0.12],
        "session_energy": 2.0,
        "session_cost": 0.30,
        "plan_start": NOW.isoformat(),
    }
    savings = today_savings(coordinator, data)
    assert savings is not None
    assert savings >= 0.0


def test_next_charge_time_label_empty_forecast_returns_none():
    assert (
        _next_charge_time_label([], plan_start=None, update_interval_s=1800.0, now=NOW)
        is None
    )


def test_next_charge_time_label_skips_zero_power_slots():
    label = _next_charge_time_label(
        [0.0, 0.0, 7.4, 0.0],
        plan_start="2024-06-15T08:00:00+00:00",
        update_interval_s=1800.0,
        now=NOW,
    )
    assert label == "09:00"


def test_next_charge_time_label_parses_plan_start():
    label = _next_charge_time_label(
        [7.4],
        plan_start="2024-06-15T14:30:00+00:00",
        update_interval_s=3600.0,
        now=NOW,
    )
    assert label == "14:30"


def test_next_charge_time_label_falls_back_to_now_on_bad_plan_start():
    label = _next_charge_time_label(
        [7.4],
        plan_start="not-a-timestamp",
        update_interval_s=1800.0,
        now=NOW,
    )
    assert label == "10:00"
