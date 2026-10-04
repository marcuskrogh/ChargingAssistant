# Architecture: Mobile panel scroll reaches the real ends

## Shape
- Lives: mobile rules in `custom_components/charging_assistant/www/css/industrial.css` (the `.shell` scrollport and the panel `:host`). Cache token in `const.py` and the panel script fallback.
- Depends on: the existing shadow-DOM shell. No new module.
- Seams: the Node panel harness reads the stylesheet and applies a fast programmatic scroll against the used shell height.
- Will not add: a scroll-physics helper, scroll-snap, or a second scroll container.

## Neighbourhood
- Opened modules/boundaries: panel shell CSS and the panel cache token.
- Major refinement (or none): none. The shell stays the sticky scrollport.

## Tracker
- Task: mobile panel scroll reaches the real ends
- Branch: cursor/mobile-scroll-ends-e475
