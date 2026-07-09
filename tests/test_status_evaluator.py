"""Unit tests for qualified system status evaluation."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.status_evaluator import (
    build_status_snapshot,
    evaluate_activity_status,
    evaluate_location_status,
    evaluate_plug_status,
    evaluate_telemetry_status,
)


def _entities(
    *,
    car_connected_sensor: str = "binary_sensor.plug",
    at_home_sensor: str = "",
    car_telemetry_link_sensor: str = "",
    soc_sensor: str = "sensor.ev_soc",
    charger_entity: str = "",
    states: dict | None = None,
):
    hass = MagicMock()
    store = states or {}

    def _get(entity_id):
        return store.get(entity_id)

    hass.states.get = MagicMock(side_effect=_get)

    from custom_components.charging_assistant.entity_io import EntityIO

    return EntityIO(
        hass,
        soc_sensor=soc_sensor,
        car_connected_sensor=car_connected_sensor,
        at_home_sensor=at_home_sensor,
        car_telemetry_link_sensor=car_telemetry_link_sensor,
        charger_entity=charger_entity,
    )


def _state(entity_id: str, state: str, *, last_updated: datetime | None = None, unit: str = ""):
    mock = MagicMock(entity_id=entity_id, state=state, attributes={})
    if unit:
        mock.attributes = {"unit_of_measurement": unit}
    mock.last_updated = last_updated
    mock.last_changed = last_updated
    return mock


def test_plug_status_reads_sensor():
    entities = _entities(states={"binary_sensor.plug": _state("binary_sensor.plug", "on")})
    plug = evaluate_plug_status(entities, last_known=False)
    assert plug.connected is True
    assert plug.known is True
    assert plug.source == "sensor"


def test_plug_status_assumed_without_sensor():
    entities = _entities(car_connected_sensor="", soc_sensor="")
    plug = evaluate_plug_status(entities, last_known=False)
    assert plug.connected is True
    assert plug.known is False
    assert plug.source == "assumed"


def test_location_at_home_when_unplugged():
    now = datetime.now(timezone.utc)
    entities = _entities(
        at_home_sensor="device_tracker.ev",
        states={
            "binary_sensor.plug": _state("binary_sensor.plug", "off"),
            "device_tracker.ev": _state("device_tracker.ev", "home"),
        },
    )
    location = evaluate_location_status(
        entities,
        plugged_in=False,
        plugged_known=True,
    )
    assert location.at_charger is False
    assert location.at_home is True
    assert location.label == "At home"


def test_telemetry_stale_soc_is_offline():
    now = datetime.now(timezone.utc)
    stale = now - timedelta(hours=2)
    entities = _entities(
        states={"sensor.ev_soc": _state("sensor.ev_soc", "72", last_updated=stale)}
    )
    telemetry = evaluate_telemetry_status(
        entities,
        manual_soc_pct=None,
        now=now,
        stale_seconds=1800,
    )
    assert telemetry.online is False
    assert telemetry.source == "soc_stale"


def test_telemetry_fresh_soc_is_online():
    now = datetime.now(timezone.utc)
    fresh = now - timedelta(minutes=5)
    entities = _entities(
        states={"sensor.ev_soc": _state("sensor.ev_soc", "72", last_updated=fresh)}
    )
    telemetry = evaluate_telemetry_status(
        entities,
        manual_soc_pct=None,
        now=now,
        stale_seconds=1800,
    )
    assert telemetry.online is True
    assert telemetry.source == "soc_fresh"


def test_telemetry_prefers_link_sensor_over_soc():
    now = datetime.now(timezone.utc)
    entities = _entities(
        car_telemetry_link_sensor="binary_sensor.ev_telemetry_link",
        states={
            "binary_sensor.ev_telemetry_link": _state("binary_sensor.ev_telemetry_link", "off"),
            "sensor.ev_soc": _state(
                "sensor.ev_soc",
                "72",
                last_updated=now - timedelta(minutes=1),
            ),
        },
    )
    telemetry = evaluate_telemetry_status(
        entities,
        manual_soc_pct=None,
        now=now,
        stale_seconds=1800,
    )
    assert telemetry.online is False
    assert telemetry.source == "link_sensor"


def test_telemetry_link_binary_online():
    now = datetime.now(timezone.utc)
    entities = _entities(
        car_telemetry_link_sensor="binary_sensor.model_y_telemetry_link",
        states={
            "binary_sensor.model_y_telemetry_link": _state(
                "binary_sensor.model_y_telemetry_link",
                "on",
                last_updated=now - timedelta(seconds=30),
            ),
        },
    )
    telemetry = evaluate_telemetry_status(
        entities,
        manual_soc_pct=None,
        now=now,
        stale_seconds=1800,
    )
    assert telemetry.online is True
    assert telemetry.source == "link_sensor"
    assert telemetry.detail == "Connected"


def test_telemetry_link_on_not_stale_when_timestamp_old():
    now = datetime.now(timezone.utc)
    entities = _entities(
        car_telemetry_link_sensor="binary_sensor.model_y_telemetry_link",
        states={
            "binary_sensor.model_y_telemetry_link": _state(
                "binary_sensor.model_y_telemetry_link",
                "on",
                last_updated=now - timedelta(hours=2),
            ),
            "sensor.ev_soc": _state(
                "sensor.ev_soc",
                "72",
                last_updated=now - timedelta(hours=2),
            ),
        },
    )
    telemetry = evaluate_telemetry_status(
        entities,
        manual_soc_pct=None,
        now=now,
        stale_seconds=1800,
    )
    assert telemetry.online is True
    assert telemetry.source == "link_sensor"
    assert telemetry.detail == "Connected"


def test_telemetry_link_unavailable_not_fooled_by_stale_soc():
    now = datetime.now(timezone.utc)
    entities = _entities(
        car_telemetry_link_sensor="binary_sensor.model_y_telemetry_link",
        states={
            "binary_sensor.model_y_telemetry_link": _state("binary_sensor.model_y_telemetry_link", "unavailable"),
            "sensor.ev_soc": _state(
                "sensor.ev_soc",
                "72",
                last_updated=now - timedelta(minutes=1),
            ),
        },
    )
    telemetry = evaluate_telemetry_status(
        entities,
        manual_soc_pct=None,
        now=now,
        stale_seconds=1800,
    )
    assert telemetry.online is False
    assert telemetry.detail == "Not connected"


def test_activity_force_charge_waiting_for_plugin():
    activity = evaluate_activity_status(
        plugged_in=False,
        force_charging=True,
        force_charging_active=False,
        advisory_mode=False,
        system_enabled=True,
        commanded_power_kw=0.0,
        charger_active=None,
    )
    assert activity.key == "force_charging"
    assert activity.detail == "Waiting for plug-in"
    assert activity.is_charging is False


def test_activity_uses_charger_feedback():
    activity = evaluate_activity_status(
        plugged_in=True,
        force_charging=False,
        force_charging_active=False,
        advisory_mode=False,
        system_enabled=True,
        commanded_power_kw=0.0,
        charger_active=True,
    )
    assert activity.key == "charging"
    assert activity.is_charging is True


def test_build_status_snapshot_includes_status_objects():
    now = datetime.now(timezone.utc)
    entities = _entities(
        states={
            "binary_sensor.plug": _state("binary_sensor.plug", "on"),
            "sensor.ev_soc": _state("sensor.ev_soc", "55", last_updated=now - timedelta(minutes=2)),
        }
    )
    status = build_status_snapshot(
        entities,
        last_known_plugged=True,
        manual_soc_pct=None,
        force_charging=False,
        force_charging_active=False,
        advisory_mode=False,
        system_enabled=True,
        commanded_power_kw=0.0,
        now=now,
        telemetry_stale_seconds=1800,
    )
    assert status["plug_status"]["label"] == "Plugged in"
    assert status["location_status"]["label"] == "At charger"
    assert status["telemetry_status"]["label"] == "Car online"
    assert status["activity_status"]["label"] == "Smart idle"
    assert status["car_reachable"] is True
