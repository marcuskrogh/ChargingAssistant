## WP1 — CSS Design System Extension
**Status:** COMPLETE

Added 35+ new component classes to industrial.css covering:
- Hero status card (.hero-status, .hero-status__*)
- SoC progress bar (.soc-bar, .soc-bar__fill, .soc-bar__marker)
- Mode strip indicator (.mode-strip, .mode-strip--charging/idle/advisory/manual)
- Secondary metrics (.hero-metric, .hero-metric__value/label)
- Stacked mini-charts (.chart-stack, .chart-mini)
- Charge window pills (.charge-window, .charge-window__*)
- Inline departure display (.departure-inline, .departure-inline__*)
- Session KPI row (.session-kpi-row, .session-kpi)
- Toggle link utility (.toggle-link)
- Mobile responsive additions

No existing classes were modified.

## WP2 — Overview Hero Status Section
**Status:** COMPLETE

Redesigned the overview page top section:
- Added buildHeroStatus() — hero card with large SoC, fill bar with min/target markers, mode strip
- Mode strip shows operating state clearly: CHARGING / SMART IDLE / ADVISORY / DISCONNECTED / FORCE / MANUAL with one-line explanation
- Secondary metrics row: power, departure time, target SoC
- Session energy/cost moved to collapsible "Session details" toggle
- Added buildChargeWindowsCard() — charge windows as visual pills (max 3 shown, "+N more" toggle)
- Added buildDepartureInline() — always-visible departure card with inline editing
- Advisory banner made compact (2 lines)
- Removed circular SVG gauge from main flow (buildGaugeSvg kept but unused)

## WP5 — Schedule Page Polish
**Status:** COMPLETE

- Removed complex SVG weekly timeline; replaced with clean plain-text schedule summary
- Added compressDays() helper for human-readable day range labels (Mon–Fri, Sat–Sun, etc.)
- Improved schedule row cards: bigger checkboxes, clearer labels
- Simplified page title and empty state messaging

## WP6 — Price Forecast Page Polish
**Status:** COMPLETE

- Removed hatch-pattern charging overlay on bars; replaced with solid teal cap (visible on mobile)
- Replaced 4 KPI cards with compact horizontal stats row
- Replaced charging windows table with pill-style layout (consistent with overview page)
- Simplified no-price error banner to compact left-bordered strip
- Chart made fully responsive (width:100%;height:auto)

## WP3 — Simplified Forecast Visualization
**Status:** COMPLETE

Replaced the 3-series overlaid forecast SVG with two clean stacked charts:
- Chart 1: Price bars colored green/orange/red by relative price. Charging bars get a solid teal top cap. Average price dashed line.
- Chart 2: Battery trajectory — SoC line with soft fill area, dashed lines at min (red) and target (orange) SoC.
- Shared X-axis time labels rendered once between the two charts.
- Fully responsive viewBox scaling.

## WP4 — Charge Windows & Departure UI
**Status:** COMPLETE (delivered as part of WP2)

- buildChargeWindowsCard() — pill-style charge windows, max 3 visible, "+N more" toggle
- buildDepartureInline() — always-visible departure card with inline edit form

## WP7 — Advisory Mode Redesign
**Status:** COMPLETE

- configuration.js: Compact left-bordered advisory strip replaces the verbose card
- Missing entities shown as brief ✓/✗ checklist
- Advisory banner in overview.js already compacted in WP2
