# Implementation plan: Home during scheduled away never starts charging

## Summary
- When the car stays plugged in at home during a scheduled away window, Overview shows a charging plan but the charger never starts.
- Root cause: `is_charging_allowed_at` requires `now <= dt` for the home-during-away override. The coordinator horizon is anchored at `floor_to_grid(now)`, so the current slot's `dt` is usually *before* `now`. Availability[0] stays False for the whole slot, the plan slides to the next slot, and the command is never sent.
- Fix the override so a connected car inside an active away occurrence can charge in the current grid slot, same as a normal home period.

## Scope / Decisions / Constraints
- In: `is_charging_allowed_at` / `compute_availability` in `custom_components/charging_assistant/schedule_engine.py`.
- In: regression tests that fail on the current-slot `now <= dt` check.
- Out: changing how future away windows are planned before the car is due to leave.
- Out: charging when the car is unplugged (still blocked).
- Out: UI / away-band rendering.

## Classification
- Class: bug
- Confidence: high
- Why: known-correct behaviour (home-during-away should charge like a normal home period) is failing at execution because the current slot is never available.

## Workflow
- Template: fix-fast
- Parameters:
  - implement.mode: single
  - implement.verify: tests
  - implement.iteration: one-shot
  - review.mode: single
  - review.depth: focused
  - side_paths: none
  - sandbox: none
- Chain: implement → review-fix → ship
- Rationale: Localized availability-mask defect with a clear regression test; no new layers or API.

## Inputs
- Research: none
- Model: none
- Sandbox: none

## Acceptance criteria
- [x] A plugged-in car during an active away window has `availability[0] is True` even when `now` is mid-slot (`grid_start < now`).
- [x] Later slots in that same away occurrence remain available while plugged in.
- [x] An unplugged car during an away window remains unavailable.
- [x] Future away occurrences stay blocked while `now` is still before that occurrence starts.
- [x] Existing schedule-engine and coordinator availability tests still pass.

## Work packages
1. Fix current-slot availability for a connected car in an active away window; add unit + coordinator regression tests.

## Open items
- None.

## Tracker
- Provider: jira
- Story: —
- Task: [SWD-433](https://marcusknielsen.atlassian.net/browse/SWD-433)
- Sub-tasks: none
- Branch: `cursor/home-during-away-charge-017f`
- PR: https://github.com/marcuskrogh/ChargingAssistant/pull/103
- Classification: bug
- Workflow: fix-fast

## Next
`/review-fix SWD-433` — Focused review of the availability-mask fix on the same PR
