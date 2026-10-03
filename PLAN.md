# Implementation plan: Overview Away and Departure sections

## Summary
- On the overview page, keep the charging-car hero first.
- Place two matching sections directly under it: Away, then Departure. Each shows the next configured item and an Add control, including when nothing is configured.
- Charging plan plots and the other cards (charging windows, session, and the rest) sit below those sections.
- Add opens the schedules-page add popup for that type and leaves the overview in place.
- Tapping the next away period or the next departure opens the schedule page, where edit and remove stay.
- Remove the inline one-off departure editor. The departure section is a next-item summary of scheduled departures, parallel to away.

## Scope / Decisions / Constraints
- Away is the first of the two sections. Departure is the second. Both use the same section layout (title, Add, one next item or an empty line).
- The next item is the soonest enabled occurrence that has not ended. Skipped occurrences are not the next item. A manual one-off `departure_time` is not this summary.
- When a type has no enabled schedule, the section still renders with Add and an empty line. When schedules exist but none are upcoming, the section still renders with Add.
- Add reuses the schedules-page add form (same fields, same draft). It does not navigate away. Edit and remove are not on these overview sections.
- Tapping the next item opens `#schedule/edit/<id>` so edit and remove stay on the schedule page.
- Match the existing dark mobile panel. Bump the panel cache version.
- Do not install this on a live Home Assistant and do not restart core as part of the change.

## Classification
- Class: feature
- Confidence: high
- Why: New overview sections and add flow, with the product decisions already approved.

## Workflow
- Template: feature-standard
- Parameters:
  - implement.mode: single
  - implement.verify: tests
  - implement.iteration: one-shot
  - test.mode: dedicated
  - harden.mode: dedicated
  - review.mode: single
  - review.depth: focused
  - review.lasers: sequential
  - side_paths: none
  - sandbox: none
- Chain: architect → implement → test → restructure → review → ship
- Rationale: One panel surface with a shared form seam; tests and a structure pass cover the layout and the removed editor.

## Inputs
- Research: none
- Model: none
- Sandbox: none

## Pass criteria
- The charging-car hero renders before the Away section, and Away renders before Departure.
- Away and Departure both render when nothing is configured, and each shows an Add control.
- With schedules configured, each section shows only the next upcoming item of that type.
- Charging plan, charging windows, and session render below the two sections.
- Add away and Add departure open the shared schedules add form (same fields, no delete) and do not leave the overview.
- The next away item and the next departure item link to the schedule page edit route. Those sections have no edit or remove controls.
- The overview no longer renders the inline departure editor (`departure-form`, edit, or save).
- An open Add popup survives a background overview refresh. A failed save leaves it open. Cancel does not write schedules.
- Panel cache version is bumped in `const.py` and the panel script fallback.

## Work packages
1. Shared schedule add form used by the schedules page and overview.
2. Overview Away and Departure sections, popup, and removal of the inline departure editor.
3. Panel cache bump, harness locks, and layout styles for the sections.

## Open items
- None. Product decisions above are settled.

## Tracker
- Provider: none (user-directed ship)
- Task: overview away and departure sections
- Branch: cursor/overview-away-departure-12f9
- PR: opened at ship
- Classification: feature
- Workflow: feature-standard
