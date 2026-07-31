# Implementation plan: Hybrid Minimum SoC policy

## Summary
- Minimum SoC is a **schedule-tied floor** (at away/departure start), not an always-on hard LP bound that forces max-power charging regardless of price.
- **No schedules:** do not ASAP-charge to min; charging follows the existing price-optimal path toward horizon targets.
- **With away/departure:** keep planning to reach at least min (or the departure target) by that start time.

## Scope / Decisions / Constraints
- **In:** Remove hard per-step `soc_min` bounds introduced/tightened by SWD-174 ASAP recovery; retain feasible LP when measured SoC &lt; min (BatteryModel still must not raise measured SoC to min).
- **In:** Keep schedule-engine behaviour: away without “departure at start” → soft constraint at window start with `min_soc`; departure / away-with-departure → target at start.
- **In:** Update user-facing copy that says min is maintained “at all times” / “never scheduled below”.
- **Out:** Soft priced slack dedicated only to min (horizon target + schedule constraints are enough); force-charge UX; changing default min/target values; panel redesign.

## Inputs (supportive — not substitutes for decisions above)
- Define session: hybrid preferred; empty calendar = soft/price-aware, not max-cost ASAP.
- Prior: SWD-174 fixed infeasible LP below min (keep BatteryModel + feasibility lessons; drop always-on hard floor).

## Acceptance criteria
- [ ] Below min SoC, expensive early / cheap late prices, **no** away/departure deadline in the solve inputs → optimizer does **not** max-charge early solely to restore min.
- [ ] Away without departure-at-start still produces a min-SoC constraint at window start and the plan meets ≥ min by that step (price-optimal before it).
- [ ] Measured SoC below policy min is still preserved on BatteryModel construction.
- [ ] Unit/integration tests cover the above; suite stays green with ≥90% coverage on the component.

## Work packages
1. Controller: physical SoC lower bound only (`SoC >= 0`); document hybrid policy; stop cum_max ASAP forcing.
2. Tests + copy: replace ASAP recovery tests; update const/README/config hint strings.

## Open items
- None for this ship. (Whether empty-calendar should stop chasing `target_soc` at horizon end is a separate product question.)

## Tracker
- Provider: jira
- Story: (none)
- Task: [SWD-175](https://marcusknielsen.atlassian.net/browse/SWD-175)
- Sub-tasks: [SWD-176](https://marcusknielsen.atlassian.net/browse/SWD-176), [SWD-177](https://marcusknielsen.atlassian.net/browse/SWD-177)
- Branch: `cursor/hybrid-min-soc-policy-a730`
- PR: https://github.com/marcuskrogh/ChargingAssistant/pull/100
- Status: **Shipped**

## Next
Done — phase closed.
