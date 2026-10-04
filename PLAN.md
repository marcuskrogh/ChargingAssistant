# Implementation plan: Mobile panel scroll reaches the real ends

## Summary
- On every panel page, a fast mobile scroll stops short of the real top and the real bottom. A second slow drag is required.
- The page layout and what each page shows stay as they are. The shared scroll container is the fix.
- A fast programmatic scroll lands on the true top and the true bottom.

## Scope / Decisions / Constraints
- One scrollport: the panel `.shell`, sized to the stable small viewport (`100svh`), not `100vh` or `100dvh`.
- The sticky top bar stays. Desktop layout stays.
- Do not change overview Away and Departure, or any other page content.
- Bump the panel cache version in `const.py` and the panel asset query.
- Do not install this on a live Home Assistant and do not restart core.

## Classification
- Class: bug
- Confidence: high
- Why: A fast fling stops before the real ends on every page; the correct ends are known.

## Workflow
- Template: fix-fast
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
- Rationale: One shared scrollport rule; the blast radius is the mobile shell CSS.

## Inputs
- Research: none
- Model: none
- Sandbox: none

## Pass criteria
- From the top of any panel page, a fast scroll reaches the real bottom. From the bottom, a fast scroll reaches the real top. A second slow drag is not required.
- A fast programmatic scroll lands on scroll offset 0 and on the true maximum (`scrollHeight - clientHeight`) with no ancestor inset left over.
- The sticky mobile top bar still sticks inside `.shell`.
- Overview Away and Departure stay under the charging-car hero.
- Panel cache version is bumped in `const.py` and the panel script fallback, and the stylesheet and script keep the `?v=` query.

## Work packages
1. Mobile shell scrollport in `industrial.css`.
2. Panel cache bump and a harness that locks a fast scroll to the true ends.

## Open items
- None.

## Tracker
- Provider: user-directed (no new tracker issue)
- Task: mobile panel scroll reaches the real ends
- Branch: cursor/mobile-scroll-ends-e475
- PR: https://github.com/marcuskrogh/ChargingAssistant/pull/110
- Next: Done
- Classification: bug
- Workflow: fix-fast
