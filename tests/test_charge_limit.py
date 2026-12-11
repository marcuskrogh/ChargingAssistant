"""Car charge-limit entity: write policy, clipping, and planner ceiling."""

from __future__ import annotations

import logging
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.config_persistence import persist_config_updates
from custom_components.charging_assistant.config_validation import normalize_config_value
from custom_components.charging_assistant.const import (
    ATTR_OPTIMAL_POWER,
    CONF_CAR_MAX_SOC,
    CONF_CHARGE_LIMIT_ENTITY,
    CONF_PRICE_ENTITY,
    CONF_SCHEDULE_DATETIME,
    CONF_SCHEDULE_ENABLED,
    CONF_SCHEDULE_ID,
    CONF_SCHEDULE_RECURRING,
    CONF_SCHEDULE_TARGET_SOC,
    CONF_SCHEDULE_TYPE,
    CONF_TARGET_SOC,
    DOMAIN,
    SCHEDULE_TYPE_DEPARTURE,
)
from custom_components.charging_assistant.coordinator import ChargingAssistantCoordinator
from custom_components.charging_assistant.entity_io import EntityIO, quantize_to_number_range
from custom_components.charging_assistant.websocket_api import register_websocket_api
from tests.support.bootstrap import make_entry, make_hass, make_state
from tests.support.ws_helpers import capture_websocket_handlers, ws_connection

LIMIT = "number.workshop_tesla_ble_charging_limit"
ROOT_PAGE = (
    Path(__file__).resolve().parent.parent
    / "custom_components/charging_assistant/www/js/pages/configuration.js"
)


def _state(entity_id: str, state: str, **attrs):
    return SimpleNamespace(entity_id=entity_id, state=state, attributes=attrs)


def _hass_with(states: dict):
    hass = MagicMock()
    hass.states.get.side_effect = lambda entity_id: states.get(entity_id)
    hass.services.async_call = AsyncMock()
    return hass


def _limit_calls(hass, entity_id: str):
    found = []
    for call in hass.services.async_call.await_args_list:
        if len(call.args) >= 3 and call.args[1] == "set_value" and call.args[2].get("entity_id") == entity_id:
            found.append(call)
    return found


def _use_states(hass, *, plugged: bool, limit_state, soc: str = "55", **limit_attrs):
    attrs = {"min": 50, "max": 100, "step": 1}
    attrs.update(limit_attrs)
    states = {
        "binary_sensor.car_plugged_in": make_state(
            "binary_sensor.car_plugged_in", "on" if plugged else "off",
        ),
        "sensor.ev_soc": make_state("sensor.ev_soc", soc),
        "sensor.electricity_price": make_state("sensor.electricity_price", "0.12"),
    }
    if limit_state is not None:
        states[LIMIT] = make_state(LIMIT, limit_state, **attrs)
    hass.states.get.side_effect = lambda entity_id: states.get(entity_id)
    return states


def test_quantize_clips_to_min_max_and_step():
    assert quantize_to_number_range(92, 50, 100, 5) == 90
    assert quantize_to_number_range(93, 50, 100, 5) == 95
    assert quantize_to_number_range(92.5, 50, 100, 5) == 95
    assert quantize_to_number_range(130, 50, 100, 1) == 100
    assert quantize_to_number_range(40, 50, 100, 1) == 50
    assert quantize_to_number_range(80.4, 50, 100, 1) == 80
    assert quantize_to_number_range(80.6, 50, 100, 1) == 81
    assert quantize_to_number_range(99, 0, 95, 10) == 90
    assert quantize_to_number_range(77.25, 0, 100, None) == pytest.approx(77.25)
    assert quantize_to_number_range(77.25, 0, 100, 0) == pytest.approx(77.25)
    assert quantize_to_number_range(10, 100, 50, 1) == 50
    assert quantize_to_number_range("nope", 50, 100, 1) == 50
    assert quantize_to_number_range(80, 50, 100, "bad") == 80


def test_normalize_charge_limit_entity_strips():
    assert normalize_config_value("charge_limit_entity", "  number.x  ") == "number.x"
    assert normalize_config_value("charge_limit_entity", None) == ""
    assert normalize_config_value("charge_limit_entity", "") == ""


