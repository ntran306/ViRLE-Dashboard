# ViRLE data rules

Version: 2026-12-23

How the ViRLE dashboard turns the headset data in the Firebase Realtime Database (`virle/`) into the numbers it shows
and exports. This file holds rules only, never study data: every example below is made up. The code that applies
the rules is in `src/model/` (`normalize.ts`, `aggregate.ts`, `statusOverride.ts`, `studyFilter.ts`,
`analysisExport.ts`); tunables are in `src/config/modules.json`.

Every export carries the dashboard version (`dashboard_version` column in every CSV, a line in the Export all
`README.txt`, the last caption line of every PNG / SVG). A frozen dataset also stores this file's version
(`rulesVersion`). Each change to these rules adds a new dated section at the top, changes the `Version:` line, keeps
a copy in `docs/data-rules/DATA_RULES_<date>.md`, and is committed as `Data rules <date>`.

## Changes

| Version | What changed |
|---|---|
| 2026-12-23 | The analysis export has five more columns at the end: `m1_trade`, `m3_task`, `m4_scenario`, `scene_repeats`, `question_retries` (section 12). No existing column or number changed. |
| 2026-12-22 | Answer options: placement answers count by placement, not by code (section 7). The learning gain shows the n it is averaged over (section 7). No score, % correct or gain changed. |
| 2026-12-20 | schemaVersion 3 (Unity VIRLE_FINAL_DATA_PLAN v3, database rules published 2026-12-20): study filter by `participantIdSource` and the run-row `devTrial` (section 1); `recordOnly` scenes (section 2); the M4 branch is the latest Pre-visit pick (section 3); a resumed run's login row (section 4); `crash` and `endRecordedBy` from the run row (section 8); event-log gaps (section 9); answer tries and task errors (section 7); the participant view (section 16); v3 fields (section 15). |
| 2026-12-11 | First version: counting rules (B3–B7), study filter and exclusions (C3), missing rows (C2), analysis export (B9), version and freeze (C5), fields of schemaVersion 2, fields planned in Unity. |

---

## 1. Population: study sessions and dev trials

A session (one run, `runs/<runId>`) is **study data** only if every rule of `studyFilter` in `modules.json` holds:

| Rule | Value (2026-12-11) | Fails → reason |
|---|---|---|
| environment is listed | `["device"]` (headsets only) | `editor` |
| started on or after (local midnight) | `2026-11-30` | `before_start` |
| participant is `User<n>` with n ≥ (only runs with no `participantIdSource`, i.e. before schemaVersion 3) | `11` | `low_participant_number` |
| run id not in `excludeRunIds` | `[]` | `excluded_id` |
| `includeRunIds` | `[]` | always study data, whatever the rules above say |

**schemaVersion 3 runs** (2026-12-20) say how the participant ID was entered (`participantIdSource` on the run row).
This replaces the `User<n>` rule for them; the environment, date and run-id rules still apply:

| `participantIdSource` | Meaning | Reason |
|---|---|---|
| `typed` | a 6-digit study ID typed on the headset (`SNNNNC`, Luhn check digit) | none: study data |
| `test_code` | the test code `999999` | `test_code` |
| `none` | no login (`participantId` `"nologin"`) | `no_login` |
| `editor` | an editor run | `editor` (once, also when the environment rule fails) |
| absent | an old run: the `User<n>` rule above applies | — |

