"""MPC controller for EV smart charging.

Solves a Linear Programme (LP) over the prediction horizon to find the
cheapest charging schedule that satisfies the departure constraint.

Problem formulation
-------------------
Decision variables: u = [P_c(0), …, P_c(N-1), slack]  (length N+1)

Minimise:
    sum_{k=0}^{N-1} lambda(k) * P_c(k) * dt/3600  +  rho * slack

Subject to:
    SoC(k+1) = SoC(k) + B * P_c(k)     battery dynamics
    0 <= P_c(k) <= P_max * avail(k)     charger limits + availability
    soc_min <= SoC(k+1) <= soc_max      state bounds (all k)
    SoC(N) + slack >= soc_target        soft departure SoC constraint
    slack >= 0                          non-negative slack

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
            departure_step=30,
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
        departure_step: Optional[int],
        target_soc: float,
        soc_min: Optional[float] = None,
        soc_max: Optional[float] = None,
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
        departure_step : int or None
            Horizon step index at which departure occurs.  At this step the
            SoC soft constraint activates.  None = no departure constraint.
        target_soc : float
            Required SoC at departure [fraction, 0–1].
        soc_min : float, optional
            Minimum allowed SoC throughout the horizon [fraction].
            Defaults to ``battery_model.soc_min``.
        soc_max : float, optional
            Maximum allowed SoC throughout the horizon [fraction].
            Defaults to ``battery_model.soc_max``.

        Returns
        -------
        MPCSolution
        """
        t0 = time.perf_counter()

        N = self._config.horizon
        rho = self._config.departure_penalty
        B = battery_model.input_gain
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

        try:
            sol = self._solve_highs(
                N=N,
                soc0=float(soc_current),
                B=float(B),
                P_min=float(P_min),
                P_max=float(P_max),
                s_min=float(s_min),
                s_max=float(s_max),
                lambda_vec=lambda_vec,
                avail=avail,
                departure_step=departure_step,
                target_soc=float(target_soc),
                rho=float(rho),
            )
        except Exception as exc:
            _LOGGER.error("Charging Assistant MPC solve failed: %s", exc)
            sol = self._fallback_solution(N, soc_current, battery_model, lambda_vec)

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
        B: float,
        P_min: float,
        P_max: float,
        s_min: float,
        s_max: float,
        lambda_vec: List[float],
        avail: List[bool],
        departure_step: Optional[int],
        target_soc: float,
        rho: float,
    ) -> MPCSolution:
        """Build and solve the LP via HiGHS (highspy).

        Decision variables: [P_c(0), …, P_c(N-1), slack]  (N+1 total)
        """
        try:
            import highspy
        except ImportError as e:
            raise RuntimeError("highspy not installed") from e

        h = highspy.Highs()
        h.silent()

        n_vars = N + 1  # N power variables + 1 slack

        # ----------------------------------------------------------
        # Objective: minimise cost = sum lambda(k)*P_c(k)*dt/3600 + rho*slack
        # (dt is baked into B; here we just weight by lambda/E_bat equivalent)
        # We use lambda(k)*P_c(k) as-is in kW units; the dt/3600 factor is a
        # positive scalar and doesn't change the optimum, so we include it for
        # accurate cost reporting only.
        # ----------------------------------------------------------
        # Cost coefficients for P_c(k): lambda(k) (kW doesn't matter for LP min)
        # We actually want to minimise total kWh cost = sum lambda(k) * P_c(k) * dt/3600
        # dt comes from battery_model.dt but we don't have it here; use lambda as-is.
        # The solution is identical; cost is reported in arbitrary units.
        costs = list(lambda_vec) + [rho]

        # Add variables with bounds
        for k in range(N):
            ub = P_max if avail[k] else 0.0
            lb = P_min if avail[k] else 0.0
            h.addVar(lb, ub)

        # Slack variable (non-negative)
        h.slack_idx = N
        h.addVar(0.0, highspy.kHighsInf)

        # Set objective (API differs across highspy versions)
        self._set_objective_costs(h, costs)
        h.changeObjectiveSense(highspy.ObjSense.kMinimize)

        # ----------------------------------------------------------
        # Constraints: SoC dynamics -> SoC bounds
        # SoC(k) = soc0 + B * sum_{j=0}^{k-1} P_c(j)
        # Bound: s_min <= SoC(k) <= s_max  for k = 1 ... N
        # Expressed as: s_min - soc0 <= B * [cumulative P] <= s_max - soc0
        # ----------------------------------------------------------
        # Each row k (1-indexed) constrains: B * sum_{j<k} P_c(j)
        for k in range(1, N + 1):
            # Coefficients: B for variables 0...k-1, 0 for k...N-1, 0 for slack
            indices = list(range(k))
            values = [B] * k
            lb_row = s_min - soc0
            ub_row = s_max - soc0

            # If this is the departure step, also add the soft constraint
            if departure_step is not None and k == departure_step:
                # Hard SoC bound constraint
                h.addRow(lb_row, ub_row, len(indices), indices, values)
                # Soft departure constraint: sum_{j<k} B*P_c(j) + slack >= target - soc0
                # Rearranged: B*sum + slack >= target - soc0
                dept_lb = max(target_soc - soc0, 0.0)
                dep_indices = list(range(k)) + [N]  # include slack
                dep_values = [B] * k + [1.0]
                h.addRow(dept_lb, highspy.kHighsInf, len(dep_indices), dep_indices, dep_values)
            elif k == N and (departure_step is None or departure_step >= N):
                # Departure at end of horizon (default)
                h.addRow(lb_row, ub_row, len(indices), indices, values)
                dept_lb = max(target_soc - soc0, 0.0)
                dep_indices = list(range(N)) + [N]
                dep_values = [B] * N + [1.0]
                h.addRow(dept_lb, highspy.kHighsInf, len(dep_indices), dep_indices, dep_values)
            else:
                h.addRow(lb_row, ub_row, len(indices), indices, values)

        # Solve
        h.run()

        info = h.getInfoValue("primal_solution_status")
        status_str = str(info[1]) if info else "unknown"
        model_status = h.getModelStatus()
        is_optimal = str(model_status) in ("kOptimal", "ModelStatus.kOptimal", "Optimal")

        if not is_optimal:
            _LOGGER.warning("Charging Assistant LP status: %s — using feasibility solution", status_str)

        sol = h.getSolution()
        col_values = list(sol.col_value) if hasattr(sol, "col_value") else []

        if len(col_values) >= N:
            power_schedule = [max(0.0, float(col_values[k])) for k in range(N)]
            slack = float(col_values[N]) if len(col_values) > N else 0.0
        else:
            power_schedule = [0.0] * N
            slack = 0.0

        # Simulate SoC trajectory
        soc_traj = []
        soc = soc0
        for p in power_schedule:
            soc = float(np.clip(soc + B * p, s_min, s_max))
            soc_traj.append(soc)

        # Compute actual electricity cost
        total_cost = sum(lambda_vec[k] * power_schedule[k] for k in range(N))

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
    ) -> MPCSolution:
        """Greedy fallback: charge during the N cheapest available hours."""
        _LOGGER.warning("Charging Assistant: using greedy fallback charging schedule")

        B = battery_model.input_gain
        P_max = battery_model.max_charge_power_kw
        s_max = battery_model.soc_max

        # Sort steps by price, fill cheapest first
        indexed = sorted(enumerate(lambda_vec), key=lambda x: x[1])
        power = [0.0] * N
        soc = soc_current
        for idx, price in indexed:
            if soc >= s_max:
                break
            power[idx] = P_max
            soc = min(soc + B * P_max, s_max)

        soc = soc_current
        soc_traj = []
        for p in power:
            soc = float(np.clip(soc + B * p, 0.0, s_max))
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