@pytest.mark.asyncio
async def test_write_charge_limit_only_when_different():
    states = {
        LIMIT: _state(LIMIT, "80", min=50, max=100, step=1),
    }
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=LIMIT)

    assert await io.sync_charge_limit(80, plugged_in=True) == 80
    assert _limit_calls(hass, LIMIT) == []

    assert await io.sync_charge_limit(100, plugged_in=True) == 80
    calls = _limit_calls(hass, LIMIT)
    assert len(calls) == 1
    assert calls[0].args[0] == "number"
    assert calls[0].args[2]["value"] == 100
    assert calls[0].kwargs["blocking"] is True

    hass.services.async_call.reset_mock()
    states[LIMIT] = _state(LIMIT, "100", min=50, max=100, step=1)
    assert await io.sync_charge_limit(100, plugged_in=True) == 100
    assert _limit_calls(hass, LIMIT) == []


@pytest.mark.asyncio
async def test_write_charge_limit_clips_min_max_step():
    states = {LIMIT: _state(LIMIT, "80", min=50, max=100, step=5)}
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=LIMIT)

    await io.sync_charge_limit(130, plugged_in=True)
    assert _limit_calls(hass, LIMIT)[0].args[2]["value"] == 100

    hass.services.async_call.reset_mock()
    states[LIMIT] = _state(LIMIT, "80", min=50, max=100, step=5)
    await io.sync_charge_limit(92, plugged_in=True)
    assert _limit_calls(hass, LIMIT)[0].args[2]["value"] == 90

    hass.services.async_call.reset_mock()
    states[LIMIT] = _state(LIMIT, "60", min=50, max=100, step=1)
    await io.sync_charge_limit(40, plugged_in=True)
    assert _limit_calls(hass, LIMIT)[0].args[2]["value"] == 50


@pytest.mark.asyncio
async def test_write_charge_limit_uses_input_number_domain():
    entity = "input_number.car_limit"
    states = {entity: _state(entity, "70", min=50, max=100, step=1)}
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=entity)
    await io.sync_charge_limit(90, plugged_in=True)
    call = _limit_calls(hass, entity)[0]
    assert call.args[0] == "input_number"
    assert call.args[2]["value"] == 90


@pytest.mark.asyncio
async def test_no_write_when_charge_limit_entity_unset():
    hass = _hass_with({LIMIT: _state(LIMIT, "80", min=50, max=100, step=1)})
    io = EntityIO(hass)
    assert await io.sync_charge_limit(100, plugged_in=True) is None
    hass.services.async_call.assert_not_awaited()


@pytest.mark.asyncio
async def test_no_write_when_charge_limit_unavailable(caplog):
    states = {LIMIT: _state(LIMIT, "unavailable", min=50, max=100, step=1)}
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=LIMIT)
    with caplog.at_level(logging.WARNING):
        assert await io.sync_charge_limit(100, plugged_in=True) is None
        assert "unavailable" in caplog.text
        assert LIMIT in caplog.text
        caplog.clear()
        assert await io.sync_charge_limit(100, plugged_in=True) is None
        assert caplog.text == ""
    hass.services.async_call.assert_not_awaited()


@pytest.mark.asyncio
async def test_unavailable_charge_limit_keeps_last_reading(caplog):
    states = {LIMIT: _state(LIMIT, "80", min=50, max=100, step=1)}
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=LIMIT)
    assert await io.sync_charge_limit(100, plugged_in=False) == 80

    states[LIMIT] = _state(LIMIT, "unknown")
    with caplog.at_level(logging.WARNING):
        assert await io.sync_charge_limit(100, plugged_in=True) == 80
    hass.services.async_call.assert_not_awaited()
    assert "unavailable" in caplog.text


@pytest.mark.asyncio
async def test_no_write_when_unplugged():
    states = {LIMIT: _state(LIMIT, "80", min=50, max=100, step=1)}
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=LIMIT)
    assert await io.sync_charge_limit(100, plugged_in=False) == 80
    hass.services.async_call.assert_not_awaited()


@pytest.mark.asyncio
async def test_failed_charge_limit_write_is_logged_and_does_not_raise(caplog):
    states = {LIMIT: _state(LIMIT, "80", min=50, max=100, step=1)}
    hass = _hass_with(states)
    hass.services.async_call.side_effect = RuntimeError("ble timeout")
    io = EntityIO(hass, charge_limit_entity=LIMIT)
    with caplog.at_level(logging.WARNING):
        assert await io.sync_charge_limit(100, plugged_in=True) == 80
    assert "failed to set car charge limit" in caplog.text


