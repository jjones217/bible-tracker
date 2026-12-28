# Reading plan feature

Status: agreed design. Steps 1 (save fixes), 2 (scheduling engine), 3 (pace plans), 4 (presets) and 5 (custom plans) are built. Update the checklist at the bottom as steps land.

## Before you start

- **Build on `1.4-Adding-auth`, not `main`.** That branch has Google sign-in and per-user data and is what production runs. `main` is one commit behind and has no login. PR #5 merges it into `main`. Don't merge reading plan work into `main` before that.
- The app is Create React App, with everything in `src/App.jsx`. Data is in Firebase Realtime Database under `users/{uid}/reading` and `users/{uid}/chapterTimestamps`.
- Put plan code in its own files. Match the existing look (the `C` color object, inline styles, Palatino).

## Plan types

All types share one engine: an ordered list of chapters, split into day groups, plus a record of what's done.

- **Pace**: a scope (whole Bible, OT, NT or chosen books) plus either a finish date or chapters per day.
- **Preset**: a saved pace setup. Start with Bible in a year, NT in 90 days, and OT and NT side by side in a year. Side by side means two tracks, each split separately, with some of both each day where possible. Presets are listed in `src/presets.js`; a preset's day count includes the start date, and a saved plan keeps its own chapters and dates.
- **Custom**: the user assigns chapters to each day. A chapter can appear only once in a plan.

A new plan is a fresh start. Every chapter in scope is assigned, even if already read.

## Missed days

The user picks one when creating the plan and can change it later.

| Option | Behavior | Types |
|---|---|---|
| Recalculate | Finish date stays put. Remaining chapters are spread over the remaining days. | Pace, preset |
| Shift | Day groups stay the same and move back. The finish date moves later. | All |
| Overdue | Dates are fixed. Missed chapters pile up until read. | All |

## Schedule rules

- Dates are the user's local calendar dates (`YYYY-MM-DD`), not UTC timestamps.
- **Today's list is based on what was unread at the start of today.** A chapter finished today stays on the list, checked. Finishing today's chapters must not pull in more.
- Day groups split the chapters evenly. For `n` chapters over `D` days, day `d` (from 0) gets items `floor(d*n/D)` up to `floor((d+1)*n/D)`.
- Recalculate replays each track's history from its done dates:
  - `D` = days in the plan, `d` = day index from the start date. The first split starts at day 0 with all chapters not read before the start date, and rounds down.
  - A split from day `s` with `n` chapters expects `round((d - s) * n / (D - s))` of them read before day `d`, where `round` is down or up as the split says.
  - For each day after the start, up to and including today, compare the chapters left at the start of that day with what the split expects. If they match, keep the split. If not, start a new split from that day with the chapters left, rounding up if behind and down if ahead.
  - Today and later days get their chapters from the current split, taking unread chapters in order. A day can be empty.
  - Read on time from the start, a plan finishes on its end date.
  - After missed days or reading ahead, it finishes on or before its end date, as long as the reading is kept up from then on. A sparse track can finish early after a miss, because the missed chapter becomes due the next day.
- Recalculate after the finish date has passed: ask the user for a new finish date.
- Shift: today is the first day group that was unfinished at the start of today.
- Overdue: today is every chapter due today or earlier that was unread at the start of today.
- Before the start date, nothing is due. Reading ahead is allowed and counts.
- Shift: rest days (empty day groups) are kept and move back with the rest. "First unfinished day group" alone would skip them.
- Chapters per day sets the number of days to `ceil(chapters / perDay)`, then splits evenly. With several tracks a day can exceed `perDay` by up to one less than the number of tracks.
- Reopen makes the plan active with every chapter still checked.
- A plan can only finish when every chapter is checked.
- A paused plan has nothing due, allows no checking or unchecking, and shows its dates as if resumed today.
- Overdue's projected finish is the later of the last scheduled date and today.
- In the full schedule for Recalculate and Shift, finished reading is listed under the date it was completed.
- A custom plan's number of days comes from `startDate` and `endDate`.

## Custom editor

- "Day by day" in the create flow. Fields are name, start date, missed-day option (Shift by default, or Overdue) and the list of days.
- A day holds any number of chapter ranges from any books, in the order added. Quick fill appends a book's chapter range at a number per day, the last day taking the remainder.
- Days can be added, removed and moved up or down, and single chapters removed. There is no drag and drop.
- After a day with chapters is removed, "Day N removed" and an Undo button stay on screen for about 10 seconds. Undo restores the day in place and updates the draft. Only the last removal can be undone, and any other change to the day list ends it. Empty rest days get no undo, and removal isn't confirmed.
- A duplicate chapter is refused with the day that has it. A range or quick fill with any duplicate adds nothing.
- Rest days at the end are dropped on creation. Rest days at the start and in the middle stay.
- A plan needs at least one chapter and can't pass the day limit (3660).
- An unfinished draft is kept in `localStorage` per user, and offered to continue or discard. It's cleared when discarded, or when the server confirms the created plan. A draft that can't be read is ignored.
- Custom plans can't be edited after creation.
- The list changes are pure functions in `src/customDays.js`, drafts are in `src/customDraft.js` and the screen is `src/CustomEditor.jsx`.

