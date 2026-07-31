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
    _format_solver_status,
    _MAX_TIME_PENALTY_TOTAL,
    _PRICE_QUANTIZATION,
)

try:
    import highspy
    HIGHS_AVAILABLE = True
except ImportError:
    HIGHS_AVAILABLE = False

pytestmark = pytest.mark.unit

# Tests that actually build and solve the LP need the solver; pure helpers
# (status formatting, fallback path) must run everywhere so the module never
# silently drops out of coverage.
requires_highs = pytest.mark.skipif(not HIGHS_AVAILABLE, reason="highspy not installed")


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

@requires_highs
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
target_soc=0.8,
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
target_soc=0.8,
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
target_soc=0.8,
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
target_soc=0.8,
        )
        assert sol.total_cost >= 0.0

    def test_solve_returns_mpc_solution_type(self):
        ctrl = make_controller()
        bat = make_battery()
        sol = ctrl.solve(
            soc_current=0.5, battery_model=bat,
            prices=uniform_prices(12), availability=None,
target_soc=0.8,
        )
        assert isinstance(sol, MPCSolution)


# ---------------------------------------------------------------------------
# Test: power bounds
# ---------------------------------------------------------------------------

@requires_highs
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
target_soc=0.8,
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
target_soc=0.8,
        )
        for p in sol.optimal_power_kw:
            assert p < 1e-6


# ---------------------------------------------------------------------------
# Test: optimisation behaviour
# ---------------------------------------------------------------------------

@requires_highs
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
target_soc=0.8,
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
target_soc=0.8,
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
target_soc=0.8,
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
            target_soc=0.8,
            departure_constraints=[(3, 0.8)],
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
target_soc=0.8,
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
target_soc=0.8,
        )
        assert isinstance(sol.status, str)
        assert len(sol.status) > 0


# ---------------------------------------------------------------------------
# Test: recovery when SoC is below the configured minimum
# ---------------------------------------------------------------------------

@requires_highs
class TestBelowMinSocRecovery:
    """Regression: starting below soc_min must still plan charging (SWD-174)."""

    @staticmethod
    def _assert_max_charge_until_floor(sol, soc_min: float, p_max: float, avail=None):
        """Every available step before first reaching soc_min must be at max power."""
        eps = 1e-3
        floor_idx = next(
            (i for i, s in enumerate(sol.soc_trajectory) if s >= soc_min - eps),
            None,
        )
        assert floor_idx is not None, "trajectory never reached soc_min"
        for i in range(floor_idx):
            if avail is not None and not avail[i]:
                assert sol.optimal_power_kw[i] == pytest.approx(0.0, abs=1e-6)
            else:
                assert sol.optimal_power_kw[i] > p_max * 0.99

    def test_below_min_soc_plans_charging_to_floor(self):
        """SoC 20% with min 40% must yield an optimal schedule that recovers."""
        N = 48
        ctrl = make_controller(horizon=N)
        # 15-minute steps, 11 kW — ~4.3% SoC per step; recovery needs multiple steps.
        bat = make_battery(
            soc=0.20,
            soc_min=0.0,
            dt=900.0,
            max_charge_power_kw=11.0,
            capacity_kwh=60.0,
            charge_efficiency=0.95,
        )
        sol = ctrl.solve(
            soc_current=0.20,
            battery_model=bat,
            prices=uniform_prices(N, 0.10),
            availability=None,
            target_soc=0.80,
            soc_min=0.40,
        )
        assert sol.status == "optimal"
        assert any(p > 0.01 for p in sol.optimal_power_kw)
        self._assert_max_charge_until_floor(sol, soc_min=0.40, p_max=bat.max_charge_power_kw)
        assert sol.soc_trajectory[0] == pytest.approx(
            0.20 + bat.input_gain * sol.optimal_power_kw[0], abs=1e-6
        )
        # Trajectory must not jump to min SoC without charging.
        assert sol.soc_trajectory[0] < 0.40

    def test_below_min_soc_with_cheap_later_still_recovers_asap(self):
        """Policy floor recovery must not wait for a later cheap window."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.20, dt=900.0, max_charge_power_kw=11.0)
        prices = [0.40] * 4 + [0.01] * 8
        sol = ctrl.solve(
            soc_current=0.20,
            battery_model=bat,
            prices=prices,
            availability=None,
            target_soc=0.20,  # no extra target above current once at floor
            soc_min=0.40,
        )
        assert sol.status == "optimal"
        # Expensive early steps must still max-charge until the floor is met.
        self._assert_max_charge_until_floor(sol, soc_min=0.40, p_max=bat.max_charge_power_kw)
        assert max(sol.soc_trajectory) >= 0.40 - 1e-3


# ---------------------------------------------------------------------------
# Test: update_config
# ---------------------------------------------------------------------------

@requires_highs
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

    def test_update_time_penalty(self):
        ctrl = make_controller()
        ctrl.update_config(time_penalty=2e-5)
        assert math.isclose(ctrl.config.time_penalty, 2e-5)

    def test_update_unknown_key_is_ignored(self):
        """Unknown config keys must not raise; they are silently skipped."""
        ctrl = make_controller()
        ctrl.update_config(nonexistent_param=99)  # must not raise


@requires_highs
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
target_soc=0.8,
        )
        assert sol.status != "fallback_greedy"


# ---------------------------------------------------------------------------
# Test: None/missing prices
# ---------------------------------------------------------------------------

@requires_highs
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
target_soc=0.8,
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
target_soc=0.8,
        )
        assert len(sol.optimal_power_kw) == N


# ---------------------------------------------------------------------------
# Test: time penalty (tie-break towards early, coherent charging blocks)
# ---------------------------------------------------------------------------

def contiguous_from_start(power_schedule, tol=1e-6):
    """True when all charging sits in one block that starts at step 0."""
    active = [k for k, p in enumerate(power_schedule) if p > tol]
    return active == list(range(len(active)))


@requires_highs
class TestTimePenalty:
    """The small time penalty on the objective must break price ties in
    favour of one coherent charging block as early as possible, without
    ever overriding a genuine price difference."""

    def test_flat_zero_price_charges_in_single_early_block(self):
        """Over a stretch of zero price (only fixed fees), charging must be
        one contiguous block starting at step 0 — not scattered."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=[0.0] * N, availability=None,
