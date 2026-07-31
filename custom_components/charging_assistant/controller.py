"""MPC controller for EV smart charging.

Solves a Linear Programme (LP) over the prediction horizon to find the
cheapest charging schedule that satisfies the departure constraint.

Problem formulation
-------------------
Decision variables: u = [P_c(0), …, P_c(N-1), slack]  (length N+1)

Minimise:
    sum_{k=0}^{N-1} (lambda(k) + eps * t_k) * P_c(k) * dt_k/3600  +  rho * slack

where dt_k is the actual duration of step k (dt for every step except a
possibly shortened step 0, see ``first_step_seconds``). Weighting each
coefficient by the step's true duration prices *energy*, not power: a
partial first step must cost proportionally less per unit of power, or the
LP would see the current step as more expensive per kWh than identical
later prices and perpetually defer charging out of it — the plan would
recede one step per solve and the charger would never switch on.

t_k = k * dt/3600 is the time offset of step k [hours] and eps is a
small time penalty (currency/kWh per hour of delay).  The penalty is orders
of magnitude below any real price difference, so it never changes *where*
charging is cheapest — it only breaks ties.  Over a stretch of constant
price the LP would otherwise be free to scatter charging anywhere in the
stretch; the penalty makes it plan one coherent block at the start.

Prices are typically quantised to 2 decimal places, i.e. the smallest real
price difference is 0.01 currency/kWh.  eps * t_k grows with the horizon
length and the update interval, so left unchecked a long horizon or a coarse
update interval could accumulate a total penalty that rivals or exceeds that
quantisation step and start overriding real price differences instead of
just breaking ties among equal ones.  eps is therefore rescaled per solve so
the cumulative penalty at the last horizon step never exceeds
``_MAX_TIME_PENALTY_TOTAL`` (one order of magnitude below the 0.01
quantisation step), independent of horizon or update interval.

Subject to:
    SoC(k+1) = SoC(k) + B * P_c(k)     battery dynamics
    0 <= P_c(k) <= P_max * avail(k)     charger limits + availability
    SoC_lb(k) <= SoC(k+1) <= soc_max    state bounds (all k)
    SoC(N) + slack >= soc_target        soft departure SoC constraint
    slack >= 0                          non-negative slack

where SoC_lb(k) = min(soc_min, soc0 + max reachable charge through step k).
When already below ``soc_min``, early steps therefore force maximum charging
until the floor is reachable; once reachable, ``soc_min`` is enforced hard.
This keeps the LP feasible when the car starts under the configured minimum
(a hard ``soc_min`` on every step would be infeasible if recovery needs more
than one timestep, and HiGHS would return a zero-power “solution”).

where B = eta_c * dt / (E_bat * 3600).

The LP is set up in standard form and solved via HiGHS (highspy).
All units: power in kW, SoC as fraction (0–1), prices in currency/kWh,
time step dt in seconds.

References
----------
* Halvgaard, R. et al. (2012). Economic Model Predictive Control for
  Building Climate Control in a Smart Grid. IEEE ISGT Europe.
* Rivera, S. et al. (2022). Smart EV Charging Scheduling via
  Receding-Horizon LP. Applied Energy.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from typing import List, Optional, Tuple

import numpy as np

_LOGGER = logging.getLogger(__name__)

# Prices are conventionally quantised to 2 decimal places, so the smallest
# real price difference is 0.01 currency/kWh. The cumulative time penalty
# (eps * t_k at the last horizon step) is capped an order of magnitude below
# that, so it can only ever break ties between equal prices and can never be
# mistaken for — or override — a genuine price difference.
_PRICE_QUANTIZATION = 0.01
_MAX_TIME_PENALTY_TOTAL = _PRICE_QUANTIZATION / 10.0

_PRIMAL_STATUS_LABELS = {
    0: "none",
    1: "infeasible",
    2: "feasible",
}


def _format_solver_status(model_status, primal_status) -> str:
    """Map HiGHS model/primal status codes to a short panel label."""
    model_s = str(model_status)
    if "Optimal" in model_s:
        return "optimal"
    if "Infeasible" in model_s:
        return "infeasible"
    if "Unbounded" in model_s:
        return "unbounded"

    if isinstance(primal_status, int):
        return _PRIMAL_STATUS_LABELS.get(primal_status, "unknown")

    primal_s = str(primal_status) if primal_status is not None else ""
    if primal_s.isdigit():
        return _PRIMAL_STATUS_LABELS.get(int(primal_s), "unknown")
    if "Feasible" in primal_s:
        return "feasible"
    if "Infeasible" in primal_s:
        return "infeasible"
    if primal_s:
        return primal_s.lower()
    return "unknown"


@dataclass
class MPCSolution:
    """Result from one MPC solve."""

    optimal_power_kw: List[float]   # charging power for each step [kW]
    soc_trajectory: List[float]     # predicted SoC for each step [fraction]
    total_cost: float               # predicted electricity cost [currency]
    departure_slack: float          # slack on departure SoC constraint [fraction]
    status: str                     # solver status string
    solve_time_ms: float            # wall-clock solve time [ms]
    prices: List[float]             # price forecast used [currency/kWh]


@dataclass
class MPCConfig:
    """Configuration for the MPC controller."""

    horizon: int = 48                    # number of steps in prediction horizon
    departure_penalty: float = 10000.0   # rho: cost per unit of missed SoC at departure
    grid_limit_kw: float = 0.0          # max grid import [kW]; 0 = unlimited
    fallback_price: float = 0.10        # price [currency/kWh] used when forecast unavailable
    time_penalty: float = 1e-5          # eps: tie-break cost [currency/kWh per hour of delay];
                                         # cumulative effect is capped at solve time, see
                                         # _MAX_TIME_PENALTY_TOTAL


class EVChargingController:
    """MPC controller for optimal EV charging schedule computation.

    Solves an LP each update cycle to find the minimum-cost charging
    schedule over the prediction horizon, subject to battery dynamics,
    power limits, and the soft departure SoC constraint.

    Usage::

        controller = EVChargingController(config)
        solution = controller.solve(
            soc_current=0.30,
            battery_model=model,
            prices=price_forecast,
            availability=avail_mask,
            target_soc=0.80,
        )
    """

    def __init__(self, config: Optional[MPCConfig] = None) -> None:
        self._config = config or MPCConfig()

    @property
    def config(self) -> MPCConfig:
        return self._config

    def update_config(self, **kwargs) -> None:
        """Update configuration parameters in-place."""
        for key, value in kwargs.items():
            if hasattr(self._config, key):
                setattr(self._config, key, value)

    def solve(
        self,
        soc_current: float,
        battery_model,
        prices: Optional[List[float]],
        availability: Optional[List[bool]],
        target_soc: float,
        soc_min: Optional[float] = None,
        soc_max: Optional[float] = None,
        departure_constraints: Optional[List[Tuple[int, float]]] = None,
        first_step_seconds: Optional[float] = None,
    ) -> MPCSolution:
        """Solve the LP for the optimal charging schedule.

        Parameters
        ----------
        soc_current : float
            Current battery SoC [fraction, 0–1].
        battery_model : BatteryModel
            Battery model providing ``input_gain`` and power limits.
        prices : list of float or None
            Electricity prices [currency/kWh] for each of the N horizon steps.
            If None or shorter than N, padded with ``config.fallback_price``.
        availability : list of bool or None
            Per-step charger availability mask (True = car connected + charging
            allowed).  If None, assumed always available.  Shorter lists are
            padded with the last value.
        target_soc : float
            Required SoC at departure [fraction, 0–1].  Used when
            ``departure_constraints`` is None (default constraint at horizon end).
        departure_constraints : list of (int, float) or None
            Multiple soft SoC targets: ``(step_index, target_soc_fraction)``
            pairs.  When set, replaces the default end-of-horizon ``target_soc``.
        soc_min : float, optional
            Minimum allowed SoC throughout the horizon [fraction].
            Defaults to ``battery_model.soc_min``.
        soc_max : float, optional
            Maximum allowed SoC throughout the horizon [fraction].
            Defaults to ``battery_model.soc_max``.
        first_step_seconds : float, optional
            Actual duration [s] of step 0, when it differs from
            ``battery_model.dt``. The MPC horizon is anchored to a fixed
            wall-clock grid (e.g. 00:00, 00:15, 00:30, ...); when the solve
            is triggered off-grid (e.g. right after a restart), step 0 covers
            only the remaining time until the next grid boundary while every
            later step keeps the full grid interval. Defaults to
            ``battery_model.dt`` (i.e. no adjustment) when omitted.

        Returns
        -------
        MPCSolution
        """
        t0 = time.perf_counter()

        N = self._config.horizon
        rho = self._config.departure_penalty
        B_full = battery_model.input_gain
        dt_full = battery_model.dt
        if first_step_seconds is not None and dt_full > 0:
            first_frac = float(np.clip(first_step_seconds / dt_full, 0.0, 1.0))
        else:
            first_frac = 1.0
        B_vec = [B_full * first_frac] + [B_full] * (N - 1) if N > 0 else []
        P_max = battery_model.max_charge_power_kw
        P_min = battery_model.min_charge_power_kw
        s_min = soc_min if soc_min is not None else battery_model.soc_min
        s_max = soc_max if soc_max is not None else battery_model.soc_max

        # Apply grid limit (if set)
        if self._config.grid_limit_kw > 0.0:
            P_max = min(P_max, self._config.grid_limit_kw)

        # Pad / truncate price forecast
        fallback = self._config.fallback_price
        if prices is None or len(prices) == 0:
            lambda_vec = [fallback] * N
        else:
            lambda_vec = list(prices[:N])
            while len(lambda_vec) < N:
                lambda_vec.append(lambda_vec[-1] if lambda_vec else fallback)

        # Availability mask
        if availability is None or len(availability) == 0:
            avail = [True] * N
        else:
            avail = list(availability[:N])
            while len(avail) < N:
                avail.append(avail[-1])

        if departure_constraints is not None:
            effective_constraints = list(departure_constraints)
        else:
            effective_constraints = [(N, float(target_soc))]

        # Time penalty: eps * t_k added to each price coefficient so that,
        # when prices tie, charging is planned as one coherent block as early
        # as possible instead of scattered across the equal-price stretch.
        # eps is rescaled so the cumulative penalty at the last step never
        # exceeds _MAX_TIME_PENALTY_TOTAL, regardless of horizon or update
        # interval (see module docstring).
        eps = max(0.0, float(self._config.time_penalty))
        t_max_hours = (N - 1) * dt_full / 3600.0 if N > 1 else 0.0
        if t_max_hours > 0.0 and eps * t_max_hours > _MAX_TIME_PENALTY_TOTAL:
            eps = _MAX_TIME_PENALTY_TOTAL / t_max_hours
        penalty_vec = [eps * k * dt_full / 3600.0 for k in range(N)]

        # Per-step duration fractions: objective coefficients are weighted by
        # these so cost is proportional to energy, keeping a shortened step 0
        # price-neutral per kWh against later steps (see module docstring).
        step_frac = [first_frac] + [1.0] * (N - 1) if N > 0 else []

        try:
            sol = self._solve_highs(
                N=N,
                soc0=float(soc_current),
                B_vec=[float(b) for b in B_vec],
                P_min=float(P_min),
                P_max=float(P_max),
                s_min=float(s_min),
                s_max=float(s_max),
                lambda_vec=lambda_vec,
                penalty_vec=penalty_vec,
                step_frac=step_frac,
                avail=avail,
                departure_constraints=effective_constraints,
                rho=float(rho),
            )
        except Exception as exc:
            _LOGGER.error("Charging Assistant MPC solve failed: %s", exc)
            sol = self._fallback_solution(
                N, soc_current, battery_model, lambda_vec, penalty_vec, first_frac,
            )

        solve_time_ms = (time.perf_counter() - t0) * 1000.0
        sol.solve_time_ms = solve_time_ms
        sol.prices = lambda_vec
        return sol

    # ------------------------------------------------------------------
    # HiGHS LP solver
    # ------------------------------------------------------------------

    @staticmethod
    def _set_objective_costs(h, costs: List[float]) -> None:
        """Apply objective coefficients across installed highspy versions."""
        n_vars = len(costs)
        if hasattr(h, "changeColsCostByRange"):
            h.changeColsCostByRange(0, n_vars - 1, costs)
        elif hasattr(h, "changeColsCost"):
            h.changeColsCost(n_vars, list(range(n_vars)), costs)
        else:
            for idx, cost in enumerate(costs):
                h.changeColCost(idx, cost)

    def _solve_highs(
        self,
        N: int,
        soc0: float,
        B_vec: List[float],
        P_min: float,
        P_max: float,
        s_min: float,
        s_max: float,
        lambda_vec: List[float],
        penalty_vec: List[float],
        step_frac: List[float],
        avail: List[bool],
        departure_constraints: List[Tuple[int, float]],
        rho: float,
    ) -> MPCSolution:
        """Build and solve the LP via HiGHS (highspy).

        Decision variables: [P_c(0), …, P_c(N-1), slack_0, …, slack_M-1]
        """
        try:
            import highspy
        except ImportError as e:
            raise RuntimeError("highspy not installed") from e

        h = highspy.Highs()
        h.slack_idx = N
        h.silent()

        n_constraints = len(departure_constraints)
        constraint_at_step: dict[int, list[tuple[float, int]]] = {}
        for i, (step, target) in enumerate(departure_constraints):
            constraint_at_step.setdefault(step, []).append((target, N + i))

        # Objective: minimise cost + time tie-break + rho * sum(slack_i).
        # Coefficients are weighted by each step's duration fraction so the
        # LP prices energy, not power — a shortened step 0 costs
        # proportionally less per unit of power, matching its reduced gain
        # in the dynamics (B_vec), and stays price-neutral per kWh.
        costs = [
            (lam + pen) * frac
            for lam, pen, frac in zip(lambda_vec, penalty_vec, step_frac)
        ] + [rho] * n_constraints

        for k in range(N):
            ub = P_max if avail[k] else 0.0
            lb = P_min if avail[k] else 0.0
            h.addVar(lb, ub)

        for _ in range(n_constraints):
            h.addVar(0.0, highspy.kHighsInf)

        self._set_objective_costs(h, costs)
        h.changeObjectiveSense(highspy.ObjSense.kMinimize)

        # Cumulative max SoC gain through step k. When soc0 < s_min, requiring
        # SoC(k) >= s_min on every early step makes the LP infeasible if
        # recovery needs more than one timestep. Cap the lower bound at what
        # max charging can achieve so under-min starts force full power until
        # the floor is reachable, then enforce s_min hard.
        cum_max = 0.0
        for k in range(1, N + 1):
            indices = list(range(k))
            values = list(B_vec[:k])
            p_ub = P_max if avail[k - 1] else 0.0
            cum_max += B_vec[k - 1] * p_ub
            lb_row = min(s_min - soc0, cum_max)
            ub_row = s_max - soc0
            h.addRow(lb_row, ub_row, len(indices), indices, values)

            for target, slack_idx in constraint_at_step.get(k, []):
                dept_lb = max(target - soc0, 0.0)
                dep_indices = list(range(k)) + [slack_idx]
                dep_values = list(B_vec[:k]) + [1.0]
                h.addRow(dept_lb, highspy.kHighsInf, len(dep_indices), dep_indices, dep_values)

        h.run()

        info = h.getInfoValue("primal_solution_status")
        primal_status = info[1] if info else None
        model_status = h.getModelStatus()
        status_str = _format_solver_status(model_status, primal_status)
        is_optimal = status_str == "optimal"

        if not is_optimal:
            _LOGGER.warning("Charging Assistant LP status: %s — using feasibility solution", status_str)

        sol = h.getSolution()
        col_values = list(sol.col_value) if hasattr(sol, "col_value") else []

        if len(col_values) >= N:
            power_schedule = [max(0.0, float(col_values[k])) for k in range(N)]
            slack_vals = [
                float(col_values[N + i]) for i in range(n_constraints)
                if len(col_values) > N + i
            ]
            slack = max(slack_vals) if slack_vals else 0.0
        else:
            power_schedule = [0.0] * N
            slack = 0.0

        # Simulate SoC trajectory. Floor at min(s_min, soc0) so a start below
        # the policy minimum is not falsely raised to s_min in the plan.
        soc_floor = min(s_min, soc0)
        soc_traj = []
        soc = soc0
        for i, p in enumerate(power_schedule):
            soc = float(np.clip(soc + B_vec[i] * p, soc_floor, s_max))
            soc_traj.append(soc)

        # Compute actual electricity cost (step 0 delivers only its
        # duration fraction of a full step's energy)
        total_cost = sum(
            lambda_vec[k] * power_schedule[k] * step_frac[k] for k in range(N)
        )

        return MPCSolution(
            optimal_power_kw=power_schedule,
            soc_trajectory=soc_traj,
            total_cost=total_cost,
            departure_slack=max(0.0, slack),
            status=status_str,
            solve_time_ms=0.0,
            prices=lambda_vec,
        )

    # ------------------------------------------------------------------
    # Fallback (greedy) solution when LP fails
    # ------------------------------------------------------------------

    def _fallback_solution(
        self,
        N: int,
        soc_current: float,
        battery_model,
        lambda_vec: List[float],
        penalty_vec: Optional[List[float]] = None,
        first_frac: float = 1.0,
    ) -> MPCSolution:
        """Greedy fallback: charge during the N cheapest available hours."""
        _LOGGER.warning("Charging Assistant: using greedy fallback charging schedule")

        B_full = battery_model.input_gain
        B_vec = [B_full * first_frac] + [B_full] * (N - 1) if N > 0 else []
        P_max = battery_model.max_charge_power_kw
        s_max = battery_model.soc_max

        # Sort steps by price plus time tie-break, fill cheapest first
        if penalty_vec is None:
            penalty_vec = [0.0] * N
        indexed = sorted(enumerate(lambda_vec), key=lambda x: x[1] + penalty_vec[x[0]])
        power = [0.0] * N
        soc = soc_current
        for idx, price in indexed:
            if soc >= s_max:
                break
            power[idx] = P_max
            soc = min(soc + B_vec[idx] * P_max, s_max)

        soc = soc_current
        soc_traj = []
        for i, p in enumerate(power):
            soc = float(np.clip(soc + B_vec[i] * p, 0.0, s_max))
            soc_traj.append(soc)

        total_cost = sum(lambda_vec[k] * power[k] for k in range(N))
        return MPCSolution(
            optimal_power_kw=power,
            soc_trajectory=soc_traj,
            total_cost=total_cost,
            departure_slack=0.0,
            status="fallback_greedy",
            solve_time_ms=0.0,
            prices=lambda_vec,
        )