A run row with `devTrial: true` (the headset's own dev-trial switch) adds `headset_dev_trial`, unless `editor`,
`test_code` or `no_login` already applies. `devBuild` (a development build of the app) is shown on the session page
but never decides on its own.

A reader's label on the session page (`dashboardFlags/<runId>`) wins over the rule both ways:

| Flag | Rule | Label |
|---|---|---|
| none | passes | Study |
| none | fails | Dev trial (auto), with the rule's reasons |
| `devTrial: true` | any | Dev trial (flagged), with an optional exclusion reason |
| `devTrial: false` | any | Study (confirmed) |

**Exclusion reasons (C3).** A dev-trial flag may carry `reason` ∈ `dev_trial` / `pilot` / `withdrew` / `duplicate`
(only with `devTrial: true`). The automatic rule maps to `dev_trial`, with its rule reason shown. A manual flag wins
over the automatic rule.

Every page, chart and export shows study sessions only unless "Show dev trials" is on (file names end in `_study` or
`_all`).

## 2. Module complete

First match wins. Required scenes = `scenes − optional − untracked − recordOnly` of the module in `modules.json`.
Untracked scenes never write a row. **Record-only scenes** (2026-12-20: M2 SensorLab and Sensor Placing; M3 Activity
Selection, Masonry, Carpentry, Painters) write a row with times and tasks since schemaVersion 3, but are never needed
for completion, are not in the funnels, and a missing row of theirs is no `W_MISSING_ROW` (section 9). They show as
"record only" in the module's scene list.

| # | Condition | Complete |
|---|---|---|
| 1 | no scene visit in the module | no (`not_started`) |
| 2 | the headset set `runs/<id>/modulesCompleted/<M>` | yes (headset) |
| 3 | every required scene has a completed visit AND ≥ `optionalMin` optional scenes completed | yes (computed) |
| 4 | M4, old layout (section 3): SocialIssues OR EthicalIssues completed AND ≥ 1 answer with `phase: "post"` in M4 | yes (computed) |
| 5 | otherwise | no |

`optionalMin` defaults to 1. **M1 has `optionalMin: 0`**: the five trade scenes count for time and the funnel but are
not needed, so M1 is complete with Masonry Pre-Test, M1 - Start, M1 - ExoskeletonLearning and Drywall Post Test.

A status override (section 5) never changes a module: module states, completion, scenes and scores always come from
the recorded data. There are no module-level overrides.

## 3. Module 4: layout and branch

New layout: `M4 - PreQuestions → SocialIssues OR EthicalIssues → M4 - PostQuestions`. Runs from before the split went
SocialIssues → EthicalIssues, with SocialIssues cut short on purpose and the post-test answered in EthicalIssues
(old layout).

`m4Version` (first match): the run row's `m4Version` if the headset sends it; else `new` if any M4 visit is in
`M4 - PreQuestions` or `M4 - PostQuestions`; else `old`.

| m4Version | M4 complete when (after rule 2 of section 2) |
|---|---|
| new | M4 - PreQuestions completed AND (SocialIssues OR EthicalIssues completed) AND M4 - PostQuestions completed |
| old | (SocialIssues OR EthicalIssues completed) AND ≥ 1 answer with `phase: "post"` in M4 |

`m4Branch` (2026-12-20, first match). "Before" = a lower scene `seq` than the first **completed** visit to SocialIssues
or EthicalIssues (no such visit: every visit counts). A value other than `social` / `ethical` (e.g. `"unknown"`) is no
branch and falls through to the next rule.

| # | Condition | m4Branch |
|---|---|---|
| 1 | the **latest** `answers/m4_branch` pick (highest `seq`, then `order`; its last try, else `finalChoice`, else `choice`) in a visit before the first completed branch scene | that pick |
| 2 | completed visits in both branch scenes | `both` |
| 3 | completed visits in one branch scene | `social` / `ethical` |
| 4 | a visit's `results.m4Branch` (latest visit first; e.g. the Post scene) | that value |
| 5 | otherwise | `none` |

So a participant who picks social, goes back and picks ethical before entering a branch scene is `ethical`; a pick
made after a branch was completed (a replay of the Pre scene) does not change it. `m4_branch` is a choice, not a
question: it has no `correct` key and is **never graded**, whatever the row says, so it never counts in a score. Old
runs usually show `ethical`, which is what was completed.

## 4. Session status

First match wins.

| # | Condition | Status |
|---|---|---|
| 1 | a status override with a status | that status |
| 2 | every module M0–M4 complete (section 2) | `completed` |
| 3 | no recorded end (`endReason` / `endedAtMs`) AND last activity ≤ `staleAfterHours` ago (0.5 h = **30 min**) | `in_progress` |
| 4 | the headset's run `status` is `in_progress` | `stale` |
| 5 | otherwise | `quit_early` |

Last activity = the newest of the run's `lastHeartbeatAtMs` (planned), `lastActivityAtMs` and its scene rows'
activity. A session with scene rows but no run row (orphan) is `unknown`. The headset's own `status` is kept as
"recorded" (`recordedStatus`).

`W_STATUS_MISMATCH`: the headset says `completed` but rule 2 fails, or says `quit_early` but rule 2 passes. A
resumed run (below) is never flagged for "says completed": its earlier modules are in the run it resumes.

**Resumed runs** (2026-12-20). A run with `resumeOf` (the participant logged in again and went on from the run named
there) always opens an Introduction row first that only covers the login panel (~20–30 s, `quit_early`). That row is
**login time**, not an M0 visit: it is left out of M0, the funnels, drop-off and module states, and shown on the
session page as "login". Rule: the run has `resumeOf`, the row is M0 `Introduction`, not completed, and it is the
run's first row. It still counts for last activity. M0 for the person comes from the participant view (section 16).

## 5. Status overrides

A reader can set the overall status of one session (completed / quit early / in progress) with an optional note:
`dashboardStatus/<runId>` = `{ status, by, atMs, note? }`; clearing writes `{ cleared: true, by, atMs }`. Every change
adds a write-once history entry. An override replaces only the overall status (KPIs, the status filter, the session
status in tables and CSVs). The computed status stays visible (`statusOriginal` in `sessions.csv`).

## 6. Module state

First match wins.

| State | Condition |
|---|---|
| `not_started` | no visit in the module |
| `completed` | complete (section 2) |
| `in_progress` | a visit is in progress AND the session is in progress |
| `left` ("quit here") | not complete AND the session's last visit (last study-module visit, by `seq`) is in this module |
| `moved_on` | not complete, but the session went on to another module after this module's last visit |

A session quits in at most one module. "Where people stop" (drop-off, Quit here counts) counts only `left`.

## 7. Scores and learning gain

- **First attempt.** Per question per session, the answer from the visit with the lowest `seq` counts, with its
  `correct`, which the headset sets from the first answer inside that visit (retries only raise `attempts`).
- **Tries** (schemaVersion 3): an answer may carry `attempt` (the scene attempt it was given in) and `tries/<n>` =
  `{ choice, correct, tSec, utc }`, one per answer given in that visit. `tries` keys may come back as an array or an
  object; both read the same, sorted by `n`. They are shown on the session page and in `answers.csv` (`tries` =
  `#1 b ✗; #2 c ✓`); the score still uses the answer's own `correct` (the first try).
- **Answer options** (choice breakdown, "All options", top wrong answer): answers are grouped by `choice`. Placement
  answers, whose `choiceText` is only `X on Y` parts, are grouped by those parts in any order, because one code covers
  several placements. An option is right or wrong when all its graded answers agree; when they don't, it is shown as
  "marked right in some runs, wrong in others" and is never the top wrong answer.
- **Score** of a module phase = correct / graded first-attempt answers × 100. Ungraded answers (`correct: null`) don't
  count.
- **Paired set** P of a module = sessions with ≥ 1 graded pre answer AND ≥ 1 graded post answer there. Mean pre,
  mean post and improvement (post − pre) use only P, and each shows n = |P|. n < `smallN` (3) is tagged "small n".
- **Normalized gain** g = (post − pre) / (100 − pre) per session, then averaged. Sessions with pre = 100 % have no gain
  and are left out of g only, shown as "k left out (100 % pre)"; g shows n = |P| − k. There is no gain across modules.
- **Question pairs** (per-question pre → post): in M1–M3, pre #N ↔ post #N. Explicit `questionPairs` in `modules.json`
  win: M4 pre 1 ↔ post 2, pre 2 ↔ post 3, pre 3 ↔ post 1. A pre/post question with no partner raises
  `W_UNPAIRED_QUESTION`.

## 8. End reason

First match wins.

| Code | Label | Rule | Status |
|---|---|---|---|
| `finished` | finished | run `endReason == "finished"` | in use |
| `new_participant` | new participant | `endReason == "new_participant"` | in use |
| `app_closed` | app closed | `endReason == "app_closed"` | in use |
| `headset_off` | headset off / asleep | `endReason == "headset_off"`, or the last event was a pause with no resume | planned (Unity A5) |
| `crash` | crash | run `endReason == "crash"` (schemaVersion 3: written by the next launch for a run that never ended) | in use (2026-12-20) |
| (other value) | as sent, `_` read as spaces | any other non-empty `endReason` | in use |
| `still_running` | still running | no `endReason` AND a heartbeat ≤ 2 min old | in use |
| `crash` | crash | no `endReason` AND the heartbeat stopped > 2 min | in use |
| `still_running` | still running | no `endReason`, no heartbeat data, AND the computed status (before any override) is `in_progress` | in use |
| `no_end_recorded` | no end recorded | no `endReason` and no heartbeat data (every run before A5) | in use |

The session page, `sessions.csv` (`endReasonLabel`) and the analysis export (`end_reason`) all use this one rule
(`endReason` in `src/model/endReason.ts`), evaluated at the data time.

The end reason is read from the **run row only**. The open scene row of a crashed run keeps its own `app_closed`.
The run row's `endRecordedBy` (`live` / `next_launch`) is shown with it: "crash (recorded at next launch)".

## 9. Missing rows (C2)

`W_MISSING_ROW`, counted per session (`missingRows` in `sessions.csv`):
- an entry in `runs/<id>/scenes` whose `path` has no scene row (untracked scenes are skipped; a row that exists but
  was dropped as `W_BAD_ROW` is not missing);
- a gap in the scene `seq` numbers between the lowest and the highest one seen.

A seq the run lists for an untracked or record-only scene (section 2) is never a missing row.

**Event log** (schemaVersion 3): `virleEvents/<runId>/<NNNNNN>` holds one event per key, `seq` 1, 2, … . The dashboard
reads it only when a session page's Event log is opened (with its own CSV download), never with the live data. Missing events =
the seqs from 1 to max(run-row `eventCount`, highest seq seen) with no event, shown as ranges ("5, 9–10") on the
session page. The keys may come back as an array or an object; both read the same.

Other data warnings: `W_BAD_ROOT`, `W_BAD_GROUP`, `W_BAD_ROW` (row missing `runId` / `module` / `scene` /
`startedAtMs`, dropped), `W_BAD_RUN`, `W_BAD_RECORD`, `W_UNKNOWN_MODULE` (shown under `unlisted`),
`W_UNKNOWN_SCENE` (shown at the end of its module), `W_ORPHAN_ROW`.

## 10. Times

- A scene visit's duration = its `durationSec` (wall time from `startedAtMs` to `endedAtMs`, pauses inside the scene
  included).
