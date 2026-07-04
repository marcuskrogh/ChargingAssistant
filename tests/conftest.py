"""Pytest configuration and shared fixtures for Charging Assistant tests."""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from tests.support.bootstrap import (
    NOW,
    bootstrap_charging_assistant,
    make_entry,
    make_hass,
    make_solution,
)


def pytest_configure(config) -> None:
    """Bootstrap the integration package before any test collection."""
    bootstrap_charging_assistant()


@pytest.fixture
def fixed_now():
    return NOW


@pytest.fixture
def hass():
    return make_hass()


@pytest.fixture
def entry():
    return make_entry()


@pytest.fixture
def mock_controller_solve():
    with patch(
        "custom_components.charging_assistant.coordinator.EVChargingController"
    ) as controller_cls:
        controller = MagicMock()
        controller.solve.return_value = make_solution()
        controller_cls.return_value = controller
        yield controller


@pytest.fixture
def mock_build_price_forecast():
    from tests.support.bootstrap import MOCK_PRICES

    with patch(
        "custom_components.charging_assistant.coordinator.build_price_forecast",
        return_value=list(MOCK_PRICES),
    ) as mocked:
        yield mocked


@pytest.fixture
def coordinator(hass, entry, mock_controller_solve):
    from custom_components.charging_assistant.coordinator import ChargingAssistantCoordinator

    coord = ChargingAssistantCoordinator(hass, entry)
    coord._controller = mock_controller_solve
    coord._session_energy_kwh = 5.5
    coord._session_cost = 1.25
    return coord
