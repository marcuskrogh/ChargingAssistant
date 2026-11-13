# AGENTS.md

Shared standards and conventions live in marcuskrogh/home (`docs/README.md`).

## Cursor Cloud specific instructions

### Agent skills

On cloud agent startup, `.cursor/environment.json` **`start`** runs `.agents/sync-skills.sh` with `SKILLS_REF=main`, which pulls the latest skills from [marcuskrogh/skills](https://github.com/marcuskrogh/skills) `main` into `.agents/skills/` (gitignored). Skills are **not** vendored in this repo — they are refreshed on every agent boot (not only at environment-build snapshot time). **`install`** runs `.cursor/cloud-setup.sh` (Python venv + test deps) for environment builds. Re-sync / pin locally with `SKILLS_REF=main bash .agents/sync-skills.sh` (or a tag/SHA); revision is recorded in `.agents/skills/.skills-version`.

Pipeline skills: `/setup`, `/explore`, `/define`, `/implement`, `/review`, `/review-fix`, `/ship`, `/iterate`, plus `/bug`, `/model`, `/research`, `/summarise`. Slash-only helpers: `/manage-skills`, `/tracker`, `/jira`, `/workflow`.

Charging Assistant is a **single Home Assistant custom integration** (`custom_components/charging_assistant/`) — a Python MPC EV-charging controller plus a vanilla-JS shadow-DOM Lovelace panel. There is no separate backend/frontend server, database, or build step; the "application" is Home Assistant Core with this component installed.

### Python environment
- Dependencies are installed into a virtualenv at `/workspace/.venv` (gitignored). The startup update script (re)creates it and installs deps. Activate with `source /workspace/.venv/bin/activate` or call binaries directly via `/workspace/.venv/bin/python`.
- `requirements.txt` (numpy, scipy, highspy) covers runtime deps. Test/runtime extras (`pytest`, `pytest-asyncio`, `homeassistant`) are NOT in `requirements.txt` and are added by the update script.
- `homeassistant` is required even just to run the tests: `custom_components/charging_assistant/__init__.py` imports `homeassistant.*`, so `test_battery_model.py` / `test_controller.py` fail to import without it (the other tests mock HA, but importing the package still triggers it).

### Tests / lint / build
- Tests: `pytest` (run from `/workspace`; config in `pytest.ini`, `asyncio_mode=auto`). CI excludes `@system` smoke tests (`-m 'not system'`).
- Local/CI install: `pip install -r requirements.txt -r requirements_test.txt` (or `bash scripts/run-tests.sh`).
- Suite layers (see `Docs/TESTING.md`): `@unit` tests (MPC, schedule engine, statistics), `@integration` tests (coordinator cycle, all 23 WebSocket commands, config flow, HA entity platforms, panel registration), and `@harness` Node tests for the shadow-DOM panel. Markers are strict (`--strict-markers`) and every module carries one.
- CI enforces **≥90% line coverage** on `custom_components/charging_assistant`.
- The `@harness` wrapper tests shell out to `node` for `tests/*.harness.mjs` (plain Node, no npm deps; v22 present). `tests/support/harness.py` batch-runs all harness files concurrently on first use and caches results, so the layer costs about one slowest-harness wall time.
- GitHub Actions (`.github/workflows/ci.yml`): **hassfest** manifest validation + **pytest** with coverage on PR to `main`.
- No lint step and no build step are defined (README: "no external formatters are mandated"; JS/CSS served as static assets).

### Running the application (Home Assistant)
- A ready HA config dir lives at `~/hass_config` with `custom_components/charging_assistant` symlinked to the repo. Start with: `source /workspace/.venv/bin/activate && hass -c ~/hass_config`. Web UI: http://localhost:8123 (first start takes ~15–30s before port 8123 listens).
- If `~/hass_config` is missing, recreate it: `mkdir -p ~/hass_config/custom_components && ln -sfn /workspace/custom_components/charging_assistant ~/hass_config/custom_components/charging_assistant`, add a `configuration.yaml` with `default_config:`, then start hass and complete onboarding.
- Onboarding account already created (if `~/hass_config` persisted): user `admin` / password `charging123`.
- Add the integration via Settings → Devices & Services → Add Integration → "Charging Assistant". Only EV name is required; entity fields (charger, SoC, price) are optional and the optimizer falls back to a generic flat price. It creates ~12 entities.
- The custom panel is served by HA (no separate port) at http://localhost:8123/ha-charging-assistant.

### Known caveats (not environment problems)
- On startup `default_config` logs setup failures for `assist_pipeline`/`cloud`/`conversation`/`dhcp`/`go2rtc`/`mobile_app` (network-only deps like `pyspeex-noise`, and an `aiodns`/`pycares` version quirk). These are unrelated to Charging Assistant; the frontend, config UI, recorder, and the integration all load fine.