@pytest.mark.asyncio
async def test_unreadable_state_after_write_keeps_previous_ceiling():
    states = {LIMIT: _state(LIMIT, "80", min=50, max=100, step=1)}
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=LIMIT)

    async def _drop(*_args, **_kwargs):
        states.clear()

    hass.services.async_call.side_effect = _drop
    assert await io.sync_charge_limit(100, plugged_in=True) == 80


@pytest.mark.asyncio
async def test_non_numeric_charge_limit_state_is_unavailable(caplog):
    states = {LIMIT: _state(LIMIT, "not-a-number", min=50, max=100, step=1)}
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=LIMIT)
    with caplog.at_level(logging.WARNING):
        assert await io.sync_charge_limit(100, plugged_in=True) is None
    hass.services.async_call.assert_not_awaited()
    assert "unavailable" in caplog.text


@pytest.mark.asyncio
async def test_charge_limit_write_confirmed_only_when_state_shows_it():
    states = {LIMIT: _state(LIMIT, "80", min=50, max=100, step=1)}
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=LIMIT)

    async def _confirm(domain, service, data=None, **kwargs):
        states[LIMIT] = _state(LIMIT, str(int(data["value"])), min=50, max=100, step=1)

    hass.services.async_call.side_effect = _confirm
    assert await io.sync_charge_limit(100, plugged_in=True) == 100

    states[LIMIT] = _state(LIMIT, "80", min=50, max=100, step=1)

    async def _clamp(domain, service, data=None, **kwargs):
        states[LIMIT] = _state(LIMIT, "90", min=50, max=100, step=1)

    hass.services.async_call.side_effect = _clamp
    assert await io.sync_charge_limit(100, plugged_in=True) == 90


@pytest.mark.asyncio
async def test_non_number_charge_limit_entity_is_not_written(caplog):
    entity = "sensor.car_charge_limit"
    states = {entity: _state(entity, "80")}
    hass = _hass_with(states)
    io = EntityIO(hass, charge_limit_entity=entity)
    with caplog.at_level(logging.WARNING):
        assert await io.sync_charge_limit(100, plugged_in=True) == 80
    hass.services.async_call.assert_not_awaited()
    assert "number or input_number" in caplog.text


def test_configuration_page_offers_charge_limit_entity():
    source = ROOT_PAGE.read_text(encoding="utf-8")
    assert "Car charge limit entity" in source
    assert "charge_limit_entity" in source
    assert "['number', 'input_number']" in source
    # The picker sits in the same targets form as the Car charge limit field.
    limit_at = source.index("Car charge limit")
    entity_at = source.index("Car charge limit entity")
    assert entity_at > limit_at


def test_charge_limit_entity_round_trip_from_config_entry():
    entry = make_entry(**{CONF_CHARGE_LIMIT_ENTITY: f"  {LIMIT}  "})
    coord = ChargingAssistantCoordinator(make_hass(), entry)
    assert coord._charge_limit_entity == LIMIT
    assert coord.get_config()["charge_limit_entity"] == LIMIT
    assert coord._entities.charge_limit_entity == LIMIT

    fresh = ChargingAssistantCoordinator(make_hass(), make_entry())
    assert fresh._charge_limit_entity == ""
    assert fresh.get_config()["charge_limit_entity"] == ""
    assert fresh._entities.charge_limit_entity == ""

    fresh.update_config({"charge_limit_entity": " input_number.car_limit "})
    assert fresh._charge_limit_entity == "input_number.car_limit"
    assert fresh.get_config()["charge_limit_entity"] == "input_number.car_limit"
    assert fresh._entities.charge_limit_entity == "input_number.car_limit"

    fresh.update_config({"charge_limit_entity": ""})
    assert fresh._charge_limit_entity == ""
    assert fresh._entities.charge_limit_entity == ""

    hass = make_hass()
    persist_config_updates(hass, entry, {"charge_limit_entity": "input_number.other", "target_soc": 88})
    saved = hass.config_entries.async_update_entry.call_args.kwargs["data"]
    assert saved[CONF_CHARGE_LIMIT_ENTITY] == "input_number.other"
    assert saved[CONF_TARGET_SOC] == 88
    assert saved[CONF_PRICE_ENTITY] == entry.data[CONF_PRICE_ENTITY]


