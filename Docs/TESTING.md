# Testing & CI

How the Charging Assistant test suite is organised, how to run it, and where
it is deliberately headed. Baseline after the 2026-07 overhaul: **505 tests in
under 4 seconds**, 92% line coverage (CI gate: 90%).

## Layers

Every test module carries exactly one category marker (`pytest.ini` enforces
`--strict-markers`):

| Marker | What it covers | Scope |
|---|---|---|
| `unit` | Pure logic: MPC controller, schedule engine/model/learner, statistics, price parsing, entity IO helpers | No coordinator or HA wiring |
| `integration` | Coordinator update cycle and commands, all 23 websocket handlers, config flow, entity platforms, setup/unload, persistence round-trips | Hand-rolled HA stubs (see below) |
| `harness` | Shadow-DOM panel behaviour via `tests/*.harness.mjs` (plain Node, no npm deps) | One pytest item per harness file |
| `system` | Smoke check against a live HA on `localhost:8123` | Optional, excluded from CI |

Run them with:

```bash
scripts/run-tests.sh                # full suite minus @system (mirrors CI)
scripts/run-tests.sh -m unit        # fastest feedback loop
scripts/run-tests.sh -m integration
scripts/run-tests.sh -m harness
```

## Placement rules (keep the suite deduplicated)

The 2026-07 overhaul removed a layer of accreted duplication (`*_extended.py`
files, the same scenario asserted at engine, coordinator, and websocket
level). To keep it that way:

- **Behaviour is tested once, at the lowest layer that owns it.** Pure
  schedule logic belongs in `test_schedule_engine.py`, not re-proven through
  the coordinator's thin wrappers; the coordinator tests only pin the
  *delegation* and coordinator-specific state (see
  `test_departure_wrappers_delegate_to_schedule_engine`).
- **No `_extended` files.** New tests for a module go into that module's
  existing test file.
- **Shared builders live in `tests/support/`** (`bootstrap.py` for the HA
  stubs and frozen `NOW`, `statistics_fixtures.py`, `coordinator_fixtures.py`,
  `ws_helpers.py`, `harness.py`). Never hand-roll another
  `sys.modules`/importlib loader inside a test file — the conftest bootstrap
  already loads the package, and ad-hoc loaders have previously clobbered
  `sys.modules` for the rest of the session.
- **Freeze time.** Use `tests.support.bootstrap.NOW` (also patched into
  `homeassistant.util.dt.now`). Real `datetime.now()` is acceptable only when
  the production code itself reads the wall clock internally
  (e.g. `DailyStatisticsStore.async_load`).
- **Controller tests must never silently skip.** Only LP-solving tests carry
  `@requires_highs`; status formatting and the greedy-fallback path run
  everywhere, and `test_highspy_installed_in_ci` fails (not skips) if CI
  loses the solver.

## The hand-rolled HA stubs

`tests/support/bootstrap.py` installs `sys.modules` stubs for ~25
`homeassistant.*` modules and exec-loads the integration in a fixed order —
this is why the whole suite runs in seconds without a real HA. It is the
*single* canonical installer; `coordinator_fixtures.py` delegates to it.

The trade-off: selectors, `Store`, and the coordinator/entity base classes
are no-op stands-ins, so **these tests cannot catch HA API contract drift**
(a changed selector signature or `Store` API would pass here and fail in a
user's HA). That protection has to come from the system layer (below) — do
not try to bolt it onto the stubs.

## Node harness layer

`tests/support/harness.py` batch-runs every `tests/*.harness.mjs`
concurrently on the first `run_harness()` call and caches per-file results;
the pytest wrappers keep per-file pass/fail granularity at roughly the cost
of the slowest single harness (~0.6s) instead of 25 sequential node
cold-starts. Guidelines:

- Harness scripts must not wait on real timers. Stub `setTimeout` (see
  `toast.harness.mjs`) or clamp long delays (see
  `panel_state_refresh.harness.mjs`); `panel_watchdog.harness.mjs` rewrites
  `BOOT_WATCHDOG_MS` in source before loading.
- Prefer the shared scaffolding in `tests/harness/panel-dom.mjs`,
  `page-container.mjs`, and `assert.mjs` over inline copies. (Known debt:
  `panel_hash`, `panel_watchdog`, `panel_global_scope`, and `content_links`
  still hand-roll DOM globals, and most page harnesses inline their own
  `assert` — consolidate opportunistically when touching those files.)

## CI (`.github/workflows/ci.yml`)

Two parallel jobs on PRs to `main` *and* pushes to `main` (post-merge
breakage is visible), with in-progress PR runs cancelled on new pushes:

1. **hassfest** — manifest validation.
2. **pytest** — full suite minus `@system`, coverage gate **90%**.

`pytest-xdist` is deliberately not used: the suite runs in under 4 seconds,
so worker startup would cost more than it saves. Revisit only if the suite
grows past ~30 seconds.

## Known gaps / roadmap

1. **System layer is a stub.** `test_system_smoke.py` only pings
   `localhost:8123`. The valuable missing test is a real-HA round-trip:
   load the integration into a live (or `pytest-homeassistant-custom-component`)
   instance, then drive panel registration → `get_panel_state` →
   `update_config` → `save_schedules` → refresh. Because the unit/integration
   layers stub `homeassistant.*` in `sys.modules`, real-HA tests need a
   **separate directory and pytest invocation** (they cannot share the
   bootstrap conftest). Wire it as a parallel CI job (or nightly schedule) so
   PR wall time is unaffected. This is where an HA-upgrade breakage would
   actually be caught.
2. **Panel source-substring assertions.** `test_panel_lifecycle.py` and
   `test_overview_render.py` still grep the panel JS for code fragments in a
   few places where a harness already proves the behaviour; replace them with
   behavioural assertions when touched.
3. **Harness scaffolding dedup** (see above).
4. **No lint/type-check job.** The repo mandates no formatter, but a fast
   `ruff check` + `node --check` job would run in parallel with pytest at
   near-zero wall cost if wanted.
