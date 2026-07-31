"""Unit tests for BatteryModel.

The BatteryModel is a linear discrete-time SoC integrator:

    SoC(k+1) = SoC(k) + eta_c * P_c(k) * dt / (E_bat * 3600)

All tests are pure Python — no HA runtime required.
"""

import math
import sys
import os

import pytest

pytestmark = pytest.mark.unit

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from custom_components.charging_assistant.battery_model import BatteryModel


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def make_model(
    capacity_kwh: float = 60.0,
    charge_efficiency: float = 0.92,
    dt: float = 1800.0,
    soc_min: float = 0.0,
    soc_max: float = 1.0,
    max_charge_power_kw: float = 11.0,
    min_charge_power_kw: float = 0.0,
    soc: float = 0.5,
) -> BatteryModel:
    return BatteryModel(
        capacity_kwh=capacity_kwh,
        charge_efficiency=charge_efficiency,
        dt=dt,
        soc_min=soc_min,
        soc_max=soc_max,
        max_charge_power_kw=max_charge_power_kw,
        min_charge_power_kw=min_charge_power_kw,
        soc=soc,
    )


# ---------------------------------------------------------------------------
# Test: input_gain
# ---------------------------------------------------------------------------

class TestInputGain:
    """Tests for the input_gain property."""

    def test_formula_nominal(self):
        """input_gain = eta_c * dt / (capacity_kwh * 3600)."""
        m = make_model(capacity_kwh=60.0, charge_efficiency=0.92, dt=1800.0)
        expected = 0.92 * 1800.0 / (60.0 * 3600.0)
        assert math.isclose(m.input_gain, expected, rel_tol=1e-9)

    def test_formula_different_values(self):
        """Formula holds for arbitrary (valid) parameter combinations."""
        m = make_model(capacity_kwh=100.0, charge_efficiency=0.95, dt=3600.0)
        expected = 0.95 * 3600.0 / (100.0 * 3600.0)
        assert math.isclose(m.input_gain, expected, rel_tol=1e-9)

    def test_gain_is_positive(self):
        m = make_model()
        assert m.input_gain > 0.0

    def test_larger_battery_smaller_gain(self):
        """Larger battery capacity means a smaller SoC increment per kW."""
        m_small = make_model(capacity_kwh=30.0)
        m_large = make_model(capacity_kwh=90.0)
        assert m_large.input_gain < m_small.input_gain


# ---------------------------------------------------------------------------
# Test: step()
# ---------------------------------------------------------------------------

class TestStep:
    """Tests for the step() method."""

    def test_zero_power_returns_same_soc(self):
        """Applying zero power must not change the SoC."""
        m = make_model(soc=0.5)
        new_soc = m.step(0.0)
        assert math.isclose(new_soc, 0.5, abs_tol=1e-9)
        assert math.isclose(m.soc, 0.5, abs_tol=1e-9)

    def test_step_increases_soc_at_max_power(self):
        """One step at max power must strictly increase SoC."""
        m = make_model(soc=0.0, max_charge_power_kw=11.0)
        new_soc = m.step(11.0)
        assert new_soc > 0.0

    def test_step_increase_matches_formula(self):
        """SoC increment must equal input_gain * power exactly."""
        m = make_model(soc=0.2, capacity_kwh=60.0, charge_efficiency=0.92, dt=1800.0)
        power = 7.4
        expected_soc = 0.2 + m.input_gain * power
        new_soc = m.step(power)
        assert math.isclose(new_soc, expected_soc, rel_tol=1e-9)

    def test_step_clips_at_soc_max(self):
        """SoC must not exceed soc_max (1.0 by default)."""
        m = make_model(soc=0.99, max_charge_power_kw=100.0, soc_max=1.0)
        new_soc = m.step(100.0)
        assert new_soc <= 1.0
        assert math.isclose(new_soc, 1.0, abs_tol=1e-9)

    def test_step_clips_at_custom_soc_max(self):
        """Custom soc_max is respected."""
        m = make_model(soc=0.79, max_charge_power_kw=100.0, soc_max=0.8)
        new_soc = m.step(100.0)
        assert new_soc <= 0.8 + 1e-9

    def test_step_zero_power_at_soc_min_stays(self):
        """At soc_min with zero power, SoC remains at soc_min."""
        m = make_model(soc=0.1, soc_min=0.1)
        new_soc = m.step(0.0)
        assert math.isclose(new_soc, 0.1, abs_tol=1e-9)

    def test_init_preserves_soc_below_policy_min(self):
        """Measured SoC below soc_min must not be raised on construction (SWD-174)."""
        m = make_model(soc=0.20, soc_min=0.40)
        assert math.isclose(m.soc, 0.20, abs_tol=1e-9)
        assert math.isclose(m.soc_min, 0.40, abs_tol=1e-9)

    def test_step_from_below_min_does_not_jump_to_floor(self):
        """Charging from below min must advance by B*P, not clip up to soc_min."""
        m = make_model(soc=0.20, soc_min=0.40, max_charge_power_kw=11.0)
        new_soc = m.step(11.0)
        expected = 0.20 + m.input_gain * 11.0
        assert math.isclose(new_soc, expected, rel_tol=1e-9)
        assert new_soc < 0.40

    def test_step_updates_internal_state(self):
        """step() must mutate self.soc."""
        m = make_model(soc=0.3)
        m.step(5.0)
        assert m.soc != 0.3  # has been updated

    def test_step_negative_power_clipped_to_zero(self):
        """Negative power is silently clipped to zero."""
        m = make_model(soc=0.5)
        new_soc = m.step(-10.0)
        assert math.isclose(new_soc, 0.5, abs_tol=1e-9)

    def test_step_excess_power_clipped_to_max(self):
        """Power above max_charge_power_kw is silently clipped."""
        m = make_model(soc=0.0, max_charge_power_kw=11.0)
        soc_clamped = m.step(11.0)
        m2 = make_model(soc=0.0, max_charge_power_kw=11.0)
        soc_excess = m2.step(9999.0)
        assert math.isclose(soc_clamped, soc_excess, rel_tol=1e-9)


