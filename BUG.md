# Bug: Away periods not visible on overview plots

## Summary
- Away-period shading on Overview (and other `buildUnifiedTimeline` plots) is effectively invisible.
- SVG bands still use `--chart-away` (`#3a3f48`) at 0.6 opacity, which blends into the dark chart/card background.
- The Schedule Gantt already fixed the same contrast failure with indigo `--sch-away-*` tokens; overview plots never received that fix.

## Repro
1. Configure an enabled away schedule that overlaps the Overview plot domain (e.g. today 08:00–16:00).
2. Open the Charging Assistant Overview page with price + SoC timeline plots.
3. Look for away-window shading on the price and SoC charts.

## Expected
- Scheduled away windows render as clearly visible shaded bands on both Overview plots (and any other page using `buildUnifiedTimeline`).
- Contrast matches the Schedule timeline away treatment (indigo family).

## Actual
- Away `<rect>` elements are emitted in the SVG, but `--chart-away: #3a3f48` at ~0.6 opacity is nearly identical to `--bg-card` / elevated dark surfaces, so bands are unreadable.

## Impact
- Users cannot see when the car is scheduled away on the plan plots, undermining schedule awareness on the primary Overview surface.
- Severity: medium UI regression (data/planning still correct; display broken).

## Suspected area
- `custom_components/charging_assistant/www/js/unified-timeline.js` — `_timelineAwayBands` fill/opacity.
- `custom_components/charging_assistant/www/css/industrial.css` — `--chart-away: #3a3f48`.
- Layer order on the price plot draws away under zone backgrounds (secondary).

## Acceptance criteria
- [x] `--chart-away` (and any stroke token) provides clear contrast on dark chart backgrounds, aligned with `--sch-away-*`.
- [x] `_timelineAwayBands` uses the visible token(s) without stacking a near-invisible base colour + opacity.
- [x] Away bands paint above translucent zone backgrounds on the price plot.
- [x] Timeline harness asserts away shading uses the high-contrast token (not merely that a rect exists).
- [x] Existing timeline / overview harness tests still pass.

## Out of scope
- Changing Schedule Gantt away styling (already correct).
- Backend schedule/MPC availability logic.
- Price Forecast bar-chart page (separate renderer; not the Overview stacked plots).

## Work packages
1. Restyle overview/unified-timeline away bands for contrast; strengthen harness.

## Tracker
- Task: [SWD-272](https://marcusknielsen.atlassian.net/browse/SWD-272)
- Sub-tasks: none
- Branch: `cursor/fix-overview-away-bands-c098`
- PR: https://github.com/marcuskrogh/ChargingAssistant/pull/101

## Next
`/review-fix SWD-272` — Review delivery PR #101