- **Active time** of a module = Σ durations of its scene visits (every attempt).
- Pauses are recorded per run only (`pauseCount`, `pausedTotalSec`, no times), so they can't be assigned to a module
  and are **not** subtracted from active time. Once Unity sends pause times per scene, active time will subtract them
  (a new version of these rules).
- **Last activity** = the newest of the run's `lastActivityAtMs`, `lastHeartbeatAtMs` and its scene rows' activity.
- Dates in file names and filters are local time; `*Utc` columns are ISO 8601 UTC.

## 11. App build and other run fields

- `build` = the run row's `build`; when absent, **`1.0`** (every run so far is the first iteration of the app). A
  number is kept as text.
- `headsetId`, `personalization`, `llmAssistant` = the run row's values; empty when absent.
- schemaVersion 3 adds, from the run row: `site`, `course` (`"unset"` = not set), `buildCode`, `devBuild`,
  `deviceModel`, `participantIdSource`, `devTrial` (`headsetDevTrial` in `sessions.csv`), `resumeOf`, `endRecordedBy`,
  `eventCount`, `m4QuestionsVersion`. All are columns at the end of `sessions.csv`.
- `m4QuestionsVersion` absent (or not a whole number ≥ 1) = the **built-in** M4 questions of the app; a number = that
  version of `publicConfig/m4Questions`.

