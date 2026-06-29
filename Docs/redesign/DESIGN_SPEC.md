# Overview Page Redesign — Design Specification

> **Role:** This is the DESIGN deliverable. It is the precise, implementable spec
> for the IMPLEMENTATION worker. It encodes the RESEARCH architecture (Tier 0–4)
> into exact DOM structure, SVG geometry + coordinate math, derived-KPI formulas,
> a full state matrix, and a CSS plan. No product code is changed here.
>
> **Scope:** `custom_components/charging_assistant/www/js/pages/overview.js`
> (`renderOverview(container, state, conn)`), plus additive classes in
> `custom_components/charging_assistant/www/css/industrial.css` and a few new
> helpers in `chart-helpers.js`.
>
> **Hard rules (do not violate — full list in §H):** single render-then-wire;
> rendered HTML must contain `charge-window` and the currency string and must NOT
> contain `PAGE ERROR`; harness state has no `history`; all wiring null-safe (`?.`);
> inline SVG only; **tokens, never hex** in any new markup; one accent (teal) for
> active/now, everything else muted.

---

## A. Page structure & visual hierarchy

Top-to-bottom DOM emitted by `renderOverview`. `kpis = computeKpis(state)`,
`plan = computePlanKpis(state)`, `currency = currencySymbol(state)`,
`unplugged = !kpis.pluggedIn`. Indentation = nesting. Each leaf lists **purpose**,
**data**, **visibility**, **empty/degraded state**.

```
container
├─ buildBanners(state)                         ── Tier 0 — conditional notices
│  └─ .banner-advisory  (one strip only)
│
├─ .ov-hero            (Tier 1 — hero answer; was .hero-status)   ── full width
│  ├─ .hero-status__header  → vehicle name
│  ├─ .ov-hero__soc        → big SoC number + unit + manual/last-reading note
│  ├─ .soc-bar + .soc-bar__labels   (min→target band)   [hidden when soc==null]
│  ├─ .hero-mode-row  → .mode-strip (ONE status line) + buildSmartChargingControl
│  └─ .ov-answer-row  → 2–4 .ov-answer cells (plain-language KPIs)
│
├─ buildManualSocCard(state)                   [only when !has_soc_sensor]
│
├─ .card.ov-timeline-card   (Tier 2 — the unified timeline; the centrepiece)
│  ├─ .card-header → title "Battery & charging plan" + buildTimelineLegend()
│  └─ .card-body   → buildUnifiedTimeline(state, kpis, plan)  (single inline SVG)
│                    + .ov-sr-summary (visually-hidden text summary)
│
├─ buildPlanSummary(state, plan)               (Tier 3 — concise plan summary)
│  └─ .card → next .charge-window + totals + link to Price Forecast page
│
└─ .ov-secondary-grid    (Tier 4 — secondary; desktop 2-col, mobile 1-col)
   ├─ buildDepartureInline(state)              (departure inline-edit card)
   └─ buildSessionCard(state, kpis)            (collapsible session details)
```

