"""Battery model for the Charging Assistant MPC controller.

Models the EV battery as a linear discrete-time SoC integrator:

    SoC(k+1) = SoC(k) + eta_c * P_c(k) * dt / (E_bat * 3600)

where SoC is in [0, 1], P_c is charging power in kW, eta_c is the
round-trip AC→battery charging efficiency, E_bat is usable battery
capacity in kWh, and dt is the time step in seconds.

This is the standard first-principles EV battery model used in smart
charging MPC literature (cf. Halvgaard et al. 2012, Rivera et al. 2022).
The model is intentionally simple — a single integrator state — which
makes the resulting optimal control problem a pure linear programme (LP)
when the objective is linear in the control input (electricity cost).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import List, Optional
import numpy as np


@dataclass
class BatteryModel:
    """Linear SoC integrator model for an EV battery.

    Parameters
    ----------
    capacity_kwh : float
        Usable battery capacity [kWh].
    charge_efficiency : float
        AC-to-battery charging efficiency (0–1).  Typical onboard charger
        value is 0.90–0.95.
    dt : float
        Time step [s] used for discrete integration.
    soc_min : float
        Policy minimum state of charge (fraction, 0–1) used by the MPC.
        Measured ``soc`` may be below this value (e.g. after raising the
        floor, or plugging in a deeply discharged vehicle); it is not a
        hard clip on the measured state.  Default 0.0.
    soc_max : float
        Maximum state of charge (fraction, 0–1).  Default 1.0.
    max_charge_power_kw : float
        Maximum charging power [kW].
    min_charge_power_kw : float
        Minimum charging power when charger is active [kW].  May be 0.0
        (charger can be fully turned off).
    """

    capacity_kwh: float
    charge_efficiency: float
    dt: float
    soc_min: float = 0.0
    soc_max: float = 1.0
    max_charge_power_kw: float = 7.4
    min_charge_power_kw: float = 0.0

    # Current state (mutable; updated each coordinator cycle)
    soc: float = field(default=0.5, repr=True)

    def __post_init__(self) -> None:
        self.capacity_kwh = max(1e-6, float(self.capacity_kwh))
        self.charge_efficiency = float(np.clip(self.charge_efficiency, 0.0, 1.0))
        self.dt = max(1.0, float(self.dt))
        self.soc_min = float(np.clip(self.soc_min, 0.0, 1.0))
        self.soc_max = float(np.clip(self.soc_max, self.soc_min, 1.0))
        # Preserve measured SoC below the policy floor; only clamp to the
        # physical [0, soc_max] range so raising min_soc cannot erase a deficit.
        self.soc = float(np.clip(self.soc, 0.0, self.soc_max))

    # ------------------------------------------------------------------
    # Derived quantities
    # ------------------------------------------------------------------

    @property
    def input_gain(self) -> float:
        """B coefficient: SoC gain per kW of charging power per second.

        SoC(k+1) = SoC(k) + B * P_c(k)  where P_c is in kW and dt is baked in.
        Units: (fraction) / (kW)   [i.e. B * P_c * dt gives a dimensionless SoC increment]
        """
        return self.charge_efficiency * self.dt / (self.capacity_kwh * 3600.0)

    @property
    def energy_per_step_kwh(self) -> float:
        """Maximum energy that can be delivered per step at full power [kWh]."""
        return self.max_charge_power_kw * self.dt / 3600.0

    def soc_from_percent(self, pct: float) -> float:
        """Convert SoC percentage (0–100) to fraction (0–1)."""
        return float(np.clip(pct / 100.0, 0.0, 1.0))

    def soc_to_percent(self, soc: float) -> float:
        """Convert SoC fraction (0–1) to percentage (0–100)."""
        return float(np.clip(soc * 100.0, 0.0, 100.0))

    def soc_deficit(self, target_soc_fraction: float) -> float:
        """Return the SoC deficit relative to target [fraction]."""
        return max(0.0, target_soc_fraction - self.soc)

    def time_to_full_charge_s(self, target_soc_fraction: Optional[float] = None) -> float:
        """Estimate time to reach target SoC at maximum power [s]."""
        target = target_soc_fraction if target_soc_fraction is not None else self.soc_max
        deficit = self.soc_deficit(target)
        if deficit <= 0.0 or self.max_charge_power_kw <= 0.0:
            return 0.0
        energy_needed_kwh = deficit * self.capacity_kwh / self.charge_efficiency
        return energy_needed_kwh / self.max_charge_power_kw * 3600.0

    # ------------------------------------------------------------------
    # Simulation
    # ------------------------------------------------------------------

    def step(self, power_kw: float) -> float:
        """Advance the SoC by one time step with the given charging power.

        Parameters
        ----------
        power_kw : float
            Charging power [kW] applied during this step.  Must be in
            [0, max_charge_power_kw]; clipped silently.

        Returns
        -------
        float
            New SoC (fraction, clipped to [0, soc_max]).
        """
        p = float(np.clip(power_kw, 0.0, self.max_charge_power_kw))
        new_soc = self.soc + self.input_gain * p
        self.soc = float(np.clip(new_soc, 0.0, self.soc_max))
        return self.soc

    def predict(
        self,
        power_schedule_kw: List[float],
        initial_soc: Optional[float] = None,
    ) -> List[float]:
        """Simulate the battery over a power schedule without mutating state.

        Parameters
        ----------
        power_schedule_kw : list of float
            Charging power [kW] for each future time step.
        initial_soc : float, optional
            Starting SoC (fraction); defaults to current ``soc``.

        Returns
        -------
        list of float
            SoC trajectory [fraction] for steps 1 … len(power_schedule_kw).
        """
        soc = float(initial_soc if initial_soc is not None else self.soc)
        b = self.input_gain
        trajectory: List[float] = []
        for p in power_schedule_kw:
            p_clamped = float(np.clip(p, 0.0, self.max_charge_power_kw))
            soc = float(np.clip(soc + b * p_clamped, 0.0, self.soc_max))
            trajectory.append(soc)
        return trajectory

    def required_charge_steps(
        self,
        target_soc_fraction: float,
        max_steps: int,
    ) -> int:
        """Minimum number of full-power steps needed to reach target from current SoC.

        Returns ``max_steps`` when the target is unreachable within the horizon.
        """
        deficit = self.soc_deficit(target_soc_fraction)
        if deficit <= 0.0:
            return 0
        b = self.input_gain
        steps = int(np.ceil(deficit / (b * self.max_charge_power_kw)))
        return min(steps, max_steps)