## 12. Analysis export (B9)

`virle_analysis_<YYYY-MM-DD>_<study|all>.csv`, UTF-8 with BOM, CRLF, from the Overview's **Analysis export**. It
follows the current filters and the Show dev trials toggle like every other export. One row per participant × module:
every participant gets all five rows M0–M4, so rows = participants × 5. Participants are grouped by their trimmed
`participantId` (until Unity A1 every run has its own `User<n>`, so participants = runs) and sorted in natural order
(User2 before User10).

| Column | Rule |
|---|---|
| `participant_id` | `participantId`, trimmed |
| `run_ids` | the participant's run ids, oldest first, `;`-joined |
| `module` | M0 … M4 |
| `completed` | `yes` if the module is complete (section 2) in any of the participant's runs, else `no` |
| `active_minutes` | Σ active seconds of the module over the participant's runs / 60, 1 decimal; empty when no visit (section 10: pauses not subtracted) |
| `pre_first_pct`, `post_first_pct` | first-attempt score (section 7) from the participant's earliest run with a graded answer in that phase, 1 decimal; empty when none. Both filled = in the module's paired set |
| `m4_branch`, `m4_version` | M4 rows only, from the participant's latest run that reached M4 (section 3) |
| `end_reason` | the latest run's code (section 8) |
| `build` | section 11; distinct values over the participant's runs, oldest first, `;`-joined |
| `headset_id`, `personalization`, `llm_assistant` | section 11, distinct values `;`-joined; booleans as `yes` / `no`; empty when not recorded |
| `dashboard_version` | the dashboard build that wrote the file |
| `data_snapshot_utc` | when the data was read (live: its last update), ISO 8601 UTC |
| `m1_trade`, `m3_task`, `m4_scenario` | M1 / M3 / M4 row only: the options the participant finished in a run, in the order opened, joined with ` + `; when none was finished, the ones opened with ` (not finished)`. Distinct values over the runs, oldest first, `;`-joined; empty when no option was opened or recorded, and for the older M4, which had no choice. Unlike `m4_branch` (the latest run only) `m4_scenario` lists both paths of someone who played on after finishing |
| `scene_repeats` | visits in the module with `sceneAttempt` above 1, summed over the runs; empty when no visit |
| `question_retries` | graded questions of the module answered more than once in one visit, summed over the runs; empty when no visit |

