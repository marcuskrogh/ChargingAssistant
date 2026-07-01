"""Unit tests for EVChargingController.

The controller solves an LP via HiGHS to find the cheapest EV charging
schedule subject to battery dynamics and a soft departure SoC constraint.

Tests requiring HiGHS are skipped automatically when highspy is not installed.
"""

import math
import sys
import os

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from custom_components.charging_assistant.battery_model import BatteryModel
from custom_components.charging_assistant.controller import (
    EVChargingController,
    MPCConfig,
    MPCSolution,
)

try:
    import highspy
    HIGHS_AVAILABLE = True
except ImportError:
    HIGHS_AVAILABLE = False

pytestmark = pytest.mark.skipif(
    not HIGHS_AVAILABLE, reason="highspy not installed"
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def make_battery(
    capacity_kwh: float = 60.0,
    charge_efficiency: float = 0.92,
    dt: float = 1800.0,
    max_charge_power_kw: float = 11.0,
    min_charge_power_kw: float = 0.0,
    soc: float = 0.5,
    soc_min: float = 0.0,
    soc_max: float = 1.0,
) -> BatteryModel:
    return BatteryModel(
        capacity_kwh=capacity_kwh,
        charge_efficiency=charge_efficiency,
        dt=dt,
        max_charge_power_kw=max_charge_power_kw,
        min_charge_power_kw=min_charge_power_kw,
        soc=soc,
        soc_min=soc_min,
        soc_max=soc_max,
    )


def make_controller(horizon: int = 12, departure_penalty: float = 10000.0) -> EVChargingController:
    config = MPCConfig(horizon=horizon, departure_penalty=departure_penalty)
    return EVChargingController(config)


def uniform_prices(n: int, price: float = 0.10) -> list:
    return [price] * n


# ---------------------------------------------------------------------------
# Test: output structure
# ---------------------------------------------------------------------------

class TestOutputStructure:
    """Tests that the MPCSolution has the expected shape regardless of inputs."""

    def test_power_schedule_has_correct_length(self):
        """optimal_power_kw must have length == horizon."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.3)
        sol = ctrl.solve(
            soc_current=0.3, battery_model=bat,
            prices=uniform_prices(N), availability=None,
            departure_step=None, target_soc=0.8,
        )
        assert len(sol.optimal_power_kw) == N

    def test_soc_trajectory_has_correct_length(self):
        """soc_trajectory must have length == horizon."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.3)
        sol = ctrl.solve(
            soc_current=0.3, battery_model=bat,
            prices=uniform_prices(N), availability=None,
            departure_step=None, target_soc=0.8,
        )
        assert len(sol.soc_trajectory) == N

    def test_soc_trajectory_starts_near_initial(self):
        """First element of soc_trajectory is the SoC after step 0."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.3)
        sol = ctrl.solve(
            soc_current=0.3, battery_model=bat,
            prices=uniform_prices(N), availability=None,
            departure_step=None, target_soc=0.8,
        )
        # The first trajectory entry is SoC after applying power[0] to soc=0.3
        B = bat.input_gain
        expected_first = min(1.0, 0.3 + B * sol.optimal_power_kw[0])
        assert math.isclose(sol.soc_trajectory[0], expected_first, abs_tol=1e-6)

    def test_total_cost_nonnegative(self):
        """total_cost must be >= 0 for non-negative prices."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.3)
        sol = ctrl.solve(
            soc_current=0.3, battery_model=bat,
            prices=uniform_prices(N, 0.20), availability=None,
            departure_step=None, target_soc=0.8,
        )
        assert sol.total_cost >= 0.0

    def test_solve_returns_mpc_solution_type(self):
        ctrl = make_controller()
        bat = make_battery()
        sol = ctrl.solve(
            soc_current=0.5, battery_model=bat,
            prices=uniform_prices(12), availability=None,
            departure_step=None, target_soc=0.8,
        )
        assert isinstance(sol, MPCSolution)


# ---------------------------------------------------------------------------
# Test: power bounds
# ---------------------------------------------------------------------------

class TestPowerBounds:
    """All optimised power values must lie within charger limits."""

    def test_all_powers_within_bounds(self):
        """Each P_c(k) must be in [0, max_charge_power_kw]."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=uniform_prices(N), availability=None,
            departure_step=None, target_soc=0.8,
        )
        for p in sol.optimal_power_kw:
            assert -1e-6 <= p <= bat.max_charge_power_kw + 1e-6

    def test_zero_power_when_unavailable(self):
        """When availability is all False, power must be zero everywhere."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2)
        availability = [False] * N
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=uniform_prices(N), availability=availability,
            departure_step=None, target_soc=0.8,
        )
        for p in sol.optimal_power_kw:
            assert p < 1e-6