## Syncing with the tracker

- Checking a chapter off in the active plan adds 1 to its read count and updates its timestamp. Unchecking takes that read back off.
- Marking a chapter in the main list checks it off in the plan **if and only if the plan is active** and contains it.
- When a chapter is checked in a plan, its read count after that check is stored in the plan's `reads` map. Unmarking in the main list unchecks the active plan only if the new count is below the stored count. With no stored count, the plan stays checked. Unchecking removes the stored count.
- Reset All removes every plan's `reads` map and leaves `done` alone. The reset dialog says plans keep their checkmarks.
- Marking a chapter that's already checked in the plan only adds to the read count.
- Paused, finished and deleted plans never change from tracker activity.

## Live data and saving

- `reading`, `chapterTimestamps` and `plans` are followed with listeners, so changes from other devices show up.
- Nothing can be saved until all three have loaded. Listeners stop and data clears when the account changes. A load that errors, or takes more than 10 seconds, shows the retry screen.
- A save the server refuses is undone on screen, and a message says so.
- A save unconfirmed for 2 seconds shows a notice to keep the app open. Pending state is dropped on account change.
- Counts are saved as values, so if two devices change one chapter while either is offline, the last write wins.

## Plan status

- `active`, `paused` or `finished`. One active plan at a time. Starting or resuming a plan pauses the current one.
- Chapters can't be checked off in a paused plan. Anything read while it's paused doesn't count toward it.
- On resume, Shift and Overdue plans move their dates forward by the days paused, so paused days aren't treated as missed. Recalculate plans keep their finish date.
- A plan becomes `finished` when every chapter is checked. A Reopen button undoes an accidental last tap.
- Reset All leaves plans alone. Each plan has its own delete, with a confirmation.

## Data

`users/{uid}/plans/{planId}`

```
{
  name, type: "pace" | "preset" | "custom",
  status: "active" | "paused" | "finished",
  missedDays: "recalculate" | "shift" | "overdue",
  startDate, endDate, pausedOn,
  tracks: [["Genesis:1", ...], ...],   // pace and preset
  days: [["John:1", "John:2"], ...],   // custom only
  done: { "John:1": "2027-01-05" },
  reads: { "John:1": 2 }
}
```

Daily assignments are calculated, not stored, except for custom plans. Firebase drops empty arrays and objects, so handle a missing `done` or `reads` and empty custom days when reading.

## Screens

1. **Today card** under Overall Progress: today's chapters, plan progress, projected finish.
2. **Create flow**: pick a preset or your own pace, set options, preview the first week. A preset allows changing the name, start date and missed-day option. Plans with two tracks label Old and New Testament reading on the Today card, preview and schedule.
3. **Plan view**: full schedule, missed-day setting, pause or resume, delete.

## Fix first

These are existing bugs in `src/App.jsx` on `1.4-Adding-auth`.

1. **A failed load can wipe history.** `loadData` returns an empty tracker on error, and the next tap saves it over the real data. Only treat data as empty when the read succeeds and nothing exists. On error, show a message with a retry and block saves.
2. **Switching accounts can overwrite history.** After sign out, the previous user's data stays in state until the next user's loads. Clear it on every auth change, and ignore loads that finish for a user who is no longer signed in.
3. **Failed saves are silent.** Show the user when a save fails.
4. **Every tap rewrites the whole tree.** Write only what changed, with one multi-path `update()` covering the count, the timestamp and the plan's `done` entry, so they can't drift apart. Do this outside the `setData` updater, since StrictMode runs updaters twice in development.

## Notes for step 3

- A reopened plan with every chapter still checked needs a Finish button, since only checking a chapter finishes a plan automatically.
- A paused Recalculate plan past its finish date doesn't ask for a new one until it's resumed, so ask during resume.

## Build order

- [x] 1. Save fixes above
- [x] 2. Scheduling engine in its own file, with tests (add a `test` script; `react-scripts test` is available)
- [x] 3. Pace plans, tracker sync and the Today card
- [x] 4. Presets
- [x] 5. Custom day-by-day editor

Do one step per session. Engine tests should cover each missed-day option, a finished day not refilling, a passed finish date, side by side tracks, pause and resume, and plans with more days than chapters.
