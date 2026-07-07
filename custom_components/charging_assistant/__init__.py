"""Charging Assistant integration - entry-point."""
from __future__ import annotations

import logging
import pathlib
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import ConfigEntryNotReady
from homeassistant.helpers import config_validation as cv
import voluptuous as vol

from .const import (
    DOMAIN,
    NAME,
    DEFAULT_TARGET_SOC,
    PANEL_URL_PATH,
    PANEL_STATIC_PATH,
    PANEL_COMPONENT_NAME,
    PANEL_JS_FILE,
    PANEL_ICON_JS,
    PANEL_VERSION,
    SERVICE_SET_SMART_CHARGING,
    SERVICE_SET_DEPARTURE,
    SERVICE_FORCE_CHARGE,
    SERVICE_RECALCULATE,
)
from .websocket_api import register_websocket_api

_LOGGER = logging.getLogger(__name__)

PLATFORMS = ["sensor", "switch", "number", "button", "datetime"]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: Dict[str, Any]) -> bool:
    hass.data.setdefault(DOMAIN, {})
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Charging Assistant from a config entry."""
    hass.data.setdefault(DOMAIN, {})

    from .coordinator import ChargingAssistantCoordinator

    coordinator = ChargingAssistantCoordinator(hass, entry)
    await coordinator.async_load_persisted_state()
    await coordinator.async_setup_listeners()

    try:
        await coordinator.async_config_entry_first_refresh()
    except Exception as err:
        raise ConfigEntryNotReady(f"Charging Assistant: first refresh failed: {err}") from err

    if coordinator._price_entity and not coordinator._price_forecast:
        hass.async_create_task(coordinator.async_schedule_price_retry())

    hass.data[DOMAIN][entry.entry_id] = {"coordinator": coordinator}

    # Refresh the learned-schedule model in the background when it is stale
    # (nightly training keeps it fresh while HA stays up).
    hass.async_create_task(coordinator.async_train_presence_model_if_stale())

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    _register_services(hass, entry, coordinator)
    register_websocket_api(hass)
    await _register_panel(hass)

    return True


async def _register_panel(hass: HomeAssistant) -> None:
    try:
        from homeassistant.components.http import StaticPathConfig

        www_path = pathlib.Path(__file__).parent / "www"
        await hass.http.async_register_static_paths(
            [StaticPathConfig(PANEL_STATIC_PATH, str(www_path), cache_headers=False)]
        )

        _sidebar_icon = "mdi:ev-station"
        try:
            from homeassistant.components.frontend import async_register_extra_urls
            async_register_extra_urls(hass, [PANEL_ICON_JS])
            _sidebar_icon = "charging-assistant:logo"
        except (ImportError, AttributeError):
            _LOGGER.debug("Charging Assistant: async_register_extra_urls unavailable")

        from homeassistant.components.frontend import async_register_built_in_panel
        async_register_built_in_panel(
            hass,
            component_name="custom",
            sidebar_title=NAME,
            sidebar_icon=_sidebar_icon,
            frontend_url_path=PANEL_URL_PATH,
            config={
                "_panel_custom": {
                    "name": PANEL_COMPONENT_NAME,
                    "js_url": f"{PANEL_JS_FILE}?v={PANEL_VERSION}",
                    "embed_iframe": False,
                }
            },
            require_admin=False,
        )
        _LOGGER.info("Charging Assistant: panel registered at /%s", PANEL_URL_PATH)
    except Exception as err:
        _LOGGER.warning("Charging Assistant: panel registration failed: %s", err)


def _register_services(hass: HomeAssistant, entry: ConfigEntry, coordinator) -> None:
    async def _handle_set_smart_charging(call: ServiceCall) -> None:
        enabled = call.data.get("enabled", True)
        coordinator.set_smart_charging(enabled)
        await coordinator.async_refresh()

    async def _handle_set_departure(call: ServiceCall) -> None:
        departure_time = call.data.get("departure_time")
        target_soc = call.data.get("target_soc", DEFAULT_TARGET_SOC)
        coordinator.set_departure(departure_time, float(target_soc))
        await coordinator.async_refresh()

    async def _handle_force_charge(call: ServiceCall) -> None:
        duration_minutes = int(call.data.get("duration_minutes", 0))
        coordinator.force_charge(duration_minutes)
        await coordinator.async_refresh()

    async def _handle_recalculate(call: ServiceCall) -> None:
        await coordinator.async_refresh()

    hass.services.async_register(DOMAIN, SERVICE_SET_SMART_CHARGING, _handle_set_smart_charging,
                                  schema=vol.Schema({vol.Optional("enabled", default=True): bool}))
    hass.services.async_register(DOMAIN, SERVICE_SET_DEPARTURE, _handle_set_departure,
                                  schema=vol.Schema({
                                      vol.Required("departure_time"): str,
                                      vol.Optional("target_soc", default=DEFAULT_TARGET_SOC): vol.Coerce(float),
                                  }))
    hass.services.async_register(DOMAIN, SERVICE_FORCE_CHARGE, _handle_force_charge,
                                  schema=vol.Schema({vol.Optional("duration_minutes", default=0): vol.Coerce(int)}))
    hass.services.async_register(DOMAIN, SERVICE_RECALCULATE, _handle_recalculate)



async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    entry_data = hass.data.get(DOMAIN, {}).get(entry.entry_id, {})
    coordinator = entry_data.get("coordinator")
    if coordinator is not None:
        await coordinator.async_save_persisted_state()
        coordinator.async_shutdown_listeners()

    unloaded = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unloaded:
        hass.data[DOMAIN].pop(entry.entry_id, None)
    return unloaded
