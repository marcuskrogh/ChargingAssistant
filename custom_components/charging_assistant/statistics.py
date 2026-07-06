"""Charging statistics aggregation for the panel statistics page."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
from typing import Any, Dict, List, Optional, Tuple

from .statistics_store import empty_daily_bucket
from .time_utils import parse_iso_timestamp

ROLLING_PERIOD_KEYS = (
    "last_24h",
    "last_7d",
    "last_30d",
    "month_to_date",
)

# Backwards-compatible alias used by existing tests and callers.
PERIOD_KEYS = ROLLING_PERIOD_KEYS

COMPARISON_DELTA_METRICS = (
    "total_charging_energy_kwh",
    "total_charging_cost",
    "avg_energy_price",
    "avg_charging_price",
    "estimated_savings",
    "charging_hours",
    "connected_hours",
    "max_power_kw",
    "charging_sessions",
    "avg_charging_power_kw",
)

MONTH_KEY_PATTERN = r"^\d{4}-\d{2}$"

PERIOD_LABELS = {
    "last_24h": "Last 24 hours",
    "last_7d": "Last 7 days",
    "last_30d": "Last 30 days",
    "month_to_date": "Month to date",
}


def _day_overlap_fraction(
    window_start: datetime,
    window_end: datetime,
    day_start: datetime,
    day_end: datetime,
) -> float:
    """Return the fraction of a local calendar day covered by [window_start, window_end)."""
    overlap_start = max(window_start, day_start)
    overlap_end = min(window_end, day_end)
    day_seconds = (day_end - day_start).total_seconds()
    if day_seconds <= 0:
        return 0.0
    overlap_seconds = max(0.0, (overlap_end - overlap_start).total_seconds())
    return overlap_seconds / day_seconds


def _prorate_daily_bucket(bucket: Dict[str, Any], fraction: float) -> Dict[str, Any]:
    """Time-prorate additive daily rollup fields for a partial-day sub-window.

    ``max_power_kw``, ``price_min``, and ``price_max`` are kept as-is (not scaled).
    ``charging_sessions`` uses ``round(sessions * fraction)`` so sparse sessions
    are not inflated to a full count for tiny overlaps.
    """
    if fraction <= 0:
        return _combine_buckets([])
    if fraction >= 1.0:
        return _combine_buckets([bucket])

    prorated = _combine_buckets([])
    prorated["charging_energy_kwh"] = float(bucket.get("charging_energy_kwh", 0.0)) * fraction
    prorated["charging_cost"] = float(bucket.get("charging_cost", 0.0)) * fraction
    prorated["price_sum"] = float(bucket.get("price_sum", 0.0)) * fraction
    prorated["price_samples"] = int(round(int(bucket.get("price_samples", 0)) * fraction))
    prorated["charging_price_sum"] = float(bucket.get("charging_price_sum", 0.0)) * fraction
    prorated["charging_price_samples"] = int(
        round(int(bucket.get("charging_price_samples", 0)) * fraction)
    )
    prorated["charging_hours"] = float(bucket.get("charging_hours", 0.0)) * fraction
    prorated["connected_hours"] = float(bucket.get("connected_hours", 0.0)) * fraction
    prorated["max_power_kw"] = float(bucket.get("max_power_kw", 0.0))
    prorated["charging_sessions"] = round(int(bucket.get("charging_sessions", 0)) * fraction)
    prorated["price_min"] = bucket.get("price_min")
    prorated["price_max"] = bucket.get("price_max")
    return prorated


def parse_ts(value: Any) -> Optional[datetime]:
    """Parse an ISO timestamp, coercing naive values to UTC."""
    return parse_iso_timestamp(value)


def local_date_str(dt: datetime) -> str:
    """Return YYYY-MM-DD in the timestamp's local timezone."""
    return dt.astimezone().date().isoformat()


def interval_hours(
    prev_ts: Optional[datetime],
    curr_ts: datetime,
    default_dt_s: float,
) -> float:
    """Duration between two history points in hours."""
    if prev_ts is None:
        return max(default_dt_s, 1.0) / 3600.0
    delta = (curr_ts - prev_ts).total_seconds()
    if delta <= 0:
        return max(default_dt_s, 1.0) / 3600.0
    # Guard against long gaps (HA offline) — cap at one full interval.
    return min(delta, max(default_dt_s, 1.0)) / 3600.0


