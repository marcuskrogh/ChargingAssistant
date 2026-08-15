# Implementation plan: Danish 16 A / 32 A home charger ratings

## Summary
- Replace the charger-type selector (`ac_1ph` / `ac_3ph` / `dc`) with the two Danish home Type 2 AC ratings: **16 A (11 kW)** and **32 A (22 kW)**.
- Drop DC fast charging and the 1-phase vs 3-phase framing — those are not home wallbox choices in Denmark.
- Keep **Max charge power** so a slower onboard charger can still plan below the wallbox ceiling.

## Scope / Decisions / Constraints
- **In:** `charger_type` values `ac_16a` (11 kW cap) and `ac_32a` (22 kW cap); default **16 A / 11 kW**.
- **In:** Config flow, panel Configuration → Vehicle & Charger, Tuning model-effects label, strings/translations, README.
- **In:** Legacy mapping on load: `ac_1ph` → `ac_16a`; `ac_3ph` → `ac_16a` when configured max power ≤ 11 kW else `ac_32a`; `dc` → `ac_32a`; unknown → default.
- **In:** WebSocket still accepts legacy keys for one release, then normalizes.
- **Out:** Schuko / regular-plug chargers; 1-phase 16 A / 32 A as first-class options (still representable by lowering Max charge power); DC home chargers; changing MPC math.

## Classification
- Class: tweak
- Confidence: high
- Why: Small intentional behaviour delta to the charger-rating enum and copy; not a defect and not a new product slice.

## Workflow
- Template: delta-fast
- Parameters:
  - implement.mode: single
  - implement.verify: tests
  - implement.iteration: one-shot
  - review.mode: single
  - review.depth: focused
  - side_paths: none
- Chain: implement → review-fix → ship
- Rationale: Localized config/UI enum swap with a clear migration map.

## Inputs
- User: Danish home AC wallboxes are 16 A or 32 A; DC and odd phase-only options do not belong.
- Existing dual-field model: wallbox ceiling (`charger_type`) × vehicle/onboard limit (`max_charge_power`).

## Acceptance criteria
- [x] Config flow and panel charger dropdown offer only **16 A (11 kW)** and **32 A (22 kW)**.
- [x] 16 A caps effective model power at 11 kW; 32 A caps at 22 kW.
- [x] New installs default to 16 A and 11 kW max charge power.
- [x] Stored `ac_1ph` / `ac_3ph` / `dc` still load and plan (mapped as above).
- [x] Max charge power still lowers the plan below the wallbox when the car is slower.
- [x] Suite stays green with ≥90% coverage on `custom_components/charging_assistant`.

## Work packages
1. Swap charger type enum, caps, UI, copy, and legacy mapping.
2. Tests for 16 A / 32 A caps, defaults, and legacy mapping.

## Open items
- None. 1-phase wallboxes are intentionally omitted; users with a slower car lower Max charge power.

## Tracker
- Provider: jira
- Story: (none)
- Task: [SWD-340](https://marcusknielsen.atlassian.net/browse/SWD-340)
- Sub-tasks: [SWD-341](https://marcusknielsen.atlassian.net/browse/SWD-341), [SWD-342](https://marcusknielsen.atlassian.net/browse/SWD-342)
- Branch: `cursor/charger-rating-16a-32a-5b18`
- PR: https://github.com/marcuskrogh/ChargingAssistant/pull/102
- Classification: tweak
- Workflow: delta-fast

## Next
`/review-fix SWD-340` — Review the 16 A / 32 A charger-rating PR (same branch/PR)