Excel note: opened directly, Excel turns number-like text into numbers: an ID with leading zeros (`045`) shows as
`45` and build `1.0` as `1`. The file holds the text; import those columns as text (Data → From Text/CSV) to keep it.

## 13. Version and freeze (C5)

- **Dashboard version** = `package.json` version + short git SHA + build date (UTC), e.g. `0.3.0+de838d8 2026-12-11`
  (`+unknown` when built without git). Shown in the footer.
- **Every export** carries it: a last `dashboard_version` column in every CSV (tables, charts, the six raw-data files,
  the analysis export), `Dashboard:` and `Rules:` lines in the Export all `README.txt`, and the last caption line of
  every PNG / SVG.
- **Freeze dataset** (Overview, readers only) writes one write-once record
  `dashboard/frozen/<YYYY-MM-DD>_<pushId>` = `{ by, atMs, dashboardVersion, rulesVersion, rawSha256, analysisCsv }`:
  - `analysisCsv` = the analysis export (section 12) of **every study session** (no other filters, no dev trials);
  - `rulesVersion` = the `Version:` line of this file;
  - `rawSha256` = SHA-256 (hex) of the raw `virle` snapshot as JSON with every object's keys sorted (arrays keep
    their order). The raw data is not copied; the hash proves which snapshot was used.

  A frozen dataset downloads again byte for byte (`virle_analysis_frozen_<id>.csv`, UTF-8 BOM + the stored CSV).

## 14. Fields read today (schemaVersion 2)

The headset writes; the dashboard never writes `virle/`. Example values are made up.

Run row `virle/runs/<runId>`:

| Field | Example | Used for |
|---|---|---|
| `runId` | `"20261201T150000Z_ab12"` | session id |
| `participantId` | `"User42"` (`"Editor"`, `"pending"` possible) | participant, study filter |
| `environment` | `"device"` / `"editor"` | study filter |
| `schemaVersion` | `2` | — |
| `status` | `"in_progress"` / `"completed"` / `"quit_early"` | recorded status, section 4 |
| `endReason` | `"finished"` / `"new_participant"` / `"app_closed"` (absent while running) | sections 4, 8 |
| `startedUtc`, `startedAtMs` | `"2026-12-01T15:00:00Z"`, `1796137200000` | start |
| `endedUtc`, `endedAtMs`, `durationSec` | `"2026-12-01T16:10:00Z"`, `1796141400000`, `4200` | end, duration |
| `pauseCount`, `pausedTotalSec`, `segmentCount` | `2`, `95.5`, `3` | pauses (run level) |
| `lastActivityUtc`, `lastActivityAtMs`, `lastSyncAtMs` | `"2026-12-01T16:09:58Z"`, `1796141398000`, `1796141399000` | last activity |
| `localLogFolder` | `"Logs/20261201T150000Z_ab12"` | — |
| `modulesCompleted` | `{ "M1": true, "M4": true }` | section 2 rule 2 |
| `sceneAttempts` | `{ "SocialIssues": 2 }` | — |
| `scenes/<NN>_<SceneKey>` | `{ "path": "module1_masonry_pre_test/20261201T150000Z_ab12_02", "module": "M1", "scene": "Masonry Pre-Test", "sceneAttempt": 1, "entry": "next_scene", "status": "completed", "startedUtc": "…" }` | section 9 |

Scene row `virle/<groupKey>/<runId>_<NN>` (groupKey = `module<N>_<scene_snake>` or `unlisted_<scene>`):

