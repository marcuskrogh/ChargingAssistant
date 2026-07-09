"""Unit tests for time_utils.parse_iso_timestamp."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from custom_components.charging_assistant.time_utils import parse_iso_timestamp

pytestmark = pytest.mark.unit


def test_parse_iso_timestamp_none_and_invalid():
    assert parse_iso_timestamp(None) is None
    assert parse_iso_timestamp("not-a-date") is None
    assert parse_iso_timestamp(12345) is None


def test_parse_iso_timestamp_utc_aware():
    dt = parse_iso_timestamp("2024-06-15T08:00:00+00:00")
    assert dt == datetime(2024, 6, 15, 8, 0, tzinfo=timezone.utc)


def test_parse_iso_timestamp_naive_coerced_to_utc():
    dt = parse_iso_timestamp("2024-06-15T08:00:00")
    assert dt == datetime(2024, 6, 15, 8, 0, tzinfo=timezone.utc)


def test_parse_iso_timestamp_accepts_datetime_object():
    src = datetime(2024, 6, 15, 8, 0, tzinfo=timezone.utc)
    assert parse_iso_timestamp(src) == src