@pytest.mark.asyncio
async def test_ws_update_config_saves_charge_limit_entity(hass, entry, coordinator):
    hass.data[DOMAIN] = {entry.entry_id: {"coordinator": coordinator}}
    coordinator.async_refresh = AsyncMock()
    handlers = capture_websocket_handlers(register_websocket_api, hass)
    conn = ws_connection()

    await handlers["ws_update_config"](
        hass,
        conn,
        {"id": 1, "charge_limit_entity": f"  {LIMIT}  "},
    )

    assert coordinator._charge_limit_entity == LIMIT
    assert coordinator.get_config()["charge_limit_entity"] == LIMIT
    saved = hass.config_entries.async_update_entry.call_args.kwargs["data"]
    assert saved[CONF_CHARGE_LIMIT_ENTITY] == LIMIT
    coordinator.async_refresh.assert_awaited()
    conn.send_result.assert_called_with(1, {"ok": True})


@pytest.mark.asyncio
async def test_planner_caps_at_reported_limit_until_write_is_visible(
    mock_build_price_forecast,
    mock_controller_solve,
    hass,
    coordinator,
):
    states = _use_states(hass, plugged=True, limit_state="80")
    coordinator.update_config({
        "charge_limit_entity": LIMIT,
        "target_soc": 100,
        "car_max_soc": 100,
    })

    await coordinator._async_update_data()

    calls = _limit_calls(hass, LIMIT)
    assert len(calls) == 1
    assert calls[0].args[2]["value"] == 100
    solve = mock_controller_solve.solve.call_args.kwargs
    assert solve["soc_max"] == pytest.approx(0.8)
    assert solve["target_soc"] == pytest.approx(0.8)
    assert solve["departure_constraints"]
    assert all(target <= 0.8 + 1e-9 for _step, target in solve["departure_constraints"])

    states[LIMIT] = make_state(LIMIT, "100", min=50, max=100, step=1)
    hass.services.async_call.reset_mock()
    mock_controller_solve.solve.reset_mock()
    await coordinator._async_update_data()

    assert _limit_calls(hass, LIMIT) == []
    assert mock_controller_solve.solve.call_args.kwargs["soc_max"] == pytest.approx(1.0)


@pytest.mark.asyncio
async def test_same_cycle_confirms_when_entity_state_updates(
    mock_build_price_forecast,
    mock_controller_solve,
    hass,
    coordinator,
):
    states = _use_states(hass, plugged=True, limit_state="80")
    coordinator.update_config({
        "charge_limit_entity": LIMIT,
        "target_soc": 100,
        "car_max_soc": 100,
    })

    async def _confirm(domain, service, data=None, **kwargs):
        states[LIMIT] = make_state(LIMIT, str(int(data["value"])), min=50, max=100, step=1)

    hass.services.async_call.side_effect = _confirm
    await coordinator._async_update_data()
    assert mock_controller_solve.solve.call_args.kwargs["soc_max"] == pytest.approx(1.0)


@pytest.mark.asyncio
async def test_unset_charge_limit_does_not_change_planner(
    mock_build_price_forecast,
    mock_controller_solve,
    hass,
    coordinator,
):
    _use_states(hass, plugged=True, limit_state="80")
    coordinator.update_config({"target_soc": 100, "car_max_soc": 100})
    await coordinator._async_update_data()
    assert _limit_calls(hass, LIMIT) == []
    assert mock_controller_solve.solve.call_args.kwargs["soc_max"] == pytest.approx(1.0)


@pytest.mark.asyncio
async def test_unplugged_does_not_write_but_planner_uses_reported_limit(
    mock_build_price_forecast,
    mock_controller_solve,
    hass,
    coordinator,
):
    _use_states(hass, plugged=False, limit_state="80")
    coordinator.update_config({
        "charge_limit_entity": LIMIT,
        "target_soc": 100,
        "car_max_soc": 100,
    })
    await coordinator._async_update_data()
    assert _limit_calls(hass, LIMIT) == []
    assert mock_controller_solve.solve.call_args.kwargs["soc_max"] == pytest.approx(0.8)


