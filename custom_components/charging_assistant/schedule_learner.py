"""Self-learning weekly schedule model.

Learns ``p_away(slot) = P(car not plugged in | time-of-week)`` from the
presence event log and converts the learned probabilities into suggested
schedule entries (away windows + departures) in the normal schedule format.

The classifier is a recency-weighted, kernel-smoothed empirical estimate on
the locked 15-minute weekly grid (00:00, 00:15, 00:30, ... — 7 x 96 = 672
slots, non-configurable): a Gaussian-process-flavoured non-parametric model
rather than a parametric neural net. It is dependency-free (numpy only),
trains in milliseconds, cannot diverge, and yields calibrated probabilities
with only a few weeks of data. The kernel bandwidth is re-fitted on every
(nightly) training run by leave-one-week-out cross-validation, so the model
tracks schedule dynamics over time.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np

from .const import (
    DEFAULT_TARGET_SOC,
    LEARNING_AWAY_THRESHOLD,
    LEARNING_BANDWIDTHS_HOURS,
    LEARNING_MERGE_GAP_SLOTS,
    LEARNING_MIN_BLOCK_SLOTS,
    LEARNING_MIN_COVERAGE,
    LEARNING_MIN_DAYS,
    LEARNING_PRIOR_WEIGHT,
    LEARNING_RECENCY_HALF_LIFE_DAYS,
    PRESENCE_MAX_GAP_S,
    PRESENCE_RETENTION_DAYS,
    PRESENCE_SLOT_MINUTES,
    PRESENCE_SLOTS_PER_DAY,
    PRESENCE_SLOTS_PER_WEEK,
    SCHEDULE_TYPE_AWAY,
    SCHEDULE_TYPE_DEPARTURE,
)
from .time_utils import parse_iso_timestamp

# Bump when the model layout changes (v2: grid locked to 15-min slots);
# persisted models with another version are retrained at startup.
MODEL_VERSION = 2

STATUS_NO_DATA = "no_data"
STATUS_COLLECTING = "collecting"
STATUS_READY = "ready"


def _coerce_aware(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


# ---------------------------------------------------------------------------
# Dataset reconstruction — week-length batches on the locked 15-min grid
# ---------------------------------------------------------------------------

def build_weekly_dataset(
    events: Sequence[Dict[str, Any]],
    now: datetime,
    *,
    retention_days: int = PRESENCE_RETENTION_DAYS,
    max_gap_s: float = PRESENCE_MAX_GAP_S,
) -> Dict[str, np.ndarray]:
    """Reconstruct quarter-hour slot labels from the presence event log.

    Returns parallel arrays over *observed* slots only:
      ``slot``     — slot-of-week index 0..671 (local wall-clock time)
      ``away``     — 1.0 when the car was not plugged in
      ``age_days`` — age of the slot midpoint relative to ``now``
      ``week``     — week batch index (0 = most recent week)

    A slot is observed when the most recent event at its midpoint is at most
    ``max_gap_s`` old; longer gaps (HA offline) are left out entirely.
    """
    now = _coerce_aware(now)
    empty = {
        "slot": np.zeros(0, dtype=int),
        "away": np.zeros(0),
        "age_days": np.zeros(0),
        "week": np.zeros(0, dtype=int),
    }

    parsed: List[Tuple[float, bool]] = []
    for event in events or []:
        ts = parse_iso_timestamp(event.get("t") if isinstance(event, dict) else None)
        if ts is None:
            continue
        parsed.append((ts.timestamp(), bool(event.get("connected", False))))
    if not parsed:
        return empty
    parsed.sort(key=lambda item: item[0])
    ev_ts = np.array([item[0] for item in parsed])
    ev_connected = np.array([item[1] for item in parsed], dtype=bool)

    # Walk quarter-hour slots backwards from "now" in local wall-clock time so
    # slot-of-week indices line up with the user's clock (and the MPC grid).
    grid_end = now.replace(
        minute=(now.minute // PRESENCE_SLOT_MINUTES) * PRESENCE_SLOT_MINUTES,
        second=0,
        microsecond=0,
    )
    start_limit = max(
        float(ev_ts[0]),
        (now - timedelta(days=retention_days)).timestamp(),
    )
    half_slot_s = PRESENCE_SLOT_MINUTES * 60 / 2.0
    now_ts = now.timestamp()

    slots: List[int] = []
    aways: List[float] = []
    ages: List[float] = []
    weeks: List[int] = []
    max_slots = retention_days * PRESENCE_SLOTS_PER_DAY + 2
    for i in range(max_slots):
        slot_start = grid_end - timedelta(minutes=PRESENCE_SLOT_MINUTES * (i + 1))
        mid_ts = slot_start.timestamp() + half_slot_s
        if mid_ts < start_limit or mid_ts > now_ts:
            if mid_ts < start_limit:
                break
            continue
        idx = int(np.searchsorted(ev_ts, mid_ts, side="right")) - 1
        if idx < 0 or mid_ts - ev_ts[idx] > max_gap_s:
            continue
        slot_of_week = (
            slot_start.weekday() * PRESENCE_SLOTS_PER_DAY
            + slot_start.hour * (60 // PRESENCE_SLOT_MINUTES)
            + slot_start.minute // PRESENCE_SLOT_MINUTES
        )
        age = (now_ts - mid_ts) / 86400.0
        slots.append(slot_of_week)
        aways.append(0.0 if ev_connected[idx] else 1.0)
        ages.append(age)
        weeks.append(int(age // 7.0))

    if not slots:
        return empty
    return {
        "slot": np.array(slots, dtype=int),
        "away": np.array(aways),
        "age_days": np.array(ages),
        "week": np.array(weeks, dtype=int),
    }


# ---------------------------------------------------------------------------
# Kernel classifier
# ---------------------------------------------------------------------------

def _kernel_matrix(bandwidth_hours: float) -> np.ndarray:
    """Periodic Gaussian kernel between all weekly slot pairs."""
    idx = np.arange(PRESENCE_SLOTS_PER_WEEK)
    diff = np.abs(idx[:, None] - idx[None, :]).astype(float)
    diff = np.minimum(diff, PRESENCE_SLOTS_PER_WEEK - diff)
    dist_hours = diff * (PRESENCE_SLOT_MINUTES / 60.0)
    return np.exp(-0.5 * (dist_hours / bandwidth_hours) ** 2)


def _aggregate_by_slot_week(
    dataset: Dict[str, np.ndarray],
    half_life_days: float,
) -> Tuple[np.ndarray, np.ndarray]:
    """Aggregate observations into per-(slot, week) weight/label matrices."""
    n_weeks = int(dataset["week"].max()) + 1
    weight = np.zeros((PRESENCE_SLOTS_PER_WEEK, n_weeks))
    weighted_away = np.zeros((PRESENCE_SLOTS_PER_WEEK, n_weeks))
    recency = 0.5 ** (dataset["age_days"] / half_life_days)
    np.add.at(weight, (dataset["slot"], dataset["week"]), recency)
    np.add.at(weighted_away, (dataset["slot"], dataset["week"]), recency * dataset["away"])
    return weight, weighted_away


def _predict(
    kernel: np.ndarray,
    weight_per_slot: np.ndarray,
    weighted_away_per_slot: np.ndarray,
    prior_weight: float,
) -> np.ndarray:
    numerator = kernel @ weighted_away_per_slot + prior_weight * 0.5
    denominator = kernel @ weight_per_slot + prior_weight
    return numerator / denominator


def _select_bandwidth(
    weight: np.ndarray,
    weighted_away: np.ndarray,
    bandwidths: Sequence[float],
    prior_weight: float,
) -> float:
    """Pick the kernel bandwidth by leave-one-week-out log-loss.

    The loss is class-balanced (mean of the per-class mean log-losses):
    away slots are usually a small minority of the week, and an aggregate
    loss would let the home majority reward over-smoothing that blurs the
    edges of short or overnight away windows.
    """
    n_weeks = weight.shape[1]
    default = bandwidths[len(bandwidths) // 2]
    if n_weeks < 2:
        return float(default)

    weight_total = weight.sum(axis=1)
    away_total = weighted_away.sum(axis=1)
    best_bw = float(default)
    best_loss = np.inf
    for bandwidth in bandwidths:
        kernel = _kernel_matrix(bandwidth)
        loss_away = loss_home = 0.0
        weight_away = weight_home = 0.0
        for wk in range(n_weeks):
            held_weight = weight[:, wk]
            mask = held_weight > 0
            if not mask.any():
                continue
            p = _predict(
                kernel,
                weight_total - held_weight,
                away_total - weighted_away[:, wk],
                prior_weight,
            )
            y = weighted_away[mask, wk] / held_weight[mask]
            p_clipped = np.clip(p[mask], 1e-6, 1.0 - 1e-6)
            w = held_weight[mask]
            loss_away += -float(np.sum(w * y * np.log(p_clipped)))
            loss_home += -float(np.sum(w * (1.0 - y) * np.log(1.0 - p_clipped)))
            weight_away += float(np.sum(w * y))
            weight_home += float(np.sum(w * (1.0 - y)))

        parts = []
        if weight_away > 0:
            parts.append(loss_away / weight_away)
        if weight_home > 0:
            parts.append(loss_home / weight_home)
        if not parts:
            continue
        balanced = sum(parts) / len(parts)
        if balanced < best_loss:
            best_loss = balanced
            best_bw = float(bandwidth)
    return best_bw


def train_model(
    events: Sequence[Dict[str, Any]],
    now: datetime,
    *,
    min_days: float = LEARNING_MIN_DAYS,
    min_coverage: float = LEARNING_MIN_COVERAGE,
    half_life_days: float = LEARNING_RECENCY_HALF_LIFE_DAYS,
    bandwidths: Sequence[float] = LEARNING_BANDWIDTHS_HOURS,
    prior_weight: float = LEARNING_PRIOR_WEIGHT,
) -> Dict[str, Any]:
    """Train the weekly presence model from the raw event log.

    Always returns a model dict; ``ready`` is False (with ``status``
    "no_data"/"collecting") until the log satisfies the readiness gate.
    """
    now = _coerce_aware(now)
    dataset = build_weekly_dataset(events, now)
    num_samples = int(dataset["slot"].size)
    coverage = float(np.unique(dataset["slot"]).size) / PRESENCE_SLOTS_PER_WEEK
    observed_days = float(dataset["age_days"].max()) if num_samples else 0.0

    model: Dict[str, Any] = {
        "version": MODEL_VERSION,
        "trained_at": now.isoformat(),
        "slots_per_day": PRESENCE_SLOTS_PER_DAY,
        "num_samples": num_samples,
        "num_weeks": int(dataset["week"].max()) + 1 if num_samples else 0,
        "coverage": round(coverage, 4),
        "observed_days": round(observed_days, 2),
        "min_days": min_days,
        "min_coverage": min_coverage,
    }
    if num_samples == 0:
        return {**model, "ready": False, "status": STATUS_NO_DATA}
    if observed_days < min_days or coverage < min_coverage:
        return {**model, "ready": False, "status": STATUS_COLLECTING}

    weight, weighted_away = _aggregate_by_slot_week(dataset, half_life_days)
    bandwidth = _select_bandwidth(weight, weighted_away, bandwidths, prior_weight)
    kernel = _kernel_matrix(bandwidth)
    weight_total = weight.sum(axis=1)
    p_away = _predict(kernel, weight_total, weighted_away.sum(axis=1), prior_weight)
    evidence = kernel @ weight_total
    confidence = evidence / (evidence + prior_weight)

    return {
        **model,
        "ready": True,
        "status": STATUS_READY,
        "bandwidth_hours": bandwidth,
        "p_away": [round(float(v), 4) for v in p_away],
        "confidence": [round(float(v), 4) for v in confidence],
    }


# ---------------------------------------------------------------------------
# Turning probabilities into schedule suggestions
# ---------------------------------------------------------------------------

def _circular_runs(mask: np.ndarray) -> List[Tuple[int, int]]:
    """Maximal True runs of a circular boolean array as (start, length)."""
    n = int(mask.size)
    if mask.all():
        return [(0, n)]
    shift = int(np.flatnonzero(~mask)[0])
    rolled = np.roll(mask, -shift)
    runs: List[Tuple[int, int]] = []
    i = 0
    while i < n:
        if rolled[i]:
            j = i
            while j < n and rolled[j]:
                j += 1
            runs.append(((i + shift) % n, j - i))
            i = j
        else:
            i += 1
    return runs


def _merge_runs(runs: List[Tuple[int, int]], max_gap: int) -> List[Tuple[int, int]]:
    """Merge circular runs separated by fewer than ``max_gap`` slots."""
    if len(runs) <= 1:
        return list(runs)
    ordered = sorted(runs)
    merged: List[List[int]] = [list(ordered[0])]
    for start, length in ordered[1:]:
        prev = merged[-1]
        if start - (prev[0] + prev[1]) < max_gap:
            prev[1] = start + length - prev[0]
        else:
            merged.append([start, length])
    if len(merged) > 1:
        first, last = merged[0], merged[-1]
        if (first[0] + PRESENCE_SLOTS_PER_WEEK) - (last[0] + last[1]) < max_gap:
            last[1] = first[0] + PRESENCE_SLOTS_PER_WEEK + first[1] - last[0]
            merged.pop(0)
    return [(start, length) for start, length in merged]


def _slot_hhmm(slot_in_day: int) -> str:
    minutes = (slot_in_day % PRESENCE_SLOTS_PER_DAY) * PRESENCE_SLOT_MINUTES
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def _run_day_segments(start: int, length: int) -> List[Tuple[int, str, str]]:
    """Split a circular weekly run into per-day away windows.

    Windows ending exactly at midnight use the overnight ``start > end``
    convention (``away_end`` "00:00"); full days become "00:00"–"23:59".
    """
    segments: List[Tuple[int, str, str]] = []
    pos = start
    end = start + length
    while pos < end:
        day = (pos // PRESENCE_SLOTS_PER_DAY) % 7
        day_boundary = (pos // PRESENCE_SLOTS_PER_DAY + 1) * PRESENCE_SLOTS_PER_DAY
        seg_end = min(end, day_boundary)
        start_str = _slot_hhmm(pos % PRESENCE_SLOTS_PER_DAY)
        if seg_end == day_boundary:
            if start_str == "00:00":
                end_str = "23:59"
            else:
                end_str = "00:00"
        else:
            end_str = _slot_hhmm(seg_end % PRESENCE_SLOTS_PER_DAY)
        segments.append((day, start_str, end_str))
        pos = seg_end
    return segments


def suggest_schedules(
    model: Optional[Dict[str, Any]],
    *,
    target_soc: float = DEFAULT_TARGET_SOC,
    threshold: float = LEARNING_AWAY_THRESHOLD,
    min_block_slots: int = LEARNING_MIN_BLOCK_SLOTS,
    merge_gap_slots: int = LEARNING_MERGE_GAP_SLOTS,
) -> List[Dict[str, Any]]:
    """Convert the trained model into suggested schedule entries.

    Entries are in the standard schedule dict format (without ids —
    ``validate_schedule`` assigns them on save) so applying a suggestion
    reuses the ordinary save path.
    """
    if not model or not model.get("ready"):
        return []
    p_away = np.asarray(model.get("p_away", []), dtype=float)
    if p_away.size != PRESENCE_SLOTS_PER_WEEK:
        return []
    confidence = np.asarray(
        model.get("confidence", [0.0] * PRESENCE_SLOTS_PER_WEEK), dtype=float
    )

    mask = p_away > threshold
    if not mask.any() or mask.all():
        # Never away (nothing to suggest) or always away (no usable pattern).
        return []

    runs = _merge_runs(_circular_runs(mask), merge_gap_slots)
    runs = [run for run in runs if run[1] >= min_block_slots]
    if not runs:
        return []

    # Group identical windows/times across weekdays into single entries.
    departures: Dict[str, Dict[str, Any]] = {}
    aways: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for start, length in runs:
        run_slots = np.arange(start, start + length) % PRESENCE_SLOTS_PER_WEEK
        run_confidence = float(np.mean(confidence[run_slots]))

        dep_day = (start // PRESENCE_SLOTS_PER_DAY) % 7
        dep_time = _slot_hhmm(start % PRESENCE_SLOTS_PER_DAY)
        dep = departures.setdefault(dep_time, {"days": set(), "confidence": []})
        dep["days"].add(dep_day)
        dep["confidence"].append(run_confidence)

        for day, start_str, end_str in _run_day_segments(start, length):
            away = aways.setdefault(
                (start_str, end_str), {"days": set(), "confidence": []}
            )
            away["days"].add(day)
            away["confidence"].append(run_confidence)

    suggestions: List[Dict[str, Any]] = []
    for dep_time in sorted(departures):
        info = departures[dep_time]
        suggestions.append({
            "type": SCHEDULE_TYPE_DEPARTURE,
            "enabled": True,
            "recurring": True,
            "days": sorted(info["days"]),
            "time": dep_time,
            "target_soc": float(target_soc),
            "source": "learned",
            "confidence": round(float(np.mean(info["confidence"])), 3),
        })
    for window in sorted(aways):
        info = aways[window]
        suggestions.append({
            "type": SCHEDULE_TYPE_AWAY,
            "enabled": True,
            "days": sorted(info["days"]),
            "away_start": window[0],
            "away_end": window[1],
            "source": "learned",
            "confidence": round(float(np.mean(info["confidence"])), 3),
        })
    return suggestions
