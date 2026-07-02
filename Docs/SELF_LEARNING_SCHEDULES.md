# Self-learning schedules — design plan

Goal: learn the user's real weekly car-usage pattern from observed data and let
them apply a **suggested weekly schedule** from the Schedules page, instead of
configuring departures/away windows by hand.

The pipeline has three backend stages (logging → modelling → training) plus a
frontend apply flow. Everything lives inside the existing custom component —
no external services, no new heavyweight dependencies (numpy only, which the
integration already requires).

---

## 1. Logging — what and how

### Signal: plugged-in, not "at home"

We log the **car-connected (plugged-in) state**, not a presence/device tracker:

- It is the sensor the integration is already configured with
  (`car_connected_sensor`); "home" would require a new device-tracker config.
- It is the signal that actually matters for charging: the MPC can only charge
  while plugged in, and an *away* schedule window means exactly "the car is not
  available for charging" — which is `not plugged_in`.
- Presence trackers follow phones/people, not the car, and mislabel e.g.
  "car parked at home but not plugged in while someone is home".

If no `car_connected_sensor` is configured, learning is disabled (the
integration then *assumes* always-connected, which carries no information).

### Storage: event log with heartbeats (`presence_log.py`)

A dedicated HA `Store` (`charging_assistant.presence.{entry_id}`) keeps an
**extended history**, independent of the 7-day plot history buffer:

- **Transition events** — a state listener on the plugged-in sensor records
  `{t, connected}` the moment the state flips, so short trips are not lost
  between coordinator ticks.
- **Heartbeat events** — sampled on the **locked quarter-hour wall-clock
  grid** (00:00, 00:15, 00:30, ...), independent of the configurable MPC
  update cadence. Heartbeats let us distinguish "state held for 6 h" from
  "Home Assistant was off for 6 h": any gap larger than the staleness limit
  (2 h) is treated as **unknown**, not extrapolated.
- Consecutive same-state events are thinned to one per heartbeat interval;
  the log is pruned to **90 days / 20 000 events** on save; saves are
  debounced (30 s) and flushed on unload.

### Dataset: week-length batches on the locked 15-min grid

Training data is reconstructed from the event log as **weekly batches**:
each week is a grid of `7 × 96 = 672` quarter-hour slots, anchored to local
midnight (00:00, 00:15, 00:30, ...). The grid is **locked and
non-configurable** — sampling, reconstruction, the classifier, and the UI
heatmap all share it. A slot is labelled `away = 1` when the most recent
event at the slot midpoint (within the 2 h staleness limit) says "not
plugged in", `away = 0` when plugged in, and **masked out** when unknown.

---

## 2. Modelling — probabilistic weekly classifier

`schedule_learner.py` implements a binary classifier
`p_away(slot) = P(car not plugged in | time-of-week)` as a
**kernel-smoothed, recency-weighted empirical estimate** — a Gaussian-process
flavoured non-parametric model rather than a parametric neural net:

- **Kernel:** periodic Gaussian on circular time-of-week distance (so
  Sunday 23:30 borrows from Monday 00:00). With bandwidths ≲ 3 h the model
  learns per-weekday structure; smoothing only pools nearby times.
- **Recency weighting:** each observation is weighted `0.5 ** (age / 21 days)`,
  so the model tracks schedule dynamics (new job, holidays) within a few weeks
  while still using the full 90-day history.
- **Smoothing prior:** a small pseudo-count toward `p = 0.5` keeps
  never-observed slots uncommitted instead of extreme.
- **Per-slot confidence:** the effective kernel evidence per slot is exposed
  (0–1) so the UI can show how firm each part of the week is.

Why this over a small MLP / full GP: it is dependency-free, trains in
milliseconds inside the HA event loop budget, cannot diverge, gives calibrated
probabilities with weeks (not months) of data, and is fully inspectable. The
`train / predict weekly grid` interface is model-agnostic, so a richer model
can be swapped in later without touching storage, coordinator, or UI.

