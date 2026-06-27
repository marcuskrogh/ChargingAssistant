# Charging Assistant — Visual UX & Design Consistency Plan

## Goal

Upgrade the Charging Assistant panel to match Heating Assistant design principles. Fix inconsistent typography, poor chart readability, unclear status indicators, clunky smart-charging controls, and overuse of pure green/yellow/red across the application.

## Design Inspiration (Heating Assistant)

- Teal accent (`#00d4aa`) with subtle pulsing live indicators when active
- **Roboto** sans-serif (matches Home Assistant) + **JetBrains Mono** for numeric values
- Muted semantic colours — tinted backgrounds with desaturated foregrounds, not pure Material green/yellow/red
- Transparent / glass-like status strips
- Large, obvious **ON / OFF** power control integrated cleanly into the hero card
- Charts: step curves for piecewise-constant data, barely-visible zone backgrounds, clear legends

## Issues to Address

| Area | Problem |
|---|---|
| Typography | Fonts differ from Heating Assistant (`system-ui` vs Roboto) |
| SoC bar | Thin min/target markers; pure red/yellow; labels too small |
| Nav status | "DATA LIVE" always shown; subtle colour change only; unclear failure modes |
| Smart charging | Clunky button + info box; not aligned with Heating Assistant hero layout |
| Price plot (overview) | Wrong title ("48h Forecast"); poor teal-dot legend; opaque zone bands; smooth line instead of steps |
| Battery trajectory | Unreadable; needs full redesign |
| Price forecast page | Same chart issues as overview price plot |
| Colours app-wide | Pure `#4caf50`, `#ff9800`, `#f44336` scattered in JS and CSS |

---

## Work Packages

### WP1 — Design System Foundation (Typography & Colour Tokens)
**Files:** `industrial.css`, `charging-assistant-panel.js`

**Changes:**
- Load Roboto (Google Fonts) in panel shell; set `--font-sans` to Roboto stack matching Heating Assistant
- Soften status colour tokens: replace pure Material greens/ambers/reds with muted variants aligned to the industrial palette (e.g. desaturated coral for alarm, warm sand for warning, sage for good)
- Add chart-specific tokens: zone opacity, step-line colour, charging highlight
- Ensure all elements inherit `var(--font-sans)` / `var(--font-mono)` — remove hardcoded `system-ui` in `.chart-svg`

**Success:** CSS variables define the full palette; Roboto loads and applies consistently across shell and charts.

---

### WP2 — SoC Bar & Label Polish
**Files:** `industrial.css`, `overview.js`

**Changes:**
- Increase min/target marker width (2px → 3–4px) with muted semantic colours from tokens
- Enlarge `.soc-bar__labels` text (11px → 13px), add `font-weight: 600`
- Replace inline `#f44336` / `#ff9800` marker colours with CSS classes using design tokens

**Success:** SoC bar markers are clearly visible; labels are readable at a glance.

---

### WP3 — Nav Status Indicator Redesign
**Files:** `charging-assistant-panel.js`, `industrial.css`, `coordinator.py` (if new state fields needed)

**Changes:**
- Replace ambiguous "DATA LIVE" badge with a **system health strip** showing the most important issue:
  - `ALL SYSTEMS OK` (teal pulse) — plugged in, car reachable, price data present
  - `NOT PLUGGED IN` (amber) — cable disconnected
  - `CAR OFFLINE` (muted red) — SoC sensor unreachable
  - `NO PRICE DATA` (amber) — price entity missing or empty forecast
  - `CONNECTING` (dim) — initial load
- Primary nav dot reflects plug status; secondary label shows the specific issue (not generic "DATA LIVE")
- Distinct visual weight per state (colour, border, icon text)

**Success:** User can immediately tell what is wrong without interpreting subtle colour shifts.

---

### WP4 — Smart Charging Control Redesign
**Files:** `overview.js`, `configuration.js`, `industrial.css`

**Changes:**
- Integrate smart charging into hero card layout like Heating Assistant: horizontal row with mode strip, inline power toggle, and concise status text
- Remove redundant label stack; use compact pill toggle or side-by-side layout
- Apply muted styling; remove clunky centred column with duplicate status lines

**Success:** Smart charging control looks native to the hero card and matches Heating Assistant patterns.

---

### WP5 — Price Chart Overhaul (Shared Helpers)
**Files:** `chart-helpers.js`, `overview.js`, `price-forecast.js`, `industrial.css`

**Changes:**
1. Rename overview forecast card title to **"Price and Charging Plan"** (remove "48h Forecast")
2. Replace teal-dot "= charging" inline legend with a proper chart legend row (Price line, Charging windows, Cheap/Normal/Expensive zones)
3. Reduce zone background opacity (~0.10 → ~0.03) so bands are barely visible
4. Render price as a **step curve** (horizontal segments per interval, vertical jumps at boundaries) reflecting piecewise-constant spot prices
5. Apply identical changes to `price-forecast.js`

**Success:** Both pages show step price curves, subtle zones, and professional legends.

---

### WP6 — Battery Trajectory Redesign
**Files:** `overview.js`, `industrial.css`, `chart-helpers.js`

**Changes:**
- Increase chart height and padding; add Y-axis ticks (0%, target%, 100%)
- Draw SoC as a bold step or smooth line with filled area using `--chart-soc`
- Min/target reference lines: thicker dashed lines with left-side labels (not tiny right-aligned text)
- Add charging-period background shading (teal tint) synced with power forecast
- Improve title and subtitle copy for clarity

**Success:** Battery trajectory is readable at a glance with clear axis, reference lines, and charging context.

---

### WP7 — App-wide Colour Consistency Pass
**Files:** `overview.js`, `price-forecast.js`, `configuration.js`, `tuning.js`, `schedule.js`, `industrial.css`

**Changes:**
- Replace all hardcoded `#f44336`, `#ff9800`, `#4caf50`, `#ffc107` in JS inline styles with CSS variables or semantic classes
- Update badges, banners, stats rows, and table accents to use muted tokens
- Ensure toast colours use design tokens

**Success:** No pure Material primaries remain in UI code; colours feel cohesive with the industrial dark theme.

---

## Sequencing

1. **WP1** — Design tokens & fonts (foundation for all other work)
2. **WP2** — SoC bar (depends on WP1 tokens)
3. **WP3** — Nav status indicator
4. **WP4** — Smart charging control
5. **WP5** — Price chart helpers + both pages
6. **WP6** — Battery trajectory (uses chart helpers from WP5)
7. **WP7** — App-wide colour audit (final sweep)

## File Change Summary

| File | WP |
|---|---|
| `industrial.css` | WP1, WP2, WP3, WP4, WP6, WP7 |
| `charging-assistant-panel.js` | WP1, WP3 |
| `chart-helpers.js` | WP5, WP6 |
| `overview.js` | WP2, WP4, WP5, WP6, WP7 |
| `price-forecast.js` | WP5, WP7 |
| `configuration.js` | WP4, WP7 |
| `tuning.js`, `schedule.js` | WP7 |
