"""Unit tests for build_price_forecast.

build_price_forecast() reads a HA state object and returns an MPC-aligned
price forecast list of length `horizon`.  Tests use MagicMock to simulate
HA state objects — no HA runtime required.
"""

import math
import sys
import os
from datetime import datetime, timezone, timedelta
from unittest.mock import MagicMock

import pytest

pytestmark = pytest.mark.unit

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from custom_components.charging_assistant.electricity_price import build_price_forecast, extract_currency


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

DT_S = 1800.0  # 30-minute steps


def make_now(hour: int = 8) -> datetime:
    """Return a fixed UTC datetime for a predictable test baseline."""
    return datetime(2024, 6, 15, hour, 0, 0, tzinfo=timezone.utc)


def make_state(state_value: str = "0.15", **attrs) -> MagicMock:
    """Create a minimal mock HA state object."""
    state = MagicMock()
    state.state = state_value
    state.attributes = attrs
    return state


def hourly_prices(n: int = 24, base: float = 0.10) -> list:
    """Return n hourly prices increasing by 0.01 each hour."""
    return [round(base + i * 0.01, 4) for i in range(n)]


# ---------------------------------------------------------------------------
# Test: None state
# ---------------------------------------------------------------------------

class TestNoneState:
    """When state is None or unavailable, the function should return None."""

    def test_none_state_returns_none(self):
        result = build_price_forecast(
            state=None, now=make_now(), horizon=48, dt_s=DT_S
        )
        assert result is None

    def test_unavailable_state_returns_none(self):
        state = make_state(state_value="unavailable")
        result = build_price_forecast(
            state=state, now=make_now(), horizon=48, dt_s=DT_S
        )
        assert result is None

    def test_unknown_state_returns_none(self):
        state = make_state(state_value="unknown")
        result = build_price_forecast(
            state=state, now=make_now(), horizon=48, dt_s=DT_S
        )
        assert result is None


# ---------------------------------------------------------------------------
# Test: output length
# ---------------------------------------------------------------------------

class TestOutputLength:
    """The returned list must always have exactly `horizon` elements."""

    def test_length_with_no_attributes(self):
        """Fallback to scalar state; result length must equal horizon."""
        state = make_state(state_value="0.12")
        for horizon in [1, 6, 24, 48, 96]:
            result = build_price_forecast(
                state=state, now=make_now(), horizon=horizon, dt_s=DT_S
            )
            assert result is not None
            assert len(result) == horizon, f"Expected {horizon}, got {len(result)}"

    def test_length_with_raw_today(self):
        """With raw_today attribute, length must equal horizon."""
        now = make_now(hour=6)
        prices_today = [
            {"start": (now.replace(hour=h, minute=0, second=0)).isoformat(), "value": 0.10 + h * 0.01}
            for h in range(24)
        ]
        state = make_state(state_value="0.15", raw_today=prices_today)
        for horizon in [12, 24, 48]:
            result = build_price_forecast(
                state=state, now=now, horizon=horizon, dt_s=DT_S
            )
            assert result is not None
            assert len(result) == horizon


# ---------------------------------------------------------------------------
# Test: scalar fallback
# ---------------------------------------------------------------------------

class TestScalarFallback:
    """When only the numeric state is available, all steps use that price."""

    def test_scalar_state_fills_all_steps(self):
        price = 0.18
        state = make_state(state_value=str(price))
        result = build_price_forecast(
            state=state, now=make_now(), horizon=24, dt_s=DT_S
        )
        assert result is not None
        assert all(math.isclose(v, price, abs_tol=1e-9) for v in result)

    def test_scalar_zero_price(self):
        state = make_state(state_value="0.0")
        result = build_price_forecast(
            state=state, now=make_now(), horizon=12, dt_s=DT_S
        )
        assert result is not None
        assert all(math.isclose(v, 0.0, abs_tol=1e-9) for v in result)


# ---------------------------------------------------------------------------
# Test: adder parameter
# ---------------------------------------------------------------------------

class TestAdder:
    """The adder is added to each price value."""

    def test_adder_applied_to_scalar(self):
        state = make_state(state_value="0.10")
        result = build_price_forecast(
            state=state, now=make_now(), horizon=6, dt_s=DT_S, adder=0.05
        )
        assert result is not None
        for v in result:
            assert math.isclose(v, 0.15, abs_tol=1e-9)

    def test_adder_negative_clamped_to_zero(self):
        """Negative net prices (after adder) are clamped to 0."""
        state = make_state(state_value="0.05")
        result = build_price_forecast(
            state=state, now=make_now(), horizon=6, dt_s=DT_S, adder=-0.20
        )
        assert result is not None
        for v in result:
            assert v >= 0.0

    def test_adder_applied_to_raw_today(self):
        """adder is added to prices from raw_today attribute."""
        now = make_now(hour=0)
        prices_today = [
            {"start": (now + timedelta(hours=h)).isoformat(), "value": 0.10}
            for h in range(24)
        ]
        state = make_state(state_value="0.10", raw_today=prices_today)
        adder = 0.03
        result = build_price_forecast(
            state=state, now=now, horizon=4, dt_s=3600.0, adder=adder
        )
        assert result is not None
        for v in result:
            assert v >= 0.10 + adder - 1e-9


# ---------------------------------------------------------------------------
# Test: raw_today attribute (Nord Pool / EDS pattern)
# ---------------------------------------------------------------------------