**Grid / grouping intent.**
- **Tier 0/1/2/3** are full-width stacked blocks (the page's spine).
- **Tier 4** is a 2-column grid on desktop (`.ov-secondary-grid`, `grid-template-columns:1fr 1fr`) that collapses to 1 column ≤768px. Departure left, session right.
- On desktop ≥1080px the hero (Tier 1) and timeline (Tier 2) MAY sit side-by-side via `.ov-top-grid` (see §F, optional enhancement). Default/required layout is single-column stack; the side-by-side grid is an additive wrapper that the implementer may include but is not required for harness pass. **Spec the stack as the baseline.**
- Vertical rhythm: each top-level block has `margin-bottom:16px` (match existing). No nested equal-weight card-soup — Tier 1 is visually dominant (`--shadow-lg`, larger type), Tiers 3–4 are quieter (`--shadow`, smaller type).

**Per-section detail.**

| Section | Purpose | Data fields | Visibility | Empty/degraded |
|---|---|---|---|---|
| Banners (Tier 0) | One concise notice | `advisory_mode`, `has_charger_entity`, `has_soc_sensor`, `has_car_connected_sensor`, `has_price_entity` | advisory strip when `advisory_mode`; **else** no-price strip when `!has_price_entity`; else nothing | n/a (empty string) |
| Hero SoC | Glance answer | `kpis.socPct`, `has_soc_sensor`, `manual_soc_set`, `kpis.pluggedIn`, `ev_name` | always | `soc==null` → show `—`, hide soc-bar, omit "last reading" |
| SoC bar | min→target goal band | `kpis.socPct/minSocPct/targetSocPct` | **hidden when `soc==null`** | n/a |
| Mode/status line | Single live-state signal | derived (see §C mode logic) + `system_enabled`, `advisory_mode`, `force_charging`, `kpis.isCharging` | always | unplugged variant |
| Smart-charging control | Primary action + state | `system_enabled`, `has_price_entity` | always | disabled when `!system_enabled && !has_price_entity` |
| Answer row | 2–4 plain-language KPIs | see §C KPI table | always (≥1 cell) | each KPI has its own fallback (`—`) |
| Manual SoC card | enter SoC when no sensor | `soc`, `manual_soc_set` | **only `!has_soc_sensor`** | default 50% |
| Timeline (Tier 2) | history→NOW→plan | `history[]`, `soc_forecast`, `power_forecast`, `price_forecast`, `min/target_soc_pct`, `departure_time`, `update_interval_s`, `horizon` | always | no-forecast → muted placeholder; no-history → forecast-only |
| Plan summary (Tier 3) | concise next window + totals | `power_forecast`, `price_forecast`, `update_interval_s`, `plan.*`, `currency` | always | "No charging planned" / "No forecast yet" (still emits a `.charge-window` element + currency — see §D) |
| Departure (Tier 4) | set departure/target | `departure_time`, `target_soc_pct`, `car_max_soc_pct` | always | "No departure set" + set link |
| Session (Tier 4) | session energy/cost + saving | `kpis.sessionEnergy/sessionCost`, `plan`, `price_now`, `currency`, `force_charging` | always (collapsed) | 0.0 / 0.00 fallback |

---

## B. The unified timeline chart (centrepiece) — full spec

A **single inline `<svg>`** on one continuous time axis: recent `history` left of a
**NOW divider**, the forecast plan right of it. New helper
`buildUnifiedTimeline(state, kpis, plan)` in `chart-helpers.js`. Reuses
`buildNowMarker`, `buildChargingBands`, `priceZoneThresholds`, `chargingIndices`,
and the `socY`/step-line idioms; adds the new time-domain mapping and history
series.

### B.1 Axis model (time → x over a combined domain)

Let:
- `dtMs = (update_interval_s || 1800) * 1000`
- `nowMs = Date.now()`
- `nFc = min(horizon||24, max(soc_forecast.length, price_forecast.length, power_forecast.length, 1))`
- `forecastEndMs = nowMs + nFc * dtMs`  (right edge of plan)

History handling (feature-detect):
```
hist = Array.isArray(state.history) ? state.history
        .map(h => ({ ms:Date.parse(h.t), soc:Number(h.soc),
                     power:Number(h.power), conn:!!h.car_connected }))
        .filter(h => !isNaN(h.ms) && h.ms <= nowMs)
        .sort((a,b)=>a.ms-b.ms) : []
HIST_CAP_MS = 6 * 3600 * 1000      // show at most ~6h of history
histStartMs = hist.length ? max(hist[0].ms, nowMs - HIST_CAP_MS) : nowMs
hist = hist.filter(h => h.ms >= histStartMs)
domainStartMs = hist.length ? histStartMs : nowMs   // degrade: NOW at left
domainEndMs   = forecastEndMs
```
**Why ~6h cap:** the plan horizon is the page's subject; history is context for
"momentum," not a log. Capping past at ~6h keeps NOW in the right-third of the
axis (history ≤ 6h vs forecast typically 12–24h), so the forecast — the actionable
part — owns most of the width while the recent trend is still legible. When history
is shorter than 6h, the natural span is used (NOW drifts further left, which is
fine and honest).

**Pixel geometry (viewBox units):** `W=580, H=240, padL=40, padR=10, padT=18,
padB=26`. `plotL=padL, plotR=W-padR, plotT=padT, plotB=H-padB`.

**Linear time→x map (single domain — replaces index-based xLeft/xRight here):**
```
function xOf(ms){
  const span = (domainEndMs - domainStartMs) || 1;
  return plotL + ((ms - domainStartMs) / span) * (plotR - plotL);
}
const nowX = xOf(nowMs);   // always inside [plotL,plotR]; left edge if no history
```
For forecast bands/segments, interval `i` spans `[nowMs+i*dtMs, nowMs+(i+1)*dtMs]`
→ `xOf` of each edge. This makes `buildChargingBands` usable by passing
`xLeft=(i)=>xOf(nowMs+i*dtMs)` and `xRight=(i)=>xOf(nowMs+(i+1)*dtMs)`.

`buildNowMarker` is reused with `nowX, yTop=plotT, yBottom=plotB, xMin=plotL,
xMax=plotR`.

### B.2 Layers, in z-order (back → front)

1. **Price backdrop** (restrained — see B.3). Drawn first, lowest contrast.
2. **Charging bands** — past (from `history.power>0.05`) and future (from
   `power_forecast` via `chargingIndices`), both filled `var(--chart-charging-highlight)`. Past bands at 0.6× the future opacity feel — achieve via a dedicated faint fill token reuse: past uses `fill="var(--chart-charging-highlight)" fill-opacity="0.5"`, future uses the band as-is. Spans use `xOf` on history sample mid-intervals (treat each history point as covering `[h.ms, nextMs]`).
3. **Gridlines** — horizontal SoC gridlines at the tick set (B.5), `stroke="var(--border)" opacity="0.35"`.
4. **Target line + Min line** — full-width horizontals:
   - Target: `stroke="var(--warning)" stroke-width="1.75" stroke-dasharray="5,4"`, right-anchored label `Target NN%` at `x=plotL-6`.
   - Min: `stroke="var(--alarm)" stroke-width="1.75" stroke-dasharray="5,4"`, label `Min NN%`.
   (Same idiom as `buildSocTrajectoryChart` refLines — reuse verbatim with new geometry.)
5. **NOW divider** — `buildNowMarker(...)` (dashed grey + "NOW" label above plot).
6. **SoC line:**
   - **History actual** (left of NOW): solid polyline over `hist[].soc` points (`xOf(h.ms), socY(h.soc)`), `stroke="var(--chart-soc)" stroke-width="2.5"`. Only when `hist.length>=2`.
   - **Forecast continuation** (right of NOW): polyline over `soc_forecast` points at `xOf(nowMs+i*dtMs)` (sample-centred: use interval **start** so index 0 sits exactly at NOW, joining the history line). Render **lighter/dashed** to distinguish projection: `stroke="var(--chart-soc)" stroke-width="2.5" stroke-dasharray="2,3" stroke-opacity="0.85"`. Faint fill under the forecast line only: `polygon ... fill="var(--chart-soc)" fill-opacity="0.10"` (omit fill under history to keep past visually quieter).
   - If `hist.length<2`, the forecast line is drawn **solid** (no history to contrast against) for clarity.
7. **"Reaches target at HH:MM" callout** — only when `plan.targetReachedMs != null` and within `[nowMs, domainEndMs]`. Draw a small teal dot at `(xOf(plan.targetReachedMs), socY(target))` plus a label. Label text: `▲ NN% by HH:MM` (`formatTime`). `fill="var(--accent)"`, `font-size=CHART_FONT.axis`, `text-anchor` chosen so it doesn't clip the right edge (`end` if `x > W*0.7`, else `start`). The dot is `r=3 fill="var(--accent)"`.
8. **Departure marker** — only when `departure_time` parses and lands in
   `[domainStartMs, domainEndMs]`. Vertical line `stroke="var(--text-secondary)"
   stroke-width="1" stroke-dasharray="2,3" opacity="0.7"` from `plotT` to `plotB`
   at `xOf(depMs)`, with a small label `Departure` (or `Dep HH:MM`) at top,
   `fill="var(--text-secondary)" font-size=CHART_FONT.now`. If it collides with the
   NOW label (|x−nowX|<28), drop the word and keep the line only.
9. **Axis labels** — x time ticks along the bottom (B.5) and y SoC ticks (left).

### B.3 Price treatment — DECISION: single faint step-line + cheapest-window highlight (NOT tri-zone bands)

**Chosen:** a single low-contrast price **step-line** plus **one highlighted
cheapest-region** rectangle. **Reject** the tri-zone (cheap/normal/expensive)
background here.

**Justification (RESEARCH §2.3, §2.5, §1.2, §1.7):** the Overview's job is to show
*the relationship* — "the plan charges in the cheap troughs" — not to be a price
study (that's the Price Forecast page). Tri-zone bands add three colours + a
5-item legend (chrome > insight) and rely on colour-only encoding (a11y risk). A
single faint step-line answers "is price high or low across the window," and a
single highlighted **cheapest contiguous region** makes the value proposition
self-evident with **one** extra colour and a text label, satisfying the
one-accent restraint principle.

Implementation:
- Compute `prices = price_forecast.slice(0,nFc)` (numbers; NaN-skip).
- Price step-line via the **existing `buildPriceStepLine`** idiom but mapped to
  the new x via the per-interval `xLeft/xRight` closures above, drawn into a
  **normalised price sub-band** in the lower part of the plot so it never visually
  competes with SoC. Map price with a dedicated `priceY`:
  `priceBandTop = plotB - 0.32*(plotB-plotT); priceY(p)=plotB - (max(0,p)/pMax)*(plotB-priceBandTop)` where `pMax = max(validPrices)*1.08 || 0.5`. Stroke `var(--chart-price-line)` at `stroke-width="1.5" opacity="0.55"` (restrained).
- **Cheapest region:** reuse the price-forecast cheapest-3-slot scan (B.6) to find
  `bestIdx`; draw one rect spanning `[xOf(nowMs+bestIdx*dtMs), xOf(nowMs+(bestIdx+3)*dtMs)]`, full plot height, `fill="var(--chart-zone-cheap)"` (the only zone token used), with a small label `Cheapest` at its top, `fill="var(--status-green)" font-size=CHART_FONT.now`. Only when `validPrices.length>=3`.
- No avg line, no tri-zone, no 5-item legend on the Overview.

### B.4 Y-axis

- **Primary:** SoC 0–100, `socY(pct)=plotB-(clamp(pct,0,100)/100)*(plotB-plotT)`.
- **Price:** rendered as a **normalised backdrop only** (B.3), no secondary numeric
  axis, no price tick labels (keeps series/label count low). The legend names it.
- **SoC ticks:** `[0, minSocPct, targetSocPct, 100]` deduped & sorted. Gridline at
  each; numeric label (`NN%`, mono, `CHART_FONT.tick`, `CHART_TICK_COLOR`) only for
  0 and 100 (min/target are labelled by their reference lines, avoiding crowding).
- **Colours/sizes:** tick text `CHART_TICK_COLOR` (`var(--text-dim,#6b7280)`); the
  most-important callout (target-reached) uses `var(--accent)` and `CHART_FONT.axis`
  per RESEARCH §2.6 "bump important labels off dim." Reference-line labels use
  their semantic tokens (`--warning`, `--alarm`).

### B.5 X-axis time labels

Reuse the label cadence idea: pick ~5 ticks across the **whole** domain.
```
TICKS=5
for k in 0..TICKS:
  ms = domainStartMs + k/TICKS*(domainEndMs-domainStartMs)
  x  = xOf(ms); label HH:MM (toLocaleTimeString hour/minute, hour12:false)
  isMidnight => weight 600 + var(--text-secondary), else CHART_TICK_COLOR
text y = plotB + 14, font-size CHART_FONT.tick, font-family var(--font-mono),
text-anchor middle (first tick 'start', last 'end' to avoid clipping)
```

### B.6 Legend (minimal, ≤3)

`buildTimelineLegend()` (new, HTML, mirrors `chart-legend` structure). Items:
1. **Battery** — swatch `chart-legend__swatch--line` recoloured to `--chart-soc` (new modifier `--soc`).
2. **Charging** — `chart-legend__swatch--charging` (existing).
3. **Price / cheapest** — `chart-legend__swatch--price` (new; faint line over a cheap tint), label "Price (cheap shaded)".
All swatches `aria-hidden="true"`. No zone swatches.

### B.7 Accessibility

- `<svg role="img" aria-label="...">` where the label is a one-sentence plan
  summary built in JS, e.g.:
  `Battery NN% now, charging plan reaches MM% by HH:MM; cheapest window around HH:MM; ZZ kWh planned for ~COST.` Each clause omitted if its datum is null.
- A **visually-hidden** `.ov-sr-summary` `<p>` sibling repeats the same sentence as
  real text (belt-and-suspenders for SR + satisfies "pair colour with text").
- Every colour state is paired with text: target line has "Target NN%", cheapest
  region has "Cheapest", charging is named in the legend, target-reached callout
  is literally the words "NN% by HH:MM".

### B.8 Helpers: reuse vs new

**Reuse (unchanged, token-emitting — verified):** `buildNowMarker`,
`buildChargingBands`, `buildPriceStepLine`, `priceZoneThresholds`,
`chargingIndices`, `computePlanKpis`, `CHART_FONT`, `CHART_TICK_COLOR`,
`CHART_GRID_COLOR`. All already emit `var(--token)` colours only — confirmed in
chart-helpers.js (lines 100–104, 135, 149, 232–246, 252).

**New (add to chart-helpers.js):**
```
buildUnifiedTimeline(state, kpis, plan) -> string   // the full SVG card body
  // builds domain, xOf, socY, priceY; composes layers B.2; returns
  // '<svg role="img" aria-label="…">…</svg>' + '<p class="ov-sr-summary">…</p>'
  // Returns muted placeholder '<p class="ov-empty">No forecast data yet…</p>'
  // when nFc forecast arrays are all empty (mirrors buildPlanForecastCharts).

buildTimelineLegend() -> string                      // §B.6, HTML, aria-hidden swatches

cheapestWindowStartMs(prices, dtMs, nowMs, slots=3) -> number|null  // §B.6 scan,
  // extracted so Overview + price-forecast can share (DRY; price-forecast may
  // adopt later — not required by this task).
```
`buildUnifiedTimeline` must keep emitting **only** `var(--…)` colours and `rgba()`
literals already sanctioned in the helpers (the NOW marker's `rgba(108,122,137,…)`
is pre-existing and allowed). **No new hex.**

### B.9 Responsive & viewBox

- `<svg class="chart-svg ov-timeline-svg" viewBox="0 0 580 240" style="width:100%;height:auto;display:block;overflow:visible;">` — width 100%, height scales by aspect ratio (drop the fixed `height:Npx` so it never letterboxes on mobile). Add `.ov-timeline-svg{min-height:200px}` guard.
- viewBox keeps a 580×240 internal coordinate space (≈2.42:1). On a ~520px card it renders ~0.9× so `CHART_FONT.tick=11` ≈ 10px (parity with existing charts, per chart-helpers.js:14 rationale).
- ≤600px: reduce x-ticks to 4 (`TICKS=4`) via the existing `@media(max-width:600px)` breakpoint isn't possible in SVG-units, so do it in JS: `const TICKS = (typeof window!=='undefined' && window.innerWidth && window.innerWidth<600) ? 4 : 5;` guarded for the harness (no `window`).

---

## C. Hero answer block — full spec

Container `.ov-hero` (new class; same visual base as `.hero-status` — see §F, reuse
its rules by adding `.ov-hero` as an alias selector). Build in `buildHeroStatus`
(retained name).

### C.1 Structure & SoC

```
.ov-hero
  .hero-status__header  → <span class="hero-status__vehicle">{ev_name||'EV'}</span>
  .ov-hero__soc-display (reuse .hero-status__soc-display)
     <span class="hero-status__soc-value {dim?}">{soc!=null?round(soc):'—'}</span>
     <span class="hero-status__soc-unit">%{annotations}</span>
  [soc!=null] .soc-bar (+band/fill/markers) + .soc-bar__labels   // reuse as today
  .hero-mode-row → .mode-strip{modeClass} + buildSmartChargingControl(state,conn)
  .ov-answer-row → 2–4 .ov-answer cells
```
- **Dim rule:** when `unplugged && soc!=null`, add class `ov-soc--stale` to the
  value (token-driven dim; replaces today's inline `color:#6b7280`). Annotation:
  if `!has_soc_sensor` → `<span class="text-amber ov-soc-note">manual</span>`;
  if `unplugged && soc!=null` → `<span class="text-dim ov-soc-note">last reading</span>`.
- **soc-bar:** unchanged markup from current lines 770–780 **except** remove the
  inline `background:#4a5058` override on the unplugged fill — instead add modifier
  class `soc-bar__fill--stale` (token `--text-secondary`). Keep band/markers/labels.

### C.2 ONE status/mode line (drop SYSTEM STATUS box entirely)

Single `.mode-strip` whose class+label+detail are computed by the **mode ladder**
(port the existing ladder from overview.js:672–727, unchanged logic), in priority:

| Condition | modeClass | label | detail |
|---|---|---|---|
| `!pluggedIn` | `mode-strip--unplugged` | `NOT PLUGGED IN` | next window `HH:MM` from first `power_forecast>0.01`, else "Plug in to start" |
| `forceCharging` | `mode-strip--charging` | `FORCE CHARGING` | "Override in effect" |
| `advisory_mode` | `mode-strip--advisory` | `ADVISORY MODE` | "Follow the plan below" |
| `!systemEnabled` | `mode-strip--manual` | `MANUAL CONTROL` | "Smart charging disabled" |
| `isCharging` | `mode-strip--charging` | `CHARGING` | `{power} kW`, optionally `· full by HH:MM` |
| else | `mode-strip--idle` | `SMART IDLE` | next window `HH:MM`, else "Waiting for cheap window" |

`car_reachable` (the only non-redundant SYSTEM STATUS datum) folds in here: when
`pluggedIn && !car_reachable`, append ` · car offline` to the detail (text, muted).
Everything else from SYSTEM STATUS is dropped.

### C.3 Answer row — plain-language KPIs

`.ov-answer-row` (flex, wrap) of `.ov-answer` cells, each
`.ov-answer__value` (mono) + `.ov-answer__label` (uppercase dim). Pick by state
(max 4 shown; order as listed):

| KPI | Label | Value source & formatter | Empty fallback | Shown when |
|---|---|---|---|---|
| **Ready by** | `READY BY` | `formatTime(plan.targetReachedMs ?? kpis.estimatedFullTime)` | `—` | plugged (charging or idle) and a time exists |
| **Est. cost** | `EST. COST` | `plan.estimatedCost!=null ? plan.estimatedCost.toFixed(2)+' '+priceCurrencyLabel(currency) : '—'` (no `/kWh`) | `—` | plan has charging (`plan.plannedEnergyKwh>0`) |
| **Saving vs now** | `SAVING` | see formula C.4 | `—` (hide if non-positive) | plugged + smart (`systemEnabled && !advisory`) + price available |
| **Cheapest window** | `CHEAPEST` | `formatTime(cheapestWindowStartMs(prices,dtMs,now))` | `—` | **unplugged** + `validPrices>=3` |
| **Price now** | `PRICE NOW` | `kpis.priceNow!=null ? kpis.priceNow.toFixed(2)+' '+priceCurrencyLabel(currency) : '—'` | `—` | `has_price_entity` (always when price exists) |
| **Energy to target** | `TO TARGET` | `energyToTarget` (C.5) `+' kWh'` | `—` | `soc!=null && target>soc && battery_capacity_kwh` |

**Selection logic per state (which 2–4 show):**
- **plugged + charging:** Ready by · Est. cost · Saving · Price now
- **plugged + smart idle:** Ready by · Est. cost · Saving · Price now
- **plugged + advisory:** Ready by · Est. cost · Energy to target · Price now (no Saving — advisory has no smart-savings claim)
- **plugged + manual (!systemEnabled):** Energy to target · Price now (+ Est. cost if a plan exists)
- **unplugged:** Cheapest window · Price now · Est. cost · Energy to target
- **manual SoC / soc==null:** drop SoC-derived KPIs (Ready by, Energy to target) gracefully via their fallbacks; Price now + Est. cost remain.

Always render **at least one** cell (Price now or a `—` placeholder) so the row is
never empty.

### C.4 "Saving vs now" formula

Planned-window cost vs the same energy charged at the current price:
```
let savings = null;
if (plan.plannedEnergyKwh > 0 && plan.estimatedCost != null && kpis.priceNow != null) {
  const baseline = plan.plannedEnergyKwh * kpis.priceNow;   // cost if all charged at price_now
  const s = baseline - plan.estimatedCost;                  // positive = money saved
  if (s > 0.005) savings = s;                               // hide trivial/negative
}
// display: savings!=null ? savings.toFixed(2)+' '+priceCurrencyLabel(currency) : null
```
Rationale: `plan.estimatedCost` already integrates power×dt×price over the plan;
`baseline` charges that exact energy at `price_now`. The difference is the smart
plan's saving versus charging now. If `price_now` is unavailable, fall back to
`kpis.avgForecastPrice` as the baseline price (still meaningful: "saving vs flat
average"). Hide the cell when `savings==null`.

### C.5 "Energy to target" formula

```
energyToTarget = (soc!=null && target!=null && batteryCapacity)
  ? Math.max(0, (target - soc)/100 * batteryCapacity)
  : null
// display: energyToTarget!=null ? '+'+energyToTarget.toFixed(1)+' kWh' : '—'
```

### C.6 Force-charge placement

Keep the force-charge button (`#btn-force-charge`) — move it into the **session
card** action slot (Tier 4) as today (it currently lives in the session disclosure).
Markup/IDs unchanged so wiring is preserved. Only shown when `pluggedIn`.

---

## D. Plan summary block — spec

`buildPlanSummary(state, plan)` → a single `.card`. Replaces
`buildChargeWindowsCard`'s long list. Detect the **first** charge window via the
existing block-detection loop (port from overview.js:384–399, unchanged).

Markup:
```
.card.ov-plan-summary
  .card-header → "Charging plan" + <span class="text-dim">{count} window{s}</span>
  .card-body
    // next window — MUST use .charge-window (harness invariant)
    .charge-window
      .charge-window__day  {Today/Tomorrow/Weekday}
      .charge-window__time {HH:MM – HH:MM}
      .charge-window__energy ~{e.toFixed(1)} kWh
      .charge-window__price  {formatPrice(avgPrice,currency)}   // emits currency
    .ov-plan-totals  (mono)
      <span>Planned {plan.plannedEnergyKwh.toFixed(1)} kWh</span>
      <span>≈ {plan.estimatedCost.toFixed(2)} {priceCurrencyLabel(currency)}</span>
    <a class="toggle-link" href="#" data-nav="price-forecast">View full price forecast →</a>
```
- **Currency invariant:** `formatPrice(...)` (which appends `priceCurrencyLabel`) on
  the window price guarantees the currency string (e.g. `kr`) appears. The totals
  line also prints it. Belt-and-suspenders for the harness.
- **`charge-window` invariant:** the next-window element always carries
  `.charge-window`. In **empty states the element is still emitted** (see below) so
  `innerHTML.includes('charge-window')` holds.

**Empty states (both still emit a `.charge-window` shell + currency):**
- **No forecast** (`power_forecast` empty): 
  `<div class="charge-window ov-plan-empty"><div class="charge-window__time">No forecast yet</div><div class="charge-window__price">— ${priceCurrencyLabel(currency)}/kWh</div></div>` + muted note "Waiting for next update cycle."
- **Forecast but no charging windows** (`blocks.length===0`):
  `<div class="charge-window ov-plan-empty"><div class="charge-window__time">No charging planned</div><div class="charge-window__price">— ${priceCurrencyLabel(currency)}/kWh</div></div>` + note "Battery at target, or prices uniformly high."

The harness state (`power_forecast:[0,3.6,3.6,0]`, `currency:'kr'`) yields one real
window with `formatPrice(...,'kr')` → contains `charge-window` **and** `kr`. ✓

The `data-nav` link is wired null-safely (see §H); if the app's nav router isn't
present it's a harmless `#` anchor.

---

## E. Departure & session block — spec

Both live in `.ov-secondary-grid` (Tier 4).

### E.1 Departure (`buildDepartureInline`) — retoken only

Keep all structure, IDs, and the inline edit form **exactly** (IDs the wiring
needs: `#btn-edit-departure`, `#btn-edit-departure-empty`, `#departure-form`,
`#dep-time-input`, `#dep-soc-input`, `#btn-save-departure`, `#btn-cancel-departure`).
Changes are **token-only**:
- Replace inline `border-top:1px solid #363b44` (line 525) → `border-top:1px solid var(--border)`.
- Replace the empty-state inline `color:var(--text-dim,#9aa0a8)` and the
  car-limit note color with the same `var(--text-dim)` (drop the hex fallback that
  drifts) — or move to a `.departure-inline__empty` / `.form-hint` class (§F).
- Optionally add a small "ready by vs needed by" line under the time using
  `plan.targetReachedMs` vs `departure_time`: if `targetReachedMs > depMs`, show
  `<span class="text-amber">Plan finishes after departure</span>` (early warning,
  RESEARCH §3.3 finalSoc warning). Pure addition, token-driven.

### E.2 Session card (`buildSessionCard`) — collapsible, retoken + saving

Port the current session disclosure (overview.js:814–830) into its own `.card` so
it sits in the grid. Keep IDs `#btn-toggle-session`, `#session-details-panel` and
`aria-expanded` (add it — RESEARCH §1.7). Contents:
- `.session-kpi` Energy (`kpis.sessionEnergy`), `.session-kpi` Cost (`kpis.sessionCost`).
- **Add cumulative saving** when cheaply derivable: if `plan` savings (C.4) is
  available OR a session-level saving can be computed, show a third
  `.session-kpi` "Saved" = `savings.toFixed(2)+' '+priceCurrencyLabel(currency)`.
  If no robust session-saving exists, reuse the plan-level `savings` from C.4 and
  label it "Est. saving". Hide when null.
- Force-charge button slot (`#btn-force-charge`) at `align-self:flex-end` as today,
  only when `pluggedIn`.
- Toggle label uses ▾/▴ as today; add `aria-expanded` toggling in wiring.

---

## F. CSS plan

All additions go into `industrial.css` (no new stylesheet). **Tokens only; zero
hex in overview.js markup.** New tokens: **none required** — every needed colour
exists. (If a faint "stale fill" is wanted distinct from `--text-secondary`, reuse
`--text-secondary`; do not add a token.)

### F.1 New classes

| Class | Purpose | Key properties (tokens only) |
|---|---|---|
| `.ov-hero` | hero alias of `.hero-status` | add selector to existing `.hero-status` rule: `.hero-status, .ov-hero { … }` (no duplication) |
| `.ov-soc--stale` | dim SoC value when unplugged | `color: var(--text-dim);` |
| `.ov-soc-note` | small annotation next to unit | `font-size:11px; margin-left:6px;` (colour from `.text-amber`/`.text-dim`) |
| `.soc-bar__fill--stale` | unplugged fill | `background: var(--text-secondary);` |
| `.ov-answer-row` | KPI answer row | `display:flex; flex-wrap:wrap; gap:18px 24px; padding-top:12px; margin-top:4px; border-top:1px solid var(--border);` |
| `.ov-answer` | one KPI cell | `display:flex; flex-direction:column; gap:2px; min-width:78px;` |
| `.ov-answer__value` | KPI value | `font-family:var(--font-mono); font-size:16px; font-weight:600; color:var(--text-primary);` |
| `.ov-answer__value--accent` | highlight "Ready by"/"Saving" | `color: var(--accent);` |
| `.ov-answer__label` | KPI label | `font-size:10px; font-weight:600; letter-spacing:0.08em; text-transform:uppercase; color:var(--text-dim);` |
| `.ov-timeline-card .card-body` | timeline padding | `padding-top:4px;` |
| `.ov-timeline-svg` | timeline svg | `width:100%; height:auto; min-height:200px; display:block; overflow:visible;` |
| `.ov-sr-summary` | visually-hidden a11y text | `position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; border:0;` |
| `.ov-empty` | muted chart/plan placeholder | `font-size:12px; color:var(--text-dim); margin:0;` |
| `.ov-plan-summary` | plan card | (uses `.card`; no extra needed) |
| `.ov-plan-totals` | totals row | `display:flex; gap:18px; flex-wrap:wrap; margin-top:10px; font-family:var(--font-mono); font-size:12px; color:var(--text-secondary);` |
| `.ov-plan-empty` | empty next-window shell | `opacity:0.7; border-left-color:var(--text-dim);` (overrides `.charge-window` accent border) |
| `.ov-secondary-grid` | Tier-4 grid | `display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:16px;` |
| `.ov-top-grid` (optional) | hero+timeline desktop | `display:grid; grid-template-columns:1fr; gap:16px;` then `@media(min-width:1080px){grid-template-columns:minmax(320px,420px) 1fr;}` |
| `.chart-legend__swatch--soc` | battery legend swatch | `width:16px; height:0; border-top:2px solid var(--chart-soc);` |
| `.chart-legend__swatch--price` | price legend swatch | `width:14px; height:10px; background:var(--chart-zone-cheap); border-top:2px solid var(--chart-price-line);` |
| `.form-hint` | reusable small hint (departure note) | `font-size:11px; color:var(--text-dim); margin-top:4px;` |
| `.departure-inline__empty` | departure empty text | `color:var(--text-dim); font-size:13px;` |

### F.2 Existing classes reused (unchanged)

`.card`, `.card-header`, `.card-title`, `.card-body`, `.banner-advisory*`,
`.banner-error*`, `.hero-status*`, `.soc-bar*` (+ markers/labels), `.mode-strip*`
(all variants), `.hero-mode-row`, `.smart-charging-bar*`, `.charge-window*`,
`.charge-windows`, `.departure-inline*`, `.session-kpi*`, `.toggle-link`,
`.btn-primary/secondary/danger`, `.btn-sm`, `.form-group/label/input`,
`.manual-input-badge`, `.card--manual-soc`, `.text-amber/dim/accent`, `.chart-svg`,
`.chart-legend*`.

### F.3 Lightly modified

- `.hero-status` rule → add `.ov-hero` to its selector list.
- Existing `@media(max-width:768px)` block → add:
  `.ov-secondary-grid{grid-template-columns:1fr;}` and
  `.ov-answer-row{gap:12px 16px;}`.
- `buildManualSocCard`: replace its inline-hex `<p>`/`<input>`/`<span>` styling with
  tokens/classes (`.form-hint`, `accent-color:var(--accent)` on the range,
  `.text-dim`). Structure & IDs (`#soc-slider`, `#soc-number-input`, `#btn-set-soc`)
  unchanged.

### F.4 Desktop grid & mobile collapse (summary)

- Baseline: single column stack; Tier-4 in `.ov-secondary-grid` (2-col ≥769px,
  1-col ≤768px).
- Optional `.ov-top-grid` puts hero left (320–420px) / timeline right ≥1080px.
- Timeline SVG is fluid (`width:100%`) so it reflows without media queries; x-tick
  count drops to 4 on narrow viewports (B.9, JS-guarded for harness).

---

## G. State matrix

`now` = mode line; `KPIs` = answer-row cells (order shown); `Timeline` = what's drawn.

| App state | Status line | Answer-row KPIs | Timeline |
|---|---|---|---|
| **unplugged** | `NOT PLUGGED IN` + next-window/plug-in hint | Cheapest window · Price now · Est. cost · Energy to target | forecast-only (no history likely); cheapest region + price line + SoC forecast; SoC bar shows "last reading" |
| **plugged + smart idle** | `SMART IDLE` + next window HH:MM | Ready by · Est. cost · Saving · Price now | history (if any)→NOW→forecast; charging bands future; target-reached callout |
| **plugged + charging** | `CHARGING` + `{kW}` (· full by HH:MM) | Ready by · Est. cost · Saving · Price now | history SoC rising into NOW; future bands; callout |
| **advisory** | `ADVISORY MODE` + "Follow the plan below" | Ready by · Est. cost · Energy to target · Price now | as plugged; banner present (Tier 0) |
| **manual control (!systemEnabled)** | `MANUAL CONTROL` + "Smart charging disabled" | Energy to target · Price now (· Est. cost if plan) | forecast trajectory still drawn if arrays present |
| **force-charging** | `FORCE CHARGING` + "Override in effect" | Ready by · Est. cost · Price now | future bands at max power; callout |
| **no price entity** (`!has_price_entity`) | normal mode line | drop price/cost/saving/cheapest → Ready by · Energy to target (+ `—`) | no price backdrop, no cheapest region; SoC + bands only; no-price banner (Tier 0) |
| **no soc sensor** (`!has_soc_sensor`) | normal mode line | drop SoC-derived (Ready by/Energy) gracefully; Price now · Est. cost; **manual SoC card shown** | SoC forecast from manual start; no history SoC if absent |
| **soc==null** | normal mode line; SoC value `—` | Price now · Est. cost only (SoC KPIs `—`) | **SoC bar hidden**; timeline omits history SoC line & target-reached callout; bands+price still drawn |
| **no-forecast-data** (`power_forecast` empty) | mode line; "Plug in / Waiting" detail | Price now (+ `—`) | `.ov-empty` placeholder ("No forecast data yet…") |
| **no-history** (harness) | per plug state | per plug state | forecast-only, **NOW at left edge** (`domainStartMs==nowMs`); no history series |

---

## H. Harness & technical constraints to honour

1. **Single render-then-wire.** `renderOverview(container,state,conn)` sets
   `container.innerHTML = …` once, then queries + wires listeners. Re-render on
   every mutation by calling `renderOverview` again (as today). Do not introduce
   incremental DOM patching.
2. **Harness asserts on `container.innerHTML`:**
   - contains `charge-window` → Tier-3 next-window element (and both empty shells)
     always carry `.charge-window`.
   - contains the currency string (`'kr'`) → `formatPrice(avgPrice,currency)` in
     the next window **and** `priceCurrencyLabel(currency)` in the totals/empty
     shells render it.
   - does **not** contain `PAGE ERROR` → render must not throw on the minimal
     harness state.
3. **Harness state has NO `history`.** All history viz **must feature-detect**
   (`Array.isArray(state.history) && state.history.length`) and degrade to
   forecast-only with NOW at the left edge. `buildUnifiedTimeline` must not assume
   `history`.
4. **Null-safe wiring.** Harness `querySelector→null`, `querySelectorAll→[]`. Every
   listener attaches with `?.` (`el?.addEventListener`) and every `forEach` guards
   the array. New `data-nav` link wiring also `?.`-guarded.
5. **Inline SVG only.** No Chart.js/external dep. Build via string templates using
   `chart-helpers.js`.
6. **Tokens, not hex.** No hex literals in overview.js markup or in the new helper.
   Pre-existing sanctioned `rgba()` in `buildNowMarker` is allowed; everything else
   via `var(--…)`/classes.
7. **No `window`/DOM at module top level** beyond what exists; the `innerWidth`
   tick-count tweak (B.9) must be `typeof window !== 'undefined'`-guarded so the
   Node harness import doesn't crash.
8. **No throwing on missing data:** every `state.x` access for arrays uses
   `Array.isArray(...) ? ... : []`; every numeric uses `Number(...)`+NaN-skip;
   `Date.parse` guarded. `formatTime`/formatters already return `—` on NaN.

### Element IDs/classes the listeners depend on (preserve or update in lockstep)

The implementer MUST keep these IDs/classes (or update the matching wiring in the
same change):

| ID / selector | Listener (overview.js) | Block |
|---|---|---|
| `#smart-charging-power-btn` | `wireSmartChargingControl` | hero control |
| `#btn-toggle-session` + `#session-details-panel` | session toggle (add `aria-expanded`) | session card |
| `#soc-slider`, `#soc-number-input`, `#btn-set-soc` | manual SoC sync + set | manual card |
| `#btn-force-charge` | force charge / cancel | session card slot |
| `#departure-form`, `#btn-edit-departure`, `#btn-edit-departure-empty`, `#btn-cancel-departure`, `#btn-save-departure`, `#dep-time-input`, `#dep-soc-input` | departure edit/save/cancel | departure card |
| `.charge-window--hidden` + `#btn-show-all-windows` | windows "+N more" expand | **Tier-3 plan summary** |

**Note on `#btn-show-all-windows`:** the redesigned plan summary shows only the
next window, so the "+N more" affordance is **removed** and replaced by the
"View full price forecast" link. Therefore the `#btn-show-all-windows` /
`.charge-window--hidden` wiring block (overview.js:967–981) must be **deleted in
lockstep** (its `querySelector` returns null otherwise — harmless, but dead). The
`.charge-window` class itself is retained on the next-window element for the
harness. New `[data-nav="price-forecast"]` link gets a null-safe click handler that
calls the app's existing page-nav (or is a no-op `#` anchor in the harness).

---

## Implementation order (suggested)

1. Add CSS classes (§F) — additive, no risk.
2. Add helpers to `chart-helpers.js`: `cheapestWindowStartMs`, `buildTimelineLegend`,
   `buildUnifiedTimeline` (§B).
3. Rewrite `buildHeroStatus` (§C): hero + answer row; delete `buildSystemStatusCard`,
   `buildGaugeSvg`, `buildChargingScheduleCard` (dead).
4. Replace `buildChargeWindowsCard` with `buildPlanSummary` (§D).
5. Split out `buildSessionCard` (§E.2); retoken `buildDepartureInline` (§E.1) and
   `buildManualSocCard` (§F.3).
6. Update `renderOverview` body to the §A structure; swap the two-chart card for the
   timeline card; delete the windows-expand wiring; add `data-nav` + `aria-expanded`.
7. Run `node tests/overview_render.harness.mjs` → must print `overview render harness: ok`.
```
