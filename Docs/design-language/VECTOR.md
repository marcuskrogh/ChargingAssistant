# VECTOR — A Design Language for the Assistant Family

> **Status:** Design revision plan — revision I (**distinct warm tones**:
> a full tonal step between background / panel / control, opaque bubbly
> fills instead of alpha washes, solid away pills), building on revision H's
> warm minimalism and revisions B–G.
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

**One sentence:** *a warm, flat, panel-structured instrument — caramel and
terracotta on dark greige, softly rounded — where each panel has exactly one
large thing to look at, and that thing is the answer.*

---

## 2. The ten rules

These are the binding instructions. Every screen in every Assistant app must
pass all ten.

1. **Less, but better.** Before styling an element, try deleting it. A screen
   answers its questions with the fewest elements that remain legible. If a
   label restates what the value already says, remove the label.

2. **A tonal ladder with full steps.** Page background (`--bg`), panel
   surface (`--surface`), and control field (`--field`) sit a **full,
   unmistakable step apart** — a panel must never blend into the page, a
   chip must never blend into its panel. All three are flat. No gradient
   washes, no fourth nesting level, no elevation stack.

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
   boundary, so shapes read as objects, not as stains. The single exception
   is the **live dot** (§4.3): one 8px dot with a slow opacity breathe,
   maximum one per screen.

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

7. **Two hue families, one meaning each.** The palette is deliberately not
   rich: warm neutrals plus exactly two quiet hues.
   - `--accent` (caramel `#DBA96F`) = *energy / plan / primary action*;
     `--amber` (deep caramel) is its darker step for target markers and
     advisories — same family, one meaning: *the goal*.
   - `--red` (terracotta `#D07B5F`) = *limit violated / error* — rare by design.
   - `--data` (warm parchment) is a **neutral**, not a hue: the measured
     series is simply the brightest stroke on screen.
   A hue may colour text, a dot, a tick, a 1.5–3px rule, or a sanctioned
   solid fill (primary button, opaque plan band `--accent-band`, away pill
   `--away`). It may never fill a panel. Nothing vibrant, nothing cool:
   every colour sits in the warm band (§3.1).

8. **The grid is felt, not drawn.** 8px spacing scale (4 for micro-alignment).
   A single content column, max-width 1040px, 32px side padding (16px mobile).
   Panels separated by 20px of page background. Everything left-aligns to the column edge;
   numeric table columns right-align. If two things almost align, make them align.

9. **Motion is information.** 160ms ease-out on opacity/transform for state
   changes; 400ms for meter fills. Nothing loops (except the live dot). Nothing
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