# ---------------------------------------------------------------------------
# Test: optimisation behaviour
# ---------------------------------------------------------------------------

class TestOptimisationBehaviour:
    """Tests that the LP finds economically sensible schedules."""

    def test_zero_prices_charges_immediately(self):
        """With all-zero prices, the LP should charge as early as possible
        (or at minimum fill the battery; any schedule with total power >= needed is OK)."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        prices = [0.0] * N
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
            departure_step=None, target_soc=0.8,
        )
        # Total energy delivered must be positive (battery needs charging)
        total_power = sum(sol.optimal_power_kw)
        assert total_power > 0.0

    def test_battery_at_target_power_near_zero(self):
        """When the battery is already at or above the target, power should be minimal."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.9, max_charge_power_kw=11.0)
        sol = ctrl.solve(
            soc_current=0.9, battery_model=bat,
            prices=uniform_prices(N, 0.20), availability=None,
            departure_step=None, target_soc=0.8,
        )
        # No charging needed; total power should be very small
        total_power = sum(sol.optimal_power_kw)
        assert total_power < bat.max_charge_power_kw * N * 0.1  # less than 10% of maximum

    def test_cheap_window_gets_more_charging(self):
        """The LP must prefer to charge in the cheapest window."""
        N = 8
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        # Steps 0-3 expensive, steps 4-7 cheap
        prices = [0.30, 0.30, 0.30, 0.30, 0.05, 0.05, 0.05, 0.05]
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
            departure_step=None, target_soc=0.8,
        )
        power_expensive = sum(sol.optimal_power_kw[:4])
        power_cheap = sum(sol.optimal_power_kw[4:])
        # Cheap window should have at least as much charging as expensive
        assert power_cheap >= power_expensive - 1e-3

    def test_departure_constraint_triggers_charging(self):
        """When departure is imminent, the controller must start charging."""
        N = 6
        ctrl = make_controller(horizon=N, departure_penalty=10000.0)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        # Departure at step 3; prices are uniform so timing is forced by constraint
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=uniform_prices(N, 0.10), availability=None,
            departure_step=3, target_soc=0.8,
        )
        # The first 3 steps must contain some charging
        power_before_departure = sum(sol.optimal_power_kw[:3])
        assert power_before_departure > 0.0

    def test_two_departures_meet_both_targets(self):
        """Multiple soft SoC constraints must be satisfied (or slack minimal)."""
        N = 12
        ctrl = make_controller(horizon=N, departure_penalty=10000.0)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        prices = [0.05] * 6 + [0.40] * 2 + [0.05] * 4
        constraints = [(6, 0.55), (10, 0.80)]
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
            departure_step=None, target_soc=0.8,
            departure_constraints=constraints,
        )
        B = bat.input_gain
        soc = 0.2
        for k in range(N):
            soc = min(1.0, soc + B * sol.optimal_power_kw[k])
            if k + 1 == 6:
                assert soc >= 0.55 - 1e-3 or sol.departure_slack < 0.02
            if k + 1 == 10:
                assert soc >= 0.80 - 1e-3
        assert sol.departure_slack < 0.02
        power_cheap_early = sum(sol.optimal_power_kw[:6])
        power_expensive = sum(sol.optimal_power_kw[6:8])
        assert power_cheap_early > power_expensive

    def test_status_is_string(self):
        """status field must be a non-empty string."""
        ctrl = make_controller()
        bat = make_battery(soc=0.5)
        sol = ctrl.solve(
            soc_current=0.5, battery_model=bat,
            prices=uniform_prices(12), availability=None,
            departure_step=None, target_soc=0.8,
        )
        assert isinstance(sol.status, str)
        assert len(sol.status) > 0


# ---------------------------------------------------------------------------
# Test: update_config
# ---------------------------------------------------------------------------

class TestUpdateConfig:
    """Tests for update_config()."""

    def test_update_horizon(self):
        ctrl = make_controller(horizon=12)
        ctrl.update_config(horizon=24)
        assert ctrl.config.horizon == 24

    def test_update_departure_penalty(self):
        ctrl = make_controller()
        ctrl.update_config(departure_penalty=5000.0)
        assert math.isclose(ctrl.config.departure_penalty, 5000.0)

    def test_update_unknown_key_is_ignored(self):
        """Unknown config keys must not raise; they are silently skipped."""
        ctrl = make_controller()
        ctrl.update_config(nonexistent_param=99)  # must not raise