def accumulate_interval(
    bucket: Dict[str, Any],
    *,
    power_kw: float,
    price: Optional[float],
    connected: bool,
    dt_h: float,
    charge_efficiency: float,
    session_start: bool = False,
) -> None:
    """Add one interval's contribution to a daily rollup bucket."""
    if session_start:
        bucket["charging_sessions"] = int(bucket.get("charging_sessions", 0)) + 1

    if connected:
        bucket["connected_hours"] = float(bucket.get("connected_hours", 0.0)) + dt_h

    if price is not None:
        bucket["price_sum"] = float(bucket.get("price_sum", 0.0)) + price
        bucket["price_samples"] = int(bucket.get("price_samples", 0)) + 1
        current_min = bucket.get("price_min")
        current_max = bucket.get("price_max")
        bucket["price_min"] = price if current_min is None else min(float(current_min), price)
        bucket["price_max"] = price if current_max is None else max(float(current_max), price)

    if power_kw <= 0.001:
        return

    energy_kwh = power_kw * dt_h * charge_efficiency
    bucket["charging_energy_kwh"] = float(bucket.get("charging_energy_kwh", 0.0)) + energy_kwh
    bucket["charging_hours"] = float(bucket.get("charging_hours", 0.0)) + dt_h
    bucket["max_power_kw"] = max(float(bucket.get("max_power_kw", 0.0)), power_kw)

    if price is not None:
        interval_cost = power_kw * dt_h * price
        bucket["charging_cost"] = float(bucket.get("charging_cost", 0.0)) + interval_cost
        bucket["charging_price_sum"] = float(bucket.get("charging_price_sum", 0.0)) + price
        bucket["charging_price_samples"] = int(bucket.get("charging_price_samples", 0)) + 1


def rollup_history_to_daily(
    history: List[Dict[str, Any]],
    *,
    charge_efficiency: float,
    default_dt_s: float,
    exclude_dates: Optional[set[str]] = None,
) -> Dict[str, Dict[str, Any]]:
    """Build daily rollup buckets from consecutive history points."""
    exclude_dates = exclude_dates or set()
    daily: Dict[str, Dict[str, Any]] = {}
    prev: Optional[Dict[str, Any]] = None

    for point in history:
        if not isinstance(point, dict):
            continue
        ts = parse_ts(point.get("t"))
        if ts is None:
            continue
        date_str = local_date_str(ts)
        if date_str in exclude_dates:
            prev = point
            continue

        dt_h = interval_hours(
            parse_ts(prev.get("t")) if prev else None,
            ts,
            default_dt_s,
        )
        power = float(point.get("power", 0.0))
        price_raw = point.get("price")
        price = float(price_raw) if price_raw is not None else None
        connected = bool(point.get("car_connected", False))

        session_start = False
        if prev is not None:
            prev_connected = bool(prev.get("car_connected", False))
            session_start = connected and not prev_connected

        bucket = daily.setdefault(date_str, empty_daily_bucket(date_str))
        accumulate_interval(
            bucket,
            power_kw=power,
            price=price,
            connected=connected,
            dt_h=dt_h,
            charge_efficiency=charge_efficiency,
            session_start=session_start,
        )
        prev = point

    return daily


def merge_daily_rollups(
    base: Dict[str, Dict[str, Any]],
    updates: Dict[str, Dict[str, Any]],
) -> Dict[str, Dict[str, Any]]:
    """Merge rollup dictionaries, with ``updates`` replacing same-date entries."""
    merged = dict(base)
    merged.update(updates)
    return merged


def _empty_period_stats(
    period: str,
    start: datetime,
    end: datetime,
    *,
    label: Optional[str] = None,
) -> Dict[str, Any]:
    return {
        "period": period,
        "label": label or PERIOD_LABELS.get(period, period),
        "start": start.isoformat(),
        "end": end.isoformat(),
        "total_charging_energy_kwh": 0.0,
        "total_charging_cost": 0.0,
        "avg_energy_price": None,
        "avg_charging_price": None,
        "estimated_savings": None,
        "charging_hours": 0.0,
        "connected_hours": 0.0,
        "max_power_kw": 0.0,
        "charging_sessions": 0,
        "price_min": None,
        "price_max": None,
        "avg_charging_power_kw": None,
    }