VECTOR is **dark-only** (§2 rule 9) and **warm**. The field is a dark
greige with a brown undertone — never blue, never slate — and the palette
is deliberately poor: warm neutrals plus two quiet hue families (caramel,
terracotta). Revision I pulls the tones **apart**: each neutral sits a full
step from its neighbours so panels, chips and fills are unmistakably
distinct from the page, and every band/zone value is an **opaque mix**
(hex, not rgba) with a clear edge.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#110F0B` | Page background — deep warm near-black |
| `--surface` | `#24201A` | Section panels, app bar — a full step up |
| `--field` | `#322C24` | Form fields, chips, meter tracks — another full step |
| `--hairline` | `#453D31` | 1px structural rules, panel borders |
| `--hairline-strong` | `#665B48` | Emphasised rules (table heads, ghost-button borders) |
| `--text` | `#F2ECE1` | Warm ivory — primary text and hero numerals |
| `--text-2` | `#B5AB9A` | Secondary text, units |
| `--text-3` | `#8A8070` | Labels, axes, de-emphasis |
| `--accent` | `#DBA96F` | Caramel — energy / plan / primary action |
| `--accent-band` | `#4E4029` | **Opaque** caramel mix — chart plan band |
| `--on-accent` | `#221809` | Text on accent fills |
| `--data` | `#F0E4CC` | Warm parchment — measured series; a neutral, the brightest stroke on screen |
| `--amber` | `#BC8544` | Deep caramel — target markers, advisories (accent's darker step) |
| `--red` | `#D07B5F` | Terracotta — violation / error |
| `--now-marker` | `#B29066` | Warm tan — NOW rules in charts |
| `--away` | `#6E5F4B` | Solid away-period pill on the schedule week instrument |

Usage rules:

- Hues (`--accent`, `--amber`, `--red`) colour **text, dots, ticks and rules
  only** — never backgrounds. (Chart bands via `--accent-band` and the
  schedule's `--away` pills are the sanctioned fills.)
- **Fills are opaque.** Bands, zones, chips and pills use pre-mixed hex
  values, never alpha washes — a fill must hold its own edge against the
  surface beneath it.
- New hues must stay inside the **warm band**: hue 15–45°, saturation
  30–45%, lightness 55–70% (HSL). Nothing vibrant, nothing cool, nothing
  candy — if a colour draws the eye harder than the hero numeral, mute it.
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

- **Radius — soft, friendly, consistent:** `16px` on panels, `10px` on
  buttons/inputs, full pill on toggles, `4px` capsule on meters/sliders,
  `1–2px` on chart marks. One radius per element class; never mix on
  siblings.
- **Line-weight ladder** (be deliberate — one weight per job):
  - `1px` — structural hairlines: panel borders, row separators, gridlines
  - `1.5px` — interactive borders (ghost buttons, inputs, toggles) and
    dotted reference lines
  - `2px` — emphasis rules: section-head rule, table-header rule, stat
    dividers, NOW marker
  - `2.5–3px` — data strokes and state marks: chart series, meter ticks,
    week-timeline departure ticks
- **Depth:** none. Overlays get one shadow (`0 8px 24px rgba(0,0,0,.35)`) +
  hairline; everything else is flat.

### 3.5 Motion

| Purpose | Spec |
|---|---|
| State/hover/focus | 160ms `ease-out`, opacity & colour only |
| Meter / bar fills | 400ms `cubic-bezier(.22,1,.36,1)`, width/offset |
| Page transitions | none (instant), content fade-in 160ms permitted |
| Live dot | 2.4s opacity 1→0.35→1 loop — the only loop in the system |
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
em dash in `--text-2`. Charging state uses the accent dot (the live dot may
merge into it on the Overview). Advisory/warning = amber dot + sentence, on
the plain background — **no tinted strip**. Errors: red dot + sentence + a
plain-text action link.

### 4.4 Hero numeral

One per page. 76px/300 tabular numeral + small unit — the page's focal
element, never shrunk or set in mono while charging. Optional one-word note
(`last reading`) in Micro label under it. Stale data = `--text-2` numeral, no
opacity tricks.

### 4.5 SoC bar (`.ov-soc-bar`) — replaces simple `.meter` on Overview

Port the **production three-zone capsule stack** (`ov-soc-bar` in
`overview.js` / `industrial.css`): stacked layers (`rest` → `range` →
`below`) anchored at the left edge so each section shows **rounded cutoffs**
on one continuous bar. Revision D makes it **thicker** (20px track vs 14px
production, vs 8px in revision C's simple meter).

VECTOR styling changes only:
- Flat `--accent` fill (no gradient glow or box-shadow)
- Zones: `--field` / `--accent-band` / terracotta `--red` hatch (no pulse animation)
- Static `--accent-band` charge-ahead extension when charging (no shimmer)
- Min/target labels beneath (`Min 20`, `Target 80`) in `--red` / `--amber`
- Stale unplugged fill uses `--text-3`, not opacity tricks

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
border, thumb `--text-3`; on = flat `--accent`, thumb `--on-accent`. No
pulsing halo. Label to the left in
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
element: content + hairline, actions as Text buttons on the right.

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
level` or renumber downstream sections) with an 8px range track matching
`.meter` styling, a narrow number field, and one primary `Set level` button.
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

## 5. Data visualisation — charts as instruments

**Revision D:** keep the **production two-plot stack** (`chart-stack`: Price
SVG on top, Battery level SVG below, shared x-axis, time labels on the SoC
plot). Do **not** merge into a single unified timeline for Overview/Tuning.
Stylistic changes only:

1. **Structure preserved from production:** tri-zone price backdrop (cheap /
   normal / expensive), average price dashed line, price step line, charging
   highlight bands on **both** plots, NOW marker on price plot (dusted
   `--now-marker` / sand), below-min shade on SoC plot, target dashed line,
   history solid + forecast dashed SoC polylines, separate `Price` and
   `Battery level` mini-headers.
2. **Colours:** series strokes use `--data` — warm parchment, the brightest
   stroke on screen (2.5–3px); zones use `--accent-band` / transparent /
   terracotta at 9%; charging bands match the plan band.
3. **Typography:** mini-headers use VECTOR micro-label style (11px uppercase
   `--text-3`); axis ticks tabular grotesque, not monospace.
4. **No glow, no neon orange** — NOW marker is warm tan `--now-marker` (`#B29066`).
5. **Price forecast page** bar instrument unchanged (§5.9). **Schedule** week
   instrument unchanged (§6.2).

Legacy §5 unified-timeline rules below are **withdrawn** for Overview/Tuning.

1. **Data-ink first.** Delete every gridline that a margin label can replace.
   Keep at most 3 horizontal gridlines in `--hairline` at 50% opacity; no
   vertical gridlines — time labels on the axis suffice.
2. **Strokes:** measured SoC = 2.5px solid `--data`; forecast SoC = same hue
   and weight, **dotted** (the 80s way to draw "the future"); price = 1.75px
   step line in `--text-3`; optimal power appears only as the plan band, not a
   third line. Data strokes are the heaviest lines on screen — confident, not
   hairline.
3. **The plan band** is the only area fill: `--accent-band` between the
   charging window edges, full chart height, with a 2px `--accent` top edge.
   Cheapest-window callouts are a Micro label above the band — not a second
   tint.
4. **Reference lines:** target = 1.5px dotted `--amber`; min = 1.5px dotted
   `--red`; both labelled in the left margin (`80`, `20`), not across the plot.
5. **NOW** = 2px solid `--hairline-strong` vertical rule, small `▼` cap and a
   Micro `NOW` label in the top margin. History sits left of it, plan right.
6. **Departure** = 1.5px dotted vertical rule + Micro label (`DEP 11:14`).
7. **Axes:** Small/Micro labels in `--text-3`; tabular numerals; no axis
   strokes (the plot floats on the field).
8. **Legend:** one inline Small text row (`— battery · ┄ forecast · ▮ plan ·
   ⎯ price`), or none if the margin labels already explain the series.
9. **Bars** (price forecast page): 1px-gapped flat bars in `--hairline-strong`;
   the hours inside the plan window in `--accent`; cheapest window underlined
   by a 3px accent rule beneath the axis. No red "expensive" tinting — price
   height already encodes it.
10. **No animation** in charts beyond a 160ms fade-in on data refresh.

---

## 6. Page-by-page redesign instructions

Mockups: `mockups/overview.html`, `mockups/price-forecast.html`,
`mockups/schedule.html`, `mockups/tuning.html`, foundations sheet
`mockups/foundations.html`. Screenshots in `shots/`.

### 6.1 Overview

| Section | Instruction |
|---|---|
| `01 — Status` | Hero SoC numeral left; right-aligned column of 3–4 stats (`Ready by`, `Estimated cost`, `Saving`, `Price now`). Below the numeral: the status line (dot + sentence) and the meter with min/target ticks. Smart-charging toggle top-right of the section, labelled `Smart charging`. Advisory/no-price notices are status lines at the very top — never tinted banners. |
| `02 — Battery & plan` | The unified timeline per §5: measured line, dotted forecast, plan bands, price step, NOW/DEP rules, margin-labelled target/min. Height ~260px desktop. |
| `03 — Charge windows` | Hairline rows: `Today · 07:14 – 08:44` left, `5.4 kWh · 0.09 kr/kWh` right; totals row beneath (`Planned 9.0 kWh ≈ 0.85 kr`); Text link `Full price forecast →`. |
| `04 — Departure / Session` | Two-column zone. Departure: key value (`Mon 11:14`), Small meta (`in 4 h 59 m — target 80%`), `Edit`/`Skip` Text buttons. Session: three inline stats (energy, cost, avg price), `Details` Text toggle. |
| Footer | One Micro line: `MPC · HiGHS optimal · solved in 3.2 ms · updated 12:04`. The nerd data earns its place by being tiny. |

### 6.2 Schedule

Sections `01 — Week`, `02 — Departures`, `03 — Away`, `04 — Learned schedule`.
The 7-day timeline becomes a quiet instrument: 7 hairline rows (Mon–Sun),
vertical hairlines at 06/12/18 only, departures = 3px accent tick + Micro
time label, away = solid `--away` pill (opaque, full-radius ends), now = `--hairline-strong` rule.
Departure/away lists are §4.10 rows (day chips = plain text `Mon–Fri`, no
capsule chips); add-forms per §4.9 revealed by a ghost `Add departure` button.
Learned suggestions: rows with `Apply` Text buttons — no card soup.

### 6.3 Price forecast

`01 — Prices` stat strip (Min/Now/Avg/Max/Cheapest window) per §4.6;
`02 — 48-hour forecast` bar instrument per §5.9 with NOW rule and plan hours
in accent; `03 — Planned charging windows` rows as on Overview;
`04 — Hourly breakdown` table per §4.10 (time, price, vs-avg %, right-aligned).

### 6.4 Tuning

`01 — Controller` form grid (horizon, update interval, penalty, efficiency,
tariff) per §4.9 with one primary `Save parameters`; `02 — Solver` definition
rows (solver, status, solve time, variables, last run) — status word gets the
dot, values tabular; `03 — Effect on plan` keeps a mini chart per §5. Delete
the KPI boxes and the boxed status card.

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
| Plugged · charging | `overview.html` | Accent live dot, 4 KPIs incl. saving, history+forecast timeline |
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
   Charging = caramel `#C9A47C`; Heating = clay `#C98F6B` (suggested);
   future apps pick one hue **inside the warm band** (§3.1)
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
| Vibrant or cool accents (`#00D4AA`, mint, blue) | Two warm quiet hues: caramel `#C9A47C`, terracotta `#C08272` on warm greige |
| Monospace for every number | Grotesque with tabular numerals, light weight when large |
| Uppercase tracking on every label | Tracked caps at exactly one level (section labels) |
| Pulsing toggles, sweeping nav, flowing bars | One breathing live dot; 160ms state fades |
| Capsule SoC bar with zones + hatching | 8px meter, 2px min/target ticks |
| Hairline-thin data strokes | 2.5–3px data lines — the boldest marks on screen |
| Uniformly quiet pages where nothing leads | One large focal element per panel; labels recede |
| Translucent zone washes that melt into the page | Opaque pre-mixed fills with clear edges (plan band `#4E4029`, away pills `#6E5F4B`) |
| Background, panel and control in near-identical tones | A full tonal step per level: `#110F0B` → `#24201A` → `#322C24` |
| Tri-zone price tinting (cheap/normal/expensive) | One accent plan band; price encodes itself by height |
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
   accent/status hues → the warm caramel/terracotta set, text scale). Shadows → none.
   This alone removes most of the industrial feel.
2. **Phase 1 — Chrome & primitives (1–2 PRs).** App bar, section header,
   buttons, forms, toggle, stat, status line, meter. Delete all keyframes
   except the live dot. Pages still render with old layouts on new primitives.
3. **Phase 2 — Charts (1 PR).** Rewrite `chart-helpers.js` styling per §5
   (strokes, plan band, margin labels, dotted forecast). Geometry/data code
   stays.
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
python Docs/design-language/build_screenshots.py --revision revision-c
```

Browse all iterations in the review gallery (requires a local server):

```bash
cd Docs/design-language && python -m http.server 8787
# open http://localhost:8787/review.html
```

Each iteration is stored in `shots/manifest.json` so you can compare revisions
in the gallery dropdown. Use `--revision revision-d --label "…"` for the next
iteration.

**Mandatory workflow:** after every design iteration, the agent MUST:
1. Run `python Docs/design-language/build_screenshots.py --revision <id>`
2. Embed the key screenshots (at minimum Overview desktop + mobile, plus any
   pages changed) in the response to the user
3. Point to `review.html` for the full gallery

Never end a design iteration without showing the user the new screenshots.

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
