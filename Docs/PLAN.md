# UI Redesign Plan — Charging Assistant

## Goal

Redesign the integration panel UI to be clear, focused, and natural to operate. The current UI suffers from information overload, unclear mode signalling, charts that are hard to read on mobile, and a flat information hierarchy where everything competes for attention equally.

## UX Principles Applied

1. **Mode first** — The user should know in one glance what the system is doing and why.
2. **Progressive disclosure** — Show the most important things large; hide complexity behind interaction.
3. **Mobile-first charts** — Charts must be readable on small screens without horizontal scrolling.
4. **Reduce cognitive load** — Remove or collapse inessential information; surface only actionable data.
5. **Clear calls to action** — The one or two things the user might want to do should be obvious.

## Current Problems Identified

| Problem | Impact |
|---|---|
| Overview has 7+ distinct card sections competing equally | User cannot identify what matters |
| Mode badges are small text in a header row | Hard to know system state at a glance |
| Forecast chart overlays 3 series (price, power, SoC) on one SVG | Illegible on mobile, confusing on desktop |
| 4 KPI cards with equal visual weight | SoC buried among session energy/cost |
| Departure card hidden behind a button | Most important control is hard to find |
| Advisory banner is a wall of small text | Warning is missed or intimidating |
| Schedule table has 5 columns with technical data | Overwhelming for typical user |
| Navigation has 5 equal-weight pages | No hierarchy between everyday vs. advanced |

---

## Work Packages

### WP1 — CSS Design System Extension
**Files:** `www/css/industrial.css`

Add new component classes to the existing design system:
- `.hero-status` — Full-width hero card with large mode indicator
- `.status-hero__mode` — Large colored mode text block (CHARGING / SMART IDLE / etc.)
- `.soc-bar` — Horizontal battery-fill progress bar (mobile-friendly alternative to circular gauge)
- `.charge-window` — Pill-style charge window timeline item
- `.next-action` — Prominent next-action callout card
- `.chart-split` — Container for stacked (not overlaid) mini-charts
- Mobile improvements to existing grid layouts

**Success:** New classes available, existing classes unchanged, mobile breakpoints solid.

---

### WP2 — Overview Hero Status Section
**Files:** `www/js/pages/overview.js`

Replace the current header row + 4 KPI grid with a single, dominant hero status section:

**Hero card layout:**
- **Top row:** Vehicle name (left), connection badge (right)
- **Center:** Large SoC value (e.g. "67%") + horizontal battery fill bar with Min/Target markers
- **Mode strip below SoC:** One prominent colored band — CHARGING (teal) / SMART IDLE (gray) / ADVISORY (amber) / MANUAL (yellow) — with a one-line explanation ("Charging at 7.4 kW · Est. full 14:30" or "Waiting for cheap electricity · Next window 22:00")
- **Bottom row:** Two secondary metrics — Charging Power and Time to Target

Remove the separate circular SVG gauge (redundant after this change).
Keep the 4 KPI cards but move Session Energy + Session Cost into a collapsible "Session Details" section below the fold.

**Success:** User sees SoC, mode, and next key time at first glance with no scrolling.

---

### WP3 — Simplified Forecast Visualization
**Files:** `www/js/pages/overview.js`

Replace the combined 3-series forecast SVG with two stacked mini-charts:

**Chart 1 — Price + Charging Windows (top)**
- Bar chart: electricity price per hour, colored green→red by relative price
- Overlaid: semi-transparent teal fill where charging is planned (the "when" is clear)
- Y-axis: price only; clean, single axis
- Height: ~120px; fully responsive with viewBox scaling

**Chart 2 — Battery Trajectory (bottom)**
- Simple line chart: SoC % over time
- Horizontal dashed lines at Min SoC and Target SoC
- Fill area below the line in teal (charging periods fill differently)
- Height: ~100px; same responsive pattern

Both charts share the same X-axis time labels, drawn once between them.

Remove the legend (series are labelled with chart titles instead).

**Success:** Each chart is immediately readable. Mobile user can understand both at a glance.

---

### WP4 — Charging Windows & Departure UI
**Files:** `www/js/pages/overview.js`

**Charging windows:** Replace the 5-column schedule table with a compact "Next Charge Windows" section:
- Each window shown as a horizontal pill/row: time range (large, bold) + price color indicator + energy estimate
- Maximum 3 windows shown; a "See all" toggle reveals more
- Empty state: friendly message ("Battery already at target" or "No cheap windows in 48h")

**Departure card:** Make it always visible and inline (not hidden behind a button):
- Show departure time prominently if set, with time-remaining countdown
- Inline edit: click the time to edit it in place (no separate hidden form)
- Target SoC shown as a small editable badge next to the departure time
- "No departure set" state with a clear "Set Departure" button

**Success:** User can see upcoming charge windows and departure at a glance; editing departure takes one tap.

---

### WP5 — Schedule Page Polish
**Files:** `www/js/pages/schedule.js`

- Clean up the weekly schedule editor cards: larger day checkboxes, clearer time inputs
- Remove the complex SVG week-at-a-glance timeline (it was hard to read; replace with a plain text summary list: "Mon–Fri 07:00 → 80%" etc.)
- Make the "Add Schedule" flow more prominent
- Improve empty state messaging

**Success:** Schedule editor is clean and approachable; no SVG timeline complexity.

---

### WP6 — Price Forecast Page Polish
**Files:** `www/js/pages/price-forecast.js`

- Make the 48h price chart taller and more readable on mobile (responsive viewBox)
- Color gradient on bars: green (cheapest quartile) → yellow → orange → red (most expensive)
- Highlight charging windows with a clearer overlay (solid teal border, not hatching)
- Simplify the statistics card: show only Min / Now / Avg / Max + cheapest window time
- Remove the dense hourly breakdown table; replace with "Today's windows" summary

**Success:** Price page is a clean at-a-glance electricity price view, not a data dump.

---

### WP7 — Advisory Mode Redesign
**Files:** `www/js/pages/overview.js`, `www/js/pages/configuration.js`

Redesign the advisory mode banner to be:
- Compact (2 lines max) with a clear icon
- Uses the hero mode strip (WP2) to show "ADVISORY MODE" clearly
- On the Configuration page: replace the current long list of checkmarks with a simple status card:
  - "Missing: SoC Sensor" with a single action link "Go to Configure"
  - Already-found entities listed as brief green checkmarks without verbose descriptions

**Success:** Advisory mode is communicated clearly without being intimidating.

---

## File Change Summary

| File | Change |
|---|---|
| `www/css/industrial.css` | Add hero, soc-bar, charge-window, next-action classes |
| `www/js/pages/overview.js` | Full rewrite of render + sub-functions |
| `www/js/pages/schedule.js` | Remove SVG timeline, polish editor cards |
| `www/js/pages/price-forecast.js` | Improve chart readability, simplify stats |
| `www/js/pages/configuration.js` | Compact advisory mode section |

No backend changes required. All KPI computation (kpi-engine.js) and data flow (ha-connection.js, router.js, charging-assistant-panel.js) remain unchanged.

---

## Sequencing

1. WP1 (CSS) — Foundation for all visual changes
2. WP2 (Hero Status) — Biggest UX impact; establishes the new overview structure
3. WP3 (Charts) — Builds on WP2 layout
4. WP4 (Windows & Departure) — Completes the overview page
5. WP5 (Schedule page)
6. WP6 (Price Forecast page)
7. WP7 (Advisory Mode)