def _combine_buckets(buckets: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Sum multiple daily buckets into one aggregate."""
    totals = {
        "charging_energy_kwh": 0.0,
        "charging_cost": 0.0,
        "price_sum": 0.0,
        "price_samples": 0,
        "charging_price_sum": 0.0,
        "charging_price_samples": 0,
        "charging_hours": 0.0,
        "connected_hours": 0.0,
        "max_power_kw": 0.0,
        "charging_sessions": 0,
        "price_min": None,
        "price_max": None,
    }
    for bucket in buckets:
        totals["charging_energy_kwh"] += float(bucket.get("charging_energy_kwh", 0.0))
        totals["charging_cost"] += float(bucket.get("charging_cost", 0.0))
        totals["price_sum"] += float(bucket.get("price_sum", 0.0))
        totals["price_samples"] += int(bucket.get("price_samples", 0))
        totals["charging_price_sum"] += float(bucket.get("charging_price_sum", 0.0))
        totals["charging_price_samples"] += int(bucket.get("charging_price_samples", 0))
        totals["charging_hours"] += float(bucket.get("charging_hours", 0.0))
        totals["connected_hours"] += float(bucket.get("connected_hours", 0.0))
        totals["max_power_kw"] = max(totals["max_power_kw"], float(bucket.get("max_power_kw", 0.0)))
        totals["charging_sessions"] += int(bucket.get("charging_sessions", 0))
        bmin = bucket.get("price_min")
        bmax = bucket.get("price_max")
        if bmin is not None:
            totals["price_min"] = bmin if totals["price_min"] is None else min(float(totals["price_min"]), float(bmin))
        if bmax is not None:
            totals["price_max"] = bmax if totals["price_max"] is None else max(float(totals["price_max"]), float(bmax))
    return totals


def _finalize_period_stats(
    period: str,
    start: datetime,
    end: datetime,
    totals: Dict[str, Any],
    *,
    label: Optional[str] = None,
) -> Dict[str, Any]:
    stats = _empty_period_stats(period, start, end, label=label)
    energy = totals["charging_energy_kwh"]
    cost = totals["charging_cost"]
    stats["total_charging_energy_kwh"] = round(energy, 3)
    stats["total_charging_cost"] = round(cost, 4)
    stats["charging_hours"] = round(totals["charging_hours"], 2)
    stats["connected_hours"] = round(totals["connected_hours"], 2)
    stats["max_power_kw"] = round(totals["max_power_kw"], 2)
    stats["charging_sessions"] = totals["charging_sessions"]
    stats["price_min"] = (
        round(float(totals["price_min"]), 4) if totals["price_min"] is not None else None
    )
    stats["price_max"] = (
        round(float(totals["price_max"]), 4) if totals["price_max"] is not None else None
    )

    if totals["price_samples"] > 0:
        stats["avg_energy_price"] = round(totals["price_sum"] / totals["price_samples"], 4)
    if energy > 0.0001:
        stats["avg_charging_price"] = round(cost / energy, 4)
    elif totals["charging_price_samples"] > 0:
        stats["avg_charging_price"] = round(
            totals["charging_price_sum"] / totals["charging_price_samples"], 4
        )

    if stats["avg_energy_price"] is not None and energy > 0.0001:
        stats["estimated_savings"] = round(
            max(0.0, energy * stats["avg_energy_price"] - cost), 4
        )

    if totals["charging_hours"] > 0.0001:
        stats["avg_charging_power_kw"] = round(energy / totals["charging_hours"], 2)

    return stats


def rollup_history_for_period(
    history: List[Dict[str, Any]],
    *,
    start: datetime,
    end: datetime,
    charge_efficiency: float,
    default_dt_s: float,
) -> Dict[str, Any]:
    """Aggregate history points that fall within [start, end)."""
    filtered: List[Dict[str, Any]] = []
    for point in history:
        ts = parse_ts(point.get("t"))
        if ts is None:
            continue
        if start <= ts < end:
            filtered.append(point)

    if not filtered:
        return _combine_buckets([])

    # Seed with the point immediately before the window so the first interval
    # duration is measured correctly.
    seed: Optional[Dict[str, Any]] = None
    for point in history:
        ts = parse_ts(point.get("t"))
        if ts is not None and ts < start:
            seed = point

    series = ([seed] if seed else []) + filtered
    daily = rollup_history_to_daily(
        series,
        charge_efficiency=charge_efficiency,
        default_dt_s=default_dt_s,
    )
    return _combine_buckets(list(daily.values()))


def month_key(year: int, month: int) -> str:
    """Return a YYYY-MM key for calendar month selection."""
    return f"{year:04d}-{month:02d}"


def parse_month_key(key: str) -> Tuple[int, int]:
    """Parse a YYYY-MM key into (year, month)."""
    year_str, month_str = key.split("-", 1)
    return int(year_str), int(month_str)


def month_bounds(year: int, month: int, *, now: Optional[datetime] = None) -> Tuple[datetime, datetime]:
    """Return [start, end) for a calendar month in local time."""
    anchor = (now or datetime.now(timezone.utc)).astimezone()
    tz = anchor.tzinfo
    month_start = anchor.replace(
        year=year, month=month, day=1, hour=0, minute=0, second=0, microsecond=0,
    )
    if month == 12:
        month_end = month_start.replace(year=year + 1, month=1)
    else:
        month_end = month_start.replace(month=month + 1)
    if tz is not None:
        month_start = month_start.replace(tzinfo=tz)
        month_end = month_end.replace(tzinfo=tz)
    return month_start, month_end


def period_bounds(period: str, now: datetime) -> Tuple[datetime, datetime]:
    """Return [start, end) for a named rolling statistics period in local time."""
    local_now = now.astimezone()
    if period == "last_24h":
        return local_now - timedelta(hours=24), local_now
    if period == "last_7d":
        return local_now - timedelta(days=7), local_now
    if period == "last_30d":
        return local_now - timedelta(days=30), local_now

    month_start = local_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if period == "month_to_date":
        return month_start, local_now

    raise ValueError(f"Unknown period: {period}")


def _dates_in_range(start: datetime, end: datetime) -> List[str]:
  """Inclusive local dates touched by [start, end)."""
  current = start.astimezone().date()
  last = (end - timedelta(seconds=1)).astimezone().date()
  dates: List[str] = []
  while current <= last:
      dates.append(current.isoformat())
      current += timedelta(days=1)
  return dates


def _history_overlaps_window(
    history: List[Dict[str, Any]],
    window_start: datetime,
    window_end: datetime,
) -> bool:
    history_start = parse_ts(history[0].get("t")) if history else None
    history_end = parse_ts(history[-1].get("t")) if history else None
    return (
        history_start is not None
        and history_end is not None
        and window_start <= history_end
        and window_end >= history_start
    )


def _aggregate_window(
    *,
    history: List[Dict[str, Any]],
    daily_rollups: Dict[str, Dict[str, Any]],
    date_str: str,
    today_str: str,
    window_start: datetime,
    window_end: datetime,
    day_start: datetime,
    day_end: datetime,
    charge_efficiency: float,
    default_dt_s: float,
) -> Optional[Dict[str, Any]]:
    """Aggregate one local day's sub-window within a statistics period."""
    is_full_day = window_start <= day_start and window_end >= day_end
    has_history = _history_overlaps_window(history, window_start, window_end)

    if date_str == today_str or not is_full_day:
        if has_history:
            return rollup_history_for_period(
                history,
                start=window_start,
                end=window_end,
                charge_efficiency=charge_efficiency,
                default_dt_s=default_dt_s,
            )
        if date_str in daily_rollups:
            fraction = _day_overlap_fraction(
                window_start, window_end, day_start, day_end,
            )
            if fraction > 0:
                return _prorate_daily_bucket(daily_rollups[date_str], fraction)
        return None

    if date_str in daily_rollups:
        return _combine_buckets([daily_rollups[date_str]])

    if has_history:
        return rollup_history_for_period(
            history,
            start=window_start,
            end=window_end,
            charge_efficiency=charge_efficiency,
            default_dt_s=default_dt_s,
        )
    return None


def compute_stats_for_range(
    *,
    period_key: str,
    label: str,
    start: datetime,
    end: datetime,
    now: datetime,
    history: List[Dict[str, Any]],
    daily_rollups: Dict[str, Dict[str, Any]],
    charge_efficiency: float,
    default_dt_s: float,
) -> Dict[str, Any]:
    """Compute statistics for an arbitrary [start, end) window."""
    totals = _combine_buckets([])
    today_str = local_date_str(now)
    tz = now.astimezone().tzinfo

    for date_str in _dates_in_range(start, end):
        day_start = datetime.fromisoformat(f"{date_str}T00:00:00").replace(tzinfo=tz)
        day_end = day_start + timedelta(days=1)
        window_start = max(start, day_start)
        window_end = min(end, day_end)

        day_totals = _aggregate_window(
            history=history,
            daily_rollups=daily_rollups,
            date_str=date_str,
            today_str=today_str,
            window_start=window_start,
            window_end=window_end,
            day_start=day_start,
            day_end=day_end,
            charge_efficiency=charge_efficiency,
            default_dt_s=default_dt_s,
        )
        if day_totals is None:
            continue
        totals = _combine_buckets([totals, day_totals])

    stats = _finalize_period_stats(period_key, start, end, totals, label=label)
    return stats


def compute_period_stats(
    period: str,
    *,
    now: datetime,
    history: List[Dict[str, Any]],
    daily_rollups: Dict[str, Dict[str, Any]],
    charge_efficiency: float,
    default_dt_s: float,
) -> Dict[str, Any]:
    """Compute statistics for one named rolling period."""
    start, end = period_bounds(period, now)
    return compute_stats_for_range(
        period_key=period,
        label=PERIOD_LABELS[period],
        start=start,
        end=end,
        now=now,
        history=history,
        daily_rollups=daily_rollups,
        charge_efficiency=charge_efficiency,
        default_dt_s=default_dt_s,
    )


def _month_has_activity(bucket: Dict[str, Any]) -> bool:
    return (
        float(bucket.get("charging_energy_kwh", 0.0)) > 0.0001
        or float(bucket.get("connected_hours", 0.0)) > 0.0001
        or int(bucket.get("charging_sessions", 0)) > 0
    )


def list_available_months(
    daily_rollups: Dict[str, Dict[str, Any]],
    *,
    now: datetime,
) -> List[str]:
    """Return YYYY-MM keys for months that have persisted charging activity."""
    months: set[str] = set()
    for date_str, bucket in daily_rollups.items():
        if not _month_has_activity(bucket):
            continue
        months.add(date_str[:7])

    today = local_date_str(now)
    if today in daily_rollups and _month_has_activity(daily_rollups[today]):
        months.add(today[:7])

    return sorted(months, reverse=True)


def format_month_label(year: int, month: int) -> str:
    """Human-readable month label in the user's locale via strftime pattern."""
    anchor = datetime(year, month, 1, tzinfo=timezone.utc)
    return anchor.strftime("%B %Y")


def compute_calendar_month_stats(
    month: str,
    *,
    now: datetime,
    history: List[Dict[str, Any]],
    daily_rollups: Dict[str, Dict[str, Any]],
    charge_efficiency: float,
    default_dt_s: float,
) -> Dict[str, Any]:
    """Compute statistics for one calendar month (YYYY-MM)."""
    year, month_num = parse_month_key(month)
    start, end = month_bounds(year, month_num, now=now)
    local_now = now.astimezone()
    if start.year == local_now.year and start.month == local_now.month:
        end = local_now
    return compute_stats_for_range(
        period_key=month,
        label=format_month_label(year, month_num),
        start=start,
        end=end,
        now=now,
        history=history,
        daily_rollups=daily_rollups,
        charge_efficiency=charge_efficiency,
        default_dt_s=default_dt_s,
    )


def monthly_bucket_to_period_stats(
    month: str,
    bucket: Dict[str, Any],
    *,
    now: datetime,
) -> Dict[str, Any]:
    """Convert a persisted monthly rollup bucket to panel ``period_stats`` shape."""
    year, month_num = parse_month_key(month)
    start, end = month_bounds(year, month_num, now=now)
    local_now = now.astimezone()
    if start.year == local_now.year and start.month == local_now.month:
        end = local_now
    totals = _combine_buckets([bucket])
    return _finalize_period_stats(
        month,
        start,
        end,
        totals,
        label=format_month_label(year, month_num),
    )


def list_years_from_monthly(monthly_rollups: Dict[str, Dict[str, Any]]) -> List[int]:
    """Return years with any monthly data, newest first."""
    years = {int(key[:4]) for key in monthly_rollups if _month_has_activity(monthly_rollups[key])}
    return sorted(years, reverse=True)


def build_months_by_year(
    monthly_rollups: Dict[str, Dict[str, Any]],
    *,
    now: datetime,
) -> Dict[str, Dict[str, Optional[Dict[str, Any]]]]:
    """Build a full 12-month grid per year for the statistics year view."""
    years = list_years_from_monthly(monthly_rollups)
    result: Dict[str, Dict[str, Optional[Dict[str, Any]]]] = {}
    for year in years:
        year_key = str(year)
        result[year_key] = {}
        for month_num in range(1, 13):
            month = month_key(year, month_num)
            bucket = monthly_rollups.get(month)
            if bucket is not None and _month_has_activity(bucket):
                result[year_key][month] = monthly_bucket_to_period_stats(
                    month, bucket, now=now,
                )
            else:
                result[year_key][month] = None
    return result


def build_daily_series_for_month(
    month: str,
    daily_rollups: Dict[str, Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Daily charging breakdown for one calendar month from persisted daily buckets."""
    series: List[Dict[str, Any]] = []
    for date_str in sorted(d for d in daily_rollups if d.startswith(f"{month}-")):
        bucket = daily_rollups[date_str]
        samples = int(bucket.get("price_samples", 0))
        avg_price = None
        if samples > 0:
            avg_price = round(float(bucket.get("price_sum", 0.0)) / samples, 4)
        series.append({
            "date": date_str,
            "charging_energy_kwh": round(float(bucket.get("charging_energy_kwh", 0.0)), 3),
            "charging_cost": round(float(bucket.get("charging_cost", 0.0)), 4),
            "avg_price": avg_price,
        })
    return series


def _metric_delta(base: Any, current: Any) -> Dict[str, Optional[float]]:
    if base is None or current is None:
        return {"abs": None, "pct": None}
    try:
        base_val = float(base)
        current_val = float(current)
    except (TypeError, ValueError):
        return {"abs": None, "pct": None}
    abs_delta = current_val - base_val
    pct = None if base_val == 0 else (abs_delta / base_val) * 100.0
    return {"abs": round(abs_delta, 4), "pct": round(pct, 4) if pct is not None else None}


def validate_month_keys(months: List[str]) -> List[str]:
    """Validate and return unique YYYY-MM month keys (order preserved)."""
    if len(months) < 2:
        raise ValueError("At least two months are required")
    seen: set[str] = set()
    validated: List[str] = []
    pattern = re.compile(MONTH_KEY_PATTERN)
    for raw in months:
        if not isinstance(raw, str) or not pattern.match(raw):
            raise ValueError(f"Invalid month key: {raw!r}")
        year_str, month_str = raw.split("-", 1)
        month_num = int(month_str)
        if month_num < 1 or month_num > 12:
            raise ValueError(f"Invalid month key: {raw!r}")
        if raw not in seen:
            seen.add(raw)
            validated.append(raw)
    if len(validated) < 2:
        raise ValueError("At least two distinct months are required")
    return validated


def compute_month_comparison(
    months: List[str],
    *,
    now: datetime,
    daily_rollups: Dict[str, Dict[str, Any]],
    monthly_rollups: Dict[str, Dict[str, Any]],
) -> Dict[str, Any]:
    """Compare consecutive calendar months for the panel month-comparison view."""
    validated = validate_month_keys(months)
    sorted_months = sorted(validated)

    stats: Dict[str, Dict[str, Any]] = {}
    for month in sorted_months:
        bucket = monthly_rollups.get(month)
        if bucket is not None and _month_has_activity(bucket):
            month_stats = monthly_bucket_to_period_stats(month, bucket, now=now)
        else:
            year, month_num = parse_month_key(month)
            start, end = month_bounds(year, month_num, now=now)
            month_stats = _empty_period_stats(
                month,
                start,
                end,
                label=format_month_label(year, month_num),
            )
        month_stats["daily_series"] = build_daily_series_for_month(month, daily_rollups)
        stats[month] = month_stats

    deltas: Dict[str, Dict[str, Dict[str, Optional[float]]]] = {}
    for idx in range(1, len(sorted_months)):
        prev_month = sorted_months[idx - 1]
        curr_month = sorted_months[idx]
        delta_key = f"{curr_month}_vs_{prev_month}"
        deltas[delta_key] = {
            metric: _metric_delta(stats[prev_month].get(metric), stats[curr_month].get(metric))
            for metric in COMPARISON_DELTA_METRICS
        }

    return {
        "months": sorted_months,
        "stats": stats,
        "deltas": deltas,
    }


def estimate_daily_savings(
    *,
    now: datetime,
    has_price_entity: bool,
    power_forecast: List[float],
    price_forecast: List[float],
    session_energy_kwh: float,
    session_cost: float,
    update_interval_s: float,
    plan_start: Any = None,
) -> Optional[float]:
    """Estimate savings vs charging the same energy at today's average forecast price.

    Mirrors the panel's ``computeDailySavings()`` so Overview and Statistics agree.
    Returns ``None`` when price data is unavailable, ``0`` when there is no energy
    today but prices exist, and a non-negative float otherwise.
    """
    if not has_price_entity:
        return None
    if not power_forecast or not price_forecast:
        return None

    dt_seconds = float(update_interval_s) if update_interval_s > 0 else 1800.0
    dt_hours = dt_seconds / 3600.0
    dt_ms = dt_seconds * 1000.0

    anchor = parse_ts(plan_start) if plan_start else None
    anchor_ms = anchor.timestamp() * 1000.0 if anchor is not None else now.timestamp() * 1000.0

    local_now = now.astimezone()
    end_ms = (
        local_now.replace(hour=0, minute=0, second=0, microsecond=0)
        + timedelta(days=1)
    ).timestamp() * 1000.0

    planned_energy = 0.0
    planned_cost = 0.0
    today_prices: List[float] = []

    for i, power_raw in enumerate(power_forecast):
        slot_start = anchor_ms + i * dt_ms
        if slot_start >= end_ms:
            break

        price_raw = price_forecast[i] if i < len(price_forecast) else None
        try:
            price = float(price_raw) if price_raw is not None else None
        except (TypeError, ValueError):
            price = None
        if price is not None:
            today_prices.append(price)

        try:
            power = float(power_raw)
        except (TypeError, ValueError):
            continue
        if power <= 0:
            continue
        energy = power * dt_hours
        planned_energy += energy
        if price is not None:
            planned_cost += energy * price

    session_energy = max(0.0, float(session_energy_kwh or 0.0))
    session_cost_val = max(0.0, float(session_cost or 0.0))
    total_energy = session_energy + planned_energy
    total_cost = session_cost_val + planned_cost

    avg_price: Optional[float] = None
    if today_prices:
        avg_price = sum(today_prices) / len(today_prices)
    elif price_forecast:
        valid = []
        for raw in price_forecast:
            try:
                valid.append(float(raw))
            except (TypeError, ValueError):
                continue
        if valid:
            avg_price = sum(valid) / len(valid)

    if avg_price is None:
        return None
    if total_energy <= 0.001:
        return 0.0
    return round(max(0.0, total_energy * avg_price - total_cost), 4)


def compute_all_period_stats(
    *,
    now: datetime,
    history: List[Dict[str, Any]],
    daily_rollups: Dict[str, Dict[str, Any]],
    monthly_rollups: Dict[str, Dict[str, Any]],
    charge_efficiency: float,
    default_dt_s: float,
    currency: str,
    has_price_entity: bool,
) -> Dict[str, Any]:
    """Build the full statistics payload for the panel."""
    periods = {
        key: compute_period_stats(
            key,
            now=now,
            history=history,
            daily_rollups=daily_rollups,
            charge_efficiency=charge_efficiency,
            default_dt_s=default_dt_s,
        )
        for key in ROLLING_PERIOD_KEYS
    }
    available_months = list_available_months(daily_rollups, now=now)
    calendar_months = {
        month: compute_calendar_month_stats(
            month,
            now=now,
            history=history,
            daily_rollups=daily_rollups,
            charge_efficiency=charge_efficiency,
            default_dt_s=default_dt_s,
        )
        for month in available_months
    }
    current_month = local_date_str(now)[:7]
    years = list_years_from_monthly(monthly_rollups)
    months_by_year = build_months_by_year(monthly_rollups, now=now)
    return {
        "generated_at": now.isoformat(),
        "currency": currency,
        "has_price_entity": has_price_entity,
        "periods": periods,
        "available_months": available_months,
        "calendar_months": calendar_months,
        "default_period": "last_7d",
        "years": years,
        "current_month": current_month,
        "months_by_year": months_by_year,
    }
