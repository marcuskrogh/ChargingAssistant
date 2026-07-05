# VECTOR — A Design Language for the Assistant Family

> **Status:** Design revision plan — revision M (**neutral chrome, warm
> accents only**: revision L's hue-shifted chrome read as a brown filter
> over the whole page; the chrome — background, panels, fields, hairlines,
> text — reverts to true greyscale, and warmth is confined entirely to the
> earth triad and its derived supporting marks), building on revisions B–L.
> Reviewed on the **foundations sheet alone** (§10).
> **Scope:** Charging Assistant panel UI first; written to be applied unchanged to
> Heating Assistant and any future Assistant apps and integrations.
> **Deliverables in this folder:** this document, a reference stylesheet
> (`mockups/vector.css`), and example page mockups with screenshots
> (`mockups/`, `shots/`).

---

## 0. Why revise

The current panel ships an "industrial dark" system that works, but it is
**overdrawn**. Almost every surface carries several signals at once:

- Cards have a background tint **and** a 1px border **and** a drop shadow **and**
  a hover accent border.
- State is communicated with tinted panels (`.mode-strip--charging`),
  glowing box-shadows, pulsing keyframe animations (`dot-pulse`,
  `smart-charging-pulse`, `live-sweep`, `ov-soc-charge-flow`), and hatched
  danger zones — often simultaneously.
- Uppercase letter-spaced labels appear at every level of the hierarchy, so no
  level stands out.
- Monospace is used for *all* numerals, headers and KPIs, which makes data read
  like a terminal log rather than an instrument.
- Three background greys + borders + shadows produce visual noise that competes
  with the one thing that matters on an optimiser UI: **the numbers and the plan.**

The revision keeps what is genuinely good — dark-first, data-forward, one teal
accent, restrained status hues — and removes the industrial theatre around it.

---

## 1. Design position

VECTOR is a **modern minimal interpretation of 1980s futurism**, built on
classic design frameworks. It is *not* synthwave, not neon, not chrome. The
1980s vision of the future that has aged well is the quiet one: instrument
panels, mission control, vector-phosphor displays — luminous lines and precise
typography on a dark field, with nothing decorative. Revision B softens the
phosphor into **dusted pastels**: the same discipline, a calmer voice.
Revision H goes one step further and makes the instrument **warm**: the
neutrals take a brown undertone, the palette collapses to two quiet hue
families, corners soften, and every panel gets one large focal element.

What we take from each source:

