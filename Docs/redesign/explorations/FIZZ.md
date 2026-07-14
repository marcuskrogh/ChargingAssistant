# Fizz — design exploration III for the overview page

**File:** `fizz-overview.html` (self-contained; open it in any browser)

Third rethink, after Lantern: **warmer golds, bubbly geometry, crisp bounded
surfaces**. Everything on the page is a bubble; every section sits in its own
clearly separated rounded surface on a flat gray ground.

## The pieces

- **Segmented battery** (chosen via `soc-study.html`, a full design
  investigation) — an upright cell of ten discrete rounded slots on an honest
  linear scale: solid amber slots for charge (55 % = 5½ slots), hollow
  amber-outlined slots for tonight's plan up to the TARGET 80 tick, a gray
  MIN 20 tick, and the top slot sealed above the car's MAX 90 limit. No
  liquid, no gradient, no glow — flat discrete charge, the battery idiom.
  The numeral lives outside the gauge as its own hero cluster; the hero is a
  symmetric composition — SoC value left, battery centred, ready-by right —
  at half the old height. Charging pulses the active slot; a stale reading dims the fill;
  manual SoC dashes the outline (see the study's state gallery).
- **Hour-bubble strand** — the night as twelve bubbles, 21:00→08:00, **area
  proportional to price**: big expensive bubbles in the evening and morning
  sink to tiny cheap ones after midnight. The charging hours are the smallest
  bubbles — and they glow gold (soft blur halo). Ivory ring = now; dashed gold
  ring = leave. Min/max prices direct-labeled; hover any bubble for details;
  a `data` disclosure holds the numbers table.
- **Stat pills** — four capsule bubbles (to add / cost / saved / price now);
  "saved" is gold-tinted.
- **Leave + session cards** with round bubble-buttons; pill smart-switch.

## Rules this exploration obeys

- Flat neutral dark-gray ground `#1b1b1d`; hue lives only in the elements.
- One **warm amber** family: `#f7c877` (11.0:1 on ground), `#edaa4b`
  (8.6:1), `#c98a2c` (5.9:1) — a notch warmer again than the first marigold cut.
- Minimal text: micro-labels and numerals only, no sentences.
- **Clean separations**: every section in its own bounded 28 px-radius surface
  (`#242428` + hairline ring), consistent 16 px gaps — no open hairline layout.

## vs. the other explorations

| | Nocturne (I) | Lantern (II) | Fizz (III) |
|---|---|---|---|
| Voice | editorial sentence | instrument dial | playful bubbles |
| Ground | warm plum | flat dark gray | flat dark gray |
| Accent | 4 dusty pastels | butter yellow | warmer marigold |
| Structure | open hairlines | open hairlines | bounded rounded surfaces |
| Timeline | linear ribbon | 12-h clock dial | hour bubbles sized by price |
| Battery | capsule bar | progress ring | segmented vertical cell |

## Content parity

SoC + min + target + car limit (battery), ready-by + departure (hero column, leave card), plan
window/energy (gold bubbles + strand labels), price curve + cheapest hours
(bubble sizes), cost / saving / price-now / energy (pills), session + force
charge, forecast link. All derived figures computed from the sample price
series.

## Status

Exploration only — no product code is touched.
