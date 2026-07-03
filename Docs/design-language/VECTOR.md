# VECTOR — A Design Language for the Assistant Family

> **Status:** Design revision plan — approved direction pending review.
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
panels, mission control, vector-phosphor displays — thin luminous lines and
precise typography on a dark field, with nothing decorative.

What we take from each source:

| Source | What we take | What we leave |
|---|---|---|
| **Dieter Rams / Braun** ("less, but better") | Every element earns its place; one signal colour on a neutral field; flat, honest surfaces | Nothing — this is the core |
| **Swiss International Style / Vignelli** | Strict grid, hierarchy through scale and weight only, tabular alignment, few type sizes | Dogmatic Helvetica-only; we use the platform grotesque |
| **NASA Graphics Standards Manual (1975)** | Numbered sections (`01 — STATUS`), hairline rules that carry structure, wide-tracked caps used at exactly one level, generous margins | The red worm; heavy print-era density |
| **Otl Aicher (Munich '72)** | Systematic colour coding: one meaning per hue, applied consistently everywhere | Pictogram-heavy navigation |
| **80s instrument / vector-CRT displays** (mission control, avionics, *2001*/*Alien* panel graphics) | Dark field, thin bright strokes, sparse annotation, phosphor-green data accent, dotted projections for the future | Scanlines, glow bloom, CRT skeuomorphism, beeping-console kitsch |
| **Snow White design language (frog/Apple, 1984)** | Precision, fine grooves as separators, calm light-grey light theme | Plastic texture, vents |

**One sentence:** *a flat, hairline-structured, typographically-driven
instrument panel where the only bright things on screen are the data and the
one action that matters.*

---

## 2. The ten rules

These are the binding instructions. Every screen in every Assistant app must
pass all ten.

1. **Less, but better.** Before styling an element, try deleting it. A screen
   answers its questions with the fewest elements that remain legible. If a
   label restates what the value already says, remove the label.

2. **One surface.** Each theme has a single page background. There are no
   nested background tints, no elevated card greys, no gradient washes.
   Exception: form fields and overlays (menus, dialogs) may use `--field`,
   one step off the background.

3. **Hairlines carry structure, boxes do not.** Content is grouped by
   whitespace and separated by 1px rules. Cards-with-border-and-shadow are
   abolished. A "card" in VECTOR is a section: a numbered label, a hairline,
   content, space.

4. **Flat light — no glow, no shadow, no gradient, no pulse.** State is shown
   by the colour of a *thin* element: a dot, a tick, a rule, a word. Never by
   tinting a panel, never by a glowing box-shadow, never by a perpetual
   animation. The single exception is the **live dot** (§4.3): one 6px dot with
   a slow opacity breathe, maximum one per screen.

5. **Typography is the hierarchy.** One grotesque family. Three text sizes,
   two weights, plus one display size for hero numerals. Wide-tracked
   uppercase exists at exactly **one** level: section labels and the app
   wordmark. Everything else — buttons, table headers, form labels, statuses —
   is sentence case.

6. **Numerals are the heroes.** Large values are set light (300–350 weight),
   large (32–64px), with `font-variant-numeric: tabular-nums`, in the text
   colour. Units and currencies are set small and quiet next to them.
   Monospace is retired from the UI layer; it may survive only in raw-log or
   debug views.

7. **One accent, three signals, one meaning each.**
   - `--accent` (phosphor teal) = *energy flowing / plan / primary action*.
   - `--amber` = *needs attention* (target markers, advisories).
   - `--red` = *limit violated / error* — rare by design.
   - `--data` (signal blue) = *measured battery data* in charts.
   A status hue may colour text, a dot, a tick or a 1–2px rule. It may never
   fill a panel. Accent fills exist in exactly two places: the primary button
   and the plan band in charts (at 10–14% opacity).

8. **The grid is felt, not drawn.** 8px spacing scale (4 for micro-alignment).
   A single content column, max-width 1040px, 32px side padding (16px mobile).
   Sections separated by 48px. Everything left-aligns to the column edge;
   numeric table columns right-align. If two things almost align, make them align.

9. **Motion is information.** 160ms ease-out on opacity/transform for state
   changes; 400ms for meter fills. Nothing loops (except the live dot). Nothing
   sweeps, flows, or pulses to look busy. `prefers-reduced-motion` disables
   even the dot.

10. **Write like a person.** "Charging at 3.6 kW — full by 08:44", not
    `CHARGING // 3.6KW`. Labels are one or two plain words. No abbreviations
    the user didn't ask for (`Estimated cost`, not `EST. COST`).

---

## 3. Foundations (design tokens)

The reference implementation of everything below is
[`mockups/vector.css`](mockups/vector.css). Token names are shared across
apps; only `--accent` (and its derivatives) may vary per app (§7).

### 3.1 Colour

Dark is the primary theme (instrument panels read best dark); light is a
first-class equal for HA light-mode users. Both are **flat** — no
alpha-stacked tints for surfaces.

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#0E1214` | `#F4F5F6` | The one page background |
| `--field` | `#161C1F` | `#FFFFFF` | Form fields, overlays only |
| `--hairline` | `#232B2F` | `#DDE1E4` | 1px structural rules |
| `--hairline-strong` | `#39444A` | `#C3C9CE` | Rules that must read at a glance (section heads, NOW marker) |
| `--text` | `#E8EDEF` | `#171B1D` | Primary text and hero numerals |
| `--text-2` | `#96A2A8` | `#5A646B` | Secondary text, units |
| `--text-3` | `#5C6970` | `#8D959C` | Labels, axes, de-emphasis |
| `--accent` | `#00D4AA` | `#008F73` | Energy / plan / primary action |
| `--accent-band` | `rgba(0,212,170,.12)` | `rgba(0,143,115,.12)` | Chart plan band — the only accent fill besides the primary button |
| `--data` | `#5FB4E8` | `#2277B4` | Measured series (SoC line) |
| `--amber` | `#E0B23E` | `#96700F` | Attention: target markers, advisories |
| `--red` | `#E06C5F` | `#B23F33` | Violation / error |

Usage rules:

- Status hues (`--accent`, `--amber`, `--red`) colour **text, dots, ticks and
  rules only** — never backgrounds. (Chart bands via `--accent-band` are the
  one sanctioned fill.)
- Contrast: all text tokens meet WCAG AA on `--bg` in both themes; `--text-3`
  is reserved for ≥10px labels.
- Theme switching is pure token swap (`[data-theme="light"]` overrides); no
  component may hardcode a hex.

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
| Hero numeral | 64px / 275 / — | One per page maximum. Unit at 16px `--text-2` |
| Key value | 22px / 400 | KPI values, departure time |
| Page title | 20px / 500 / sentence | One per page |
| Body / control | 14px / 400–500 / sentence | Buttons, inputs, rows, status line |
| Small | 12px / 400 / sentence | Meta, table cells, chart annotations |
| **Section label** | 11px / 600 / **UPPERCASE**, tracking 0.16em | The *only* tracked-caps level: `01 — STATUS`. Also the wordmark and nav items |
| Micro label | 10px / 500 / uppercase, tracking 0.08em | Under-value labels, axis titles — quiet, `--text-3` |

Line-height: 1.45 body, 1.0 numerals/display.

### 3.3 Space and grid

- Scale: **4 / 8 / 12 / 16 / 24 / 32 / 48 / 64**. Nothing off-scale.
- Content column: max-width **1040px**, centred, side padding 32px (16px <768px).
- Vertical rhythm: 48px between sections, 16px between related blocks, 8px
  label-to-value.
- Two-column zones (secondary info) use a 24px gutter and collapse <768px.

### 3.4 Shape and depth

- **Radius:** `0` structural, `2px` on buttons/inputs/chips. Nothing rounder
  — no pills, no capsules. (Sharp corners are the 80s-instrument signature.)
- **Borders:** 1px `--hairline` only. No 2px borders, no coloured borders as
  state (state = §2 rule 4).
- **Depth:** none. Overlays get one shadow (`0 8px 24px rgba(0,0,0,.35)`) +
  hairline; everything else is flat on `--bg`.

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

56px strip on `--bg`, bottom hairline. Left → right:
**wordmark** (section-label style, `--text-2`), nav items as **numbered
section labels** (`01 Overview · 02 Schedule · …`) in `--text-3`; active item
is `--text` with a 2px `--accent` underline sitting on the bar's hairline.
Right: the **live dot** + one word (`Optimising` / `Idle` / `Error`) in
sentence case. Delete: the tinted live-bar, the animated sweep, the health
pill family. Mobile: items collapse behind a plain "Menu" text button.

### 4.2 Section (replaces `.card`)

```
<section>
  <header>  NN — LABEL ————————————————— [optional meta / action]
  <content>
</section>
```

Header = index number + tracked-caps label, then a hairline flexing to fill
the row; optional right-aligned meta in Small size. No background, no border
box, no shadow, no hover border. 48px to the next section.

### 4.3 Status line (replaces `.mode-strip`, badges, banners-as-panels)

One row: **6px dot** (status hue) + one sentence in `--text`. Detail after an
em dash in `--text-2`. Charging state uses the accent dot (the live dot may
merge into it on the Overview). Advisory/warning = amber dot + sentence, on
the plain background — **no tinted strip**. Errors: red dot + sentence + a
plain-text action link.

### 4.4 Hero numeral

One per page. 64px/275 tabular numeral + small unit. Optional one-word note
(`last reading`) in Micro label under it. Stale data = `--text-2` numeral, no
opacity tricks.

### 4.5 Meter (replaces `.soc-bar` / `.ov-soc-bar` capsule stack)

A **3px** track (`--hairline`), flat fill in `--accent` (or `--red` below
min). Min and target are **1px vertical ticks** extending 4px above/below the
track — min tick `--red`, target tick `--amber` — each with a Micro label
beneath (`MIN 20`, `TARGET 80`). No zones, no hatching, no gradients, no
capsule layers, no charge-flow shimmer. Charging progress may extend a dotted
accent segment from fill to target.

### 4.6 Stat (replaces `.kpi-card`)

Label-over-value, **no box**: Micro label in `--text-3` over a 22px/400
tabular value, unit in Small `--text-2`. Stats sit in a row separated by
hairline dividers (or 32px gaps), left-aligned. On narrow screens the row wraps
to a two-column grid and the dividers drop away. A stat is never
clickable-looking.

### 4.7 Buttons

- **Primary** — solid `--accent`, dark text (`#08110E`), 2px radius, 14px/500
  sentence case, 10×16px padding. One per view.
- **Ghost** — transparent, 1px hairline, `--text`; hover: border
  `--hairline-strong` (not accent).
- **Text** — accent-coloured text, no chrome; for inline actions (`Edit`,
  `Skip`).
- **Destructive** — ghost with `--red` text.
  No glows, no letter-spacing, no uppercase, no scale-on-press.

### 4.8 Toggle

Rectangular 36×20px, 2px radius: off = `--field` + hairline, thumb `--text-3`;
on = flat `--accent`, thumb near-black. No pulsing halo. Label to the left in
Body, state is evident from the control — never write `ON` next to it.

### 4.9 Forms

Micro label above; field = `--field` bg, hairline border, 2px radius, 14px
text, 8×12px padding. Focus = 1px `--accent` border (no glow ring). Help text
Small `--text-3` below. Fields align to the column grid in 2–3 column rows
desktop, 1 column mobile.

### 4.10 Tables and rows

Hairline row separators only (no header background, no zebra, no hover fill —
hover may raise text to `--text`). Header = Micro label. Numeric columns
right-aligned tabular. List rows (charge windows, schedules) are the same
element: content + hairline, actions as Text buttons on the right.

### 4.11 Toast

Bottom-right, `--field` bg, hairline, 2px radius, Body text with a leading
status dot. No coloured fills.

---

## 5. Data visualisation — charts as instruments

The chart is the soul of this app; it gets its own rules.

1. **Data-ink first.** Delete every gridline that a margin label can replace.
   Keep at most 3 horizontal gridlines in `--hairline` at 50% opacity; no
   vertical gridlines — time labels on the axis suffice.
2. **Strokes:** measured SoC = 1.5px solid `--data`; forecast SoC = same hue,
   **dotted** (the 80s way to draw "the future"); price = 1px step line in
   `--text-3`; optimal power appears only as the plan band, not a third line.
3. **The plan band** is the only area fill: `--accent-band` between the
   charging window edges, full chart height, with a 1px `--accent` top edge.
   Cheapest-window callouts are a Micro label above the band — not a second
   tint.
4. **Reference lines:** target = 1px dotted `--amber`; min = 1px dotted
   `--red`; both labelled in the left margin (`80`, `20`), not across the plot.
5. **NOW** = 1px solid `--hairline-strong` vertical rule, small `▼` cap and a
   Micro `NOW` label in the top margin. History sits left of it, plan right.
6. **Departure** = 1px dotted vertical rule + Micro label (`DEP 11:14`).
7. **Axes:** Small/Micro labels in `--text-3`; tabular numerals; no axis
   strokes (the plot floats on the field).
8. **Legend:** one inline Small text row (`— battery · ┄ forecast · ▮ plan ·
   ⎯ price`), or none if the margin labels already explain the series.
9. **Bars** (price forecast page): 1px-gapped flat bars in `--hairline-strong`;
   the hours inside the plan window in `--accent`; cheapest window underlined
   by a 2px accent rule beneath the axis. No red "expensive" tinting — price
   height already encodes it.
10. **No animation** in charts beyond a 160ms fade-in on data refresh.

---

## 6. Page-by-page redesign instructions

Mockups: `mockups/overview.html` (+ light variant), `mockups/price-forecast.html`,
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
vertical hairlines at 06/12/18 only, departures = 2px accent tick + Micro
time label, away = flat `--text-3` @20% band, now = `--hairline-strong` rule.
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

`01 — Vehicle` definition rows (name, capacity, max power, charger type);
`02 — Entities` rows with entity ids in Small `--text-2` (mono not required);
`03 — System` toggle rows + ghost `Reset session`, destructive `Remove`
pattern per §4.7; version footer per Overview footer. No landing cards —
a single settings page with numbered sections.

---

## 7. Applying VECTOR to sibling apps and integrations

1. **Shared token sheet.** `vector.css` §"tokens" is the canonical block; copy
   it verbatim (or extract to `vector-tokens.css`) into each app's panel.
2. **Per-app accent.** Apps are distinguished by accent hue only:
   Charging = teal `#00D4AA`; Heating = signal orange `#FF8A50` (suggested);
   future apps pick one hue, derive `--accent-band` at 12% alpha, and adjust
   the light-theme variant to ≥4.5:1 on `--bg`. Every other token is shared.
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
| KPI boxes with borders and shadows | Label-over-value stats separated by hairlines |
| Monospace for every number | Grotesque with tabular numerals, light weight when large |
| Uppercase tracking on every label | Tracked caps at exactly one level (section labels) |
| Pulsing toggles, sweeping nav, flowing bars | One breathing live dot; 160ms state fades |
| Capsule SoC bar with zones + hatching | 3px meter, 1px min/target ticks |
| Tri-zone price tinting (cheap/normal/expensive) | One accent plan band; price encodes itself by height |
| `border-color: var(--accent)` on hover everywhere | Hover raises text colour only |
| Pills, 12px+ radii, badges | 2px radius rectangles, plain-text states |
| `EST. COST` / `READY BY` | `Estimated cost` / `Ready by` |

---

## 9. Migration plan

Phased so the panel stays shippable at every step:

1. **Phase 0 — Tokens (1 PR).** Introduce `vector.css` tokens alongside
   `industrial.css`; map old token names to new values where 1:1
   (`--bg-primary→--bg`, `--border→--hairline`, text scale). Kill
   `--bg-card`/`--bg-elevated` distinctness (both → `--bg`), shadows → none.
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
screenshots, light + dark, desktop + 390px mobile, `prefers-reduced-motion`
verified.

---

## 10. Mockup index

| File | Shows |
|---|---|
| `mockups/foundations.html` | Tokens, type scale, components — the visual contract |
| `mockups/overview.html` | Overview page, dark (primary theme) |
| `mockups/overview-light.html` | Same DOM, light tokens — proves the token swap |
| `mockups/price-forecast.html` | Stat strip, bar instrument, windows, breakdown table |
| `mockups/schedule.html` | Week instrument, departure/away rows, learned schedule |
| `mockups/tuning.html` | Form grid, solver definition rows |

Screenshots of each are committed under `shots/`.