| Field | Example | Used for |
|---|---|---|
| `participantId`, `runId`, `sessionId` | `"User42"`, `"20261201T150000Z_ab12"`, `"20261201T150000Z_ab12_02"` | join to the run |
| `seq` | `2` (per scene visit) | order, section 9 |
| `module`, `scene` | `"M1"`, `"Masonry Pre-Test"` | module and scene (matched exactly to `modules.json`) |
| `environment`, `schemaVersion` | `"device"`, `2` | — |
| `sceneAttempt`, `previousAttempt` | `2`, `"module4_social_issues/20261201T150000Z_ab12_09"` | replays |
| `entry` | `"first_scene"` / `"next_scene"` / `"replay"` / `"menu_play"` / `"debug_jump"` | — |
| `status`, `endReason` | `"completed"`, `"left_scene"` | sections 2, 6 |
| `startedUtc` / `startedAtMs`, `endedUtc` / `endedAtMs`, `durationSec` | `…`, `240` | section 10 |
| `lastActivityUtc` / `lastActivityAtMs`, `lastSyncAtMs` | `…` | section 4 |
| `answers/<questionId>` | `{ "phase": "pre", "questionText": "…", "choice": "b", "choiceText": "…", "correct": true, "graded": true, "attempts": 1, "finalChoice": "b", "order": 1, "tSec": 12.5, "utc": "…", "lastUtc": "…" }` | section 7 |
| `tasks/<taskId>` | `{ "durationSec": 31.2, "success": true, "attempts": 1, "order": 1, "tSec": 40.1, "utc": "…", "lastUtc": "…", "extra": {} }` | task charts |
| `metrics/<key>` | any JSON; M2/M3 write `<questionId>_attempt<N>` per retry | retries per answer |
| `results` | `{ … }` (what the scene's CompleteScene was given) | — |

## 15. schemaVersion 3 fields (2026-12-20)

Sent by the app from schemaVersion 3 on (Unity VIRLE_FINAL_DATA_PLAN v3); the database rules for the new nodes were
published on 2026-12-20. Example values are made up.

| Field | Where | Example | Used for |
|---|---|---|---|
| `participantId` | run row + every row | `"104521"` (`SNNNNC`: site 1–8, 4-digit serial, Luhn check digit over the first 5); `"999999"` test code; `"nologin"` | sections 1, 16 |
| `participantIdSource` | run row | `"typed"` / `"test_code"` / `"none"` / `"editor"` | section 1 |
| `devTrial` | run row, participant index | `false` | section 1 (`headset_dev_trial`) |
| `resumeOf` | run row, participant index | `"20261219T140000Z_0a1b"` | sections 4, 16 |
| `site`, `course` | run row | `"1"`, `"unset"` | section 11 |
| `build`, `buildCode`, `devBuild`, `deviceModel`, `headsetId` | run row | `"1.0.0+20261219.abc1234"`, `12`, `false`, `"Quest 3"`, `"Quest-02"` | section 11 |
| `endReason: "crash"`, `endRecordedBy` | run row | `"next_launch"` | section 8 |
| `lastHeartbeatAtMs` | run row | ms since epoch | sections 4, 8, 10 |
| `currentScene`, `currentModule` | run row | `"M2 - Sensor Placing"`, `"M2"` | read, not used yet (the Live page takes the open scene row) |
| `eventCount` | run row | `27` | section 9 |
| `m4QuestionsVersion` | run row | `1` (absent = built-in) | section 11 |
| `answers/<id>/attempt`, `answers/<id>/tries/<n>` | answer | `2`, `{ "choice": "c", "correct": true, "tSec": 31 }` | section 7 |
| `tasks/<id>/errors`, `tasks/<id>/firstCorrectSec`, `tasks/<id>/startedTSec` | task | `1`, `31.2`, `4.0` | session page, `tasks.csv` |
| event log | `virleEvents/<runId>/<NNNNNN>` | `{ "event": "task_error", "seq": 7, "runId": "…", "schemaVersion": 3, "module": "M2", "scene": "…", "data": { "code": "wrong_spot" } }` | section 9 |
| participant index | `virleParticipants/<id>/runs/<runId>` | `{ "startedAtMs": …, "resumeOf": "…", "devTrial": false, "build": "…", "headsetId": "…", "site": "1" }` | section 16 |

## 15b. Fields planned in Unity before schemaVersion 3

Kept for older runs. The dashboard reads these names; anything missing shows as "not recorded" and nothing breaks.

| Field | Where | Type / values | Rule it feeds | Status |
|---|---|---|---|---|
| scene names `M4 - PreQuestions`, `M4 - PostQuestions` | scene row `scene` | string, exact | section 3 | planned (Unity A3) |
| `answers/m4_branch` | M4 pre-questions scene row | `{ "phase": "in_module", "choice": "social" \| "ethical", "correct": null }` | section 3 | planned (Unity A3) |
| `build` | run row | string, e.g. `"0.1.1"` | sections 11, 12 | planned (Unity A7) |
| `headsetId` | run row | string, e.g. `"Quest-03"` | sections 11, 12 | planned (Unity A7) |
| `m4Version` | run row | `"old"` \| `"new"` | section 3 | planned (Unity A3) |
| `personalization`, `llmAssistant` | run row | bool | sections 11, 12 | planned (Unity A7) |
| `participantId` (typed study ID) | run row + every row | superseded by section 15: 6-digit IDs, test code `"999999"` | sections 1, 12 | planned (Unity A1) |
| `lastHeartbeatAtMs` | run row, every 30 s | ms since epoch | sections 4, 8 | planned (Unity A5) |
| `endReason: "headset_off"` | run row | string | section 8 | planned (Unity A5) |
| `answers/<id>/attempt` | answer | int, 1-based | section 7 (`attempt == 1` wins once sent) | planned (Unity A4) |
| event log | e.g. `virle/events/<runId>/<seq>` | `{ event, seq, module, scene, headsetUtc, serverMs }` | section 9 | planned (Unity A2) |

## 16. Participant view (2026-12-20)

`/participants/<id>` lists every run of one person, oldest first: the runs in the participant index
`virleParticipants/<id>/runs` (read once when the page opens, never with the live data) plus every loaded run with that
`participantId` (old `User<n>` runs have no index entry). A run in the index only is "not loaded" (its rows have not
arrived, or it is filtered out). Dev trials (`devTrial: true`) are hidden unless "Show dev trials" is on. A module is
complete for the person when it is complete (section 2) in **any** of the runs listed; resumed runs link to the run
they resume.
