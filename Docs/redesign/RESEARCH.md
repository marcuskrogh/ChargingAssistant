# Overview Page Redesign — Research Findings

> **Role:** This is the RESEARCH deliverable. It audits the current Overview page,
> grounds a redesign in current (2024–2026) EV/energy-dashboard and time-series
> data-viz practice, and recommends an information architecture + chart concepts.
> It does **not** specify pixels, exact markup, or CSS — that is the DESIGN
> worker's job. No product code was changed.
>
> **Scope of the page under redesign:** `custom_components/charging_assistant/www/js/pages/overview.js`
> (the `renderOverview(container, state, conn)` entry point, 982 lines).
>
> **Constraints (from manager):** stay inside the existing dark "industrial"
> design system (`industrial.css`), elevate but don't replace the theme;
> lightweight inline-SVG charts only (no Chart.js); colours from CSS custom
> properties, not hex literals; the Node harness `tests/overview_render.harness.mjs`
> must keep passing.

---

## 0. TL;DR

The current page is functional but reads as a **stack of loosely related cards**
with three competing "status" surfaces (hero, SYSTEM STATUS box, advisory
banner), **two disconnected stacked charts** that the eye must mentally
re-correlate, **heavy reliance on inline `style="..."` with hardcoded hex** that
fights the design tokens, and **zero use of `history`** — so the page only ever
shows the future, never the recent past. Modern EV apps (Octopus Intelligent,
Ohme, Tesla, ABRP) and current dataviz guidance both point the same direction: a
**single, continuous time axis** that runs `history → NOW → plan`, a **battery
trajectory that overlays current-vs-target**, **price shown as context for *when*
charging happens**, and **a small set of plain-language answers** ("ready by
07:00", "≈€2.40", "you're saving X vs charging now") surfaced above the charts.
The redesign should **consolidate to one hero answer + one unified timeline +
one cost/plan summary**, cut the redundant status box and the schedule-table
fallback, and add a recent-history band so the user sees momentum, not just a
forecast.

---

## 1. Critical audit of the current Overview page

### 1.1 Three overlapping "status" surfaces (redundancy / hierarchy)

The page renders, in order: an **advisory banner** (`buildAdvisoryBanner`,
overview.js:36), the **hero status card** (`buildHeroStatus`, :653), and a
separate **SYSTEM STATUS box** (`buildSystemStatusCard`, :547). These overlap
heavily:

- `plugged_in` is signalled by the hero **mode strip** (`NOT PLUGGED IN`, :677)
  *and* again by SYSTEM STATUS "Plug status" (:581).
- `system_enabled` is signalled by the hero **smart-charging toggle** (:788, the
  big ON/OFF pill) *and* again by SYSTEM STATUS "Smart charging ON/OFF" (:583).
- `advisory_mode` appears in the advisory banner (:44), in the hero mode strip
  (`ADVISORY MODE`, :696), *and* in SYSTEM STATUS "Advisory mode: Yes — …" (:585).
- `price_now` appears in the hero secondary metrics ("Electricity Price", :798)
  *and* in SYSTEM STATUS "Electricity price" (:591).

So up to four facts are each shown **twice or three times** within the first
viewport. This is the single biggest "unprofessional" smell: it reads as three
half-finished status widgets rather than one authoritative answer. **The SYSTEM
STATUS box is almost entirely redundant** with the hero and should be cut or
folded into a single compact status line.

### 1.2 Two stacked charts the user must mentally join (the core viz weakness)

`buildForecastChart` (:150) renders a **price step-line chart** (PH=180) and a
**SoC trajectory chart** (SH=200) as two separate SVGs (`chart-stack`, :273) with
a thin shared time axis sandwiched between them (:254). They share an x-mapping
but are **visually two boxes**. The user has to look at the price chart, find the
charging bands, then drop their eye to the second chart to see what those bands
did to the battery. The most important question — *"when does my battery climb,
and is that during cheap power?"* — requires cross-referencing two stacked
panels. Leading apps put **battery + price + charging windows on one canvas**
(see §2). This is the highest-value structural change available.

Secondary chart issues:
- **No history.** Both charts start at index 0 = NOW and only go forward
  (`computeNowX` clamps NOW to `[0,n]`, chart-helpers.js:64; `history` is never
  imported or read anywhere in overview.js). The page can never show "you've
  been climbing for the last 2 hours."
- The **price-zone background bands** (cheap/normal/expensive, chart-helpers.js:93)
  plus **charging highlight bands** plus **avg line** plus **NOW marker** plus
  **step line** stack a lot of chrome into a 180px-tall panel; the 5-item legend
  (`buildPriceChartLegend`, :157) is doing heavy lifting to explain it. Density is
  high for the insight delivered.
- The SoC chart draws **two dashed reference lines with end-labels** (Min/Target,
  chart-helpers.js:238) plus gridlines plus fill plus NOW marker — again a lot of
  ink. With min=20/target=80 the labels can crowd the small panel.

### 1.3 Charge-window pills duplicate the chart and the schedule table

`buildChargeWindowsCard` (:376) lists charge windows as pills (day / time-range /
energy / price). But:
- The **same charging windows are already drawn** as highlight bands on both
  charts (chart-helpers.js `buildChargingBands`).
- A **near-identical table version** still exists in the file
  (`buildChargingScheduleCard`, :278) — dead-but-shipped code (it is defined and
  documented "kept as fallback" but never called from `renderOverview`). The
  block-detection loop is **copy-pasted** between the two functions (:285 vs :386).
- The sibling **Price Forecast page** (`price-forecast.js`) renders essentially
  the same windows again ("Recommended Plug-in Windows" / "Planned Charging
  Windows", :227). So charge windows appear up to 3× across the page and again on
  a sibling page. The Overview's job is the *summary*; the detailed window list is
  the Price Forecast page's job — this duplication blurs the page roles.

### 1.4 Pervasive inline styles with hardcoded hex (fights the token system)

`industrial.css` defines a clean token set (`--accent`, `--text-secondary`,
`--text-dim`, `--warning`, `--alarm`, `--chart-*`, etc., :12–74). The Overview
**bypasses it constantly** with inline `style="..."` and raw hex:

- `buildManualSocCard` (:57) hardcodes `#9aa0a8`, `#00d4aa`, `#e8eaed`, `#6b7280`
  in inline styles (:67, :74, :77, :81–84) — each is an existing token
  (`--text-secondary`, `--accent`, `--text-primary`, `--text-dim`).
- `buildGaugeSvg` (:93) hardcodes `#363b44`, `#00d4aa`, `#546e7a`, `#6b7280`
  (:125, :119, :131) — and the whole gauge is **dead code** (commented "kept for
  WP3 use, not rendered in main flow", :91; never called).
- `buildChargingScheduleCard` (:278) is a wall of inline hex (`#2a2f38`, `#00d4aa`,
  `#0d1117`, `#81c784`, `#4fc3f7`, `#9aa0a8`, `#6b7280`, `#363b44`) — also dead.
- `buildSystemStatusCard` (:547) builds every row with inline styles and the hex
  `#00d4aa`, `#e8eaed`, `#6b7280`, plus `rgba(0,212,170,0.06)` (:577).
- The hero itself injects inline overrides like `color:#6b7280`, `background:#4a5058`
  (:764, :772), and `#363b44` borders in the departure form (:525, :533).

This is the chief technical reason the page *feels* inconsistent: the same colour
exists as both a token and 3–4 literal spellings, so spacing/shade drift between
components, and theme changes don't propagate. The DESIGN spec should mandate
tokens-only and a small set of reusable classes instead of per-element inline
style strings.

### 1.5 Density, clutter, and "card soup"

`renderOverview` (:840) emits, top to bottom: advisory banner → hero (with a
**collapsible "Session details" disclosure** hanging off it, :816) → manual-SoC
card → SYSTEM STATUS box → "Price and Charging Plan" card (two charts) → charge
windows card → departure card. That's **6–7 stacked full-width cards** before the
fold on desktop and a long scroll on mobile. Several are low-value or redundant
(SYSTEM STATUS, the second chart panel, the windows list). There is **no spatial
grouping** — everything is one vertical column of equal-weight `.card`s, so visual
hierarchy is flat. The hero is the only element that reads as "primary"; after it,
importance is undifferentiated.

### 1.6 Mobile concerns

- The charts use a fixed `viewBox` width (W=560) scaled to 100% (overview.js:247),
  with axis labels at `CHART_FONT.tick = 11` viewBox units. On a narrow phone the
  ~6 x-axis time labels (:188) and the Min/Target end-labels can collide; the
  comment in chart-helpers.js:14 acknowledges the scaling math is fragile.
- The **hero metrics row** is `display:flex; flex-wrap:wrap; gap:20px`
  (industrial.css:1263); with 4 metrics it wraps to 2×2 on phones but the gap and
  alignment aren't tuned, so it can look ragged.
- Two competing pill controls in the hero mode row (mode strip + smart-charging
  bar) stack vertically on ≤768px (industrial.css:1815) which is fine, but the
  big animated ON/OFF pill (`smart-charging-pulse`, :1787) is visually loud next
  to a textual mode strip — two different "this is the live state" signals again.
- Long scroll: with the redundant cards, mobile users scroll past a lot before
  reaching the plan.

### 1.7 Accessibility

- **Colour is the only carrier of meaning** in several places: price zones
  (cheap/normal/expensive) rely purely on background tint; the SoC bar fill state
  (low/medium/ok) is colour-only (industrial.css:1324). No text/pattern fallback.
- The price-zone palette (sage `--status-green` / sand `--status-amber` / coral
  `--status-red`, tinted to 0.14–0.18 alpha on the dark base) is **low-contrast**
  by design; the zone fills are deliberately faint, which hurts users with low
  vision and is hard to distinguish in bright ambient light.
- SVG charts have **no text alternative / ARIA**: they are decorative `<svg>` with
  no `role`, `aria-label`, or `<title>`/`<desc>`, so a screen-reader user gets
  nothing from the core visualisation. Legend swatches are `aria-hidden` (good)
  but there is no equivalent textual summary of the plan.
- The custom toggle/disclosure controls (`toggle-link`, session disclosure :816)
  are `<button>`s (good) but lack `aria-expanded`. The big ON/OFF pill has
  `aria-label`/`title` (:617) — that part is fine.
- Mono numerals at very small sizes (`CHART_FONT.now = 10` etc.) plus the dim
  `--text-dim #6b7280` tick colour push contrast near/below WCAG AA on the
  `--bg-primary #1a1d23` base.

### 1.8 Code-quality smells that surface as design debt

- **Dead/duplicated builders shipped in the bundle:** `buildGaugeSvg` (:93),
  `buildChargingScheduleCard` (:278) are never called by `renderOverview`. The
  block-detection logic is duplicated 3× (here ×2 + price-forecast.js
  `detectChargingWindows`).
- **Mode-strip logic is a long if/else ladder** (:676–727) computing "next charge
  window" from `power_forecast` inline, duplicated for the unplugged and idle
  branches (:679–689 vs :716–726).
- **`computeKpis` already derives** `estimatedFullTime`, `avgForecastPrice`,
  `priceNow`, etc. (kpi-engine.js), and `chart-helpers.computePlanKpis` already
  derives `plannedEnergyKwh`, `estimatedCost`, `finalSocPct`, `targetReachedMs`
  (:421) — **but the Overview surfaces almost none of these**. The data layer is
  richer than the view. This is low-hanging fruit for new insight (see §3).

---

## 2. Modern best practices (grounded in 2024–2026 practice)

### 2.1 One continuous time axis: history → NOW → plan

Current time-series guidance is explicit that a timeline should read as a single
continuous flow in one direction, and that **forecasts are most legible as an
extension of the historical line** rather than a separate panel — "by extending
trend lines from past performance you … anticipate" future values
([Metabase, *How to visualize time-series data*](https://www.metabase.com/blog/how-to-visualize-time-series-data);
[Lucen, *Visualizing data with timelines*](https://www.lucensoftware.com/timelines/introduction/visualizing-data)).
A timeline "matches how we naturally think about time as a continuous flow," and
**each chart should communicate one key insight** — for multiple insights, use
separate visualizations rather than piling them on
([DataViz Catalogue, *Timeline*](https://datavizcatalogue.com/methods/timeline.html)).

**Implication for us:** replace the two stacked forward-only panels with **one
canvas on one time axis** that shows recent `history` to the left of a **NOW
divider** and the forecast/plan to the right. We already have the NOW marker
primitive (`buildNowMarker`, chart-helpers.js:45) and the index→pixel mapping;
we'd shift the origin so index 0 is "earliest history sample" and NOW lands
partway across, instead of at the left edge.

### 2.2 Battery trajectory overlaying current-vs-target (the SoC pattern)

Across leading EV apps the dominant SoC pattern is **a battery line showing the
projected trajectory toward a target, with a distinct "target/requested" line vs
the "actual/retrieved" battery line**. Ohme, for example, "shows … the estimated
battery level and total added battery percentage by the end of each slot," with
"the white line representing the target requested and the colored line showing
the battery level Ohme has retrieved," and a live price visualisation of rates
through the day ([Ohme, *Explore: Charging*](https://ohme-ev.com/support/explore-charging/);
[Ohme app](https://ohme-ev.com/ohme-app/)). Tesla's Energy/Trips view continually
recomputes and surfaces a **projected arrival %** rather than making the user read
it off a chart ([Tesla Trip Planner](https://www.tesla.com/trips)).

**Implication:** keep the SoC trajectory but (a) anchor it to a clear "now %"
point, (b) draw the **target as a horizontal goal with a "reaches target at HH:MM"
intersection callout**, and (c) where possible draw recent actual SoC (from
`history[].soc`) as a solid line into NOW and the forecast as the continuation.
This is exactly the data we have (`soc`, `target_soc_pct`, `soc_forecast`,
`history`).

### 2.3 Price as *context for when charging happens*, not a standalone chart

Leading tariff apps don't present price as an abstract chart to study — they bind
it to the plan: Octopus Intelligent lets you "tell the app what time you need your
car by and how much charge," then it "charge[s] your car when energy is expected
to be cheaper," and the app lets you "check your charging schedule, track your
energy spend at a glance"
([Octopus Intelligent Go](https://octopus.energy/smart/intelligent-octopus-go/)).
Ohme overlays "a live visualisation of electricity rates throughout the day"
*against* the charging schedule ([Ohme app](https://ohme-ev.com/ohme-app/)).

**Implication:** price belongs **as a backdrop/secondary axis under the same
timeline as the plan**, with the charging windows visibly sitting in the cheap
parts of the curve — making the value proposition ("we charge you in the troughs")
self-evident — rather than as its own card the user must correlate. The deep,
study-it price chart already lives on the **Price Forecast page**; the Overview
should show the *relationship*, not re-host the full price explorer.

### 2.4 KPI / insight summarisation: plain-language answers above the chart

Modern dashboards from "Stripe, Linear, Notion, … Datadog, Vercel … share a common
trait of showing users what matters right now, without making them dig for it,"
and EV charging dashboards should "prioritize critical information like station
availability, charging speed, and real-time pricing while hiding complexity behind
intuitive interactions," anticipating driver needs and showing "estimated charging
times … upfront" ([925studios, *SaaS Dashboard Design Examples 2026*](https://www.925studios.co/blog/saas-dashboard-design-examples-2026);
[Stormotion, *EV Charging App Development 2026*](https://stormotion.io/blog/how-to-make-an-ev-charging-station-app/)).
Charging status screens conventionally lead with **time-until-full, cost, and
energy received** ([Stormotion](https://stormotion.io/blog/how-to-make-an-ev-charging-station-app/)).

**Implication:** the Overview should answer, in words/numbers *before* any chart:
*What's it doing now? When will it be ready? What will it cost? Am I saving?* We
already compute most of this (`estimatedFullTime`, `computePlanKpis.estimatedCost`
/ `plannedEnergyKwh` / `targetReachedMs`).

### 2.5 Restraint in colour & chrome → "professional"

Dark, data-heavy UIs read as premium when they "pick one accent color … and let
everything else sit in neutral greys," using "a smaller set of accent colors for
charts … to avoid overwhelming the eye" while "keeping secondary data muted"; e.g.
Google Analytics' dark theme uses a tight teal/orange/blue accent set with muted
secondaries ([Qodequay, *Dark Mode Design Principles for Data-Heavy Dashboards*](https://www.qodequay.com/dark-mode-dashboards);
[Moonsoonfish, *Dark Mode Done Right 2026*](https://medium.com/@social_7132/dark-mode-done-right-best-practices-for-2026-c223a4b92417)).
Use **semi-bold/medium weights** (ultra-thin fonts fade on dark), limit italics,
and let typography + spacing + contrast carry hierarchy rather than borders and
boxes.

**Implication:** the redesign's biggest "professional" lever is **subtraction** —
fewer cards, fewer simultaneous accent colours, one accent (teal) for "active/now",
muted greys for everything secondary, and reference lines/zones rendered with
restraint. The current page's 3 status surfaces + 5-item legend + tri-colour zone
bands + multiple pills is the opposite of restraint.

### 2.6 Dark-theme dataviz legibility

Dark-mode dataviz guidance: don't use pure black backgrounds (use a dark grey —
our `--bg-primary #1a1d23` is correct); **desaturate/lighten series colours** so
they don't vibrate on dark; keep gridlines faint; use sufficient text contrast and
heavier weights; limit accent colours
([Datawrapper, *Dark mode*](https://www.datawrapper.de/dark-mode);
[Qodequay](https://www.qodequay.com/dark-mode-dashboards)). Our palette already
went this way (muted sage/sand/coral, PLAN.md Phase 0). The remaining risks are
**contrast of small dim text** (`--text-dim` ticks) and **colour-only encoding**
(§1.7).

**Implication:** bump the smallest/most-important chart labels off `--text-dim`
toward `--text-secondary`; pair every colour-coded state with a text/shape cue;
keep series count low.

---

## 3. Information value triage: keep / cut-merge / add

### 3.1 KEEP (valuable — these are the page's reason to exist)

| Info | Where now | Why keep |
|---|---|---|
| **Current SoC (big number)** | hero soc-display (:763) | The #1 glanceable answer. Keep it the visual anchor. |
| **Min / Target SoC band** | hero soc-bar (:768) + chart ref lines | Communicates the charging goal; cross-app standard (§2.2). |
| **What the system is doing now (mode)** | hero mode strip (:783) | Plugged/charging/idle/advisory/manual is essential context. |
| **Smart-charging on/off control** | hero toggle (:788) | Primary action; keep, but make it the *single* state signal. |
| **SoC trajectory toward target** | SoC chart (chart-helpers.js:194) | Core "when will it be ready" viz. Keep, fold into unified timeline. |
| **Charging windows (the plan)** | bands + pills | Keep as bands on the timeline + a *concise* summary; drop the long list. |
| **Price context** | price chart | Keep as backdrop under the plan, not a standalone study chart. |
| **Next departure + target** | departure card (:467) | Drives the optimisation; keep, surface "ready by vs needed by". |
| **Session energy / cost** | session disclosure (:816) | Useful; keep (collapsed is fine) — but see "savings" add below. |
| **Manual-SoC input** (no sensor) | manual card (:57) | Necessary when `!has_soc_sensor`. Keep but restyle to tokens. |
| **Advisory-mode notice** | banner (:36) | Keep one concise instance; remove the duplicates. |
| **Force-charge action** | hero (:751) | Useful override; keep. |

### 3.2 CUT or MERGE (redundant / low value)

| Item | Action | Rationale |
|---|---|---|
| **SYSTEM STATUS box** (`buildSystemStatusCard`, :547) | **Cut.** | Every field duplicates the hero (§1.1). At most, fold "car reachable/offline" into a single hero status line. |
| **Standalone Price chart panel** (top of the two-chart stack) | **Merge** into the unified timeline as a price backdrop. | Don't re-host the Price Forecast page's job (§2.3). |
| **Charge-window pill list** (`buildChargeWindowsCard`, :376) | **Merge → one-line "next window" + count**; full list stays on Price Forecast. | Windows already shown as bands; long list = duplication (§1.3). NOTE: the harness asserts the markup contains `charge-window` and the currency — keep a (smaller) element bearing that class/string (see §5). |
| **`buildChargingScheduleCard`** (table, :278) | **Delete (dead code).** | Never called; duplicates window logic; wall of inline hex. |
| **`buildGaugeSvg`** (:93) | **Delete (dead code).** | Never rendered; superseded by the soc-bar. |
| **Triplicated advisory signalling** | Keep **one** (banner *or* mode strip), cut the rest. | §1.1. |
| **Duplicated `priceNow`** (hero metric + status box) | Keep one. | §1.1. |
| **5-item price-zone legend** | Simplify to ≤2 meanings, or replace zones with a single "cheap window" emphasis. | Chrome > insight (§1.2, §2.5). |

### 3.3 ADD (data we have but don't surface — biggest opportunity)

| New insight | Data available | Notes |
|---|---|---|
| **Recent history band (past → NOW)** | `history` (`{t, soc, power, car_connected}`) — *currently UNUSED* | The brief explicitly asks for historical context. Draw recent actual SoC/power to the left of the NOW divider so the user sees momentum, not just a forecast. This is the headline new feature. |
| **"Ready by HH:MM" / time-to-target** | `computeKpis.estimatedFullTime`, `computePlanKpis.targetReachedMs` | Cross-app standard ("ready-by", projected arrival %, §2.2/2.4). Currently only buried in the hero detail string when actively charging. Make it a first-class answer. |
| **Estimated plan cost** | `computePlanKpis.estimatedCost`, `plannedEnergyKwh` | "What will it cost?" — a top-3 charging-status metric (§2.4). Not shown today. |
| **Savings / cheap-vs-now framing** | `price_forecast` vs `price_now`, planned energy | Octopus-style "you're saving X by charging in the troughs" makes smart-charging's value tangible. Derivable: cost at planned windows vs cost if charged now/at avg. |
| **Cheapest upcoming window callout** | `price_forecast` (price-forecast.js already computes a 3-slot cheapest start, :175) | When unplugged: "Cheapest window starts 02:00." Reuse that logic. |
| **Energy still needed to target** | `soc`, `target_soc_pct`, `battery_capacity_kwh` | "Need +18 kWh to hit 80%." Concrete and reassuring. |
| **Planned final SoC** | `computePlanKpis.finalSocPct` | If the plan won't reach target before departure, warn early. |
| **Recent charging vs not (history)** | `history[].power`, `history[].car_connected` | Lets the timeline shade *past* charging too, so "it already charged 2–4am" is visible. |

---

## 4. Recommended information architecture (research-level)

> Ordered by visual priority, top → bottom. The DESIGN worker will turn this into
> a precise spec; these are recommendations, not pixels.

**Tier 0 — Conditional banners (only when relevant).** Advisory-mode notice
*or* "no price entity" notice — **one** concise strip, not three. Manual-SoC
input appears here only when `!has_soc_sensor`.

**Tier 1 — Hero answer (the glance).** One consolidated card that answers
*now / ready / cost* at a glance:
- Big current **SoC** + the **min→target band** (keep current soc-bar, retoken it).
- **One** mode/status line (charging | smart idle | unplugged | advisory | manual)
  with the smart-charging control as the *single* live-state signal — drop the
  duplicate SYSTEM STATUS box.
- A compact **answer row** of 2–4 plain-language KPIs surfaced from the data layer:
  **"Ready by HH:MM"**, **"≈ <cost> <currency>"**, **"Saving X vs now"** (or
  "Cheapest window HH:MM" when unplugged), **price now**. These replace the
  current loosely-chosen metric row.

**Tier 2 — The unified timeline (the centrepiece).** A **single chart on one
continuous time axis** with a **NOW divider**:
- **Left of NOW:** recent **history** — actual SoC line (and optionally shaded
  past charging from `history[].power`).
- **Right of NOW:** the **plan** — SoC forecast trajectory continuing the history
  line, charging windows shaded as bands, **target line with a "reaches target
  at HH:MM" intersection marker**, and **departure** marked on the axis.
- **Price as a restrained backdrop** (light step-line or a single "cheap-window"
  emphasis) under the same axis, so the charging bands visibly land in the cheap
  troughs. Keep series/colour count low (§2.5); one accent for "active/now".
- This **collapses today's two stacked panels into one** and **adds the missing
  history**, directly serving the brief's "future plan AND historical info."

**Tier 3 — Plan summary (the concise list).** A short summary of the plan: **next
charge window** (time-range, energy, avg price) + total planned energy/cost +
window count, with a link/affordance to the **Price Forecast** page for the full
window list and deep price chart. This preserves the `charge-window` element the
harness checks (§5) while removing the long duplicated list.

**Tier 4 — Departure & session (secondary controls/detail).** Departure setter
(inline edit, as today, retoken'd) and the collapsible **Session details**
(energy/cost; add cumulative savings if cheap to compute). Force-charge lives near
the hero action or here.

**Rationale recap:** Tier-1 gives the instant answer (§2.4); Tier-2 is the one
continuous-axis story (§2.1–2.3); Tiers 3–4 are progressive disclosure so the page
isn't card-soup (§1.5, §2.5). Net effect: **fewer, better-grouped surfaces** with
**one authoritative status, one chart, one plan summary.**

### Chart concepts that best serve interpretability

1. **Unified SoC-over-time with NOW divider** (primary): history actual + forecast
   trajectory on one axis; target as a goal line with an intersection callout;
   departure tick. Reuses `buildNowMarker`, `computeNowX`, `buildSocTrajectoryChart`
   internals — but re-origin'd so index 0 = earliest history and NOW sits inside
   the axis, not at the left edge.
2. **Price as backdrop, not foreground:** thin/low-contrast step-line or a single
   highlighted "cheapest window" region beneath the SoC story, so price reads as
   *why the plan charges when it does* (§2.3). Avoid the full tri-zone + legend +
   avg-line load here; that depth belongs to Price Forecast.
3. **Charging bands shared across the past and future** so the user sees both what
   *has* charged (from history power) and what *will* (from `power_forecast`).
4. **Goal/threshold callouts as text on the chart** (e.g. "80% by 06:30"), pairing
   colour with words to satisfy accessibility (§1.7) and the "answer upfront"
   principle (§2.4).

---

## 5. Technical constraints the implementer must respect

1. **Entry point shape is fixed.** `renderOverview(container, state, conn)` writes
   `container.innerHTML` (overview.js:840) then queries for elements and wires
   listeners (:858–981). The redesign must keep this single-render-then-wire model;
   the test harness drives exactly this function.
2. **Harness invariants (must keep passing).**
   `tests/overview_render.harness.mjs` asserts the rendered `container.innerHTML`:
   - **contains the substring `charge-window`** (:73) — so retain at least one
     element using the `charge-window` class (the Tier-3 "next window" element is
     the natural home);
   - **contains the resolved currency string** (test uses `'kr'`; asserts
     `includes('kr')`, :77) — so the currency label from `currencySymbol(state)` /
     `formatPrice` must appear in the markup (the cost/window summary covers this);
   - **does not contain `PAGE ERROR`** (:81) — render must not throw on the
     harness's minimal state (note: harness `querySelector` returns `null` and
     `querySelectorAll` returns `[]`, so all listener wiring must remain
     null-safe, as it already is via `?.`).
   The harness state has `horizon:4`, `update_interval_s:1800`,
   `power_forecast:[0,3.6,3.6,0]`, `soc_forecast:[55,62,70,78]`, **no `history`** —
   so **history rendering must degrade gracefully when `history` is absent/empty**
   (treat as "no past data," draw forecast-only).
3. **Charts stay inline SVG via string templates.** No Chart.js / no external
   chart dep (manager constraint + PLAN.md WP-C). Continue building SVG with the
   existing `chart-helpers.js` primitives (`buildNowMarker`, `computeNowX`,
   `buildPriceStepLine`, `buildChargingBands`, `buildSocTrajectoryChart`,
   `priceZoneThresholds`, `chargingIndices`, `computePlanKpis`). Prefer extending
   these over inventing parallel ones — and reuse them so the Tuning "effect on
   plan" view (which also calls `buildPlanForecastCharts`) stays consistent.
4. **Colours from CSS custom properties, not hardcoded hex.** This is both a
   manager constraint and the chief fix for §1.4. New markup must use tokens
   (`--accent`, `--text-secondary`, `--text-dim`, `--warning`, `--alarm`,
   `--chart-soc`, `--chart-price-line`, `--chart-zone-*`, etc.) and reusable
   classes rather than per-element inline hex. SVG `stroke`/`fill` should reference
   `var(--token)` (the helpers already do this).
5. **Stay within `industrial.css`; elevate, don't replace.** New visual patterns
   should be added as new classes in `industrial.css` (consistent with the other 4
   pages) rather than as inline styles or a new stylesheet. The theme tokens,
   radii, shadows, and font stack are shared across all 5 pages — don't fork them.
6. **Mode/branch coverage.** The render must keep handling all current states:
   plugged/unplugged, charging/idle, `advisory_mode`, `!system_enabled` (manual),
   `force_charging`, `!has_soc_sensor` (manual SoC), `!has_price_entity`, and
   `soc == null` (sensor unavailable → the SoC band/number must hide gracefully,
   as it does today at :768).
7. **`history` is forward-compatible but optional.** It's in the state contract but
   not guaranteed populated (and absent in the harness). Any history viz must
   feature-detect (`Array.isArray(state.history) && state.history.length`).
8. **Don't take over sibling-page roles.** The **Price Forecast** page owns the
   deep price chart + full window list; the **Schedule** page owns recurring
   weekly departures. The Overview should *summarise and link*, not duplicate, to
   keep page roles clean (§1.3).

---

## Sources

- Metabase — *How to visualize time-series data*: https://www.metabase.com/blog/how-to-visualize-time-series-data
- Lucen Software — *Visualizing data with timelines*: https://www.lucensoftware.com/timelines/introduction/visualizing-data
- DataViz Catalogue — *Timeline*: https://datavizcatalogue.com/methods/timeline.html
- Ohme — *Explore: Charging*: https://ohme-ev.com/support/explore-charging/
- Ohme — *Ohme App*: https://ohme-ev.com/ohme-app/
- Octopus Energy — *Intelligent Octopus Go*: https://octopus.energy/smart/intelligent-octopus-go/
- Tesla — *Trip Planner*: https://www.tesla.com/trips
- Stormotion — *EV Charging App Development — Features, Costs & Best Practices 2026*: https://stormotion.io/blog/how-to-make-an-ev-charging-station-app/
- 925studios — *SaaS Dashboard Design Examples, Trends and Patterns (2026)*: https://www.925studios.co/blog/saas-dashboard-design-examples-2026
- Qodequay — *Dark Mode Design Principles for Data-Heavy Dashboards*: https://www.qodequay.com/dark-mode-dashboards
- Moonsoonfish (Medium) — *Dark Mode Done Right: Best Practices for 2026*: https://medium.com/@social_7132/dark-mode-done-right-best-practices-for-2026-c223a4b92417
- Datawrapper — *Dark mode*: https://www.datawrapper.de/dark-mode
