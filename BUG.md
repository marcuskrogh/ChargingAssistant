# Bug: Overview departure editor closes on background refresh

## Summary
- Setting a departure from Overview (Next Departure inline editor, datetime-local date/time picker) is interrupted by coordinator/hass state refresh. The edit UI closes or the native picker dismisses on a short timer.

## Repro
1. Open the Charging Assistant panel Overview page.
2. Click **Set departure time** or **Edit** on Next Departure.
3. Open the date or time picker and try to choose a value.
4. Wait for a background state fetch (hass debounce ~1.5s, or the 60s poll).

## Expected
- The editor and native date/time picker stay open until Save, Cancel, or Close.
- Typed/selected values are not discarded by a background refresh.

## Actual
- `#ov-secondary-slot` is replaced on each state update. Restoring `display:block` afterwards still destroys the datetime-local input, so the picker closes and the user is pulled out of the editor.

## Impact
- Users cannot reliably set a one-off departure from Overview.

## Suspected area
- `custom_components/charging_assistant/www/js/pages/overview.js` `updateOverview` / `patchOverviewMain`
- Panel `_fetchState` via hass debounce (`HASS_FETCH_DEBOUNCE_MS = 1500`)

## Pass criteria
- With the Overview departure form open, a background `update()` must not replace the editor DOM or clear an in-progress datetime value.
- With the today-occurrence overlay open, background `update()` must still skip the rebuild (existing behaviour).
- After those editors close, background updates resume patching live status.

## Out of scope
- Changing poll/hass fetch intervals.
- Schedule page add/edit overlay (already skipped while `configOpen`).

## Tracker
- Task: SWD-535
- Sub-tasks: —
- Branch: `cursor/overview-editor-refresh-58a1`
- PR: https://github.com/marcuskrogh/ChargingAssistant/pull/107

## Next
`/implement SWD-535` — Fix per BUG.md (same branch/PR)