# ---------------------------------------------------------------------------
# Test: predict()
# ---------------------------------------------------------------------------

class TestPredict:
    """Tests for the predict() method."""

    def test_predict_returns_correct_length(self):
        """predict() must return a list of length == len(power_schedule)."""
        m = make_model(soc=0.3)
        horizon = 12
        traj = m.predict([0.0] * horizon)
        assert len(traj) == horizon

    def test_predict_does_not_mutate_soc(self):
        """predict() must not change self.soc."""
        m = make_model(soc=0.4)
        original_soc = m.soc
        m.predict([11.0] * 48)
        assert math.isclose(m.soc, original_soc, abs_tol=1e-9)

    def test_predict_zero_power_flat_trajectory(self):
        """All-zero power schedule must produce a flat SoC trajectory."""
        m = make_model(soc=0.4)
        traj = m.predict([0.0] * 24)
        for val in traj:
            assert math.isclose(val, 0.4, abs_tol=1e-9)

    def test_predict_initial_soc_override(self):
        """The optional initial_soc argument overrides self.soc."""
        m = make_model(soc=0.5)
        traj = m.predict([0.0] * 10, initial_soc=0.2)
        # First element should be 0.2 (zero power, so no change)
        assert math.isclose(traj[0], 0.2, abs_tol=1e-9)

    def test_predict_monotone_under_full_charge(self):
        """With constant max-power input, SoC must be non-decreasing."""
        m = make_model(soc=0.0, max_charge_power_kw=11.0)
        traj = m.predict([11.0] * 48)
        for i in range(1, len(traj)):
            assert traj[i] >= traj[i - 1] - 1e-9

    def test_predict_reaches_full_from_empty(self):
        """At max power long enough, the battery must reach soc_max."""
        m = make_model(
            soc=0.0,
            capacity_kwh=60.0,
            charge_efficiency=0.92,
            dt=1800.0,
            max_charge_power_kw=11.0,
            soc_max=1.0,
        )
        # Theoretical steps needed: 1.0 / (input_gain * 11.0)
        steps_needed = int(math.ceil(1.0 / (m.input_gain * 11.0))) + 5
        traj = m.predict([11.0] * steps_needed)
        assert math.isclose(traj[-1], 1.0, abs_tol=1e-6)

    def test_predict_clamps_at_soc_max(self):
        """predict() must never produce SoC values above soc_max."""
        m = make_model(soc=0.0, soc_max=0.8)
        traj = m.predict([11.0] * 100)
        assert all(v <= 0.8 + 1e-9 for v in traj)

    def test_predict_empty_schedule(self):
        """Empty schedule returns empty list."""
        m = make_model(soc=0.5)
        assert m.predict([]) == []


# ---------------------------------------------------------------------------
# Test: required_charge_steps()
# ---------------------------------------------------------------------------

class TestRequiredChargeSteps:
    """Tests for required_charge_steps()."""

    def test_already_at_target_returns_zero(self):
        """When current SoC equals target, no steps are needed."""
        m = make_model(soc=0.8)
        assert m.required_charge_steps(0.8, max_steps=48) == 0

    def test_above_target_returns_zero(self):
        """When current SoC exceeds target, no steps are needed."""
        m = make_model(soc=0.9)
        assert m.required_charge_steps(0.8, max_steps=48) == 0

    def test_below_target_returns_positive(self):
        """When current SoC is below target, at least one step is needed."""
        m = make_model(soc=0.3, max_charge_power_kw=11.0)
        steps = m.required_charge_steps(0.8, max_steps=48)
        assert steps > 0

    def test_result_bounded_by_max_steps(self):
        """Result must never exceed max_steps."""
        m = make_model(soc=0.0, max_charge_power_kw=0.001)  # very slow charger
        steps = m.required_charge_steps(1.0, max_steps=5)
        assert steps <= 5

    def test_result_is_integer(self):
        m = make_model(soc=0.2)
        steps = m.required_charge_steps(0.8, max_steps=48)
        assert isinstance(steps, int)

    def test_enough_steps_to_reach_target(self):
        """Running step() for the returned number of steps must reach target."""
        m = make_model(
            soc=0.2,
            capacity_kwh=60.0,
            charge_efficiency=0.92,
            dt=1800.0,
            max_charge_power_kw=11.0,
        )
        target = 0.8
        steps = m.required_charge_steps(target, max_steps=200)
        # Run a fresh model for the computed steps
        m2 = make_model(
            soc=0.2,
            capacity_kwh=60.0,
            charge_efficiency=0.92,
            dt=1800.0,
            max_charge_power_kw=11.0,
        )
        for _ in range(steps):
            m2.step(11.0)
        assert m2.soc >= target - 1e-6
