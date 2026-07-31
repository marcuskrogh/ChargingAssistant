# Issues

Continuity mirror for Jira project SWD. Jira is authoritative for status.

| Key | Type | Title | Status | Parent | Artifact | Next |
|-----|------|-------|--------|--------|----------|------|
| SWD-174 | Bug | No charging planned when current SoC is below minimum SoC | Done | | BUG.md | Done |

## Log

- 2026-07-31: SWD-174 created (To Do); root cause confirmed — hard min-SoC LP bounds + BatteryModel clip; fix implemented on `cursor/fix-min-soc-below-planning-a730`; PR https://github.com/marcuskrogh/ChargingAssistant/pull/99; status In Review; Next `/review-fix SWD-174`.
- 2026-07-31: review-fix CLEAN (strengthened ASAP multi-step tests); shipping PR #99; Next Done.
