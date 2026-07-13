# Nocturne — a design exploration for the overview page

**File:** `nocturne-overview.html` (self-contained; open it in any browser)

A deliberate counter-proposal to the industrial teal design system. The premise:
the assistant does its work while you sleep, so the page should feel like a quiet
night — not a control room.

## What it explores

| Axis | Industrial (current) | Nocturne (this exploration) |
|---|---|---|
| Ground | blue-slate `#1a1d23` | warm plum-charcoal `#1e1c24` |
| Accent | neon teal `#00d4aa` | dusty pastels: sage / lavender / apricot / rose |
| Hero | numeric SoC + KPI strip | one serif answer-sentence: *"Ready by 05:30 tomorrow."* |
| Structure | bordered card stack | open sections split by hairlines; two soft panels |
| Centrepiece | layered technical chart | one ambient "night ribbon", dusk → dawn |
| Type | Roboto + JetBrains Mono | humanist serif display + soft sans, no mono |
| Theme | dark | committed dark (a nocturne, by design) |

## Palette (two tiers)

- **Marks** (chart identity — validated for OKLCH band, chroma floor, CVD ΔE ≥ 12,
  and ≥ 3:1 contrast on the ground): sage `#66a055`, lavender `#8977c8`,
  apricot `#bf8149`, rose `#bd6270`.
- **Washes/accents** (low-opacity fills and text accents only, never series
  identity): sage `#a7c4a0`, lavender `#b5a8dc`, apricot `#e2b58e`, rose `#d9a1a7`.

Semantic mapping: sage = battery/charging, lavender = price, apricot =
departure/attention, rose = warnings only.

## Content parity with the real overview page

Everything the current page shows is still here, re-weighted: SoC + min/target
band (battery capsule), mode/status (eyebrow + toggle), ready-by / est. cost /
saving / price now (hero sentence + quiet stats), unified timeline (night
ribbon: price curve, charging window, now, departure), plan summary (hero +
ribbon capsule), departure card, session card with force-charge, price-forecast
link. The ribbon has a hover tooltip, an ARIA summary, and a "view as numbers"
table; all derived figures are computed from the sample price series, not typed
in.

## Status

Exploration only — no product code is touched. If the direction lands, the next
step is a token swap + component restyle plan against
`custom_components/charging_assistant/www/`.
