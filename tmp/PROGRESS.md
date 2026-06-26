# Progress Log

## WP1 — Repository Setup & Core Integration Skeleton
**Status**: COMPLETE
**Files created**:
- hacs.json
- .gitignore
- requirements.txt
- custom_components/charging_assistant/manifest.json
- custom_components/charging_assistant/const.py
- custom_components/charging_assistant/config_flow.py
- custom_components/charging_assistant/strings.json
- custom_components/charging_assistant/__init__.py
- custom_components/charging_assistant/services.yaml
- custom_components/charging_assistant/icon.svg

**Notes**: Integration skeleton complete. Domain is `charging_assistant`. Config flow collects EV name, charger entity, SoC sensor, car connected sensor, battery capacity, max charge power, and charger type. Panel registered at `/ha-charging-assistant`. WebSocket API handlers for `charging_assistant/get_state`, `charging_assistant/set_departure`, `charging_assistant/set_smart_charging`, `charging_assistant/get_config`, `charging_assistant/update_config`, `charging_assistant/get_schedules`, `charging_assistant/save_schedules` are registered.
