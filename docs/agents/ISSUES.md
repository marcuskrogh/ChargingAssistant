# Issues

Continuity mirror for Jira project SWD. Jira is authoritative for status.

| Key | Type | Title | Status | Parent | Artifact | Next |
|-----|------|-------|--------|--------|----------|------|
| SWD-535 | Bug | Overview departure editor closes on background state refresh | Done | | BUG.md | Done |
| SWD-433 | Bug | Home during scheduled away: plan shown but charging never starts | Done | | PLAN.md | Done |
| SWD-340 | Task | Replace charger type options with Danish 16 A / 32 A home AC ratings | Done | | PLAN.md | Done |
| SWD-341 | Subtask | Swap charger type enum and UI to 16 A / 32 A | Done | SWD-340 | PLAN.md | |
| SWD-342 | Subtask | Tests and copy for 16 A / 32 A charger ratings | Done | SWD-340 | PLAN.md | |
| SWD-272 | Bug | Away periods not visible on overview plots | Done | | BUG.md | Done |
| SWD-174 | Bug | No charging planned when current SoC is below minimum SoC | Done | | BUG.md | Done |
| SWD-175 | Task | Hybrid min SoC: soft when idle, hard by scheduled away/departure | Done | | PLAN.md | Done |
| SWD-176 | Sub-task | Drop always-on hard min SoC LP floor | Done | SWD-175 | PLAN.md | |
| SWD-177 | Sub-task | Tests and copy for hybrid min SoC policy | Done | SWD-175 | PLAN.md | |

## Log

- 2026-09-09: SWD-535 shipped; PR https://github.com/marcuskrogh/ChargingAssistant/pull/107; Next Done.
- 2026-09-09: SWD-535 overview departure editor held across poll/hass refresh; branch `cursor/overview-editor-refresh-58a1`; Next `/review-fix SWD-535`.
- 2026-08-27: SWD-433 review-fix CLEAN (focused, 0/0/0); shipping PR #103; Next Done.
- 2026-08-27: SWD-433 implemented; current-slot home-during-away availability fixed; 528 tests pass (92% cov); PR https://github.com/marcuskrogh/ChargingAssistant/pull/103; Next `/review-fix SWD-433`.
- 2026-08-27: SWD-433 defined (bug / fix-fast); current-slot `now <= dt` blocks home-during-away charging; branch `cursor/home-during-away-charge-017f`; Next `/implement SWD-433`.
- 2026-08-15: SWD-340 review-fix CLEAN (focused, 0/0/0); shipping PR #102; Next Done.
- 2026-08-15: SWD-340 defined (tweak / delta-fast); 16 A (11 kW) / 32 A (22 kW) replace ac_1ph / ac_3ph / dc; branch `cursor/charger-rating-16a-32a-5b18`; Next `/implement SWD-340`.
- 2026-08-08: SWD-272 review-fix CLEAN (synced panel JS PANEL_VERSION fallback to 36); shipping PR #101; Next Done.
- 2026-08-08: SWD-272 created; fix implemented on `cursor/fix-overview-away-bands-c098`; PR https://github.com/marcuskrogh/ChargingAssistant/pull/101; status In Review; Next `/review-fix SWD-272`.
- 2026-08-08: SWD-272 created (To Do); root cause — overview away bands still use near-invisible `--chart-away: #3a3f48`; fix on `cursor/fix-overview-away-bands-c098`; Next `/implement SWD-272`.
- 2026-07-31: SWD-174 created (To Do); root cause confirmed — hard min-SoC LP bounds + BatteryModel clip; fix implemented on `cursor/fix-min-soc-below-planning-a730`; PR https://github.com/marcuskrogh/ChargingAssistant/pull/99; status In Review; Next `/review-fix SWD-174`.
- 2026-07-31: review-fix CLEAN (strengthened ASAP multi-step tests); shipping PR #99; Next Done.
- 2026-07-31: SWD-175 hybrid min SoC policy defined (PLAN.md); branch `cursor/hybrid-min-soc-policy-a730`; PR https://github.com/marcuskrogh/ChargingAssistant/pull/100; review CLEAN; shipping.