## 3. Training — nightly, plus on demand

- **Nightly retrain** at 02:15 local (`async_track_time_change`), run in the
  executor; this is where the model "learns the schedule dynamics" over time.
- **Hyperparameter fitting:** each run selects the kernel bandwidth from
  {0.75 h, 1.5 h, 3 h} by leave-one-week-out cross-validated log-loss —
  the week-length batching requested in the feature brief.
- **On-demand retrain** via the `charging_assistant/train_schedule_model`
  WebSocket command ("Retrain now" in the panel), and automatically at setup
  when the persisted model is missing or older than a day.
- The trained model (672 probabilities + confidence + metadata: trained-at,
  observed days, coverage, bandwidth, sample count) is persisted to
  `charging_assistant.presence_model.{entry_id}` so suggestions survive
  restarts without retraining.
- **Readiness gate:** suggestions are offered once the log spans ≥ 14 days
  and ≥ 25 % of weekly slots have been observed; before that the UI shows
  collection progress.

### Recognition threshold (measured)

How much evidence does a recurring away window need before it enters the
suggested schedule? Characterized with an away window 10:00–14:00 whose
per-weekday occurrence count varies over the 90-day window (pinned by
`test_recognition_threshold_*`):

- **Scattered occurrences** (spread over the whole window): confidence in
  the slot grows monotonically with the count, and adoption needs roughly
  **half the weeks** (≈ 7 of 13). This is the recency-weighted majority
  rule — a car away 4 of 13 Mondays is still *usually home* on Mondays, and
  suggesting an away window there would wrongly block charging.
- **Recent streak** (occurrences in consecutive recent weeks): recency
  weighting adopts a new habit after **~3–4 repeats** — 3 weeks in a row
  yields the window core, 4+ most of the window.
- **Overlapping-but-shifted windows** (±45 min week to week): the learner
  adopts the **common core** first and widens it as evidence accumulates.
- Near the threshold, suggested windows are conservatively **narrower**
  than the true window (edges cross the 0.5 boundary last).

## 4. Suggesting a weekly schedule

`suggest_schedules(model)` turns per-slot probabilities into ordinary schedule
entries (same shape `schedule_model.validate_schedule` accepts, so applying
reuses the existing save path):

1. Threshold `p_away > 0.5` on the **circular** weekly grid → away runs
   (circularity keeps overnight and weekend-spanning absences intact; the
   smoothed probability crosses 0.5 exactly at a true block edge, and
   unobserved slots sit exactly at the 0.5 prior, so the strict boundary
   recovers exact window edges without dragging departures later).
2. Merge runs separated by < 1 h; drop runs shorter than 1 h.
3. Each run becomes **away** entries — split at midnight into per-day windows
   (overnight windows use the existing `away_start > away_end` convention) —
   and one **departure** entry at the run start (the learned "car leaves"
   time) with the current global target SoC.
4. Entries with identical times are grouped across weekdays into single
   schedules with a `days` list.

## 5. Frontend — Schedules page

A **Learned schedule** section on the Schedules page:

- Status line: collecting progress (days/coverage) or "ready · trained &lt;date&gt;
  from N days".
- **Suggest schedule** opens a preview overlay: a 7×96 away-probability
  heatmap of the learned week, plus the concrete suggested entries with
  per-entry checkboxes.
- **Apply** appends the selected entries to the user's schedules through the
  normal `save_schedules` flow (nothing is overwritten; the user can edit or
  delete them like hand-made schedules).
- **Retrain now** for immediate feedback after a schedule change.

New WebSocket commands: `charging_assistant/get_learned_schedule` (status +
suggestions + heatmap) and `charging_assistant/train_schedule_model`.

## Privacy / footprint notes

- All data stays in HA local storage (`.storage/`); nothing leaves the host.
- ~10 k events ≈ a few hundred kB JSON; model blob is ~10 kB.
- Learning is passive: it never changes charging behaviour by itself — only
  explicit user "Apply" creates schedules the MPC acts on.