@pytest.mark.asyncio
async def test_car_max_soc_caps_the_value_written_to_the_car(
    mock_build_price_forecast,
    mock_controller_solve,
    hass,
    coordinator,
):
    _use_states(hass, plugged=True, limit_state="80")
    coordinator.update_config({
        "charge_limit_entity": LIMIT,
        "target_soc": 100,
        CONF_CAR_MAX_SOC: 90,
    })
    await coordinator._async_update_data()
    assert _limit_calls(hass, LIMIT)[0].args[2]["value"] == 90
    assert mock_controller_solve.solve.call_args.kwargs["soc_max"] == pytest.approx(0.8)


@pytest.mark.asyncio
async def test_one_off_departure_target_is_written(
    mock_build_price_forecast,
    mock_controller_solve,
    hass,
    coordinator,
):
    _use_states(hass, plugged=True, limit_state="60")
    coordinator.update_config({
        "charge_limit_entity": LIMIT,
        "target_soc": 70,
        "car_max_soc": 100,
    })
    coordinator._schedules = [{
        CONF_SCHEDULE_ID: "trip",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_RECURRING: False,
        CONF_SCHEDULE_DATETIME: "2024-06-15T12:00:00+00:00",
        CONF_SCHEDULE_TARGET_SOC: 95,
    }]
    await coordinator._async_update_data()
    assert _limit_calls(hass, LIMIT)[0].args[2]["value"] == 95
    assert mock_controller_solve.solve.call_args.kwargs["soc_max"] == pytest.approx(0.6)


@pytest.mark.asyncio
async def test_failed_write_does_not_break_the_update(
    mock_build_price_forecast,
    mock_controller_solve,
    hass,
    coordinator,
    caplog,
):
    _use_states(hass, plugged=True, limit_state="80")
    coordinator.update_config({
        "charge_limit_entity": LIMIT,
        "target_soc": 100,
        "car_max_soc": 100,
    })
    hass.services.async_call.side_effect = RuntimeError("ble down")
    with caplog.at_level(logging.WARNING):
        await coordinator._async_update_data()
    assert mock_controller_solve.solve.call_args.kwargs["soc_max"] == pytest.approx(0.8)
    assert "failed to set car charge limit" in caplog.text


@pytest.mark.asyncio
async def test_dumb_mode_stops_at_reported_charge_limit(
    mock_build_price_forecast,
    hass,
    coordinator,
):
    _use_states(hass, plugged=True, limit_state="80", soc="79.6")
    coordinator._smart_charging_enabled = False
    coordinator.update_config({
        "charge_limit_entity": LIMIT,
        "target_soc": 100,
        "car_max_soc": 100,
    })
    data = await coordinator._async_update_data()
    assert data[ATTR_OPTIMAL_POWER] == 0.0


@pytest.mark.asyncio
async def test_charge_limit_listener_refreshes_on_numeric_state(hass, coordinator):
    unsub = MagicMock()
    with patch(
        "custom_components.charging_assistant.coordinator.async_track_state_change_event",
        return_value=unsub,
    ) as track:
        coordinator.update_config({"charge_limit_entity": LIMIT})
        assert track.call_args[0][1] == [LIMIT]
        coordinator.update_config({"charge_limit_entity": ""})
    unsub.assert_called_once()
    assert coordinator._charge_limit_entity == ""
    assert coordinator._unsub_charge_limit is None

    with patch(
        "custom_components.charging_assistant.coordinator.async_track_state_change_event",
        return_value=unsub,
    ) as track:
        coordinator.update_config({"charge_limit_entity": LIMIT})
        callback = track.call_args[0][2]

    coordinator.async_refresh = AsyncMock()
    hass.async_create_task.reset_mock()
    callback(SimpleNamespace(data={"new_state": SimpleNamespace(state="100")}))
    hass.async_create_task.assert_called_once()

    hass.async_create_task.reset_mock()
    callback(SimpleNamespace(data={"new_state": SimpleNamespace(state="unavailable")}))
    callback(SimpleNamespace(data={"new_state": None}))
    hass.async_create_task.assert_not_called()

    coordinator.async_shutdown_listeners()
    assert unsub.call_count >= 2
