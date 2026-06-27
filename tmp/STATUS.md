# Charging Assistant — Project Status

## Summary
All 6 work packages are complete. The Charging Assistant Home Assistant custom integration is ready for review.

## Work Packages

| WP | Description | Status | Commit |
|----|-------------|--------|--------|
| WP1 | Skeleton: manifest, config_flow, const, strings, services, hacs.json | ✅ COMPLETE | — |
| WP2 | Battery model, MPC controller, electricity price reader | ✅ COMPLETE | — |
| WP3 | Coordinator, sensor, switch, number, button, datetime platforms | ✅ COMPLETE | 79407eeb |
| WP4 | Frontend panel core: web component, CSS, JS utilities | ✅ COMPLETE | 0d1f5bb |
| WP5 | Frontend page modules: overview, schedule, price-forecast, tuning, configuration | ✅ COMPLETE | — |
| WP6 | Tests, README, research references | ✅ COMPLETE | — |

## File Count
- Python: 11 files (integration logic)
- JavaScript: 12 files (panel UI)
- CSS: 1 file
- Tests: 4 files
- Documentation: 3 files (README, PROGRESS, this file)
- Config: 5 files (manifest, hacs.json, services.yaml, strings.json, pytest.ini)

## Key Design Decisions
- **LP not QP**: Cost is linear in power, so LP (not QP) suffices — simpler and faster
- **Soft departure constraint**: slack variable + large penalty allows infeasibility gracefully
- **Shadow DOM panel**: Isolates styling completely from HA frontend
- **Inline SVG charts**: No external chart library dependencies
- **Same design language as Heating Assistant**: Identical colour scheme, layout, UX patterns

## Next Steps (post-review)
- Add V2G (vehicle-to-grid) discharge capability
- Integrate solar forecast (SolarForecast.ai / Forecast.Solar) for combined PV+EV optimisation
- Stochastic MPC for uncertain departure time distributions
- Add more charger integrations (Easee, go-e, Wallbox)
