# VECTOR — Token migration from `industrial.css`

> **Role:** Implementation reference for Phase 0 of the VECTOR migration (see
> `VECTOR.md` §9). Maps every `industrial.css` custom property and major class
> family to its VECTOR equivalent. Use this when introducing `vector.css` tokens
> alongside the legacy sheet, or when retokenising JS/SVG string templates.
>
> **Rule:** During migration, old token names may remain as **aliases** pointing
> at new values. Delete aliases only after all five pages and `chart-helpers.js`
> no longer reference them.

---

## 1. Colour tokens

| `industrial.css` (legacy) | VECTOR (canonical) | Notes |
|---|---|---|
| `--bg-primary` | `--bg` | `#1a1d23` → `#141414` — charcoal, true neutral grey |
| `--bg-card` | `--surface` | `#22262e` → `#1E1E1E` — graphite panel fill, a lightness step off --bg (still neutral) |
| `--bg-elevated` | `--field` | `#2a2f38` → `#282828` — slate: inputs, chips, slider tracks, day-strip lane (neutral) |
| `--border` | `--hairline` | `#363b44` → `#3A3A3A` |
| *(none)* | `--hairline-strong` | `#545454` — ghost buttons, table heads |
| `--text-primary` | `--text` | `#e8eaed` → `#F4F4F1` — near-white, neutral |
| `--text-secondary` | `--text-2` | `#9aa0a8` → `#BDBDB8` |
| `--text-dim` | `--text-3` | `#6b7280` → `#8F8F89` |
| `--accent` | `--accent` | `#00d4aa` → `#F2B26A` — caramel, warm and distinct |
| `--good` / `--status-green` | `--good` | `#6b9e7a` → `#B7DA83` — sage: system state, spread wide (shared across apps) |
| `--accent-dim` | *(delete)* | Tinted backgrounds abolished — use `--accent-band` in charts only |
| `--accent-hover` | *(delete)* | Hover = border/text shift, not accent wash |
| `--on-accent` | `--on-accent` | *(new)* `#2B1C0A` — text on accent button |
| `--good` / `--status-green` | *(delete for UI)* | Status = dot/rule/text only |
| `--warning` / `--status-amber` | `--amber` | `#c9a227` → `#D89441` — deep caramel (accent's darker step) |
| `--alarm` / `--status-red` | `--red` | `#c75c5c` → `#E9805C` — terracotta |
| `--good-bg`, `--warning-bg`, `--alarm-bg` | *(delete)* | No tinted status panels |
| `--chart-soc` | `--data` | `#4fc3f7` → `#B7DA83` — sage battery line (price line: `--data` `#FBECBE`) |
| `--chart-power` | `--accent` | Power/plan uses accent hue |
| `--chart-price-line` | `--text-3` | Faint step line |
| `--chart-zone-cheap` | `--accent-band` | Zone tints → single plan band |
| `--chart-charging-highlight` | `--accent-band` | Charging bands = plan band |
| `--chart-now-line` / `--sch-now-line` | `--hairline-strong` | Orange NOW → structural grey rule |
| `--sch-dep-line` | `--accent` | Departure ticks stay accent |

### Alias block for Phase 0

```css
:host {
  --bg-primary: var(--bg);
  --bg-card: var(--surface);
  --bg-elevated: var(--field);
  --border: var(--hairline);
  --text-primary: var(--text);
  --text-secondary: var(--text-2);
  --text-dim: var(--text-3);
  --warning: var(--amber);
  --alarm: var(--red);
  --chart-soc: var(--data);
  --chart-charging-highlight: var(--accent-band);
  --chart-price-line: var(--text-3);
  --chart-zone-cheap: var(--accent-band);
  --chart-now-line: var(--hairline-strong);
  --font-mono: var(--font);
}
```

### Keyframes to delete

`dot-pulse`, `smart-charging-pulse`, `live-sweep`, `ov-soc-charge-flow`, nav sweep.
**Keep:** `breathe` on `.dot--live` only.

---

## 2. Component class mapping

| `industrial.css` class | VECTOR replacement |
|---|---|
| `.panel-nav` | `.appbar` |
| `.card` | `.section` |
| `.mode-strip` | `.status` |
| `.banner-advisory` | `.notices` > `.status` |
| `.kpi-card`, `.ov-answer` | `.stat` |
| `.soc-bar` | `.meter` |
| `.config-landing-card` | `.config-index .row` |
| `.charge-window` | `.row` (keep class name until harness updated) |
| `.toggle-link` | `.btn--text` |

---

## 3. Chart stroke mapping (`chart-helpers.js`)

| Element | Legacy | VECTOR |
|---|---|---|
| Measured SoC | `var(--chart-soc)` solid 2.5px | `var(--data)` solid 2.5px |
| Forecast SoC | dashed | `var(--data)` dotted 2.5px |
| Price step | `var(--chart-price-line)` | `var(--text-3)` 1.75px |
| Plan band | `var(--chart-charging-highlight)` | `var(--accent-band)` + 2px top edge |
| NOW marker | orange | `var(--hairline-strong)` 2px + cap |

---

## 4. Related documents

| Document | Relationship |
|---|---|
| `VECTOR.md` | Binding design language |
| `Docs/redesign/DESIGN_SPEC.md` | Overview IA and chart geometry |
| `mockups/vector.css` | Canonical implementation |

**Split of concerns:** `DESIGN_SPEC.md` specifies *what* the Overview renders.
`VECTOR.md` specifies *how it looks*. Implementation PRs should satisfy both.
