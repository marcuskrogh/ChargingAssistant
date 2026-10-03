# Architecture: Overview Away and Departure sections

## Shape
- Lives: panel overview page (`www/js/pages/overview.js`) plus the schedule add form (`www/js/schedule-config-form.js`) and the next-item helper (`www/js/overview-next-schedules.js`).
- Depends on: schedule occurrence expansion (`schedule-expand.js`), schedule save commands (`getSchedules` / `saveSchedules`), and the hash router for `#schedule/edit/<id>`. No new backend model. The overview does not import the schedules page.
- Seams: `buildConfigCardHtml` / `collectDraftFromCard` / `validateDraft` for the shared add form; `findNextScheduleItem` and `buildNextScheduleSectionsHtml` for the two sections; overview hold while `#ov-schedule-add-host` contains the open popup.
- Will not add: a second schedule schema, overview edit/remove, or a new Home Assistant service.

## Neighbourhood
- Opened modules/boundaries: overview layout, schedule page (form moved, save/delete unchanged), panel cache version, industrial.css section/overlay tweaks.
- Major refinement (or none): none. The schedules page remains the editor. Overview only adds and summarizes.

## Tracker
- Task: overview away and departure sections
- Branch: cursor/overview-away-departure-12f9