class TestRawToday:
    """Tests using the raw_today attribute (list of {start, value} dicts)."""

    def test_raw_today_prices_used(self):
        """Prices from raw_today must be reflected in the forecast."""
        now = make_now(hour=0)
        prices_today = [
            {"start": (now + timedelta(hours=h)).isoformat(), "value": float(h + 1) * 0.01}
            for h in range(24)
        ]
        state = make_state(state_value="0.10", raw_today=prices_today)
        # 1 hour step, 4 horizon steps starting at hour 0
        result = build_price_forecast(
            state=state, now=now, horizon=4, dt_s=3600.0
        )
        assert result is not None
        assert len(result) == 4
        # Each step should correspond to the respective hourly price
        for i in range(4):
            expected = float(i + 1) * 0.01
            assert math.isclose(result[i], expected, abs_tol=1e-6), (
                f"Step {i}: expected {expected}, got {result[i]}"
            )

    def test_raw_today_and_tomorrow(self):
        """With both raw_today and raw_tomorrow, tomorrow prices extend the forecast."""
        now = make_now(hour=22)  # late evening — tomorrow needed for long horizon
        today_start = now.replace(hour=0, minute=0, second=0)
        tomorrow_start = today_start + timedelta(days=1)

        raw_today = [
            {"start": (today_start + timedelta(hours=h)).isoformat(), "value": 0.20}
            for h in range(24)
        ]
        raw_tomorrow = [
            {"start": (tomorrow_start + timedelta(hours=h)).isoformat(), "value": 0.05}
            for h in range(24)
        ]
        state = make_state(
            state_value="0.20",
            raw_today=raw_today,
            raw_tomorrow=raw_tomorrow,
        )
        # 48-step horizon at 30-min resolution starting at 22:00
        # Steps 0-3 are today (22:00-23:30 = 4 half-hours)
        # Steps 4+ are tomorrow
        result = build_price_forecast(
            state=state, now=now, horizon=48, dt_s=DT_S
        )
        assert result is not None
        assert len(result) == 48
        # Tomorrow prices (0.05) should appear in the later steps
        late_prices = result[8:]  # well into tomorrow
        assert any(math.isclose(p, 0.05, abs_tol=0.01) for p in late_prices)


# ---------------------------------------------------------------------------
# Test: today list attribute (plain list format)
# ---------------------------------------------------------------------------

class TestTodayList:
    """Tests using the plain today list attribute."""

    def test_today_list_of_floats(self):
        """today attribute as list of 24 floats is interpreted as hourly prices."""
        now = make_now(hour=0)
        today_prices = [round(0.10 + i * 0.005, 4) for i in range(24)]
        state = make_state(state_value="0.10", today=today_prices)
        result = build_price_forecast(
            state=state, now=now, horizon=6, dt_s=3600.0
        )
        assert result is not None
        assert len(result) == 6

    def test_today_list_of_dicts_with_price_key(self):
        """today list of {price: float} dicts is supported."""
        now = make_now(hour=0)
        today_prices = [{"price": 0.12 + i * 0.005} for i in range(24)]
        state = make_state(state_value="0.12", today=today_prices)
        result = build_price_forecast(
            state=state, now=now, horizon=4, dt_s=3600.0
        )
        assert result is not None
        assert len(result) == 4


# ---------------------------------------------------------------------------
# Test: very short horizon
# ---------------------------------------------------------------------------

class TestEdgeCases:
    """Edge cases and boundary conditions."""

    def test_horizon_one(self):
        state = make_state(state_value="0.15")
        result = build_price_forecast(
            state=state, now=make_now(), horizon=1, dt_s=DT_S
        )
        assert result is not None
        assert len(result) == 1

    def test_all_prices_nonnegative(self):
        """build_price_forecast must never return negative prices."""
        now = make_now(hour=0)
        # Include some negative raw prices
        raw_today = [
            {"start": (now + timedelta(hours=h)).isoformat(), "value": -0.05 + h * 0.01}
            for h in range(24)
        ]
        state = make_state(state_value="-0.03", raw_today=raw_today)
        result = build_price_forecast(
            state=state, now=now, horizon=12, dt_s=3600.0
        )
        assert result is not None
        for v in result:
            assert v >= 0.0, f"Unexpected negative price: {v}"


class TestExtractCurrency:
    def test_override_takes_precedence(self):
        state = make_state(currency="EUR", unit_of_measurement="SEK/kWh")
        assert extract_currency(state, override="kr") == "kr"

    def test_currency_attribute(self):
        state = make_state(currency="SEK")
        assert extract_currency(state) == "kr"

    def test_unit_of_measurement(self):
        state = make_state(unit_of_measurement="NOK/kWh")
        assert extract_currency(state) == "kr"

    def test_fallback_euro(self):
        assert extract_currency(None) == "€"
        assert extract_currency(make_state()) == "€"

    def test_unit_kwh_does_not_override_currency(self):
        state = make_state(currency="SEK", unit="kWh", unit_of_measurement="SEK/kWh")
        assert extract_currency(state) == "kr"

    def test_forecast_from_today_when_state_unavailable(self):
        state = make_state(state_value="unavailable", today=hourly_prices())
        result = build_price_forecast(state, now=make_now(), horizon=6, dt_s=3600.0)
        assert result is not None
        assert len(result) == 6
        assert len(set(round(v, 4) for v in result)) > 1

    def test_plain_today_used_when_raw_timestamps_flat(self):
        """If raw_today parses to a flat series, fall back to the today list."""
        now = make_now(hour=0)
        bad_raw = [{"start": now.isoformat(), "value": 0.50} for _ in range(24)]
        today = [round(0.10 + i * 0.02, 4) for i in range(24)]
        state = make_state(state_value="0.10", raw_today=bad_raw, today=today)
        result = build_price_forecast(state, now=now, horizon=6, dt_s=3600.0)
        assert result is not None
        assert len(set(round(v, 4) for v in result)) > 1
