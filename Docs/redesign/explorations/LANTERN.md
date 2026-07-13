# Lantern — design exploration II for the overview page

**File:** `lantern-overview.html` (self-contained; open it in any browser)

Second, more aggressive rethink after Nocturne. The page is an **instrument, not
a document**: one night dial, four numerals, two hairline rows. There are no
sentences anywhere on the page — numbers, micro-labels, and light carry it.

## The dial

21:00 tonight → 09:00 tomorrow is exactly one revolution of a real clock face
(midnight at 12), so the whole night wraps the dial once:

- **Rim ticks** — electricity price as a quiet radial texture (tick length =
  price; the cheap hours visibly recede). Min/max prices direct-labeled.
- **The lantern** — the charging window glows on the ring in warm butter, with
  a slow breathing animation (disabled under `prefers-reduced-motion`).
- **Now** — ivory dot. **Leave** — butter notch at 07:30.
- **Inner ring** — battery: filled arc to 55 %, dotted continuation to the 80 %
  target notch (smartwatch grammar, no labels needed).
- **Center** — the whole answer: `55 % → 80 by 05:30`.

Hover anywhere on the ring for time + price; a `data` disclosure holds the
numbers table; the SVG carries a full ARIA description.

## Rules this exploration obeys

- Ground is **flat neutral dark gray** (`#1a1a1c`) — zero hue in the background.
- **One color family only**: warm butter/honey pastels — `#f2dfa7` (13.0:1 on
  ground), `#e0bd72` (9.6:1), `#c9973f` (6.5:1). No other hue exists on the page.
- **Minimal text**: micro-labels of one or two words; the longest copy on the
  page is "leave 07:30".

## vs. Nocturne (exploration I)

| | Nocturne | Lantern |
|---|---|---|
| Voice | editorial — answers in a serif sentence | instrument — answers in a numeral |
| Ground | warm plum-charcoal | flat neutral dark gray |
| Hues | four dusty pastels | one butter family |
| Centrepiece | linear dusk-to-dawn ribbon | circular 12-hour night dial |
| Text | calm prose + quiet stats | almost none |

## Content parity

SoC + target (inner ring + center), ready-by (center), plan window/energy
(lantern arc), price curve + cheapest hours (rim ticks), now + departure
(markers), est. cost / saving / price now / energy (numerals row), departure
edit, session + force charge (rows), forecast link (footer). All derived
figures are computed from the sample price series.

## Status

Exploration only — no product code is touched.
