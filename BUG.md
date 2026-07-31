# Bug: No charging planned when current SoC is below minimum SoC

## Summary
- When measured SoC is below the configured minimum (e.g. car at 20% with min SoC 40%), the MPC returns an infeasible LP and plans **no charging**. The published SoC trajectory is falsely clipped up to the minimum, so the panel looks like the car is already at min with nothing to do.

## Repro
1. Set Minimum SoC to 40%.
2. Leave (or set) current SoC at 20% — any value below min that cannot reach min in a single MPC timestep.
3. Enable smart charging with the car connected and available.
4. Observe the charging plan / applied power.

## Expected
- The controller plans charging so SoC recovers to at least the minimum (max power until min is reachable within the horizon constraints, then cost-optimal for any further targets).
- Measured SoC below min is preserved as the true starting state (not silently raised to min).

## Actual
- HiGHS status `infeasible`; `optimal_power_kw` all zeros; `soc_trajectory` values clipped to `soc_min`.
- `BatteryModel` construction with `soc < soc_min` clips `soc` up to `soc_min`, erasing the deficit on rebuild.

## Impact
- User-facing: car can sit indefinitely under the configured floor with no planned charge — core “maintain minimum SoC” promise broken.
- Severity: high for anyone who raises min SoC above current SoC, or plugs in a deeply discharged vehicle.

## Suspected area
- `custom_components/charging_assistant/controller.py` — hard row bounds `soc_min <= SoC(k)` for every horizon step when `soc0 < soc_min`.
- `custom_components/charging_assistant/battery_model.py` — `__post_init__` / `step` / `predict` clip SoC up to `soc_min`.
- Trajectory post-process in `_solve_highs` also clips simulated SoC up to `s_min`.

## Acceptance criteria
- [ ] With SoC 20% and min 40% (typical 11 kW / 15 min step), `solve` returns optimal/feasible and schedules charging until SoC reaches min.
- [ ] `BatteryModel` keeps measured SoC when constructed below `soc_min`.
- [ ] Regression unit tests cover controller recovery and battery model preservation.
- [ ] Existing controller / battery unit tests still pass.

## Out of scope
- Softening min-SoC into a priced slack (hard feasible bounds + max-charge recovery is enough).
- UI/panel copy changes.
- Changing default min SoC or config flow.

## Work packages
1. Make SoC lower bounds reachable when `soc0 < soc_min` (force max charge until min is feasible).
2. Stop clipping measured / simulated SoC upward to policy `soc_min`.
3. Add regression tests.

## Tracker
- Task: [SWD-174](https://marcusknielsen.atlassian.net/browse/SWD-174)
- Sub-tasks: none
- Branch: `cursor/fix-min-soc-below-planning-a730`
- PR: https://github.com/marcuskrogh/ChargingAssistant/pull/99

## Next
`/review-fix SWD-174` — Review and fix-forward on the same branch/PR