class TestHighsCompatibility:
    """Objective cost setup must work across highspy API versions."""

    def test_set_objective_costs_supports_change_cols_cost(self):
        import highspy

        ctrl = make_controller(horizon=4)
        h = highspy.Highs()
        h.silent()
        for _ in range(5):
            h.addVar(0.0, 10.0)
        costs = [0.1, 0.2, 0.3, 0.4, 100.0]
        ctrl._set_objective_costs(h, costs)
        assert hasattr(h, "changeColsCost") or hasattr(h, "changeColsCostByRange")

    def test_solve_does_not_use_greedy_fallback_on_valid_prices(self):
        N = 8
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        prices = [0.30, 0.30, 0.30, 0.30, 0.05, 0.05, 0.05, 0.05]
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
            departure_step=None, target_soc=0.8,
        )
        assert sol.status != "fallback_greedy"


# ---------------------------------------------------------------------------
# Test: None/missing prices
# ---------------------------------------------------------------------------

class TestPriceHandling:
    """Tests that None and short price lists are handled gracefully."""

    def test_none_prices_uses_fallback(self):
        """When prices=None, the controller must still return a valid solution."""
        N = 6
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.3)
        sol = ctrl.solve(
            soc_current=0.3, battery_model=bat,
            prices=None, availability=None,
            departure_step=None, target_soc=0.8,
        )
        assert len(sol.optimal_power_kw) == N

    def test_short_price_list_is_padded(self):
        """A price list shorter than horizon must be padded to horizon."""
        N = 8
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.3)
        sol = ctrl.solve(
            soc_current=0.3, battery_model=bat,
            prices=[0.15, 0.10],  # only 2 prices for 8-step horizon
            availability=None,
            departure_step=None, target_soc=0.8,
        )
        assert len(sol.optimal_power_kw) == N


# ---------------------------------------------------------------------------
# Test: fixed-grid alignment (partial first step after an off-grid restart)
# ---------------------------------------------------------------------------

class TestFirstStepSeconds:
    """When the solve is triggered off the fixed grid (e.g. a restart mid
    interval), step 0 only covers the remaining seconds until the next grid
    boundary while every later step keeps the full battery-model interval."""

    def test_partial_first_step_reduces_soc_gain(self):
        """A shorter first step must deliver proportionally less SoC gain."""
        N = 4
        dt_full = 900.0
        ctrl = make_controller(horizon=N)
        bat = make_battery(dt=dt_full, soc=0.2, max_charge_power_kw=11.0)
        prices = [0.0] * N  # charge immediately, no price incentive to delay

        sol_full = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
            departure_step=None, target_soc=0.8,
            first_step_seconds=dt_full,
        )
        sol_partial = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
            departure_step=None, target_soc=0.8,
            first_step_seconds=dt_full / 3.0,
        )

        B = bat.input_gain
        p0_full = sol_full.optimal_power_kw[0]
        p0_partial = sol_partial.optimal_power_kw[0]
        gain_full = B * p0_full
        gain_partial = (B / 3.0) * p0_partial
        # Both solutions charge at full power immediately (free energy), but
        # the partial first step must deliver roughly a third of the SoC gain.
        assert sol_full.soc_trajectory[0] > sol_partial.soc_trajectory[0]
        assert math.isclose(gain_partial, gain_full / 3.0, rel_tol=0.05)

    def test_later_steps_unaffected_by_partial_first_step(self):
        """Only step 0's dynamics change; later steps keep the full-length gain."""
        N = 4
        dt_full = 900.0
        ctrl = make_controller(horizon=N)
        bat = make_battery(dt=dt_full, soc=0.2, max_charge_power_kw=11.0)
        prices = [0.0] * N

        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
            departure_step=None, target_soc=0.8,
            first_step_seconds=dt_full / 3.0,
        )
        B_full = bat.input_gain
        expected_step1 = min(
            1.0, sol.soc_trajectory[0] + B_full * sol.optimal_power_kw[1],
        )
        assert math.isclose(sol.soc_trajectory[1], expected_step1, abs_tol=1e-6)

    def test_omitted_first_step_seconds_matches_full_interval(self):
        """Without first_step_seconds, behaviour must be unchanged (full dt)."""
        N = 4
        dt_full = 900.0
        ctrl = make_controller(horizon=N)
        bat = make_battery(dt=dt_full, soc=0.2, max_charge_power_kw=11.0)
        prices = [0.0] * N

        sol_default = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
            departure_step=None, target_soc=0.8,
        )
        sol_explicit = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
            departure_step=None, target_soc=0.8,
            first_step_seconds=dt_full,
        )
        assert sol_default.soc_trajectory == sol_explicit.soc_trajectory
