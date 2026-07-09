"""Tests for config_validation.normalize_config_value."""
import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.config_validation import normalize_config_value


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
    ],
)
def test_normalize_config_value(key, value, expected):
    assert normalize_config_value(key, value) == expected
