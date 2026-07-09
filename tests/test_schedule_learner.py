"""Tests for the self-learning weekly schedule model."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import numpy as np
import pytest

pytestmark = pytest.mark.unit

try:
    from custom_components.charging_assistant.const import (
        PRESENCE_SLOTS_PER_DAY,
        PRESENCE_SLOTS_PER_WEEK,
    )
    from custom_components.charging_assistant.schedule_learner import (
        STATUS_COLLECTING,
        STATUS_NO_DATA,
        STATUS_READY,
        build_weekly_dataset,
        suggest_schedules,
        train_model,
    )
except ImportError:
    pytest.skip(
        "Charging Assistant package not bootstrapped (run full test suite)",
        allow_module_level=True,
    )

# A Wednesday evening, so the most recent week batch is partial.
NOW = datetime(2026, 7, 1, 21, 0, tzinfo=timezone.utc)


def _events_from_pattern(now: datetime, days: int, away_fn, step_min: int = 15):
    """Sample a boolean away(t) pattern into presence events on the 15-min grid."""
    events = []
    t = now - timedelta(days=days)
    while t < now:
        events.append({"t": t.isoformat(), "connected": not away_fn(t)})
        t += timedelta(minutes=step_min)
    return events


def _synthetic_events(
    now: datetime,
    *,
    days: int = 28,
    away_days=(0, 1, 2, 3, 4),
    away_start_h: int = 8,
    away_end_h: int = 16,
    step_min: int = 15,
):
    """Plugged in at home except during a recurring weekday away window."""
    return _events_from_pattern(
        now,
        days,
        lambda t: t.weekday() in away_days and away_start_h <= t.hour < away_end_h,
        step_min=step_min,
    )


def _slot(day: int, hour: int, minute: int = 0) -> int:
    return day * PRESENCE_SLOTS_PER_DAY + hour * 4 + minute // 15


# ---------------------------------------------------------------------------
# Dataset reconstruction
# ---------------------------------------------------------------------------

def test_grid_is_locked_to_quarter_hours():
    """The sample/classifier grid is 15-min, 96/day, 672/week — locked."""
    assert PRESENCE_SLOTS_PER_DAY == 96
    assert PRESENCE_SLOTS_PER_WEEK == 672


def test_build_weekly_dataset_labels_away_slots():
    events = _synthetic_events(NOW, days=7)
    dataset = build_weekly_dataset(events, NOW)
    assert dataset["slot"].size > 600

    # Monday 12:00 slots must be labelled away, Monday 03:00 plugged in.
    away_by_slot = {}
    for slot, away in zip(dataset["slot"], dataset["away"]):
        away_by_slot.setdefault(int(slot), []).append(float(away))
    assert np.mean(away_by_slot[_slot(0, 12)]) == 1.0
    assert np.mean(away_by_slot[_slot(0, 3)]) == 0.0
    assert np.mean(away_by_slot[_slot(5, 12)]) == 0.0


def test_build_weekly_dataset_masks_gaps_as_unknown():
    events = _synthetic_events(NOW, days=7)
    # Drop all events in a 12 h window: those slots must be missing, not
    # extrapolated from the last state before the gap.
    gap_start = NOW - timedelta(days=3)
    gap_end = gap_start + timedelta(hours=12)
    filtered = [
        e for e in events
        if not (gap_start <= datetime.fromisoformat(e["t"]) < gap_end)
    ]
    full = build_weekly_dataset(events, NOW)
    gappy = build_weekly_dataset(filtered, NOW)
    # 12 h at 15-min slots = 48 slots; a few around the gap edges may
    # still be covered by the staleness window.
    assert full["slot"].size - gappy["slot"].size >= 40


def test_build_weekly_dataset_empty_events():
    dataset = build_weekly_dataset([], NOW)
    assert dataset["slot"].size == 0


def test_build_weekly_dataset_week_batches():
    events = _synthetic_events(NOW, days=21)
    dataset = build_weekly_dataset(events, NOW)
    assert int(dataset["week"].max()) == 2
    # Most recent observations belong to week batch 0.
    newest = dataset["week"][np.argmin(dataset["age_days"])]
    assert int(newest) == 0


# ---------------------------------------------------------------------------
# Training
# ---------------------------------------------------------------------------

def test_train_model_no_data():
    model = train_model([], NOW)
    assert model["ready"] is False
    assert model["status"] == STATUS_NO_DATA


def test_train_model_collecting_with_short_history():
    events = _synthetic_events(NOW, days=5)
    model = train_model(events, NOW)
    assert model["ready"] is False
    assert model["status"] == STATUS_COLLECTING
    assert 0 < model["observed_days"] < 14


def test_train_model_learns_weekly_pattern():
    events = _synthetic_events(NOW, days=28)
    model = train_model(events, NOW)
    assert model["ready"] is True
    assert model["status"] == STATUS_READY
    assert len(model["p_away"]) == PRESENCE_SLOTS_PER_WEEK
    assert len(model["confidence"]) == PRESENCE_SLOTS_PER_WEEK

    p = model["p_away"]
    assert p[_slot(0, 12)] > 0.8       # Monday noon: away
    assert p[_slot(0, 3)] < 0.2        # Monday night: home
    assert p[_slot(5, 12)] < 0.2       # Saturday noon: home
    assert model["confidence"][_slot(0, 12)] > 0.5


def test_train_model_tracks_schedule_change():
    """Recency weighting must favour the new pattern over the old one."""
    old = _synthetic_events(
        NOW - timedelta(days=21), days=35, away_start_h=8, away_end_h=16,
    )
    new = _synthetic_events(NOW, days=21, away_start_h=12, away_end_h=20)
    model = train_model(old + new, NOW)
    assert model["ready"] is True
    p = model["p_away"]
    # 18:00 is away only in the new pattern; 09:00 only in the old one.
    # Despite fewer weeks of new data, recency weighting must tip the
    # balance to the new pattern on both slots.
    assert p[_slot(1, 18)] > 0.5
    assert p[_slot(1, 9)] < 0.5
    assert p[_slot(1, 18)] > p[_slot(1, 9)]


# ---------------------------------------------------------------------------
# Suggestions
# ---------------------------------------------------------------------------

def test_suggest_schedules_from_trained_model():
    events = _synthetic_events(NOW, days=28)
    model = train_model(events, NOW)
    suggestions = suggest_schedules(model, target_soc=85.0)
    assert suggestions

    departures = [s for s in suggestions if s["type"] == "departure"]
    aways = [s for s in suggestions if s["type"] == "away"]
    assert departures and aways

    dep_days = sorted({d for s in departures for d in s["days"]})
    assert dep_days == [0, 1, 2, 3, 4]
    for s in departures:
        assert s["time"] == "08:00"
        assert s["target_soc"] == 85.0
        assert s["source"] == "learned"
        assert 0.0 <= s["confidence"] <= 1.0

    away_days = sorted({d for s in aways for d in s["days"]})
    assert away_days == [0, 1, 2, 3, 4]
    for s in aways:
        assert s["away_start"] == "08:00"
        assert s["away_end"] == "16:00"


def test_suggest_schedules_requires_ready_model():
    assert suggest_schedules(None) == []
    assert suggest_schedules({"ready": False, "status": STATUS_COLLECTING}) == []
    assert suggest_schedules({"ready": True, "p_away": [0.9] * 10}) == []


def _model_from_p(p_away):
    return {
        "ready": True,
        "status": STATUS_READY,
        "slots_per_day": PRESENCE_SLOTS_PER_DAY,
        "p_away": list(p_away),
        "confidence": [0.9] * PRESENCE_SLOTS_PER_WEEK,
    }


def test_suggest_schedules_overnight_window_splits_at_midnight():
    p = np.zeros(PRESENCE_SLOTS_PER_WEEK)
    p[_slot(0, 22):_slot(1, 6)] = 0.95  # Monday 22:00 → Tuesday 06:00
    suggestions = suggest_schedules(_model_from_p(p))

    departures = [s for s in suggestions if s["type"] == "departure"]
    assert len(departures) == 1
    assert departures[0]["days"] == [0]
    assert departures[0]["time"] == "22:00"

    aways = {(s["away_start"], s["away_end"]): s["days"] for s in suggestions if s["type"] == "away"}
    assert aways[("22:00", "00:00")] == [0]   # overnight convention: start > end
    assert aways[("00:00", "06:00")] == [1]


def test_suggest_schedules_handles_week_wraparound():
    p = np.zeros(PRESENCE_SLOTS_PER_WEEK)
    p[_slot(6, 22):] = 0.95   # Sunday 22:00 → end of week
    p[:_slot(0, 6)] = 0.95    # → Monday 06:00
    suggestions = suggest_schedules(_model_from_p(p))

    departures = [s for s in suggestions if s["type"] == "departure"]
    assert len(departures) == 1
    assert departures[0]["days"] == [6]
    assert departures[0]["time"] == "22:00"

    aways = {(s["away_start"], s["away_end"]): s["days"] for s in suggestions if s["type"] == "away"}
    assert aways[("22:00", "00:00")] == [6]
    assert aways[("00:00", "06:00")] == [0]


def test_learns_overnight_schedule_monday_to_tuesday():
    """Away 20:00 Monday until 02:00 Tuesday, learned from raw events."""
    def away(t):
        return (t.weekday() == 0 and t.hour >= 20) or (t.weekday() == 1 and t.hour < 2)

    model = train_model(_events_from_pattern(NOW, 28, away), NOW)
    assert model["ready"] is True

    p = model["p_away"]
    assert p[_slot(0, 22)] > 0.8    # Monday 22:00: away
    assert p[_slot(1, 1)] > 0.8     # Tuesday 01:00: still away
    assert p[_slot(0, 12)] < 0.2    # Monday noon: home
    assert p[_slot(1, 12)] < 0.2    # Tuesday noon: home

    suggestions = suggest_schedules(model)
    departures = [s for s in suggestions if s["type"] == "departure"]
    assert len(departures) == 1
    assert departures[0]["days"] == [0]
    assert departures[0]["time"] == "20:00"

    aways = {(s["away_start"], s["away_end"]): s["days"] for s in suggestions if s["type"] == "away"}
    assert aways == {("20:00", "00:00"): [0], ("00:00", "02:00"): [1]}


def test_learns_significantly_different_daily_schedules():
    """Each weekday has its own pattern, incl. quarter-hour boundaries and
    a window crossing midnight; all must be recovered per-day and exactly."""
    def away(t):
        wd, h, m = t.weekday(), t.hour, t.minute
        hm = h + m / 60.0
        if wd == 0:
            return 6 <= hm < 14          # Monday early shift
        if wd == 2:
            return 12 <= hm < 22         # Wednesday late shift
        if wd == 3:
            return hm >= 20              # Thursday evening ...
        if wd == 4:
            return hm < 2                # ... until Friday 02:00
        if wd == 5:
            return 9.25 <= hm < 11.75    # Saturday 09:15–11:45
        return False                     # Tuesday, Sunday: home all day

    model = train_model(_events_from_pattern(NOW, 28, away), NOW)
    assert model["ready"] is True

    suggestions = suggest_schedules(model)
    departures = {s["time"]: s["days"] for s in suggestions if s["type"] == "departure"}
    assert departures == {
        "06:00": [0],
        "12:00": [2],
        "20:00": [3],
        "09:15": [5],
    }

    aways = {(s["away_start"], s["away_end"]): s["days"] for s in suggestions if s["type"] == "away"}
    assert aways == {
        ("06:00", "14:00"): [0],
        ("12:00", "22:00"): [2],
        ("20:00", "00:00"): [3],
        ("00:00", "02:00"): [4],
        ("09:15", "11:45"): [5],
    }

    # Home-all-day weekdays must not appear in any suggestion.
    for sugg in suggestions:
        assert 1 not in sugg["days"]
        assert 6 not in sugg["days"]


# ---------------------------------------------------------------------------
# Recognition threshold — how much evidence a window needs to enter the
# schedule. Away 10:00–14:00 with a per-weekday occurrence count over a
# 90-day window: Monday 1 occurrence, Tuesday 2, ... Sunday 7.
# ---------------------------------------------------------------------------

RETENTION_DAYS = 90
AWAY_WINDOW = (10 * 60, 14 * 60)   # minutes since midnight


def _events_with_weekly_occurrences(pick_weeks, offsets_min=None):
    """90 days of events; day d is away 10–14 only in week indices
    ``pick_weeks[d]`` (0 = most recent week), optionally shifted per week."""
    def away(t):
        week = int(((NOW - t).total_seconds() / 86400.0) // 7)
        if week not in pick_weeks.get(t.weekday(), set()):
            return False
        offset = 0
        if offsets_min:
            offset = offsets_min[week % len(offsets_min)]
        minute = t.hour * 60 + t.minute
        return AWAY_WINDOW[0] + offset <= minute < AWAY_WINDOW[1] + offset

    return _events_from_pattern(NOW, RETENTION_DAYS, away)


def _hm(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def _away_windows_for_day(suggestions, day):
    return [
        (_hm(s["away_start"]), _hm(s["away_end"]))
        for s in suggestions
        if s["type"] == "away" and day in s["days"]
    ]


def _mean_window_p(model, day):
    p = np.asarray(model["p_away"])
    start = day * PRESENCE_SLOTS_PER_DAY + AWAY_WINDOW[0] // 15
    end = day * PRESENCE_SLOTS_PER_DAY + AWAY_WINDOW[1] // 15
    return float(p[start:end].mean())


def _spread_weeks(n, last_week=12):
    if n == 1:
        return {last_week // 2}
    return {int(round(x)) for x in np.linspace(0, last_week, n)}


def test_recognition_threshold_occurrences_spread_over_window():
    """Occurrences scattered over 90 days: confidence grows monotonically
    with the count, and adoption needs roughly half the weeks (the
    recency-weighted majority — being away 1–6 of ~13 Mondays still means
    'usually home on Monday', so charging must not be blocked)."""
    pick = {d: _spread_weeks(d + 1) for d in range(7)}
    model = train_model(_events_with_weekly_occurrences(pick), NOW)
    assert model["ready"] is True

    means = [_mean_window_p(model, d) for d in range(7)]
    for fewer, more in zip(means, means[1:]):
        assert more > fewer   # more occurrences → strictly more confidence

    suggestions = suggest_schedules(model)
    # 1–6 scattered occurrences: still 'usually home' → not adopted.
    for day in range(6):
        assert _away_windows_for_day(suggestions, day) == []
    # 7 of ~13 weeks: the (recency-weighted) majority tips — the window
    # core is adopted, conservatively narrower than the true 10:00–14:00.
    sunday = _away_windows_for_day(suggestions, 6)
    assert len(sunday) == 1
    start, end = sunday[0]
    assert AWAY_WINDOW[0] <= start < end <= AWAY_WINDOW[1]


def test_recognition_threshold_recent_streak():
    """The same counts placed in the most recent consecutive weeks: recency
    weighting adopts a new habit after ~3–4 repeats instead of ~7."""
    pick = {d: set(range(d + 1)) for d in range(7)}
    model = train_model(_events_with_weekly_occurrences(pick), NOW)
    suggestions = suggest_schedules(model)

    # 1–2 recent occurrences: not yet part of the schedule.
    for day in (0, 1):
        assert _away_windows_for_day(suggestions, day) == []
    # 3 repeats: the window core starts to be adopted.
    assert _away_windows_for_day(suggestions, 2)
    # 4+ repeats: solid adoption covering most of the true window.
    for day in range(3, 7):
        windows = _away_windows_for_day(suggestions, day)
        assert len(windows) == 1
        start, end = windows[0]
        assert AWAY_WINDOW[0] <= start <= AWAY_WINDOW[0] + 45
        assert AWAY_WINDOW[1] - 45 <= end <= AWAY_WINDOW[1]


def test_recognition_of_overlapping_away_periods():
    """Occurrences that only overlap (shifted up to ±45 min week to week):
    the learner adopts the common core and widens it as evidence grows."""
    offsets = [-45, -30, 0, 15, 30, 45]
    pick = {d: set(range(4)) for d in range(7)}   # 4 most recent weeks
    model = train_model(
        _events_with_weekly_occurrences(pick, offsets_min=offsets), NOW,
    )
    suggestions = suggest_schedules(model)

    for day in range(7):
        windows = _away_windows_for_day(suggestions, day)
        assert len(windows) == 1
        start, end = windows[0]
        # Inside the union of all shifted windows...
        assert AWAY_WINDOW[0] - 45 <= start
        assert end <= AWAY_WINDOW[1] + 45
        # ...and covering the middle of the overlap core.
        assert start <= _hm("11:00")
        assert end >= _hm("12:30")


def test_suggest_schedules_merges_small_gaps_and_drops_blips():
    p = np.zeros(PRESENCE_SLOTS_PER_WEEK)
    p[_slot(2, 8):_slot(2, 10)] = 0.9
    # 45-min dip (3 slots, < 1 h merge gap): merged over
    p[_slot(2, 10, 45):_slot(2, 16)] = 0.9
    # isolated 30-min blip (2 slots, < 1 h min block): dropped
    p[_slot(4, 12):_slot(4, 12, 30)] = 0.9
    suggestions = suggest_schedules(_model_from_p(p))

    aways = [s for s in suggestions if s["type"] == "away"]
    assert len(aways) == 1
    assert aways[0]["days"] == [2]
    assert aways[0]["away_start"] == "08:00"
    assert aways[0]["away_end"] == "16:00"
