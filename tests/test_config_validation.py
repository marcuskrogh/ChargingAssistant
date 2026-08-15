"""Tests for config_validation.normalize_config_value."""
import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.config_validation import normalize_config_value
from custom_components.charging_assistant.const import (
    CHARGER_TYPE_AC_16A,
    CHARGER_TYPE_AC_32A,
    CHARGER_TYPE_SELECT_OPTIONS,
    DEFAULT_CHARGER_TYPE,
    DEFAULT_MAX_CHARGE_POWER,
    normalize_charger_type,
)


@pytest.mark.parametrize(
    ("key", "value", "expected"),
    [
        ("target_soc", 120, 100.0),
        ("target_soc", -5, 0.0),
        ("car_max_soc", 80, 80.0),
        ("charge_efficiency", 1.5, 1.0),
        ("charge_efficiency", -0.1, 0.0),
        ("horizon", 0, 1),
        ("horizon", 500, 500),
        ("update_interval", 0, 1),
        ("battery_capacity", -1, pytest.approx(1e-6)),
        ("max_charge_power", -3, 0.0),
        ("grid_limit", 250, 250.0),
        ("departure_penalty", 1_000_000, 1_000_000.0),
        ("time_penalty", -1e-5, 0.0),
        ("time_penalty", 2e-5, 2e-5),
        ("plot_forecast_hours", 200, 200.0),
        ("price_net_tariff", -5.0, -5.0),
        ("charger_type", "ac_16a", "ac_16a"),
        ("charger_type", " ac_32a ", "ac_32a"),
    ],
)
def test_normalize_config_value(key, value, expected):
    assert normalize_config_value(key, value) == expected


@pytest.mark.parametrize(
    ("raw", "max_power", "expected"),
    [
        ("ac_16a", None, CHARGER_TYPE_AC_16A),
        ("ac_32a", 22.0, CHARGER_TYPE_AC_32A),
        ("ac_1ph", 7.4, CHARGER_TYPE_AC_16A),
        ("ac_3ph", 11.0, CHARGER_TYPE_AC_16A),
        ("ac_3ph", 22.0, CHARGER_TYPE_AC_32A),
        ("dc", 50.0, CHARGER_TYPE_AC_32A),
        ("unknown", None, DEFAULT_CHARGER_TYPE),
        ("", None, DEFAULT_CHARGER_TYPE),
    ],
)
def test_normalize_charger_type(raw, max_power, expected):
    assert normalize_charger_type(raw, max_power) == expected


def test_normalize_charger_type_ignores_unparseable_power():
    assert normalize_charger_type("ac_3ph", "not-a-number") == CHARGER_TYPE_AC_16A
    assert normalize_charger_type("ac_3ph", object()) == CHARGER_TYPE_AC_16A


def test_charger_type_select_options_are_16a_and_32a_only():
    assert DEFAULT_CHARGER_TYPE == CHARGER_TYPE_AC_16A
    assert DEFAULT_MAX_CHARGE_POWER == pytest.approx(11.0)
    values = [opt["value"] for opt in CHARGER_TYPE_SELECT_OPTIONS]
    labels = [opt["label"] for opt in CHARGER_TYPE_SELECT_OPTIONS]
    assert values == [CHARGER_TYPE_AC_16A, CHARGER_TYPE_AC_32A]
    assert labels == ["16 A (11 kW)", "32 A (22 kW)"]
    assert "dc" not in values
    assert "ac_1ph" not in values
