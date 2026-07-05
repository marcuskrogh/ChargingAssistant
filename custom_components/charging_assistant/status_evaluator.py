"""Qualified system-status evaluation for the Charging Assistant panel."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Dict, Optional, TYPE_CHECKING

if TYPE_CHECKING:
    from .entity_io import EntityIO


CHARGING_POWER_THRESHOLD_KW = 0.05


@dataclass(frozen=True)
class PlugStatus:
    """Cable / plug connection state."""

    connected: Optional[bool]
    known: bool
    source: str
    label: str
    detail: str


@dataclass(frozen=True)
class LocationStatus:
    """Whether the car is at the home charger location."""

    at_charger: Optional[bool]
    at_home: Optional[bool]
    known: bool
    source: str
    label: str
    detail: str


@dataclass(frozen=True)
class TelemetryStatus:
    """Whether live car telemetry is available."""

    online: bool
    source: str
    label: str
    detail: str
    stale_age_s: Optional[float]


@dataclass(frozen=True)
class ActivityStatus:
    """Current charging / control activity."""

    key: str
    label: str
    detail: str
    is_charging: bool


def _age_seconds(now: datetime, ts: Optional[datetime]) -> Optional[float]:
    if ts is None:
        return None
    return max(0.0, (now - ts).total_seconds())


def _format_age(seconds: Optional[float]) -> str:
    if seconds is None:
        return "unknown"
    if seconds < 90:
        return "just now"
    minutes = int(round(seconds / 60.0))
    if minutes < 60:
        return f"{minutes} min ago"
    hours = minutes // 60
    rem = minutes % 60
    if rem:
        return f"{hours} h {rem} min ago"
    return f"{hours} h ago"


def evaluate_plug_status(
    entities: "EntityIO",
    *,
    last_known: bool,
) -> PlugStatus:
    """Evaluate whether the charging cable is connected."""
    if not entities.car_connected_sensor:
        return PlugStatus(
            connected=True,
            known=False,
            source="assumed",
            label="Assumed plugged in",
            detail="No plug sensor configured",
        )

    state = entities.hass.states.get(entities.car_connected_sensor)
    if state is None or state.state in ("unknown", "unavailable"):
        connected = last_known
        return PlugStatus(
            connected=connected,
            known=False,
            source="last_known",
            label="Plugged in" if connected else "Unplugged",
            detail="Plug sensor unavailable",
        )

    connected = state.state == "on"
    return PlugStatus(
        connected=connected,
        known=True,
        source="sensor",
        label="Plugged in" if connected else "Unplugged",
        detail="Cable connected" if connected else "Connect to charge",
    )


def evaluate_location_status(
    entities: "EntityIO",
    *,
    plugged_in: Optional[bool],
    plugged_known: bool,
) -> LocationStatus:
    """Evaluate whether the car is at the home charger."""
    if plugged_in is True:
        return LocationStatus(
            at_charger=True,
            at_home=True,
            known=True,
            source="plugged_in",
            label="At charger",
            detail="Home charger",
        )

    at_home = entities.read_at_home()
    if at_home is True:
        return LocationStatus(
            at_charger=False,
            at_home=True,
            known=True,
            source="at_home_sensor",
            label="At home",
            detail="Not plugged in",
        )
    if at_home is False:
        return LocationStatus(
            at_charger=False,
            at_home=False,
            known=True,
            source="at_home_sensor",
            label="Away",
            detail="Not at charger",
        )

    if plugged_in is False and plugged_known:
        return LocationStatus(
            at_charger=False,
            at_home=None,
            known=True,
            source="plugged_in",
            label="Away",
            detail="Not at charger",
        )

    return LocationStatus(
        at_charger=None,
        at_home=None,
        known=False,
        source="unknown",
        label="Unknown",
        detail="No location sensor",
    )


def evaluate_telemetry_status(
    entities: "EntityIO",
    *,
    manual_soc_pct: Optional[float],
    now: datetime,
    stale_seconds: float,
) -> TelemetryStatus:
    """Evaluate whether car telemetry is live (not just cached SoC)."""
    if manual_soc_pct is not None:
        return TelemetryStatus(
            online=True,
            source="manual",
            label="Manual SoC",
            detail="User override active",
            stale_age_s=None,
        )

    online_sensor = entities.read_car_link(stale_seconds=stale_seconds, now=now)
    if online_sensor is not None:
        detail = online_sensor.detail
        if not online_sensor.online and online_sensor.stale_age_s is not None:
            detail = f"{detail} ({_format_age(online_sensor.stale_age_s)})"
        return TelemetryStatus(
            online=online_sensor.online,
            source="link_sensor",
            label="Car online" if online_sensor.online else "Car offline",
            detail=detail,
            stale_age_s=online_sensor.stale_age_s,
        )

    soc = entities.read_soc_telemetry(stale_seconds=stale_seconds, now=now)
    if soc is None:
        return TelemetryStatus(
            online=False,
            source="none",
            label="Car offline",
            detail="No SoC sensor configured",
            stale_age_s=None,
        )

    value, last_seen, fresh = soc
    age = _age_seconds(now, last_seen)
    if fresh:
        return TelemetryStatus(
            online=True,
            source="soc_fresh",
            label="Car online",
            detail=f"SoC updated {_format_age(age)}",
            stale_age_s=age,
        )

    return TelemetryStatus(
        online=False,
        source="soc_stale",
        label="Car offline",
        detail=f"SoC stale ({_format_age(age)})",
        stale_age_s=age,
    )


def evaluate_activity_status(
    *,
    plugged_in: Optional[bool],
    force_charging: bool,
    force_charging_active: bool,
    advisory_mode: bool,
    system_enabled: bool,
    commanded_power_kw: float,
    charger_active: Optional[bool],
    next_charge_time: Optional[str] = None,
) -> ActivityStatus:
    """Derive the charging/control activity shown in the status bar."""
    is_charging = _is_actively_charging(
        plugged_in=plugged_in,
        commanded_power_kw=commanded_power_kw,
        charger_active=charger_active,
    )

    if force_charging:
        if force_charging_active and is_charging:
            power = commanded_power_kw if commanded_power_kw > CHARGING_POWER_THRESHOLD_KW else None
            detail = f"{power:.1f} kW" if power is not None else "Override active"
            return ActivityStatus("force_charging", "Force charging", detail, True)
        return ActivityStatus(
            "force_charging",
            "Force charging",
            "Waiting for plug-in",
            False,
        )

    if is_charging:
        power = commanded_power_kw
        if charger_active is True and commanded_power_kw <= CHARGING_POWER_THRESHOLD_KW:
            detail = "Charger active"
        elif power > CHARGING_POWER_THRESHOLD_KW:
            detail = f"{power:.1f} kW"
        else:
            detail = "Active"
        return ActivityStatus("charging", "Charging", detail, True)

    if advisory_mode:
        return ActivityStatus("advisory", "Advisory", "Plan only", False)

    if plugged_in is not True:
        return ActivityStatus("standby", "Standby", "Awaiting plug-in", False)

    if not system_enabled:
        return ActivityStatus("manual", "Manual", "Not optimizing", False)

    detail = "Waiting for window"
    if next_charge_time:
        detail = f"Next at {next_charge_time}"
    return ActivityStatus("smart_idle", "Smart idle", detail, False)


def _is_actively_charging(
    *,
    plugged_in: Optional[bool],
    commanded_power_kw: float,
    charger_active: Optional[bool],
) -> bool:
    if plugged_in is not True:
        return False
    if charger_active is True:
        return True
    return commanded_power_kw > CHARGING_POWER_THRESHOLD_KW


def build_status_snapshot(
    entities: "EntityIO",
    *,
    last_known_plugged: bool,
    manual_soc_pct: Optional[float],
    force_charging: bool,
    force_charging_active: bool,
    advisory_mode: bool,
    system_enabled: bool,
    commanded_power_kw: float,
    now: datetime,
    telemetry_stale_seconds: float,
    next_charge_time: Optional[str] = None,
) -> Dict[str, Any]:
    """Build the panel-facing status dict from live entity reads."""
    plug = evaluate_plug_status(entities, last_known=last_known_plugged)
    location = evaluate_location_status(
        entities,
        plugged_in=plug.connected,
        plugged_known=plug.known or plug.source == "assumed",
    )
    telemetry = evaluate_telemetry_status(
        entities,
        manual_soc_pct=manual_soc_pct,
        now=now,
        stale_seconds=telemetry_stale_seconds,
    )
    charger_active = entities.read_charger_active()
    activity = evaluate_activity_status(
        plugged_in=plug.connected,
        force_charging=force_charging,
        force_charging_active=force_charging_active,
        advisory_mode=advisory_mode,
        system_enabled=system_enabled,
        commanded_power_kw=commanded_power_kw,
        charger_active=charger_active,
        next_charge_time=next_charge_time,
    )

    plugged_bool = bool(plug.connected) if plug.connected is not None else last_known_plugged
    at_charger_bool = (
        bool(location.at_charger)
        if location.at_charger is not None
        else plugged_bool
    )

    return {
        "plugged_in": plugged_bool,
        "plugged_in_known": plug.known,
        "plugged_in_source": plug.source,
        "plug_status": {
            "label": plug.label,
            "detail": plug.detail,
            "tone": (
                "ok"
                if plug.connected is True and plug.known
                else ("warn" if plug.connected is False and plug.known else "neutral")
            ),
        },
        "at_charger": at_charger_bool,
        "at_home": location.at_home,
        "location_known": location.known,
        "location_source": location.source,
        "location_status": {
            "label": location.label,
            "detail": location.detail,
            "tone": (
                "ok"
                if location.at_charger
                else ("warn" if location.at_home else "neutral")
            ),
        },
        "car_online": telemetry.online,
        "car_reachable": telemetry.online,
        "car_telemetry_source": telemetry.source,
        "car_telemetry_stale_age_s": telemetry.stale_age_s,
        "telemetry_status": {
            "label": telemetry.label,
            "detail": telemetry.detail,
            "tone": "ok" if telemetry.online else "neutral",
        },
        "charging_activity": activity.key,
        "is_charging": activity.is_charging,
        "activity_status": {
            "label": activity.label,
            "detail": activity.detail,
            "tone": _activity_tone(activity.key),
        },
        "charger_active": charger_active,
    }


def _activity_tone(key: str) -> str:
    if key in ("force_charging", "charging"):
        return "charging"
    if key == "advisory":
        return "warn"
    if key == "smart_idle":
        return "live"
    return "neutral"