target_soc=0.8,
        )
        assert sol.optimal_power_kw[0] > 1e-3
        assert contiguous_from_start(sol.optimal_power_kw, tol=1e-3)

    def test_flat_nonzero_price_charges_in_single_early_block(self):
        """Same tie-break behaviour on a constant non-zero price."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=uniform_prices(N, 0.10), availability=None,
target_soc=0.8,
        )
        assert sol.optimal_power_kw[0] > 1e-3
        assert contiguous_from_start(sol.optimal_power_kw, tol=1e-3)

    def test_penalty_does_not_override_real_price_difference(self):
        """A genuinely cheaper window later in the horizon must still win,
        even against the earlier-is-better tie-break."""
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        # Later window is only 0.001 cheaper — small, but a real difference.
        # Target of 0.6 needs ~4.75 steps, so the 6 cheap steps suffice.
        prices = [0.101] * 6 + [0.100] * 6
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
target_soc=0.6,
        )
        assert sum(sol.optimal_power_kw[:6]) < 1e-3
        assert sum(sol.optimal_power_kw[6:]) > 0.0

    def test_total_cost_excludes_time_penalty(self):
        """Reported total_cost is the pure electricity cost."""
        N = 12
        price = 0.10
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=uniform_prices(N, price), availability=None,
target_soc=0.8,
        )
        expected = price * sum(sol.optimal_power_kw)
        assert math.isclose(sol.total_cost, expected, rel_tol=1e-9)

    def test_zero_time_penalty_still_solves(self):
        """time_penalty=0 must reproduce the plain LP (no tie-break)."""
        N = 12
        ctrl = EVChargingController(MPCConfig(horizon=N, time_penalty=0.0))
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=uniform_prices(N, 0.10), availability=None,
target_soc=0.8,
        )
        assert sol.status != "fallback_greedy"
        assert sum(sol.optimal_power_kw) > 0.0

    def test_greedy_fallback_prefers_early_steps_on_ties(self):
        """The greedy fallback must fill the earliest of equal-price steps."""
        N = 8
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        sol = ctrl._fallback_solution(
            N, 0.2, bat,
            lambda_vec=[0.10] * N,
            penalty_vec=[ctrl.config.time_penalty * k * bat.dt / 3600.0 for k in range(N)],
        )
        assert sol.optimal_power_kw[0] > 0.0
        assert contiguous_from_start(sol.optimal_power_kw, tol=1e-3)

    def test_cap_is_an_order_of_magnitude_below_price_quantization(self):
        """The hard ceiling on the cumulative penalty must sit at least one
        order of magnitude below the 2-decimal price quantization step."""
        assert _MAX_TIME_PENALTY_TOTAL <= _PRICE_QUANTIZATION / 10.0

    def test_long_horizon_never_exceeds_penalty_cap(self):
        """A long, coarse-step horizon with an aggressively configured eps
        would, without the cap, accumulate a penalty of 1e-3 * 499 = 0.499
        currency/kWh at the last step — far above the 0.01 price-quantization
        step. The cap must keep a real 0.01 price gap decisive regardless."""
        N = 500
        ctrl = EVChargingController(MPCConfig(horizon=N, time_penalty=1e-3))
        bat = make_battery(dt=3600.0, soc=0.2, max_charge_power_kw=11.0)
        prices_with_gap = [0.11] * 250 + [0.10] * 250
        sol_gap = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices_with_gap, availability=None,
target_soc=0.21,
        )
        assert sum(sol_gap.optimal_power_kw[:250]) < 1e-3
        assert sum(sol_gap.optimal_power_kw[250:]) > 0.0

    def test_huge_configured_eps_still_respects_cap(self):
        """Even a wildly misconfigured eps must be rescaled so a real 0.01
        price difference always wins over the earliness tie-break."""
        N = 48
        ctrl = EVChargingController(MPCConfig(horizon=N, time_penalty=10.0))
        bat = make_battery(soc=0.2, max_charge_power_kw=11.0)
        prices = [0.11] * 24 + [0.10] * 24
        sol = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
target_soc=0.21,
        )
        assert sum(sol.optimal_power_kw[:24]) < 1e-3
        assert sum(sol.optimal_power_kw[24:]) > 0.0


# ---------------------------------------------------------------------------
# Test: fixed-grid alignment (partial first step after an off-grid restart)
# ---------------------------------------------------------------------------

@requires_highs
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
target_soc=0.8,
            first_step_seconds=dt_full,
        )
        sol_partial = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
target_soc=0.8,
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
target_soc=0.8,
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
target_soc=0.8,
        )
        sol_explicit = ctrl.solve(
            soc_current=0.2, battery_model=bat,
            prices=prices, availability=None,
target_soc=0.8,
            first_step_seconds=dt_full,
        )
        assert sol_default.soc_trajectory == sol_explicit.soc_trajectory

    def test_partial_first_step_is_price_neutral_on_flat_prices(self):
        """A shortened step 0 must not look more expensive per kWh.

        The objective coefficient of step 0 is weighted by the same duration
        fraction as its SoC gain. Without that weighting, energy in the
        partial step costs lambda/first_frac per kWh in the LP, so even one
        second of scheduling latency past the grid boundary made 'now' look
        pricier than identical later prices — the LP deferred charging out
        of step 0 on every solve and the plan receded one step per update
        while the charger never switched on."""
        N = 32
        dt_full = 900.0
        ctrl = make_controller(horizon=N)
        bat = make_battery(dt=dt_full, soc=0.3, max_charge_power_kw=11.0)
        prices = uniform_prices(N, 2.50)  # flat plateau, slack in the window

        for first_step in (dt_full - 1.0, dt_full / 2.0, dt_full / 10.0):
            sol = ctrl.solve(
                soc_current=0.3, battery_model=bat,
                prices=prices, availability=None,
target_soc=0.8,
                first_step_seconds=first_step,
            )
            assert sol.optimal_power_kw[0] > 0.0, (
                f"step 0 deferred at first_step_seconds={first_step}"
            )
            assert contiguous_from_start(sol.optimal_power_kw, tol=1e-3)

    def test_partial_first_step_still_defers_to_strictly_cheaper_step(self):
        """Duration weighting must not over-anchor: a genuinely cheaper
        later price still wins over the current (partial) step."""
        N = 16
        dt_full = 900.0
        ctrl = make_controller(horizon=N)
        bat = make_battery(dt=dt_full, soc=0.3, max_charge_power_kw=11.0)
        prices = [0.11] + [0.10] * (N - 1)

        sol = ctrl.solve(
            soc_current=0.3, battery_model=bat,
            prices=prices, availability=None,
target_soc=0.35,
            first_step_seconds=dt_full / 2.0,
        )
        assert sol.optimal_power_kw[0] < 1e-3

    def test_receding_horizon_plan_does_not_slide_on_flat_prices(self):
        """Closed-loop regression: iterating solve -> apply -> advance on a
        flat-price window must charge from the first iteration instead of
        pushing the whole block one step later each solve."""
        N = 32
        dt_full = 900.0
        ctrl = make_controller(horizon=N)
        bat = make_battery(dt=dt_full, soc=0.3, max_charge_power_kw=11.0)
        prices = uniform_prices(N, 2.50)

        soc = 0.3
        for _ in range(6):
            sol = ctrl.solve(
                soc_current=soc, battery_model=bat,
                prices=prices, availability=None,
target_soc=0.8,
                first_step_seconds=dt_full - 1.0,  # normal scheduling latency
            )
            p0 = sol.optimal_power_kw[0]
            assert p0 > 0.0
            soc = min(1.0, soc + bat.input_gain * p0)
        assert soc > 0.3 + 5 * bat.input_gain * 11.0 * 0.99

    def test_total_cost_weights_partial_first_step(self):
        """Reported cost must count only the energy the partial step buys."""
        N = 16
        dt_full = 900.0
        price = 2.50
        ctrl = make_controller(horizon=N)
        bat = make_battery(dt=dt_full, soc=0.3, max_charge_power_kw=11.0)

        sol = ctrl.solve(
            soc_current=0.3, battery_model=bat,
            prices=uniform_prices(N, price), availability=None,
target_soc=0.6,
            first_step_seconds=dt_full / 2.0,
        )
        expected = price * (
            0.5 * sol.optimal_power_kw[0] + sum(sol.optimal_power_kw[1:])
        )
        assert math.isclose(sol.total_cost, expected, rel_tol=1e-9)


# ---------------------------------------------------------------------------
# Solver-independent behaviour (must run even without highspy)
# ---------------------------------------------------------------------------

class TestFormatSolverStatus:
    """_format_solver_status maps HiGHS statuses to the panel label."""

    @pytest.mark.parametrize(
        ("model_status", "primal_status", "expected"),
        [
            ("HighsModelStatus.kOptimal", None, "optimal"),
            ("HighsModelStatus.kInfeasible", None, "infeasible"),
            ("HighsModelStatus.kUnbounded", None, "unbounded"),
            ("kIterationLimit", 0, "none"),
            ("kIterationLimit", 1, "infeasible"),
            ("kIterationLimit", 2, "feasible"),
            ("kIterationLimit", 7, "unknown"),
            ("kIterationLimit", "2", "feasible"),
            ("kIterationLimit", "9", "unknown"),
            ("kIterationLimit", "kFeasible", "feasible"),
            ("kIterationLimit", "kInfeasiblePoint", "infeasible"),
            ("kIterationLimit", "SomethingElse", "somethingelse"),
            ("kIterationLimit", None, "unknown"),
            ("kIterationLimit", "", "unknown"),
        ],
    )
    def test_status_mapping(self, model_status, primal_status, expected):
        assert _format_solver_status(model_status, primal_status) == expected


class TestSolverFailureFallback:
    """solve() degrades to the greedy fallback when the LP solver dies."""

    def test_solver_exception_produces_greedy_fallback(self, monkeypatch):
        N = 12
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.3)

        def _boom(*args, **kwargs):
            raise RuntimeError("solver exploded")

        monkeypatch.setattr(ctrl, "_solve_highs", _boom)
        prices = [0.10 + 0.01 * i for i in range(N)]
        sol = ctrl.solve(
            soc_current=0.3, battery_model=bat,
            prices=prices, availability=None,
target_soc=0.8,
        )

        assert sol.status == "fallback_greedy"
        assert len(sol.optimal_power_kw) == N
        assert len(sol.soc_trajectory) == N
        assert sol.prices == prices
        assert sol.solve_time_ms >= 0.0
        # Greedy fallback fills the cheapest steps first at max power.
        assert sol.optimal_power_kw[0] == bat.max_charge_power_kw
        assert all(p in (0.0, bat.max_charge_power_kw) for p in sol.optimal_power_kw)

    def test_solver_exception_pads_short_price_forecast(self, monkeypatch):
        """The fallback receives the padded lambda_vec, not the raw prices."""
        N = 8
        ctrl = make_controller(horizon=N)
        bat = make_battery(soc=0.5)
        monkeypatch.setattr(
            ctrl, "_solve_highs",
            lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")),
        )

        sol = ctrl.solve(
            soc_current=0.5, battery_model=bat,
            prices=[0.10, 0.20], availability=None,
target_soc=0.8,
        )

        assert len(sol.prices) == N
        assert sol.prices == [0.10, 0.20] + [0.20] * (N - 2)
        assert len(sol.optimal_power_kw) == N


def test_highspy_installed_in_ci():
    """CI must run the real solver tests; a silent skip would leave the
    most critical module untested while the coverage gate still passes."""
    if os.environ.get("CI") != "1":
        pytest.skip("guard only enforced in CI")
    assert HIGHS_AVAILABLE, "highspy failed to import in CI - controller tests were skipped"
