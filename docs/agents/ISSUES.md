# Issues

Continuity mirror for Jira project SWD. Jira is authoritative for status.

| Key | Type | Title | Status | Parent | Artifact | Next |
|-----|------|-------|--------|--------|----------|------|
| SWD-272 | Bug | Away periods not visible on overview plots | Done | | BUG.md | Done |
| SWD-174 | Bug | No charging planned when current SoC is below minimum SoC | Done | | BUG.md | Done |
| SWD-175 | Task | Hybrid min SoC: soft when idle, hard by scheduled away/departure | Done | | PLAN.md | Done |
| SWD-176 | Sub-task | Drop always-on hard min SoC LP floor | Done | SWD-175 | PLAN.md | |
| SWD-177 | Sub-task | Tests and copy for hybrid min SoC policy | Done | SWD-175 | PLAN.md | |

## Log

- 2026-08-08: SWD-272 review-fix CLEAN (synced panel JS PANEL_VERSION fallback to 36); shipping PR #101; Next Done.
- 2026-08-08: SWD-272 created; fix implemented on `cursor/fix-overview-away-bands-c098`; PR https://github.com/marcuskrogh/ChargingAssistant/pull/101; status In Review; Next `/review-fix SWD-272`.
- 2026-08-08: SWD-272 created (To Do); root cause — overview away bands still use near-invisible `--chart-away: #3a3f48`; fix on `cursor/fix-overview-away-bands-c098`; Next `/implement SWD-272`.
- 2026-07-31: SWD-174 created (To Do); root cause confirmed — hard min-SoC LP bounds + BatteryModel clip; fix implemented on `cursor/fix-min-soc-below-planning-a730`; PR https://github.com/marcuskrogh/ChargingAssistant/pull/99; status In Review; Next `/review-fix SWD-174`.
- 2026-07-31: review-fix CLEAN (strengthened ASAP multi-step tests); shipping PR #99; Next Done.
- 2026-07-31: SWD-175 hybrid min SoC policy defined (PLAN.md); branch `cursor/hybrid-min-soc-policy-a730`; PR https://github.com/marcuskrogh/ChargingAssistant/pull/100; review CLEAN; shipping.
