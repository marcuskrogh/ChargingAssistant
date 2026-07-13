"""Coordinator test fixtures, built on the shared bootstrap in tests.support.bootstrap.

Historically this module carried its own (narrower) copy of the Home Assistant
module stubs; it now delegates to the single canonical installer so the stubs
cannot drift apart.
"""

from __future__ import annotations

from unittest.mock import MagicMock

from tests.support.bootstrap import (
    HORIZON,
    MOCK_POWER,
    MOCK_PRICES,
    MOCK_SOC,
    NOW,
    bootstrap_charging_assistant,
    make_entry,
    make_hass,
    make_solution,
    make_state,
)

bootstrap_charging_assistant()

from custom_components.charging_assistant import const  # noqa: E402
from custom_components.charging_assistant import coordinator as coordinator_mod  # noqa: E402

ChargingAssistantCoordinator = coordinator_mod.ChargingAssistantCoordinator

_make_state = make_state
_make_hass = make_hass


def _make_entry(
    *,
    smart_charging: bool = True,
    price_entity: str = "sensor.electricity_price",
    car_connected_sensor: str = "binary_sensor.car_plugged_in",
    soc_sensor: str = "sensor.ev_soc",
) -> MagicMock:
    return make_entry(
        **{
            const.CONF_SMART_CHARGING_ENABLED: smart_charging,
            const.CONF_PRICE_ENTITY: price_entity,
            const.CONF_CAR_CONNECTED_SENSOR: car_connected_sensor,
            const.CONF_SOC_SENSOR: soc_sensor,
        }
    )


def _make_solution(*, power=None, soc=None):
    return make_solution(power=power, soc=soc)