| Source | What we take | What we leave |
|---|---|---|
| **Dieter Rams / Braun** ("less, but better") | Every element earns its place; one signal colour on a neutral field; flat, honest surfaces | Nothing — this is the core |
| **Swiss International Style / Vignelli** | Strict grid, hierarchy through scale and weight only, tabular alignment, few type sizes | Dogmatic Helvetica-only; we use the platform grotesque |
| **NASA Graphics Standards Manual (1975)** | Numbered sections (`01 — STATUS`), hairline rules that carry structure, wide-tracked caps used at exactly one level, generous margins | The red worm; heavy print-era density |
| **Otl Aicher (Munich '72)** | Systematic colour coding: one meaning per hue, applied consistently everywhere | Pictogram-heavy navigation |
| **80s instrument / vector-CRT displays** (mission control, avionics, *2001*/*Alien* panel graphics) | Dark field, confident luminous strokes, sparse annotation, phosphor-green data accent, dotted projections for the future | Scanlines, glow bloom, CRT skeuomorphism, beeping-console kitsch |
| **Snow White design language (frog/Apple, 1984)** | Precision, fine grooves as separators | Plastic texture, vents |

**One sentence:** *a warm, flat, panel-structured instrument — caramel,
sage and terracotta on dark greige, softly rounded — where each panel has
exactly one large thing to look at, and that thing is the answer.*

---

## 2. The ten rules

These are the binding instructions. Every screen in every Assistant app must
pass all ten.

1. **Less, but better.** Before styling an element, try deleting it. A screen
   answers its questions with the fewest elements that remain legible. If a
   label restates what the value already says, remove the label.

2. **Neutral chrome.** Page background (`--bg`), panel surface (`--surface`)
   and control field (`--field`) are **true greyscale** — near-zero chroma,
   separated by lightness alone: charcoal, graphite, slate. The chrome never
   carries hue; a panel must never blend into the page, a chip must never
   blend into its panel, but the difference is lightness, not colour. All
   three are flat. No gradient washes, no fourth nesting level, no
   elevation stack. Hue is reserved entirely for rule 7.

3. **Panels and hairlines carry structure.** Every section of a page is a
   panel: a flat `--surface` rectangle with a single hairline border and a
   numbered label — so sections read as clearly separate units on the page
   background. Inside a panel, structure comes from hairline rules and
   whitespace only. Shadows, tint stacking and hover borders stay abolished.

4. **Flat light — no glow, no shadow, no gradient, no pulse. And fills are
   opaque.** State is shown by the colour of a *solid* element: a dot, a
   tick, a rule, a pill, a word. Never by tinting a panel, never by a glowing
   box-shadow, never by a perpetual animation — and never by a translucent
   wash: every band, zone and chip is an **opaque mix** with a clear
   boundary, so shapes read as objects, not as stains. Exactly **two loops**
   are sanctioned, both informational: the **live dot** (§4.3 — one 8px dot,
   slow opacity breathe, maximum one per screen) and the SoC bar's
   **charge-flow sweep** (§4.5 — visible only while energy is actually
   flowing). Both stop under `prefers-reduced-motion`.

5. **Typography is the hierarchy.** One grotesque family. Three text sizes,
   two weights, plus one display size for hero numerals. Wide-tracked
   uppercase exists at exactly **one** level: section labels and the app
   wordmark. Everything else — buttons, table headers, form labels, statuses —
   is sentence case.

6. **Numerals are the heroes — one focal element per panel.** Large values
   are set light (300–350 weight), large (24–76px), with
   `font-variant-numeric: tabular-nums`, in the text colour. Units and
   currencies are set small and quiet next to them. Every panel has exactly
   one large point of interest; if two elements compete, demote one. Labels
   and chrome recede (`--text-3`) so the eye lands on the answer unaided.
   Monospace is retired from the UI layer; it may survive only in raw-log or
   debug views.

7. **The earth triad — three hues, one meaning each.** The palette is
   deliberately not rich: warm neutrals plus exactly three quiet earth hues.
   - `--accent` (caramel `#F2B26A`) = *energy / plan / action / goal*;
     `--amber` (deep caramel) is its darker step for target markers and
     advisories.
   - `--good` (sage `#B7DA83`) = *state: alive / healthy / on* — and it is
     deliberately **widespread** so the system's state is readable at a
     glance: the SoC-bar fill, the battery chart line, the live power
     readout, the app-bar status, live dots, active status chips, toggle-on,
     solver Optimal, positive outcomes (savings). If it answers "is it
     working?", it's sage; if it answers "what's the plan?", it's caramel.
   - `--red` (terracotta `#E9805C`) = *limit violated / error* — rare by design.
   - `--data` (cream-gold `#FBECBE`) draws the price series; the battery
     series is sage (it *is* system state). Both are the brightest strokes
     on screen.
   A hue may colour text, a dot, a tick, a 1.5–3px rule, or a sanctioned
   solid fill (primary button, opaque plan band `--accent-band`, away pill
   `--away`). It may never fill a panel. Nothing vibrant, nothing cool:
   every colour sits in the earth band (§3.1).

8. **The grid is felt, not drawn.** 8px spacing scale (4 for micro-alignment).
   A single content column, max-width 1040px, 32px side padding (16px mobile).
   Panels separated by 20px of page background. Everything left-aligns to the column edge;
   numeric table columns right-align. If two things almost align, make them align.

9. **Motion is information.** 160ms ease-out on opacity/transform for state
   changes; 400ms for fill widths. Nothing loops except the two sanctioned
   loops of rule 4 (live dot; charge-flow sweep while charging). Nothing else
   sweeps, flows, or pulses to look busy. `prefers-reduced-motion` disables
   even the dot. And the instrument is **always dark** — there is no light
   theme, in any Assistant app, ever. One field, one look.

10. **Write like a person.** "Charging at 3.6 kW — full by 08:44", not
    `CHARGING // 3.6KW`. Labels are one or two plain words. No abbreviations
    the user didn't ask for (`Estimated cost`, not `EST. COST`).

---

## 3. Foundations (design tokens)

The reference implementation of everything below is
[`mockups/vector.css`](mockups/vector.css). Token names are shared across
apps; only `--accent` (and its derivatives) may vary per app (§7).

### 3.1 Colour

VECTOR is **dark-only** (§2 rule 9). The chrome is **true greyscale** —
near-zero chroma, never blue, never brown — separated by lightness alone
(§2 rule 2: neutral chrome). Colour is reserved exclusively for the earth
triad and the supporting marks derived from it, which sit as warm
highlights *on* the neutral stage rather than tinting it. Every band/zone
value is an **opaque mix** (hex, not rgba) with a clear edge.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#141414` | Charcoal — page background, true neutral grey |
| `--surface` | `#1E1E1E` | Graphite — section panels, app bar; a full lightness step, still neutral grey |
| `--field` | `#282828` | Slate — fields, status chips, slider tracks, day-strip lane; a third neutral step |
| `--hairline` | `#3A3A3A` | 1px structural rules, panel borders |
| `--hairline-strong` | `#545454` | Emphasised rules (table heads, ghost-button borders) |
| `--text` | `#F4F4F1` | Near-white — primary text and hero numerals |
| `--text-2` | `#BDBDB8` | Secondary text, units |
| `--text-3` | `#8F8F89` | Labels, axes, de-emphasis |
| `--accent` | `#F2B26A` | Caramel — energy / plan / primary action |
| `--accent-band` | `#685239` | **Opaque** caramel mix over `--surface` — chart plan band |
| `--on-accent` | `#2B1C0A` | Text on accent fills |
| `--good` | `#B7DA83` | Sage — system state: SoC-bar fill, battery line, power readout, live dots, toggle-on, positive values |
| `--on-good` | `#23320F` | Thumb/text on sage fills |
| `--data` | `#FBECBE` | Cream-gold — the price series; battery series uses `--good` |
| `--amber` | `#D89441` | Deep caramel — target markers, advisories (accent's darker step) |
| `--red` | `#E9805C` | Terracotta — violation / error |
| `--now-marker` | `#CE9F67` | Warm tan — NOW rules in charts and day strip |
| `--away` | `#6B665C` | Muted warm grey — away pills; the supporting mark closest to neutral |

Usage rules:

- Hues (`--accent`, `--good`, `--amber`, `--red`) colour **text, dots, ticks
  and rules only** — never backgrounds. (Chart bands via `--accent-band`,
  the schedule's `--away` pills, and the sage toggle-on are the sanctioned
  fills.)
- **Fills are opaque.** Bands, zones, chips and pills use pre-mixed hex
  values, never alpha washes — a fill must hold its own edge against the
  surface beneath it.
- New hues must stay inside the **earth band**: caramel/amber 25–45°,
  terracotta 5–20°, sage 75–95° (HSL hue), at 40–60% saturation and 55–75%
  lightness. Distinct beats dainty — but nothing cool, nothing candy: if a
  colour draws the eye harder than the hero numeral, mute it.
- **Chrome is exempt from hue.** `--bg`/`--surface`/`--field`/`--hairline*`/
  `--text*` must stay within a few percent of true grey (≤3% saturation).
  If chrome starts reading as a colour rather than a shade, it has broken
  this rule — warmth belongs to rule 7's triad alone.
- The glow tokens (`--soc-*-glow`) are **transparent by rule** — they exist
  only for production markup parity.
- Contrast: all text tokens meet WCAG AA on both `--bg` and `--surface`;
  `--text-3` is reserved for ≥10px labels.
- No component may hardcode a hex — tokens only.

### 3.2 Typography

- **Family:** `'Roboto Flex', 'Roboto', system-ui, sans-serif` — the platform
  grotesque HA already ships; zero new font dependencies. (If a brand display
  face is ever wanted for the wordmark only, an Eurostile-class geometric —
  e.g. Michroma — is the sanctioned direction; it must never be used for body
  or data.)
- **Numerals:** `font-variant-numeric: tabular-nums` on every numeric value,
  table and axis. This replaces monospace.

The complete scale (no other sizes are permitted):

| Role | Size / weight / case | Notes |
|---|---|---|
| Hero numeral | 76px / 300 / — | One per page maximum. Unit at 16px `--text-2` |
| Key value | 24–26px / 400 | KPI values, departure time |
| Page title | 22px / 600 / sentence | One per page |
| Body / control | 14px / 400–500 / sentence | Buttons, inputs, rows, status line |
| Small | 12px / 400 / sentence | Meta, table cells, chart annotations |
| **Section label** | 11px / 600 / **UPPERCASE**, tracking 0.16em | The *only* tracked-caps level: `01 — STATUS`. Also the wordmark and nav items |
| Micro label | 10px / 500 / uppercase, tracking 0.08em | Under-value labels, axis titles — quiet, `--text-3` |

Line-height: 1.45 body, 1.0 numerals/display.

### 3.3 Space and grid

- Scale: **4 / 8 / 12 / 16 / 24 / 32 / 48 / 64**. Nothing off-scale.
- Content column: max-width **1040px**, centred, side padding 32px (16px <768px).
- Vertical rhythm: 20px between panels, 16px between related blocks, 8px
  label-to-value. Panels pad 22–26px inside.
- Two-column zones (secondary info) use a 24px gutter and collapse <768px.

### 3.4 Shape, line weight and depth

- **Radius — soft, friendly, consistent:** `16px` on panels, `14px` on
  status chips, `12px` on buttons/inputs, full pill on toggles, `7px`
  capsule on the charging bar (§4.5), `4px` on sliders, `1–2px` on chart
  marks. One radius per element class; never mix on siblings.
- **Line-weight ladder** (be deliberate — one weight per job):
  - `1px` — structural hairlines: panel borders, row separators, gridlines
  - `1.5px` — interactive borders (ghost buttons, inputs, toggles) and
    dotted reference lines
  - `2px` — emphasis rules: section-head rule, table-header rule, stat
    dividers, NOW marker
  - `2.5–3px` — data strokes: chart series (§5.1)
  - `4–5px` — solid state marks with round caps: week-instrument departure
    ticks, plan-row ticks (§4.10)
- **Depth:** none. Overlays get one shadow (`0 8px 24px rgba(0,0,0,.35)`) +
  hairline; everything else is flat.

### 3.5 Motion

| Purpose | Spec |
|---|---|
| State/hover/focus | 160ms `ease-out`, opacity & colour only |
| Charging-bar / fill widths | 400–800ms `cubic-bezier(.22,1,.36,1)`, width only |
| Page transitions | none (instant), content fade-in 160ms permitted |
| Live dot | 2.4s opacity 1→0.35→1 loop |
| Charge-flow sweep (§4.5) | 1.6s gradient sweep across the charge-ahead extension — only while energy flows |
| Anything else that loops | forbidden |
| `prefers-reduced-motion` | all of the above → none |

### 3.6 Iconography and language

- Icons: 16px, 1.5px stroke, geometric line style, `--text-2`. Used sparingly —
  a screen with zero icons is fine.
- Tone: §2 rule 10. Statuses are sentences ("Not plugged in — next window
  07:14"). Empty states say what to do, in one line.

---

## 4. Components

Each entry is an instruction, not a suggestion. `vector.css` implements all of
them.

### 4.1 App bar (replaces `.panel-nav`)

60px strip on `--surface`, bottom hairline. Left → right:
**wordmark** (section-label style, `--text-2`), nav items as **numbered
section labels** (`01 Overview · 02 Schedule · …`) in `--text-3`; active item
is `--text` with a 3px `--accent` underline sitting on the bar's hairline.
Right: the **live dot** + one word (`Optimising` / `Idle` / `Error`) in
sentence case. Delete: the tinted live-bar, the animated sweep, the health
pill family. Mobile: items collapse behind a plain "Menu" text button.

### 4.2 Section panel (replaces `.card`)

```
<section>                              ← flat --surface, 1px hairline, 16px radius
  <header>  NN — LABEL ══════════════════ [optional meta / action]
  <content>
</section>
```

A section **is** a panel: flat `--surface` fill, single 1px `--hairline`
border, 16px radius, 22–26px padding — so each block of the page is a clearly
separate unit against `--bg`. Header = index number + tracked-caps label
(`--text-3`, index in accent — wayfinding recedes, content leads), then a
1px rule flexing to fill the row;
optional right-aligned meta in Small size. No shadow, no gradient, no hover
border, no nesting panels inside panels. 20px of page background to the next
panel.

### 4.3 Status line (replaces `.mode-strip`, badges, banners-as-panels)

One row: **8px dot** (status hue) + one sentence in `--text`. Detail after an
em dash in `--text-2`. Active/healthy state (charging, optimising, online)
uses the **sage** dot — the live dot merges into it on the Overview.
Advisory/warning = amber dot + sentence, on the plain background — **no
tinted strip**. Errors: terracotta dot + sentence + a plain-text action
link. Idle/neutral = `--text-3` dot.

### 4.4 Hero numeral

One per page. 76px/300 tabular numeral + small unit — the page's focal
element, never shrunk or set in mono while charging. Optional one-word note
(`last reading`) in Micro label under it. Stale data = `--text-2` numeral, no
opacity tricks.

### 4.5 SoC bar (`.ov-soc-bar`) — the charging bar

The Overview's charging bar is the production three-zone capsule stack
(`ov-soc-bar`), restyled with opaque VECTOR mixes. This spec matches the
reference implementation in `vector.css` exactly:

- **Track:** 14px tall capsule, 7px radius. Layers are stacked and anchored
  at the **left edge** so every layer shows a rounded cutoff over one
  continuous bar — no marker lines, no gaps.
- **Layer stack (back → front), all fills opaque:**
  1. *Rest zone* — `--soc-zone-rest` across the full width (the whole range).
  2. *Working range* — `--soc-zone-range` from 0 to the target %, with a 1px
     inset caramel border (`--soc-zone-range-border`).
  3. *Below-min zone* — a 135° diagonal stripe of `--soc-below-stripe-a` /
     `--soc-below-stripe-b` from 0 to min %, inset terracotta border. Sits
     **above** the fill so the undesirable range stays visible; at 55%
     opacity normally, full opacity + slow brightness pulse only in the
     undercharged state.
  4. *Fill* — **sage** gradient `--soc-fill-from → --good` to the current
     SoC: the battery's state, coloured as state. Above target:
     `--good → --soc-fill-above-to` (lighter sage). Below min: terracotta
     ramp `--soc-fill-below-from → --red`. All glow tokens are transparent
     by rule — the bar is flat.
  5. *Charge-ahead extension* — solid caramel-mix `--soc-ext-bg` from the
     fill edge to the planned end-of-charge (the plan, in plan colour),
     carrying the **charge-flow sweep**
     (`--soc-flow-mid` gradient, 1.6s) while energy is actually flowing —
     one of the two sanctioned loops (§2 rule 4).
- **Stale reading** (unplugged, old data): fill drops to 50% opacity and
  60% saturation — visibly dormant, never removed.

The simple `.meter` with ticks remains in `foundations.html` as a retired
reference only; **Overview mockups use `.ov-soc-bar`.**

### 4.5b Status grid (`.status-grid`) — inside §01 Status

Fold the production **top-of-page status bar** (`ov-status-bar` with plug /
location / car / activity chips) into the Status section panel. Four
`.status-chip` cells: dot + label + detail, no tinted strip, no sweep
animation. This is the comprehensive status surface — the app bar right
status is reduced to one word (`Optimising` / `Idle`).

Optional page-level `.notices` above §01 remain for advisory / missing-entity
prompts only (not duplicate status data).

### 4.6 Stat (replaces `.kpi-card`)

Label-over-value, **no box**: Micro label in `--text-3` over a 22px/400
tabular value, unit in Small `--text-2`. Stats sit in a row separated by
2px dividers (or 32px gaps), left-aligned. On narrow screens the row wraps
to a two-column grid and the dividers drop away. A stat is never
clickable-looking.

### 4.7 Buttons

- **Primary** — solid `--accent`, `--on-accent` text, 10px radius, 14px/600
  sentence case, 10×18px padding. One per view.
- **Ghost** — transparent, 1.5px `--hairline-strong` border, `--text`; hover:
  border `--text-3` (not accent).
- **Text** — accent-coloured text, no chrome; for inline actions (`Edit`,
  `Skip`).
- **Destructive** — ghost with `--red` text.
  No glows, no letter-spacing, no uppercase, no scale-on-press.

### 4.8 Toggle

Pill, 42×24px, round thumb: off = `--field` + 1.5px `--hairline-strong`
border, thumb `--text-3`; on = flat **sage** `--good` (on is a *state*, not
an action), thumb `--on-good`. No pulsing halo. Label to the left in
Body, state is evident from the control — never write `ON` next to it.

### 4.9 Forms

Micro label above; field = `--field` bg, 1.5px hairline border, 10px radius,
14px text, 9×12px padding. Focus = 1.5px `--accent` border (no glow ring). Help text
Small `--text-3` below. Fields align to the column grid in 2–3 column rows
desktop, 1 column mobile.

### 4.10 Tables and rows

Hairline row separators; a 2px `--hairline-strong` rule under the header (no
header background, no zebra, no hover fill — hover may raise text to
`--text`). Header = Micro label. Numeric columns
right-aligned tabular. List rows (charge windows, schedules) are the same
element: content + hairline, actions as Text buttons on the right. Rows that
are part of the charging plan carry a leading **4×30px caramel tick**
(`.row__tick`, 2px radius) — the list-row echo of the week instrument's
departure marks.

### 4.11 Toast

Bottom-right, `--field` bg, hairline, 12px radius, Body text with a leading
status dot. No coloured fills.

### 4.12 Page notices (`.notices`)

Stack of `.status` rows **above** the first numbered section, directly on the
page background — never inside a panel, never with a tinted background.
Use for advisory mode, missing entities, and manual-SoC prompts. Maximum two
notices visible; merge if more conditions apply.

### 4.13 Disclosure (`.disclosure__panel`)

Expandable detail behind a `.btn--text` trigger (`Details`, `Show more`).
Panel reveals with a top hairline; contents use `.stat` grids or definition
rows. Toggle `is-open` class; add `aria-expanded` in implementation. Used for
session breakdown, force-charge action slot.

### 4.14 Manual SoC (`.manual-soc`)

When `!has_soc_sensor`: a dedicated numbered section (`02 — Manual charge
level` or renumber downstream sections) with an 8px `--field` range track
(4px capsule, round caramel thumb — `.manual-soc__slider`), a narrow number
field, and one primary `Set level` button.
Badge `manual` in `--amber` Micro label beside the hero unit. No card tint.

### 4.15 Mobile navigation

Below 768px: `.appbar__nav` hidden; `.appbar__menu` ghost button opens
`.appbar__drawer` (stacked `.appbar__item` links). Status dot stays visible.
No hamburger icon required — the word "Menu" is enough.

### 4.16 Configuration index (`.config-index`)

Replace landing **cards** with `.row` links: title + subtitle left, current
value summary right. Sub-pages use `.nav-back` + numbered `.section` panels.
Entity IDs in `.entity-id` (Small `--text-2`, tabular).

---

## 5. Data visualisation — the three plot styles

Every chart in the family is one of three named instruments. All three share
the same bones — opaque zone fills, cream-gold data strokes as the boldest
marks on screen, warm-tan NOW rules, micro-label headers — so a user who has
read one can read them all. The reference implementation is
`mockups/vector-charts.js`; geometry below matches it exactly.

### 5.1 Shared rules

1. **Data-ink first.** Major gridlines in `--chart-grid-major` at 18%
   opacity, minor at 7% (`--chart-grid-minor`); no vertical gridlines —
   time labels on the axis suffice.
2. **Strokes:** the price series = solid `--data` (cream-gold); the battery
   series = solid `--good` (sage — battery level *is* system state); both
   2.5–3px with round caps, the heaviest lines on screen. Forecast = same
   hue and weight, **dashed**
   (the honest way to draw the future); a dashed forecast is only
   distinguished from history when history is present.
3. **Plan bands:** `--accent-band` (opaque) marks planned charging on every
   plot of an instrument simultaneously, full plot height.
4. **NOW** = 1.5–2px solid `--now-marker` vertical rule with a small `now`
   micro label above. History sits left of it, plan right.
5. **Axis ticks:** 11px, `--text-3`, tabular; y-labels right-aligned in the
   left margin, 6px off the plot edge. Mini-headers over each plot: micro
   label left (`PRICE`, `BATTERY LEVEL`), unit right (`kr/kWh`, `% SoC`).
6. **Zone fills are opaque mixes** (§2 rule 4): cheap `--chart-zone-cheap`,
   expensive/below-min `--chart-zone-expensive` — never alpha washes.
7. **No animation** in charts beyond a 160ms fade-in on data refresh.

### 5.2 Stacked time-series (`renderStackedPlots`) — Overview & Tuning

Two SVGs on one shared x-axis in a `.chart-stack`: **Price** on top,
**Battery level** below, separated by a hairline; time labels on the bottom
plot only.

- **Geometry:** shared left pad 44px (y-labels), right pad 14px. Price plot
  ~154px tall (pads 14/10); SoC plot ~192px (pads 4/20).
- **Price plot:** zone backdrop from min–max percentiles — expensive band
  above the 66th, cheap band below the 33rd, middle unshaded; dashed
  average line (`--text-2`, 3·3, 50%); 2.5px `--chart-price-line` step
  line with round caps; y-grid major every 20% / minor every 10%; NOW rule
  with label.
- **Battery plot:** below-min shade in `--chart-zone-expensive`; dashed
  caramel target line (1.75px, 5·4); y-grid major every 10% / minor every
  5%; history solid 3px, forecast dashed (2·3 at 85%); NOW rule without a
  second label; x-axis time labels.
- **Plan bands on both plots** so price-window and SoC-rise visibly align.

### 5.3 Price bar instrument (`renderPriceBars`) — Prices page

The 24-hour tariff landscape as 48 half-hour bars.

- Flat opaque bars in `--hairline-strong`, 1px gap, 2px top radius; bars
  inside the charging plan in solid `--accent` — the plan literally stands
  out of the landscape.
- Cheapest window: 3px caramel rule under the axis + `CHEAPEST` micro label.
- NOW: 2px `--hairline-strong` rule with micro label; y-grid at 3–4 price
  levels with margin labels; time labels every 4 hours.
- No red "expensive" tinting — price height already encodes it.

### 5.4 Week instrument (`renderWeek`) — Schedule page

The family's schedule pattern — **any** schedule-like data (departures,
away periods, future heating setbacks) uses this instrument, so it is a
central, shared part of the design.

- **Grid:** seven 34px day rows (Mon–Sun labels right-aligned in a 44px
  gutter), 1px hairline row separators; vertical hairlines at 00 / 06 / 12 /
  18 / 24 only (edges full opacity, quarters at 60%); hour labels above.
- **Departure marks:** 5px caramel ticks with round caps, inset 6px from the
  row edges, micro time label to the right. The same mark, shrunk to 4×30px,
  leads plan rows in lists (§4.10).
- **Away periods:** solid `--away` pills — opaque, full-radius ends, height
  = row − 10px — with the label readable on top in `--text`. Multi-day
  periods continue as full-width pills on intermediate rows.
- **NOW:** 2px `--hairline-strong` rule on today's row only.
- Legend: one inline Small row (`▎departure · ▮ away · │ now`).
- **Day-strip variant (`renderDayStrip`)** — the week instrument collapsed
  to a single 44px lane for *today*, used as the Overview's `Today` section:
  one solid `--field` capsule (10px radius) with hour labels at 00/06/12/18/24,
  the same caramel departure ticks and `--away` pills, and a `--now-marker`
  rule with a `now` micro label beneath. Same marks, same meaning, smaller
  canvas — learn one, read both.

## 6. Page-by-page redesign instructions

Mockups for every page and state variant are listed in §10; screenshots per
revision in `shots/`. The instructions below match the current mockups.

### 6.1 Overview

| Section | Instruction |
|---|---|
| `01 — Status` | Hero SoC numeral (76px) with the live power readout beside it; smart-charging toggle top-right. Below: the four-cell **status grid** (§4.5b — solid chips with sage dots for active states), then the **charging bar** (§4.5), then the stat row (`Ready by` in caramel, `Estimated cost`, `Saving` in sage, `Price now`). Advisory/no-price notices are `.notices` status lines above the panel — never tinted banners. |
| `02 — Today` | The **day strip** per §5.4: today's departures, away periods and the NOW rule on one 24-hour lane — what the day holds, at a glance. |
| `03 — Charging plan` | The **stacked time-series** per §5.2: Price plot over Battery-level plot on a shared axis, plan bands on both, NOW rule, dashed average and target lines. |
| `04 — Charge windows` | Hairline rows with a leading caramel plan tick (§4.10): `07:14 – 08:44` + context line left, `5.4 kWh · 0.09 kr/kWh` right; totals row beneath (`Planned 9.0 kWh ≈ 0.85 kr`); Text link `Full price forecast →`. |
| `05 — Departure / 06 — Session` | Two-column zone. Departure: key value (`Today 11:14`, 26px), Small meta (`in 4 h 41 m — target 80%`), `Edit`/`Skip` Text buttons. Session: three inline stats (energy, cost, avg price), `Details` disclosure. |
| Footer | One Micro line: `MPC · HiGHS optimal · solved in 3.2 ms · updated 06:32`. The nerd data earns its place by being tiny. |

### 6.2 Schedule

Sections `01 — Week`, `02 — Departures`, `03 — Away`, `04 — Learned schedule`.
`01 — Week` is the **week instrument** exactly per §5.4 — caramel round-cap
departure ticks, solid `--away` pills, NOW rule on today's row.
Departure/away lists are §4.10 rows (day ranges as plain text `Mon – Fri`,
no capsule chips) with sage toggles; add-forms per §4.9 revealed by a ghost
`Add departure` button. Learned suggestions: rows with `Apply` Text buttons
— below-confidence rows dimmed to `--text-3`. No card soup.

### 6.3 Price forecast

`01 — Prices` stat strip (Now/Min/Avg/Max/Cheapest window) per §4.6, the
cheapest window in caramel; `02 — 24-hour forecast` **price bar instrument**
per §5.3; `03 — Planned charging windows` rows with plan ticks as on
Overview; `04 — Hourly breakdown` table per §4.10 (time, price, vs-avg %,
right-aligned) with caramel dots marking plan hours.

### 6.4 Tuning

`01 — Controller` form grid (horizon, update interval, penalty, efficiency,
tariff) per §4.9 with one primary `Save parameters`; `02 — Solver` definition
rows (solver, status, solve time, variables, last run) — status word gets the
dot (sage for `Optimal`), values tabular; `03 — Effect on plan` is a
plan-only **stacked time-series** per §5.2 (forecast only — no history).
Delete the KPI boxes and the boxed status card.

### 6.5 Configuration

`01 — Configuration areas` row-based index (`.config-index`) linking to hash
sub-pages; each sub-page uses `.nav-back` + numbered sections.
`01 — Vehicle` definition rows + form fields; `02 — Entities` rows with entity
ids in Small `--text-2`; `03 — System` toggle rows + ghost `Reset session`,
destructive `Remove` pattern per §4.7; version footer per Overview footer.
**No landing cards** — rows on the page field replace the icon-card grid.
Mockups: `configuration.html` (index), `configuration-vehicle.html` (sub-page).

### 6.6 Overview state variants

The happy-path mockup (`overview.html`) is not sufficient for implementation QA.
Each row below has a dedicated mockup under `mockups/`; screenshots belong in
`shots/` with the suffix `-desktop` / `-mobile`.

| State | Mockup file | Visual differentiators |
|---|---|---|
| Plugged · charging | `overview.html` | Sage live dots, charge-flow sweep on the bar, 4 stats incl. sage saving, stacked plots with history + forecast |
| Plugged · smart idle | `overview-idle.html` | Idle sentence, cheap-window band ahead, session disclosure |
| Unplugged | `overview-unplugged.html` | Stale SoC (`--text-2`), grey fill, cheapest-window KPI, NOW at left |
| Advisory mode | `overview-advisory.html` | `.notices` amber row, no saving KPI, toggle disabled |
| No forecast | `overview-no-forecast.html` | Dashed empty chart, placeholder window row |
| Manual SoC | `overview-manual-soc.html` | Notice + manual section + slider, `manual` badge |

Cross-reference `Docs/redesign/DESIGN_SPEC.md` §G for the full state matrix and
harness invariants (`charge-window`, currency string, no `PAGE ERROR`).

---

## 7. Applying VECTOR to sibling apps and integrations

1. **Shared token sheet.** `vector.css` §"tokens" is the canonical block; copy
   it verbatim (or extract to `vector-tokens.css`) into each app's panel.
2. **Per-app accent.** Apps are distinguished by accent hue only:
   Charging = caramel `#DFA763`; Heating = clay `#CE8B5F` (suggested);
   future apps pick one accent **inside the earth band** (§3.1). Sage
   `--good` and terracotta `--red` are **shared across all apps** — state
   and limits always look the same
   and derive `--accent-band` at ~16% alpha. Every other token is shared,
   and every app is dark-only.
3. **Wordmark discipline.** `HEATING ASSISTANT`, `CHARGING ASSISTANT` — same
   section-label style; the family look comes from identical chrome.
4. **HA-native cards / integrations** (Lovelace cards, config flows): follow
   HA Material conventions for controls, but adopt VECTOR's chart rules (§5),
   numeral style (§3.2), and one-accent discipline so embedded views read as
   the same instrument.
5. **New components** must be justified against §2 and added here first —
   the doc is the contract, the CSS is the implementation.

---

## 8. Do / Don't

| Don't (current system) | Do (VECTOR) |
|---|---|
| Tinted mode strip `CHARGING` + glow | Accent dot + "Charging at 3.6 kW — full by 08:44" |
| KPI boxes with borders and shadows | Label-over-value stats separated by 2px dividers |
| Cards with tint + border + shadow + hover accent | One flat panel per section: surface, hairline, soft radius — nothing else |
| Sections blending into one another | Panels on the page background with 20px gaps |
| Vibrant or cool accents (`#00D4AA`, mint, blue) | The earth triad: caramel `#F2B26A`, sage `#B7DA83`, terracotta `#E9805C` — the only hue, on neutral grey chrome |
| Green-means-go semaphore across random elements | Sage strictly for *state* (alive/on/healthy); caramel for plan; one meaning per hue |
| Monospace for every number | Grotesque with tabular numerals, light weight when large |
| Uppercase tracking on every label | Tracked caps at exactly one level (section labels) |
| Pulsing toggles, sweeping nav, decorative shimmer | Two informational loops only: live dot + charge-flow while charging |
| Glowing SoC capsule, always shimmering | The charging bar (§4.5): opaque zones, flat caramel fill, sweep only while energy flows |
| Hairline-thin data strokes | 2.5–3px data lines — the boldest marks on screen |
| Uniformly quiet pages where nothing leads | One large focal element per panel; labels recede |
| Translucent zone washes that melt into the page | Opaque pre-mixed fills with clear edges (plan band `#685239`, away pills `#6B665C`) |
| A brown/warm tint over the whole page (chrome carrying hue) | Neutral chrome — charcoal `#141414` → graphite `#1E1E1E` → slate `#282828`: true grey, lightness only |
| Saturated red/green price zone tinting | Quiet opaque cheap/expensive backdrops (§5.2) + one caramel plan band |
| `border-color: var(--accent)` on hover everywhere | Hover raises text colour only |
| Sharp corners, mixed radii, badge chips | Soft consistent rounding: 16px panels, 10px controls, pill toggles |
| A light theme | Always dark |
| `EST. COST` / `READY BY` | `Estimated cost` / `Ready by` |

---

## 9. Migration plan

Phased so the panel stays shippable at every step:

1. **Phase 0 — Tokens (1 PR).** Introduce `vector.css` tokens alongside
   `industrial.css`; map old token names to new values where 1:1
   (`--bg-primary→--bg`, `--bg-card→--surface`, `--border→--hairline`,
   accent/status hues → the earth triad, text scale). Shadows → none.
   This alone removes most of the industrial feel.
2. **Phase 1 — Chrome & primitives (1–2 PRs).** App bar, section panels,
   buttons, forms, toggles, stats, status lines, status chips, the charging
   bar (§4.5). Delete all keyframes except the two sanctioned loops (§2
   rule 4). Pages still render with old layouts on new primitives.
3. **Phase 2 — Charts (1 PR).** Restyle the three plot instruments per §5
   (stacked time-series §5.2, price bars §5.3, week instrument §5.4) in
   `chart-helpers.js`. Geometry/data code stays.
4. **Phase 3 — Pages (1 PR each).** Overview → Price Forecast → Schedule →
   Tuning → Configuration per §6, updating the QA preview harness screenshots
   as the acceptance artefact for each.
5. **Phase 4 — Family rollout.** Extract `vector-tokens.css`, port Heating
   Assistant (accent swap only), align integration touch-points (§7.4).
   Retire `industrial.css`.

Acceptance for every phase: the §2 ten-rules checklist against fresh
screenshots, desktop + 390px mobile, `prefers-reduced-motion` verified.

---

## 10. Mockup index

Open `mockups/index.html` in a browser for the full gallery.

| File | Shows |
|---|---|
| `mockups/index.html` | Gallery hub linking all mockups |
| `mockups/foundations.html` | Tokens, type scale, components — the visual contract |
| `mockups/overview.html` | Overview — plugged, charging (happy path) |
| `mockups/overview-idle.html` | Overview — smart idle |
| `mockups/overview-unplugged.html` | Overview — unplugged |
| `mockups/overview-advisory.html` | Overview — advisory mode |
| `mockups/overview-no-forecast.html` | Overview — empty forecast |
| `mockups/overview-manual-soc.html` | Overview — manual SoC input |
| `mockups/price-forecast.html` | Stat strip, bar instrument, windows, breakdown table |
| `mockups/schedule.html` | Week instrument, departure/away rows, learned schedule |
| `mockups/tuning.html` | Form grid, solver definition rows |
| `mockups/configuration.html` | Setup index (row-based) |
| `mockups/configuration-vehicle.html` | Setup vehicle sub-page |

Supporting files: `mockups/vector.css`, `mockups/vector-charts.js`.
Migration reference: `TOKEN_MIGRATION.md`.
Implementation IA (Overview): `Docs/redesign/DESIGN_SPEC.md`.

Screenshots of primary pages are committed under `shots/<revision>/`. Regenerate after
every design change:

```bash
python Docs/design-language/build_screenshots.py --revision <revision-id>
```

Browse all iterations in the review gallery (requires a local server):

```bash
cd Docs/design-language && python -m http.server 8787
# open http://localhost:8787/review.html
```

Each iteration is stored in `shots/manifest.json` so you can compare revisions
in the gallery dropdown. Use `--revision <next-id> --label "…"` for the next
iteration.

**Mandatory workflow (revision L onward):** design iterations are reviewed
on the **foundations sheet alone** — it now carries the palette, type,
controls, the charging bar and all plot instruments, so it is the complete
visual representation of the language.
1. Update `VECTOR.md` and `mockups/foundations.html` (plus `vector.css` /
   `vector-charts.js` tokens and primitives they exercise)
2. Render **only** `foundations.html` into `shots/<revision>/` and register
   it in `shots/manifest.json`
3. Show the user that one screenshot

The page mockups remain in `mockups/` as reference implementations; they
inherit token changes automatically but are re-rendered only on request.

---

## 11. Revision history

| Rev | Summary |
|---|---|
| A | Initial VECTOR plan: flat hairlines, 80s instrument aesthetic, dark+light |
| B | Dusted pastels, heavier line ladder, section panels, dark-only (review feedback) |
| C | State-variant mockups, setup pages, notices/disclosure/manual-soc components, token migration map, mockup gallery |
| D | Status grid in §01, production three-zone SoC bar (thicker), two-plot chart-stack retained |
| E–G | Plot colour/zone fixes, calmer pastels, variant parity, production-parity SoC bar |
| H | Warm minimalism: two-hue caramel/terracotta palette on warm greige, 16/10px rounding, pill toggles, 76px hero, one focal element per panel, glow tokens zeroed (review feedback) |
| I | Distinct tones: full-step neutral ladder, chroma up a notch, all band/zone fills opaque (no alpha washes), solid away pills, status chips on `--field`, 12px controls (review feedback) |
| J | The earth triad: sage `--good` for alive/healthy/on (dots, toggle-on, savings), hues pushed further apart, cream-gold data stroke, plan-row ticks; §4.5 rewritten to match the implemented SoC bar; §5 rewritten as three named plot styles incl. the week instrument; follow-up pass purged every stale meter/unified-timeline reference from rules 9, §3.4–3.5, §6, §8, §9 so the whole document describes the shipped charging bar and plots (review feedback) |
| K | State you can see: neutral ladder lifted, triad brightened; sage spread wide — SoC-bar fill, battery chart line, power readout, app-bar status; day-strip variant of the week instrument added as the Overview's `Today` section (review feedback) |
| L | The chromatic ladder: neutrals separate in hue+chroma (espresso `#161210` / chocolate `#322A20` / golden umber `#483B29`), triad brightened, away goes stone; foundations sheet extended with the charging bar and all plot instruments and becomes the sole per-iteration render (review feedback) |
| M | Neutral chrome: L's hue-shifted chrome read as a brown filter over the page. Chrome reverts to true greyscale (charcoal `#141414` / graphite `#1E1E1E` / slate `#282828`, ≤3% saturation by rule); warmth confined entirely to the earth triad and its derived marks (bands, zones, SoC-bar fill, away) sitting on the neutral stage (review feedback) |
