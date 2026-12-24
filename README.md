# ViRLE Dashboard

Team-only live dashboard for the ViRLE VR training study. Quest headsets upload each session to the Firebase
Realtime Database under `virle/` (project `virle-vr-database`); this app reads that node in the browser and
shows each session's modules and scenes plus per-module and per-question views across sessions.

Site: **https://ntran306.github.io/ViRLE-Dashboard/** (GitHub Pages). The site is only the static app; the data is
read live from Firebase after Google sign-in, so only accounts on the reader list ever see it.

Status: milestones M0 (scaffold + fixtures), M1 (model), M2 (Google sign-in + live Firebase source), deploy and M3
(pages + v1 charts) are done.

## Quick start

```sh
npm ci
npm run dev:fixture      # http://localhost:5173/sessions, reads fixtures/synthetic-200.json, no sign-in
npm run dev:viewer       # what a viewer account sees (D5): the summary of the fixture, no sign-in
npm run dev:labels       # fixtures + 10 demo custom labels on 60 sessions (kept in the tab), no sign-in
npm run dev:v3           # schemaVersion 3 fixture (events, participant index), e.g. /participants/104521, no sign-in
npm run dev:tutor        # AI tutor fixture (made-up tutor questions, dated from now), /tutor, no sign-in
npm run mock:lab         # stand-in for the lab laptop's tutor API on 127.0.0.1:8769 (Tutor > Pair headsets)
npm test                 # Vitest (generates fixtures/synthetic-200.json first if missing)
npm run build            # type-check (tsc -b) + production build into dist/ (served from /)
npm run build:pages      # the GitHub Pages build: base /ViRLE-Dashboard/, 404.html fallback, then checks dist/
npm run lint             # oxlint
npm run test:rules       # database.rules.json on the Realtime Database emulator (needs Java 11+)
```

`npm run dev` uses the live Firebase source: sign in with a Google account listed under `dashboardReaders/` in the
database (key = email lower-cased, every `.` replaced by `,`, value `true`). Other accounts see a "not on the reader
list" screen. Accounts under `dashboardViewers/` get the viewer page instead ([Viewer accounts](#viewer-accounts-d5)).

To view the hand-written edge cases instead of the synthetic data, set `VITE_FIXTURE=cases` in `.env.fixture`
(or in a local `.env.fixture.local`, which git ignores).

## Deploy (GitHub Pages)

Every push to `main` runs `.github/workflows/deploy-pages.yml`: `npm ci`, `npm test`, `npm run test:rules`, `npm run build:pages`, then
publishes `dist/` to GitHub Pages (repo Settings → Pages → Source: GitHub Actions). No secrets are needed. It can also
be started by hand from the Actions tab (Run workflow).

- `build:pages` uses Vite mode `pages`: `base: '/ViRLE-Dashboard/'` (the router's basename follows
  `import.meta.env.BASE_URL`), always the Firebase source (it fails if `VITE_DATA_SOURCE=fixture`), and a copy of
  `index.html` as `404.html` so deep links such as `/ViRLE-Dashboard/sessions/<runId>` load the app (GitHub Pages
  serves them with HTTP status 404, which browsers ignore for the page itself).
- `scripts/check-pages-build.ts` then fails the build unless `404.html` equals `index.html`, every asset is under the
  base, the Firebase source is present, and no fixture code or run id is in `dist/`.
- Google sign-in works only on domains listed in Firebase console → Authentication → Settings →
  **Authorized domains**: `localhost` and `ntran306.github.io` must be there.
- `firebase.json` / `.firebaserc` (Firebase Hosting, project `virle-vr-database`) are kept but unused: GitHub Pages
  is the host.

## Read-only, except the dashboard's own records

The dashboard reads study data only: `onValue(ref(db, 'virle'))` and `.info/connected`. It writes only its own
records, each feature from one file, each write one root `update()`, never `virle/` and never a delete:

| Writer | Writes | Record |
|---|---|---|
| `src/data/flags.ts` | `dashboardFlags/<runId>` + write-once `dashboardFlagHistory/<runId>/<entryId>` | session label (below), optional exclusion `reason` |
| `src/data/statusOverrides.ts` | `dashboardStatus/<runId>` + write-once `dashboardStatusHistory/<runId>/<entryId>` | status override (below) |
| `src/data/notes.ts` | write-once `dashboard/notes/<runId>/<noteId>` | researcher note `{ text ≤ 1000, by, atMs }` (D2) |
| `src/data/frozen.ts` | write-once `dashboard/frozen/<YYYY-MM-DD>_<pushId>` | frozen dataset `{ by, atMs, dashboardVersion, rulesVersion, rawSha256, analysisCsv }` (C5) |
| `src/data/surveys.ts` | write-once `dashboard/surveys/<datasetId>` (alone, or with the pointer); `dashboard/surveyActive/<instrument>` + write-once `dashboard/surveyActiveHistory/<instrument>/<entryId>` | survey dataset and the one in use per instrument (D4) |
| `src/data/summary.ts` | `dashboard/summary/latest` + write-once `dashboard/summaryHistory/<pushId>` | aggregate summary for viewers `{ by, atMs, dashboardVersion, rulesVersion, schema: 1, json }` (D5) |
| `src/data/labels.ts` | `dashboard/labelDefs/<labelId>` + write-once `dashboard/labelDefHistory/<labelId>/<entryId>`; `dashboard/sessionLabels/<runId>/<labelId>` + write-once `dashboard/sessionLabelHistory/<runId>/<entryId>` | custom label `{ name, color, description?, archived, by, atMs }` and its assignment to a session `{ on, by, atMs, note? }` ([Custom labels](#custom-labels)) |

The rules can't stop a buggy client from writing `virle/` (anyone may create rows there, which is how the headsets
upload), so `src/data/readOnly.test.ts` scans `src/` and fails on:

- any `firebase/database` write API (`set`, `update`, `push`, `remove`, `runTransaction`, `setWithPriority`,
  `setPriority`, `onDisconnect`, `serverTimestamp`, `increment`) outside those seven files; each may import only
  `update`, `serverTimestamp` and `push`, call `push(ref)` only without a value, and call `update()` only on the root,
  only in the listed shapes (flags, status, notes, frozen, summary: one each; surveys: upload = dataset + pointer +
  history, save = dataset alone, switch = pointer + history; labels: def + history, assignment + history), with the
  paths from its own paths function (`flagPaths()`, `statusPaths()`, `notePaths()`, `frozenPaths()`, `uploadPaths()` /
  `datasetPaths()` / `activePaths()`, `summaryPaths()`, `labelDefPaths()` / `assignPaths()`); allowed prefixes:
  `dashboardFlags/`, `dashboardFlagHistory/`, `dashboardStatus/`, `dashboardStatusHistory/`, `dashboard/notes/`,
  `dashboard/frozen/`, `dashboard/surveys/`, `dashboard/surveyActive/`, `dashboard/surveyActiveHistory/`,
  `dashboard/summary/`, `dashboard/summaryHistory/`, `dashboard/labelDefs/`, `dashboard/labelDefHistory/`,
  `dashboard/sessionLabels/`, `dashboard/sessionLabelHistory/`, each file only its own;
- a namespace or dynamic import of `firebase/database`, any other Firebase module (Firestore, Storage, compat, …),
  raw HTTP (`fetch`, XHR, `sendBeacon`, PUT/POST/PATCH/DELETE) or a database URL outside `src/firebaseConfig.ts`.
  The one exception is `src/data/labApi.ts` ([AI tutor](#ai-tutor)), which may call `http://127.0.0.1:8769/api/local/`
  and nothing else, and may not import Firebase, store or log anything.

`src/data/flags.test.ts`, `statusOverrides.test.ts`, `notes.test.ts`, `frozen.test.ts`, `surveys.test.ts`, `summary.test.ts` and `labels.test.ts` check the
same writes at runtime with a mocked SDK. The record shapes, limits and parsers of `dashboard/` are in
`src/data/dashboardRecords.ts` (no Firebase import). Notes have their box on the session page ([Session
page](#session-page)), freezing has its UI on the Overview ([Downloads](#downloads)) and surveys have the Surveys
page ([below](#surveys-d4)).

### Surveys (D4)

`src/model/survey.ts` (pure) turns a survey export into what is stored. `parseSurveyCsv` (Papaparse 5.7.1, pinned)
reads comma / semicolon / tab files; `profileColumns` types each column (number; category = ≤ 40 characters, ≤ 20
distinct values, ≤ 4 words; text; empty; "n/a", "-", "missing" … count as blank) and marks personal data: a header
that names a name, email, phone, address / location, IP address or birth date, or values that are emails or IP
addresses. Personal-data columns are never stored, not even as the ID column, whatever is picked; only number columns
are ticked by default (free text and categories are off). `buildSurveyDataset` stores only the picked columns, under
keys `c00`–`c59` (≤ 60), with the header as the label, one row per **normalized participant ID** (trimmed, NFKC,
lower case, leading zeros kept: ` User12 ` → `user12`, `0013` stays `0013`); IDs that can't be keys (anything but
a–z, 0–9, `_`, `-`; > 64 characters), blank or repeated IDs, non-numbers in a number column and categories over 40
characters are left out and listed in its report. ≤ 2,000 rows. `joinSurvey` joins the rows to sessions on the
normalized ID and returns both unmatched lists. Each upload is a new dataset; nothing is overwritten or deleted.
`saveSurvey()` writes the dataset alone (the page's Save), `setActiveSurvey()` makes a dataset the one in use for its
instrument (pointer + history in one update), and `uploadSurvey()` does both at once.

**Surveys page** (`/surveys`, the clipboard icon in the top bar, not a tab; its own chunk, so only this page loads
the CSV parser):

- **Upload**: pick a CSV (≤ 5 MB) → the column list (participant ID radio, Store checkbox, detected kind, filled
  cells, number / category) and the first 10 rows → dataset name + instrument (free text, suggestions SUS, UEQ, IMI,
  presence, NASA-TLX, Leppink, SAM) → **Save dataset** → **Use this dataset for <instrument>**. Personal-data columns
  are locked off with the reason and masked (•••) in the preview; free text is unticked; a summary lists the rows and
  columns to store, how many IDs match a session, and every skipped row or cell. Choices: `src/model/surveyUpload.ts`.
- **Datasets**: name, instrument, rows, matched IDs (with any run), columns, by, date, active; **Use** sets the
  active one; **Archive** hides a dataset **in this browser only** (localStorage): the rules have no archive node, so
  archiving is not shared between accounts. Nothing is ever deleted. The active dataset can't be archived.
- **Correlations**: for each (minutes in module, post %, normalized gain) × module × number score column of the
  active datasets: n, Pearson r and Spearman ρ (average ranks for ties); "—" when n < 3, greyed and marked "(few)" when
  n < `smallN`. Participants = the sessions passing the filters, per module the participant's earliest run that
  visited it; gain only for paired participants. `src/model/correlation.ts`.
- **Unmatched IDs**, per active dataset: survey IDs with no run at all, and participants (current filters) with no
  survey row.
- **survey_scores.csv**: `participantId, instrument, column, value, dashboard_version`, one row per participant ×
  filled score of the active datasets (page button: everyone; the Sessions **Raw data** menu: the participants
  passing the filters).

Scores next to participants: the session page has a **Surveys** block (each active dataset's columns for that
participant, or "No <instrument> row"), and Sessions has a **Survey columns** menu (off by default; the picked columns
stay in the URL as `?scores=SUS.c00,…`). Lookups, the unmatched lists and the CSV rows are `src/model/surveyScores.ts`
(types only from `survey.ts`, so those pages don't load the parser).

Where the data lives (`src/surveys/SurveysProvider.tsx`, `useSurveys()`): signed in, `dashboard/surveys` and
`dashboard/surveyActive` are read live, and the last snapshot is cached in IndexedDB (`virle-dashboard` →
`surveys`, per account) so the page paints before the read answers. While the read is **refused (rules not
published)** the page says "Survey storage isn't switched on yet (database rules not published)", the cache is
dropped, and uploads and Use choices are kept in this browser only (IndexedDB), marked **not saved**. With fixtures
everything is in memory in the tab. To try it: `npm run dev:fixture`, open Surveys, upload
`fixtures/surveys-synthetic.csv` (fake IDs User11–User30, SUS and NASA-TLX 0–100, plus `name`, `email` and free-text
`comments` columns to show the locks), type `SUS`, Save, Use.

## AI tutor

The **Tutor** tab has two pages: `/tutor` (Insights) and `/tutor/pair` (**Pair headsets**). Nothing on them writes to
Firebase.

**Insights** shows how learners use the tutor, from the `tutor_*` events of the runs in view. No build sends them yet, so
the live page says "No tutor sessions yet". The definitions are in `src/model/tutor.ts`:

- **Runs**: `schemaVersion` 3 or later with `llmAssistant: true`, passing the filters; the last 30 days unless a date is
  set or "Show all dates" is pressed. Dev trials follow the same toggle as every page.
- **Failure rate** = busy, error or timeout ÷ exchanges that ran to their end (`endedBy` finished, skipped, timeout or error).
  *Abandoned* (cancelled, or left the scene) and *declined* (too little evidence, private information) are counted
  separately and are not failures.
- **Ratings** join a question by run and `n`, and only within the same scene row. The first rating of an item stands.
  Newer builds ask one question, `confidence` 1 to 7 (median, count per value; 3 or less is listed as doubted); older ones
  asked `helpful` and `clear`, yes or no. Neither is converted into the other, and an unrated answer is never a 0.
  For `confidence`, only answers the learner asked for (trigger `question` or `help`) can be "unrated": the headset does not
  ask after hints the tutor gives by itself.
- **What learners asked for** (`answerKind`: `answer`, `simpler`, `locate`): replies to what the learner started; a reply without the
  field came from an older build and is an answer. `locate` ("show me where") puts a marker on an object (`shown` = its id, only when
  it appeared) and uses no AI: $0, state `no_ai`, never "not recorded"; it is not "unrated" and not part of "With sources".
- **Shown how to ask** (`tutor_link` with `intro: elia | card`, once per participant; not a change of the connection), beside those
  of them who never asked. No entry reads "not recorded", never "not shown": older builds don't log it and it can be lost offline.
- **App builds**: when the tutor speaks up by itself changes between builds. With more than one build in view a table keeps them
  apart; use the App build filter before comparing hints or costs.
- **Skipped** (`endedBy: skipped`, status ok): the learner stopped the voice part-way. Counted as answered, not abandoned.
- **Cost** (`src/model/tutorCost.ts`): an estimate at list price from the token counts of each `tutor_question` (`model`, `calls`,
  `tokIn`, `tokOut`, `tokCached`): ((in − cached) × input + cached × cached price + out × output) / 1M. Prices are in
  `src/config/tutorPrices.json`, one row per model and start date; to change a price add a row (new date) or correct one, and old
  sessions follow. No counts, or calls with 0 tokens = "not recorded", a model without a row = "price not set": both are left out
  of the totals and counted beside them, never $0. Cost is split into "asked by the learner" (trigger `question`, `help`) and
  "automatic hint" (`mistake`, `success`, `reflection`, `revisit_check`). Storage of cached text is not included. Only readers
  see costs: not the viewer pages, the published summary or the Summary PDF.
- **Loading** (`src/data/tutorEvents.ts`): one `virleEvents/<runId>` read per run, 6 at a time, kept in the tab's memory.
  Live runs are read again every minute while a page is open. Never a listener, never in a frozen dataset.
- **Data checks** (on the page, and in "Is the data clean?" on the Overview) cover the runs read in this tab: tutor
  events on a run without the flag, unknown values, ratings that match no question.
- `/tutor?session=<runId>` lists one session's questions in order. The session page has the same totals per scene visit.

**Answer text** never leaves the lab laptop. With the laptop's key, the question list asks the tutor on that computer
for it every 5 s and shows it; `src/tutor/answerText.test.ts` checks that it is stored nowhere and is in no dashboard
download. "Save the laptop's answers" saves the laptop's own CSV, straight from the tutor.

**Pair headsets** connects headsets to the AI tutor that runs on the lab laptop. `START_TUTOR_WIFI.cmd` on the laptop
opens `…/ViRLE-Dashboard/tutor/pair#tutor-key=<32 hex>`; the page then talks to the tutor on the same computer
(`http://127.0.0.1:8769`), shows a 9-digit code for 10 minutes and lists each headset as it pairs.

- **Key**: new at every tutor start. `src/tutor/keyStore.ts` is the first import of `main.tsx`: on any route it moves the
  key to sessionStorage `virle.tutorKey` and takes it out of the address bar before the router or the sign-in screen
  runs. A 403 from the laptop forgets it.
- **Without a key there is no request to 127.0.0.1** (browsers would ask every reader for local-network access). The
  page shows how to start the tutor instead.
- States, wording and polling are pure functions in `src/tutor/pairState.ts`; the requests are in
  `src/tutor/pairController.ts`. An open window counts as *pairing* even while speech is still loading: the launcher
  opens the first one at once.
- The code is in the page's memory only: never stored, logged or exported.
- The page has no filter row and doesn't wait for the study data.

To try it without the laptop: `npm run dev:fixture` and, in a second terminal,
`npm run mock:lab -- --state pairing` (or `starting`, `gemini`, `ready`, `expiring`, `closed`), then open the link it
prints. With `npm run dev:tutor` instead, the mock also answers for that fixture's questions. Type `pair`, `wrong`, `expire`, `speech` … in its window to change the state. The laptop accepts only the
published site and `http://localhost:5173` as origins, so the dev server must be on port 5173.

## Database rules

`database.rules.json` is the full rules file to paste in the Firebase console (Realtime Database → Rules). **It is
the rules published on 2026-12-22** (`rules/published-2026-12-22.rules.json`, the current baseline):
`rules/rules-file.test.ts` fails unless the two are byte-identical. That publish was the 2026-12-20 rules
(`rules/published-2026-12-20.rules.json`, kept as history) plus one new top-level node, `virleTutor` (49 lines): the text
of a tutor question and its answer. The 2026-12-20 publish was the 2026-12-12 rules
(`rules/published-2026-12-12.rules.json`, kept as history) plus the custom-label block (55 lines under `dashboard/`,
`rules/base-2026-12-17-labels.rules.json`) plus the schemaVersion 3 blocks (127 lines): `dashboard/idBatches`,
`dashboard/m4QuestionsHistory`, `dashboardAdmins`, `publicConfig/m4Questions`, `virleEvents` and `virleParticipants`.
The test also checks that cutting the v3 blocks out of the file gives the labels base byte for byte, and cutting the
label block out of that gives the 2026-12-12 file, so every earlier rule is unchanged (+182, −0 against 2026-12-12).
Older bases (`published-2026-12-10`, `base-2026-12-11*`) document how the 2026-12-12 rules were built.

- Flags: a reader on `dashboardReaders/`, a run that exists in `virle/runs`, non-null data (no deletes); `by` must be
  the signer's email, `atMs` the server time, `note` ≤ 200 characters, `reason` ∈ dev_trial / pilot / withdrew /
  duplicate and only with `devTrial: true`, no other keys; history entries are write-once.
- Status overrides: as flags, plus `status` ∈ completed / quit_early / in_progress, required unless `cleared == true`
  (a clear carries no status). There are no module-level overrides: any `modules` key is denied.
- `dashboard/`: read by readers only (the same expression as `virle/.read`); writes are granted only on a record
  (never on `dashboard/` or a whole feature node), always to a reader, always with non-null data; `by` = the signer's
  email, `atMs` = server time, no other keys. Notes: write-once, the run must exist, text 1–1000, key a push id.
  Frozen: write-once, id `YYYY-MM-DD_<pushId>`, versions 1–100 characters, `rawSha256` 64 lower-case hex,
  `analysisCsv` 1–2,000,000 characters. Surveys: write-once, key a push id, `name` 1–80, `instrument`
  `[A-Za-z0-9_-]{1,32}`, `columns/c00…c59` = `{ label 1–80, type number | category }`, `rows/<id>` with `<id>`
  `[a-z0-9_-]{1,64}` and only defined columns: a number in a number column or a 1–40-character string in a category
  column. `surveyActive/<instrument>` = `{ datasetId, by, atMs, note? ≤ 200 }` must point at a dataset (existing or
  written in the same update) whose instrument is that key; it can be replaced, never deleted; its history is
  write-once. The 2,000-row limit is checked by the client (rules can't count children).
- Custom labels (published 2026-12-20): `dashboard/labelDefs/<labelId>` (`labelId` a 20-character push id) =
  `{ name 1–40 with no leading or trailing space, color ∈ slate / blue / teal / green / amber / orange / red / purple,
  description? ≤ 200, archived boolean, by, atMs }`; `dashboard/sessionLabels/<runId>/<labelId>` = `{ on boolean, by,
  atMs, note? ≤ 200 }`, only for a run in `virle/runs` **and** a label in `labelDefs` (checked against the stored data,
  so a label and its first assignment are two writes). `labelDefHistory/<labelId>/<pushId>` (same shape as the def,
  label must exist) and `sessionLabelHistory/<runId>/<pushId>` (`{ labelId, on, by, atMs, note? }`, run and label must
  exist) are write-once. All four: written only on a record, by a reader, with non-null data (no deletes: a label is
  archived, an assignment set `on: false`), `by` = the signer's email, `atMs` = server time, no other keys; read through
  `dashboard/.read` (readers only, never viewers). The 50-label and 15-per-session limits and unique names (ignoring
  case) are checked by the client.
- Viewers (D5): `dashboardViewers/<key>` is console-only (`.write: false`); a signed-in, verified user may read
  exactly their own entry (`dashboardViewers/<their key>`), nothing else of the list, so the app can tell whether they
  are a viewer. `dashboard/summary` and `dashboard/summaryHistory` add a `.read` for readers **or** viewers
  (`isViewer` = the `isReader` expression with `dashboardViewers` in place of `dashboardReaders`); no other rule
  mentions viewers, so a viewer reads nothing else and writes nothing. `summary/latest` is written by a reader
  (replaced, never deleted); `summaryHistory/<pushId>` is write-once; both are `{ by, atMs, dashboardVersion 1–100,
  rulesVersion 1–100, schema: 1, json: 2–200,000 characters }`, no other keys.

- schemaVersion 3 (published 2026-12-20; Unity VIRLE_FINAL_DATA_PLAN §2, §7, §10). Headsets write without signing
  in, so every v3 node a headset writes is **write-once** (`!data.exists() && newData.exists()`, no edits, no
  deletes) with closed keys:
  - `virleEvents/<runId>/<NNNNNN>`: `event` ∈ the 22 event names, `seq` 1–999 999 and the key ends with it, `runId`,
    `schemaVersion`; a `task_error` needs `data.code` ∈ wrong_spot / wrong_choice / wrong_touch / wrong_order /
    dropped; strings capped (participantId 40, module 16, scene 100, sceneRow 200, build 100, …, `data/*` 200); any
    other top-level key must be a scalar ≤ 200 characters.
  - `virleParticipants/<6-digit id>/runs/<runId>`: the nine index fields only (`startedAtMs`, `resumeOf` 1–64, `site`
    ≤ 20, …), nothing else.
  - `publicConfig/m4Questions`: read by anyone (the headset loads it); written only by an admin
    (`dashboardAdmins/<key>`, console-only like the reader list) while not `locked`, never deleted; `version` = 1 when
    new, else the old version + 1, `updatedAtMs` = server time (so a partial edit is refused), questions `pre1…post3`
    each `{ stem 1–300, options 0/1/2 { id, text }, distinct ids, correctSlot 0|1|2 }`.
  - `dashboard/m4QuestionsHistory/<id>` and `dashboard/idBatches/<id>`: admin, write-once, `by` = the signer's email,
    `atMs` = server time.

`npm run test:rules` runs `rules/database.rules.emulator.test.ts` on the Realtime Database emulator under the demo
project `demo-virle`, so it never reaches the real database: the 12-case flag matrix of PLAN §12.6, the status matrix
S1–S11, and the `dashboard/` matrices R0–R2 (flag reason; R0: the published shape without a reason still works), D1–D2 (read access, closed elsewhere), N1–N3 (notes), F1–F3
(frozen), V1–V5 (surveys), U1 (headsets, flags and status unaffected) and the viewer matrix W1–W9 (a viewer reads the
summary, its history and their own entry and nothing else, writes nothing; readers publish; history write-once;
invalid records; users on neither list denied; removing the entry revokes; headsets unaffected) and the custom-label
matrix L1–L12 (reads, defs, assignments, missing run, unknown label, deletes, invalid defs, invalid assignments,
history write-once, non-readers, headsets, other dashboard records unaffected) and the schemaVersion 3 file
`rules/v3.rules.emulator.test.ts` (182 cases: events E1–E7, participant index P1–P5, M4 questions Q1–Q5, admins A1,
ID batches B1–B3, history H1, unchanged nodes U1–U2), with headset writes replayed as
unauthenticated REST PATCH / PUT. Nothing here publishes rules: that is done by hand in the console. `firebase.json`
has no `database` target, so `firebase deploy` can't publish them either.

- Tutor text (published 2026-12-22): `virleTutor/<runId>/<rowKey>/<nnn>`, one record per tutor question. Write-once at
  the record, closed keys, read by dashboard readers only (never viewers). Text is capped (question 600, answer 1,600,
  follow-up 240 characters); an answer needs status `ok`; the server stamps the time. An answer the learner skipped is
  saved with `endedBy: "other"` here and `"skipped"` in the `tutor_question` event.

### Publishing (by hand, once, after review)

1. `npm test` and `npm run test:rules` pass on the commit to publish.
2. In the console (Realtime Database → Rules), check the live text equals the newest `rules/published-*.rules.json`
   (now `published-2026-12-22`, which is also `database.rules.json` until the next rules change).
   If it doesn't, stop: someone changed the rules since.
3. Paste the whole `database.rules.json`, **Publish**.
4. Rules Playground spot checks (authenticated, provider Google, with `email` and `email_verified: true` in the
   token): read `dashboard` as a reader → allowed, as a non-reader → denied; write `null` to
   `dashboardFlags/<a flagged runId>` and to `dashboard/surveyActive/SUS` → denied. As a viewer (an email under
   `dashboardViewers/`): read `dashboard/summary/latest` → allowed; read `virle`, `dashboard/notes`,
   `dashboard/labelDefs` → denied. As a reader: write `null` to `dashboard/labelDefs/<an existing id>` → denied.
5. Play one scene in the editor and one on a headset, and confirm both rows arrive (headset writes unchanged).
6. Copy the published text to `rules/published-<date>.rules.json`, point `rules/rules-file.test.ts` at it as the new
   baseline (as `published-2026-12-22` replaced `published-2026-12-20`), and commit. Roll back, if needed, from the console's rules history.

## Viewer accounts (D5)

A viewer (an advisor, an NSF evaluator) sees the Overview's totals and charts and nothing about any one participant.
Hiding pages is not enough, since anyone who can read `virle/` can download it, so viewers are kept out by the
**database rules**: they have no read on `virle/`, `dashboardFlags*`, `dashboardStatus*` or any other `dashboard/`
node, only on the published summary.

**Adding a viewer** (console, no rule change, after the rules below are published): Firebase console → Realtime
Database → Data → add `dashboardViewers/<email lower-cased, every "." replaced by ",">` = `true` (e.g.
`Ada.Lovelace@Uni.edu` → `ada,lovelace@uni,edu`). They sign in with that Google account. Deleting the key (or setting
anything but `true`) revokes access on their next read. Don't also add them to `dashboardReaders/`: a reader gets the
full app.

**Publishing the summary** (a reader, Overview → **Export** → **Publish summary for viewers**; the menu
shows when it was last published): builds `src/model/summary.ts` `buildSummary()` over every study session with no
other filters (the Overview's default view) and writes it as one JSON string to `dashboard/summary/latest`, plus a
write-once copy under `dashboard/summaryHistory/`. Viewers see it as of that moment; publish again after new
sessions. What it holds:

- totals: participants, sessions, completed sessions and %, median session length, mean pre / post (paired visits);
- per module: started, completed, completion %, median active time, mean pre / post with the 95 % CI, Δ, learning gain;
- the flow chart counts (V26) and % correct per graded question; the first and last day with a session.

No run ID, participant ID, email or time finer than a day (`summary.test.ts` checks every key and string on both
fixtures; the low-number rule's label "below User11" becomes a generic one). Every figure carries its n (the n the
dashboard's small-n marks use: a count is its own n; completion uses the module's started sessions; a mean, median
or % its values); 0 < n < `smallN` (3) is stored as `{ value: null, n: null, suppressed: true }` and shows as "< 3".
When exactly one exclusion reason is hidden, the next smallest is hidden too. Differences across levels (e.g. Started
− Included) are not protected further. Size ≤ 200,000 characters (the rules check it; the synthetic data gives
≈ 10,000).

**What a viewer sees** (`src/viewer/`): `AccessGate` asks the database (`src/viewer/role.ts`): readable `virle/` →
the full app; refused, and the user's own `dashboardViewers/` entry is `true` → the viewer app; otherwise the
"not on the reader list" screen. A user on both lists gets the full app; a refused viewer-entry read (rules not yet
published) counts as "not a viewer". The viewer app has one page: KPI tiles, how far people get, pre → post by module,
the flow chart, the module table and % correct per question, "as of <publish date>". No Sessions, Modules,
Questions, Live, session pages, raw data, analysis export, freeze or Export all; every other URL (and any query
string) redirects to `/`. Charts download as PNG / SVG only (`ChartCard csv={false}`); the tables have no CSV.
`npm run dev:viewer` shows this page on the fixture's summary (`.env.viewer`; put `VITE_FIXTURE=local/virle-export`
in `.env.viewer.local` for real data, dev server only).

**Combined publish diff** (what Nathan pastes once; `git diff --no-index rules/published-2026-12-10.rules.json
database.rules.json`): **+141 lines, −0**, every published rule unchanged:

| Node | Lines | From |
|---|---|---|
| `dashboardStatus`, `dashboardStatusHistory` | +28 | status overrides |
| `dashboard/` notes, frozen, surveys, surveyActive (+ history), `.read` | +79 | WP4 (D2, C5, D4) |
| `dashboard/summary`, `dashboard/summaryHistory` | +28 | D5 viewers |
| `dashboardViewers` | +4 | D5 viewers |
| `reason` in `dashboardFlags/$runId` and `dashboardFlagHistory/$runId/$entryId` | +2 | C3 |

## Fixtures

| File | What | In git |
|---|---|---|
| `fixtures/cases.json` | Hand-written runs, one per edge case: full M0→M4, quit in M2, SocialIssues replay, editor run, orphan row, stale run, `pending` participant, one optional M1 trade, M2 retries + pre/post gain, unpaired question, unknown scene, bad row. Written against "now" = 2026-12-02T12:00Z. | yes |
| `fixtures/synthetic-v3.json` | schemaVersion 3 runs with `virleEvents` and `virleParticipants`: study ID 104521 (a run ended by a crash recorded at the next launch with missing event seqs, a resumed run with a login row and an M4 branch changed from social to ethical, a headset dev trial, an index-only run), the test code 999999, a no-login run and an old `User15` run. `npm run fixture:v3` (`npm run dev:v3` generates it first). | no, generated |
| `fixtures/synthetic-200.json` | 200 simulated runs (~4.9 MB), `npm run fixture` (= `tsx scripts/make-fixture.ts --sessions 200 --seed 1`). Deterministic for a given seed. | no, generated |
| `fixtures/surveys-synthetic.csv` | A fake survey export for the Surveys page: User11–User30 (User14 has no run in synthetic-200), `sus_total` and `nasa_tlx` 0–100, a `group` code, free-text `comments`, and fake `name` / `email` columns that the upload locks off. | yes |
| `fixtures/synthetic-live.json` | 4 runs in progress **now** (one fine, one amber + long scene, one red heartbeat, one editor run) and one finished, for the Live page: `npm run fixture:live`, then `VITE_FIXTURE=synthetic-live` in `.env.fixture.local` and `npm run dev:fixture`. The times are relative to when it was generated: regenerate it after 30 min. | no, generated |

Both files hold `{ "virle": { … } }` in the exact schemaVersion-2 shape the headsets write. Never put real data
exports in `fixtures/` itself: `fixtures/local/` and `*.export.json` are git-ignored.

To look at real data without signing in, export the `virle` node from the Firebase console (Realtime Database →
Data → ⋮ on `virle` → Export JSON) to `fixtures/local/virle-export.json` and run `npm run dev:export`
(`.env.export`: `VITE_FIXTURE=local/virle-export`; any `local/<name>` works). `fixtures/local/` is loaded only by
the dev server (`import.meta.env.DEV`), never by `vite build`. Don't commit, copy or upload the export.

## Layout

| Path | What |
|---|---|
| `src/model/` | Pure TypeScript (no React, no Firebase, no `any`): `types.ts`, `normalize.ts` (raw `virle` → sessions, effective status, module states, scores, warnings), `aggregate.ts` (overview, module/scene/question/task/metric summaries, question pairs, item stats, weekly accuracy, percentiles, normalized gain), `filters.ts`, `csv.ts`, `pairs.ts`, `config.ts`, `visuals.ts` (chart-ready rows), `subset.ts` (click-through session subsets). Shared by the app, the tests and a later Node job. |
| `src/config/modules.json` | Scene lists per module (required / optional / untracked, `optionalMin`, M4's `legacy` layout) and tunables (`staleAfterHours` = the activity window, `smallN`, `itemAnalysisMinN`, `questionPairs`, `studyFilter`). Update by hand when ModuleMenuConfig changes in Unity. See [Counting rules](#counting-rules). |
| `src/data/` | Data sources (`firebase`, `fixture`) and the React provider that normalizes each snapshot; `useData()` also reports the live connection and error kind. |
| `src/export/` | Chart and table downloads: `snapshot.ts` (chart DOM → standalone SVG → 2× PNG, in the browser), `tableCsv.ts`, the Export all registry. File names and captions are pure helpers in `src/model/exportMeta.ts`. |
| `src/flags/` | Study / dev-trial flags: `FlagsProvider` (live flags, writes through `src/data/flags.ts`), `FlagControl` (badge + Change label dialog, with the optional exclusion reason), `FlagHistory`. |
| `src/status/` | Status overrides: `StatusProvider` (live overrides, writes through `src/data/statusOverrides.ts`), `StatusControl` (status badge + Set status / Mark complete dialog, required reason), `StatusHistory`. |
| `src/labels/`, `src/model/labels.ts`, `src/data/labels.ts`, `src/pages/SettingsPage.tsx` | Custom labels: `LabelsProvider` (live labels, writes through `src/data/labels.ts`), the header chips + picker (`SessionLabels.tsx`), `LabelHistory`, the table cell, the def form; the pure model (parsers, limits, chips, the any-of / none-of filter and its URL form); the Settings page. See [Custom labels](#custom-labels). |
| `src/notes/` | Researcher notes (D2): `NotesProvider` (live notes, writes through `src/data/notes.ts`), `NotesBox` (the session page's list + add box), `notesState.ts`. |
| `src/model/endReason.ts`, `src/model/sceneTimeline.ts` | B7 end reason (`endReason(session, nowMs)`) and the B2 scene timeline rows with America/New_York ("ET") and UTC times. |
| `src/model/flow.ts`, `src/charts/flow.tsx` | Participant flow chart V26 (C3): `flowCounts()` and its plain-SVG CONSORT drawing. See [Participant flow chart](#participant-flow-chart-v26). |
| `src/model/live.ts`, `src/pages/LivePage.tsx` | Live page (D1): `liveRows()`, the alert rules and their tunables (`LIVE`). |
| `src/model/quality.ts`, `src/charts/quality.tsx` | Question quality table (D3) on the Questions page. |
| `src/components/SummaryPrint.tsx` | Summary PDF (D6): the one-page print sheet and its print stylesheet. |
| `database.rules.json`, `rules/` | The database rules to paste in the console, the published baseline, and their tests. |
| `src/data/notes.ts`, `frozen.ts`, `surveys.ts`, `dashboardRecords.ts` | Writers and record shapes for `dashboard/` (notes, frozen datasets, surveys). |
| `src/model/analysisExport.ts`, `src/frozen/`, `src/components/AnalysisExport.tsx` | B9 analysis export (one row per participant × module) and C5 Freeze dataset (`freeze.ts` builds the record without Firebase, `useFrozen.ts` lists and writes through `src/data/frozen.ts`). |
| `src/version.ts`, `scripts/buildInfo.ts` | Dashboard version and DATA_RULES.md version, set at build time by `vite.config.ts`. |
| `DATA_RULES.md`, `docs/data-rules/` | The dated data rules (C4) and a copy of each version. |
| `src/model/survey.ts` | Survey CSV parsing, personal-data columns, ID normalization, the stored dataset, the survey ↔ session join. |
| `src/model/surveyUpload.ts`, `surveyScores.ts`, `correlation.ts`, `src/surveys/`, `src/pages/SurveysPage.tsx` | Surveys UI (D4): upload choices, scores per participant, unmatched lists, `survey_scores.csv`, the correlation table; `useSurveys()` provider with its IndexedDB cache. |
| `src/auth/` | Google sign-in (`AuthProvider`, `useAuth()`), and the sign-in / not-on-list screens (`AccessGate`, which also picks reader / viewer / not on the list). |
| `src/model/summary.ts`, `src/data/summary.ts`, `src/data/viewerRole.ts`, `src/viewer/`, `src/components/PublishSummary.tsx` | Viewer accounts (D5): the aggregate summary with small-n suppression, its writer, the own-entry read, the role table (`role.ts`), the viewer app and page, and the Publish button. See [Viewer accounts](#viewer-accounts-d5). |
| `src/pages/`, `src/components/` | UI: one page per route (`/`, `/sessions`, `/sessions/:runId`, `/modules/:moduleId`, `/questions`, `/live`, `/surveys`) under `Layout` (five tabs, a Filters menu, Show dev trials, live indicator, the Surveys icon, the Settings gear → `/settings` while labels can be read). Each page's title is the question it answers. The Overview's collapsible **Data checks** strip (`DataChecks.tsx`, `?checks=1`) replaces the old Health page; the **Raw data** menu on Sessions and Modules (`ExportMenu.tsx`, `?export=1`, the seven CSV files plus `session_labels.csv` while labels can be read, plus `survey_scores.csv` when a survey dataset is in use) replaces the old Export page. `/health` redirects to `/?checks=1` and `/export` to `/sessions?export=1`, both keeping the filters. |
| `src/styles/motion.css` | Short CSS-only motion: 150 ms page fade (only when the tab or session changes by a click; another module, other filters or `?checks=1` swap only the content below the switcher, 120 ms; the switchers' active outline slides in 150 ms), 120 ms hover/focus, 180 ms disclosures. All off under `prefers-reduced-motion: reduce`. |
| `src/charts/rows.ts`, `src/lib/rowLayout.ts` | Horizontal charts with a name per row: names left of the bars, or above them in a card under 480 px, so phones keep bars of at least 180 px. New row charts use `rowAxis` instead of their own left margin (tested). |
| `src/styles/viz.css` | Colour tokens. A session or module state has one `--state-*-fill` (areas) and one `--state-*-ink` (icons, text, thin lines; at least 4.5:1) per theme; `viz.test.ts` checks contrast, that both dark blocks match, and text of at least 12 px. |
| `src/lib/terms.ts` | Plain names and hover explanations; `terms.test.ts` keeps jargon ("small n", "p25", "Δ") off the pages. |
| `src/lib/chartDraw.ts`, `src/components/useDrawIn.ts` | Charts draw themselves (Web Animations API on the SVG Plot renders; transform, opacity and stroke-dashoffset only), once per chart per page visit when ≥ 25 % of it scrolls into view, and again at 0.6 × speed after a change of module or filters; never for live data, resizes, exports or under reduced motion. Pointing at a chart mid-draw finishes it; tips and clicks work throughout. Axes and gridlines fade in over 120 ms, then: bars grow from the baseline in 340 ms, 20 ms apart (≤ 210 ms), stacks as one unit, value labels fade in 100 ms after their bar; lines draw in 500 ms, then end dots pop (150 ms); V4 pre dot → connector (320 ms) → post dot → label; box plots open from the median (300 ms), whiskers extend (200 ms), single visits fade (120 ms); V6 cells fade and scale 0.9 → 1 (140 ms, 25 ms per row + 10 ms per column, all in within 500 ms); V21 visits sweep in left to right within 600 ms. Every chart is done within 800 ms of entering view. Timings: `DRAW` in `src/lib/motionTiming.ts`. |
| `src/lib/motion.ts`, `src/components/useTableMotion.ts` | Table motion (Web Animations API, transform / opacity / background only): rows fade and rise 4 px in 160 ms (+15 ms per row, first 20 rows) on first render and when a filter or Show dev trials changes the rows; a sort slides rows to their new places in 200 ms (tables of ≤ 100 rows); a clickable row shows its pressed state for 80 ms before it opens; completion bars grow over 300 ms on first show; a cell whose value changes in a live update fades a highlight out over 600 ms (at most once per cell every 2 s); the chart/table toggle fades the new view in over 150 ms; downloads show ✓ for 1.2 s. Sort and open state never rely on the motion: `aria-sort` on the header, native `<details>` (expanded state) on the rows that open. Under reduced motion all of it is instant and the cell highlight stays for 1 s without fading. Timings: `MOTION` in `src/lib/motionTiming.ts`. |
| `src/charts/` | The v1 charts (Observable Plot; the session timeline and answer grid are plain SVG/HTML). |
| `src/state/` | URL filters (`url.ts`: every link keeps the query string), cached per-filter analysis, theme. |
| `scripts/` | Fixture generator; `check-pages-build.ts` (checks `dist/` after `build:pages`). |

## Downloads

Every chart has a **Download** menu (the icon next to Show table) with three formats:

- **PNG** (2×) and **SVG**, in the current theme. They show the title, a caption with the population ("Study only" or
  "Including dev trials") and the active filters, the data time, the legend, and the chart.
- **CSV** of the rows in the chart's table view.

Every table also has a **CSV** button. The Overview's **Export** menu holds Export all, Analysis export, Freeze dataset,
Publish summary for viewers and Summary PDF. **Export all** saves one `.zip` with every chart as PNG and CSV,
every table as CSV, and a `README.txt` that lists the filters, the data time, the counts, the dashboard version and the
DATA_RULES.md version. All files follow the current filters and the Show dev trials toggle, and are named
`virle_<page>_<chartId>_<YYYY-MM-DD>_<study|all>.<ext>`, for example `virle_overview_v6_2026-12-04_study.png`. CSVs are
UTF-8 with a BOM so Excel opens them cleanly. Everything is built in the browser; nothing is sent anywhere.

**Version on every export (C5).** The dashboard version is `package.json` version + short git SHA + build date (UTC),
e.g. `0.3.0+de838d8 2026-12-11` (`+unknown` without git), defined as `__APP_VERSION__` by `vite.config.ts`
(`scripts/buildInfo.ts`) and shown in the page footer. Every CSV (tables, charts, the six raw-data files, the analysis
export) ends in a `dashboard_version` column, the Export all `README.txt` has `Dashboard:` and `Rules:` lines, and every
PNG / SVG caption ends in `Dashboard <version>`.

**Analysis export (B9).** **Analysis export**, in the Overview's **Export** menu, saves `virle_analysis_<YYYY-MM-DD>_<study|all>.csv`: one
row per participant × module M0–M4 (every participant gets all five rows), for matching to surveys by participant ID.
Columns: `participant_id, run_ids, module, completed, active_minutes, pre_first_pct, post_first_pct, m4_branch,
m4_version, end_reason, build, headset_id, personalization, llm_assistant, dashboard_version, data_snapshot_utc,
m1_trade, m3_task, m4_scenario, scene_repeats, question_retries`.
Active minutes = Σ scene-visit durations in the module, **pauses not subtracted**: the headset records pauses per run
only (`pauseCount`, `pausedTotalSec`, no times), so they can't be put in a module. `build` is the run row's `build`,
else `1.0`; `headset_id`, `personalization`, `llm_assistant` stay empty until Unity sends them. Built by
`analysisRows()` in `src/model/analysisExport.ts`; every rule is in [DATA_RULES.md](DATA_RULES.md) §12.

**Freeze dataset (C5).** In the same menu, **Freeze dataset** (signed-in readers) writes one write-once record through
`src/data/frozen.ts`: `dashboard/frozen/<YYYY-MM-DD>_<pushId>` = `{ by, atMs, dashboardVersion, rulesVersion,
rawSha256, analysisCsv }`, where `analysisCsv` is the analysis export of every study session (no other filters),
`rulesVersion` the `Version:` line of DATA_RULES.md and `rawSha256` the SHA-256 of the raw `virle` snapshot as JSON with
sorted keys. The same dialog lists the frozen datasets; each downloads again byte for byte
(`virle_analysis_frozen_<id>.csv`). Like Change label, it is hidden while signed out and while the database refuses
to read `dashboard/frozen` (rules not published yet). With fixtures, frozen datasets are kept in memory in the tab.

## Study sessions and dev trials

Every page shows **study sessions** only unless the top bar's **Show dev trials** is on (`?dev=1`). The rule is
`studyFilter` in `modules.json` (`src/model/studyFilter.ts`): a session is study data only if its environment is
listed (`device`), it started on or after `startedOnOrAfter` (local midnight), its participant is `User<n>` with
n ≥ `minParticipantNumber`, and its run id is not in `excludeRunIds`; `includeRunIds` overrides the rule. Everything
else is a dev trial, shown with a "Dev trial (auto)" badge and its reasons; the Overview's Data checks strip lists them grouped by reason, and a
dev trial's session page still opens by direct link. The environment select (`?env=device`) is an extra filter.
`cases.json` has only User1–User10, so with the committed rule it shows 0 study sessions: turn on Show dev trials.

schemaVersion 3 runs (6-digit study IDs) skip the `User<n>` rule and are sorted by the run row's
`participantIdSource`: `typed` → study; `test_code` (999999), `none` (no login) and `editor` → dev trial. A run row
with `devTrial: true` is a dev trial too ("dev trial on the headset"); `devBuild` alone never is. A Change label flag
still wins both ways ([DATA_RULES.md](DATA_RULES.md) section 1).

A reader can override the rule for one session on its page (**Change label**): Study or Dev trial, with an optional
note (≤ 200 characters). The flag lives in `dashboardFlags/<runId>` = `{ devTrial, by, atMs, note? }`, overrides the
rule both ways, and is never deleted ("unflag" = set the other label); every change also adds a write-once entry under
`dashboardFlagHistory/<runId>`, shown as one line under the session header. No flag = the automatic rule; no session
is backfilled.

When Dev trial is picked, an optional **reason** says why the run is excluded: Dev trial, Pilot, Withdrew consent or
Duplicate run (`reason` in the flag record; the rules allow it only with `devTrial: true`). Without one, and for every
run the automatic rule excludes, the flow chart counts it as "Dev trial", with the rule's reasons (editor run, before
the start, below User<n>) listed under that box. The reason shows in the flag history line ("Flagged as dev trial
(pilot) by …").

Change label appears once `database.rules.json` is published. Until then the database refuses to read
`dashboardFlags/`, and the session page shows only the automatic label, with no control, history or error text.

| Flag | Rule | Label |
|---|---|---|
| none | passes | Study |
| none | fails | Dev trial (auto) |
| `devTrial: true` | any | Dev trial · flagged by `<by>` |
| `devTrial: false` | any | Study · confirmed by `<by>` |

Flags load live (`onValue` on `dashboardFlags`, `src/flags/FlagsProvider.tsx`). The label changes only after the
server accepted the write; when signed out, offline, or denied (not a reader, rules not published) the error is shown
and the label stays. With fixtures, flags are kept in memory in the tab only. `sessions.csv` gains `devTrial` (label
in effect), `flaggedBy` and `flaggedAtUtc`.

### Status overrides

Sometimes the headset data is right but the study protocol differs in a way the [counting rules](#counting-rules) don't
cover (they already count the old M4 layout, where Social was cut short on purpose, as complete). On a session page a
reader can **Set status**: the overall session status (completed / quit early / in progress), or **Mark complete** (B1:
the same dialog with completed picked; shown while the status isn't completed). Every override and every clear needs a
**reason** of at least 5 characters (`REASON_MIN` in `src/status/statusState.ts`, ≤ 200): without one Save stays
disabled and `StatusProvider` refuses the write (the rules don't check it). The researcher is the signed-in email
(`by`). Only the overall status can be set: module data (states, completion, scenes, scores) always stays exactly as
computed from the recorded data.

The override lives in `dashboardStatus/<runId>` = `{ status, by, atMs, note? }`; **Clear override** writes
`{ cleared: true, by, atMs }` (never a delete); every change adds a write-once entry under
`dashboardStatusHistory/<runId>`, shown as a line under the session header. `src/model/statusOverride.ts`
(`effectiveStatus`, `applyStatusOverrides`) applies it in `getAnalysis` before the study split and the filters, so the
KPIs, the status filter, V3, the Sessions table status column and `sessions.csv` count the status set by hand; module
numbers (funnel, completion, V6, V15, V20, module tables and CSVs) always use the computed states. The computed status
stays on `session.override`; a **manual** tag (pen + "manual", tooltip "Set by X on date; recorded as Y" + the
reason) shows wherever an overridden status shows: the session header (with "automatic: <status>" beside it, and
Automatic / Final status in the page's facts), the Sessions table status cell and the session's V6 row (and V6's table
view, which gains a Status column). The Overview's Data checks lists them ("Overridden statuses: N").
`sessions.csv` gains `statusOriginal`, `statusOverride`, `statusSetBy`, `statusSetAtUtc` (and, for the
[session page](#session-page), `endReasonLabel`, `lastHeartbeatUtc`, `notes`). Like Change label, Set status stays hidden while signed out and until the rules are published.

## Custom labels

Shared tags a reader puts on a session ("Pilot cohort", "Tracking lost", …), next to Study / Dev trial. They **never**
change a status, the study / dev classification or any count: they only find and filter sessions.

- **Session page header**: the session's chips come after the status, Set status and Change label; × on a chip removes
  it (`on: false`). **Label** (tag icon) opens a picker: type to filter, ↑ / ↓ and Enter to toggle; when no label has
  that name a **Create "…"** row opens a name / colour / description form, then adds the new label. Archived labels show
  greyed and dashed, can be removed but not added. A line under the header shows the latest label change (all of them
  behind a toggle).
- **Sessions table**: a Labels column (up to three chips, then "+N"; the tooltip lists all; sorts by count).
- **Filters menu**: Labels, **Any of** (keep sessions with at least one) and **None of** (drop sessions with any);
  a label is in one list at most. URL: `?labels=<id>,<id>&nolabels=<id>`, kept by every link like the other filters.
  Archived labels are offered only when a session in view has one. Applied last, after the other filters.
- **Settings** (gear in the top bar, `/settings`), Labels: every label with its chip, colour, description, how many sessions
  have it, last edit, an **Archived** switch and **Edit**; **New label**. Labels are never deleted.
- **Exports**: `sessions.csv` gains `labels` (names, `; `-joined); `session_labels.csv` (Raw data menu and Export all)
  lists every assignment record of the sessions in view (`runId, participant, labelId, labelName, on, by, atUtc`; on
  first; a label id that starts with `-` gets a leading `'` like any CSV cell, so Excel doesn't read a formula). PNG /
  SVG captions and the Export all README list an active label filter.
- Limits (client): 50 labels (archived count), 15 per session, names unique ignoring case and spacing, name ≤ 40,
  description and note ≤ 200.

Everything stays hidden (no Labels section, no column, no Labels filter, no chips) while signed out and while the database refuses
to read `dashboard/labelDefs` (rules not published yet); `?labels=` is then ignored. Viewers never get labels (the
rules deny them and the viewer summary never applies a label filter). With fixtures, labels are kept in memory in the
tab; `npm run dev:labels` starts with 10 demo labels on 60 sessions (one archived).

## Session page

`/sessions/:runId` adds, under the header:

- **End reason** (B7, `src/model/endReason.ts`): "Ended: app closed · last activity 14:32 ET" (or "Still running",
  "No end recorded"). First match: the run's `endReason` (finished / new participant / app closed / headset off — only
  when the headset sends `headset_off`; any other value is shown as sent); then, only when the run has
  `lastHeartbeatAtMs` (Unity A5): heartbeat ≤ 2 min old (`HEARTBEAT_STOP_MS`) → still running, else **crash**; then the
  computed status `in_progress` → still running; otherwise **no end recorded** (every run before A5). The time is the
  last heartbeat once the run has one ("last heartbeat 14:32 ET"), else the last activity. `now` is the time the data
  was loaded, the same as for the session status. Also an **End reason** column on Sessions and `endReasonLabel` in
  `sessions.csv` (`endReason` stays the headset's raw value).
- **Scene timeline table** (B2, `src/model/sceneTimeline.ts`) under V21: #, scene, module, attempt, entered, left,
  minutes, entry, status, one row per scene visit, times in America/New_York with an "ET" suffix (EST or EDT as it
  applies). A visit without `endedAtMs` shows **no exit logged** and no minutes: nothing is guessed (not from
  `durationSec` or the next visit). Its CSV button (also in Export all) writes one row per visit with `enteredEt` /
  `leftEt` ("2026-11-30 17:14:53 ET") and `enteredUtc` / `leftUtc` (ISO 8601).
- **Researcher notes** (D2, `src/notes/`): the run's notes, oldest first, and an Add note box (1–1000 characters,
  written by `src/data/notes.ts`; write-once, so a correction is a new note). Notes go into `sessions.csv` (`notes`,
  `; `-joined) and a new `session_notes.csv` (runId, participantId, atUtc, by, text; one row per note) in the Raw data
  menu. Like Change label and Set status, the box stays hidden while signed out and until the rules are published (the
  read of `dashboard/notes` is denied), and the exports then have no notes. With fixtures, notes stay in memory in the
  tab.
- **schemaVersion 3** runs also show: where the participant ID came from, the headset's dev-trial mark, site, course,
  M4 questions (a version, or "built-in" when the run row has none), build code, development build, device; the
  participant ID links to the participant page; a resumed run links to the run it resumes and shows its Introduction
  login row apart ("login", not an M0 visit); a crash recorded by the next launch reads "crash (recorded at next
  launch)"; answers show their tries and tasks their errors and first-correct time. **Event log**: a closed strip that
  reads `virleEvents/<runId>` once when opened (never with the live data) and lists the events with missing seqs
  ("13 of 16 events arrived · missing seq 5, 9–10") and a CSV download.

## Participant page

`/participants/:participantId` (B8, `src/model/participants.ts`): every run of one person, oldest first, from the
participant index `virleParticipants/<id>` (read once when the page opens, only for 6-digit IDs) and from the loaded
runs with that `participantId` (old `User<n>` runs have no index). Per run: start, status ("not loaded" for a run in
the index whose rows have not arrived), the run it resumes, the modules it completed, dev trial, build, headset, site
and where it was found. A module counts as complete for the person when any listed run completed it. Dev trials are
hidden unless **Show dev trials** on the page is on. `npm run dev:v3`, then `/participants/104521`.

## Participant flow chart (V26)

On the Overview, "How many people got from enrolment to analysis?" is computed live by `flowCounts(analysis, flags,
surveys?)` (`src/model/flow.ts`): one pass over the sessions `getAnalysis` built, memoized on the Analysis object
(one per dataset + filters) and the flags. Nothing is stored or typed in. Each box counts **participants**
(de-duplicated by the normalized participant ID; "pending", "unknown" and blank IDs count once per run) and, in
brackets, **runs**:

| Box | Participants | Runs |
|---|---|---|
| Enrolled | distinct IDs of the runs that pass the filters (∪ survey IDs, once surveys are passed in) | runs that pass the filters |
| No scene visit (shown only when > 0) | IDs none of whose runs has a scene visit | runs with no scene row |
| Started | IDs with ≥ 1 run that has a scene visit | those runs |
| Excluded: Dev trial / Pilot / Withdrew consent / Duplicate run | started IDs whose **every** started run is a dev trial, under the highest-priority reason of those runs (withdrew > duplicate > pilot > dev trial); a run's reason = its flag's `reason`, else Dev trial | started dev-trial runs with that reason |
| Included | Started − Excluded (IDs with ≥ 1 started study run) | started study runs |
| Completed M0…M4 | included IDs with an included run whose module state is `completed` (the counting rules above) | those runs |
| Analyzed M0…M4 | included IDs with an included run in that module's paired set | those runs |
| Surveys only (side note) | survey IDs with no run at all (a hint to check the IDs) | 0 |

Started = Included + Excluded holds for participants and runs. It follows the global filters (study and dev trials
alike are filtered). With **Show dev trials** on, the excluded boxes are still counted but marked "kept" (dashed) and
not subtracted, so Included = Started = the population the other charts then show. Included (runs) is always the
Overview's session count minus runs with no scene visit. Until Unity sends a typed participant ID (A1) every run has
its own `User<n>`, so participants equal runs except for repeated test IDs.

It is plain SVG (vertical CONSORT layout, grey and black, so the PNG/SVG doubles as a paper draft); its Download menu
gives PNG, SVG and the CSV of its table view (one row per box). Every box opens the Sessions list narrowed to its runs
(`/sessions?flow=<box key>`, shown as "Only sessions: flow chart · …"); excluded boxes also turn on Show dev trials.
The active survey datasets' IDs are passed in (`useFlowCounts`), so with a survey in use Enrolled counts survey IDs
too and the "Surveys only" side note shows the IDs with no run (with `fixtures/surveys-synthetic.csv`: User14).

## Live page

`/live` ("Who is in a headset right now?") lists every session in progress (status `in_progress` and last activity
inside the 30 min window, re-checked on every tick), dev trials included and marked, whatever the filters: the
participant, the current scene (the newest visit with no `endedUtc`), time in that scene and time since the last
activity. The data is live through `onValue`; the timers re-render every 15 s. Rules (`LIVE` in `src/model/live.ts`,
tunable):

| Alert | Rule | Shown as |
|---|---|---|
| no activity | now − last activity > 2 min | amber "No activity > 2 min"; red "Heartbeat stopped > 2 min" once the run has `lastHeartbeatAtMs` (Unity A5) |
| long scene | time in the current scene > 20 min | red "In this scene > 20 min" |

With nobody in progress it says "Nobody is in a session right now."

## Question quality

The Questions page's "Which questions work?" table has one row per graded question (following the page's module and
phase): % correct of the first answer per session, n, discrimination (V13's point-biserial against the rest of the
same module + phase; "–" below `itemAnalysisMinN` = 10 or without variance), the most-picked wrong answer with its
share, and every option's count (correct ✓, top wrong answer underlined). It has a CSV button; clicking a question
shows its choice breakdown (V9) at the top.

## Summary PDF

**Summary PDF** in the Overview's **Export** menu prints one US Letter page (in Chrome: Save as PDF): the date, the dashboard version
(once the build defines `__APP_VERSION__`), the filters and data time, enrolled / included / excluded / completed
counts, completion by module (V2), pre → post by module over paired sessions (V4) and the flow chart (V26). It uses
`window.print()` and a print stylesheet (no library); the sheet is in light colours whatever the theme, and is capped
at 10 in so it never spills onto a second page.

## Counting rules

The dated, citable version of these rules (plus the fields read and the fields planned in Unity) is
[DATA_RULES.md](DATA_RULES.md); each change adds a dated section there and a copy in `docs/data-rules/`.

**App build.** `Session.build` = the run row's `build` (Unity A7), else `1.0` (every run so far is the first
iteration); `headsetId`, `personalization` and `llmAssistant` are read the same way and stay empty when missing. App
build shows on the session page and as a Sessions column; `sessions.csv` gains `build`, `headsetId`,
`personalization`, `llmAssistant`.

`src/model/normalize.ts`, `aggregate.ts` and `statusOverride.ts` count every session the same way everywhere (KPIs,
filters, charts, tables, CSVs). The tunables are in `src/config/modules.json`.

**Module complete** (first match wins; a status override never changes it):

| # | Condition | Complete |
|---|---|---|
| 1 | no scene visit in the module | no (`not_started`) |
| 2 | the headset set `runs/<id>/modulesCompleted/<M>` | yes (headset) |
| 3 | every required scene (`scenes − optional − untracked`) has a completed visit AND ≥ `optionalMin` optional scenes completed (default 1; **M1: 0**, so the trades count for time but aren't needed) | yes (computed) |
| 4 | M4, old layout: SocialIssues OR EthicalIssues completed AND ≥ 1 answer with `phase: "post"` in M4 | yes (computed) |
| 5 | otherwise | no |

**M4 layout and branch.** M4 is `M4 - PreQuestions → SocialIssues OR EthicalIssues → M4 - PostQuestions` (the new
layout: Pre, one branch and Post all completed). Runs from before the split went Social → Ethical, with Social cut
short and the post-test in Ethical (the old layout, rule 4). `m4Version` = the run row's `m4Version` if the headset
sends it, else `new` when any M4 visit is in a question scene (the `legacy.detectAbsent` list), else `old`.
`m4Branch` = `answers/m4_branch.choice` (social / ethical) if recorded, else the branch scene(s) completed: one →
`social` / `ethical`, both → `both`, none → `none` (old runs usually show `ethical`). Shown as Branch in the
M4 per-session table, on the session page, and as
`m4Version` / `m4Branch` in `sessions.csv` and the M4 rows of `module_visits.csv`.

**Session status** (first match wins):

| # | Condition | Status |
|---|---|---|
| 1 | a status override with a status | that status |
| 2 | every module M0–M4 complete (rules above) | completed |
| 3 | the run has no recorded end (`endReason` / `endedAtMs`) AND last activity ≤ `staleAfterHours` ago (0.5 h = **30 min**) | in progress |
| 4 | the headset's run `status` is `in_progress` | stale |
| 5 | otherwise | quit early |

Last activity = the newest of the run's `lastHeartbeatAtMs`, `lastActivityAtMs` and its scene rows' activity. A
session without a run row stays `unknown`. The headset's own status is kept as "recorded" (`recordedStatus` in
`sessions.csv`, "Recorded by headset" on the session page, the status badge's tooltip); when it says completed but
rule 2 fails, or quit early but rule 2 passes, the run gets `W_STATUS_MISMATCH`, listed under Data checks.

**Module state** (first match wins):

| State | Condition |
|---|---|
| not started | no visit in the module |
| completed | complete (above) |
| in progress | a visit is in progress AND the session is in progress |
| quit here (`left`) | not complete and the session's last visit (last study-module visit, by seq) is in this module |
| moved on (`moved_on`) | not complete, but the session went on to another module after this module's last visit |

A session quits in at most one module. "Where people stop" (V20 drop-off, the module page's Quit here count) counts
only `left`; a module someone moved on from is shown with its own chip (→) and counted as Moved on.

**Scores and learning gain.** Per question per session, the answer from the lowest-seq visit counts, with its
`correct` (the first answer inside that visit). Per module, the **paired set** P = sessions with ≥ 1 graded pre answer
AND ≥ 1 graded post answer there; mean pre, mean post, the improvement (post − pre) and the learning gain use only P,
and each shows n = |P|. Gain g = (post − pre) / (100 − pre) per session, then averaged; sessions with pre = 100 % have
no gain and are left out of g only, shown as "k left out (100 % pre)". There is no gain across modules: the
Overview's key figures show mean pre and mean post over paired module visits (one n), and the per-module gains are on
V4 (with n) and the module pages.

Per-question pre→post pairs (V10): in M1–M3, pre #N ↔ post #N, whatever the topic after the number in the id (the
questions are parallel by design). Explicit `questionPairs` entries in `modules.json` win over the numbers: M4's three
are explicit (pre 1 ↔ post 2, pre 2 ↔ post 3, pre 3 ↔ post 1), each with a `topic`. V10 labels a pair with both numbers
and the topic in brackets: "M4 · Pre 1 → Post 2 (worker data privacy)"; a number pair shows the topics from its ids,
e.g. "M2 · Pre 1 → Post 1 (lower back sensor → emg sensor placement)". Module-level pre %
vs post % (V4, V14) use every graded pre/post question.

## Data warnings

`normalize` never throws on bad data; it drops or flags what it can't use and lists it in `Dataset.warnings`:

| Code | Meaning |
|---|---|
| `W_BAD_ROOT` | the `virle` node is not an object |
| `W_BAD_GROUP` | a group node is not an object |
| `W_BAD_ROW` | scene row missing `runId`, `module`, `scene` or `startedAtMs` (dropped) |
| `W_BAD_RUN` | run row unusable (dropped) |
| `W_BAD_RECORD` | an `answers/` or `tasks/` entry is not an object (dropped) |
| `W_UNKNOWN_MODULE` | `module` is not M0–M4/`unlisted` (shown under `unlisted`) |
| `W_UNKNOWN_SCENE` | scene not in its module's list in `modules.json` (shown at the end of the module) |
| `W_ORPHAN_ROW` | scene rows whose run has no `runs/<runId>` row (shown as status `unknown`) |
| `W_UNPAIRED_QUESTION` | a pre/post question with no partner |
| `W_STATUS_MISMATCH` | the headset says completed but not every module M0–M4 is, or says quit early but every module is (see [Counting rules](#counting-rules)) |
| `W_MISSING_ROW` | a `runs/<id>/scenes` entry with no row at its `path`, or a gap in the scene `seq` numbers (untracked scenes never write a row and are skipped); Data checks lists the count per session, `missingRows` in `sessions.csv` |

## Chosen scenes

- **Which scenes did people choose? (V29)**, on the Overview (M1–M4) and on each module page: the module's steps left to
  right, and at a choice (M1 trade, M3 task, M4 Social / Ethical) every option. The number is the sessions that opened
  it, the bar their share of the module's sessions, split into finished and not finished. M2 has nothing to choose.
  The older app version of M4 (Social, then Ethical) has its own row. Click a box → those sessions (`?step=<key>`,
  e.g. `?step=M4/scenario/SocialIssues`). Counted by `chosenPaths` in `src/model/choices.ts` from the scene rows, so it
  works for every app version; scenes an older app never recorded read "not recorded".
- **Choices** in the Sessions table (`M1 Drywall · M4 Social`) and M1 trade / M3 task / M4 scenario / Repeat visits per
  run on the participant page. "Drywall (not finished)" = opened, never finished.

## Database backup

**Settings → Backup → Download database (JSON)** saves `virle-database_<YYYY-MM-DD>_<HHmm>-UTC.json` on this computer.
It reads each node once with `get()` and writes nothing: `virle`, `virleEvents`, `virleTutor`, `virleParticipants`,
`publicConfig/m4Questions` and the dashboard's own records (`BACKUP_NODES` in `src/model/backup.ts`). Every node or no
file: if one can't be read, nothing is saved. Not included: `dashboardReaders` / `dashboardViewers` /
`dashboardAdmins`, which no signed-in user may read, and the old `modules` and `p2` nodes from before `virle`. A console export
(Realtime Database → ⋮ → Export JSON) of the whole database has those too.

The file is shaped like a console export of the whole database. To open one, copy it to `fixtures/local/` and run
`VITE_FIXTURE=local/<name> npm run dev:export`. It holds participant data: never commit, upload or share it. Importing a
file in the Firebase console **replaces** everything at the place it is imported to; it is not needed to look at a backup.

## Path view and subgroup filters (D7)

- **Path view V27** (Module page: one module's scenes; Overview: M0 → M4). A Sankey (`d3-sankey` 0.12.3, pinned) of
  scene → next-scene steps per session, counted by `pathLinks` in `src/model/paths.ts`. Repeats of a scene are a
  `↻ n` count on its node, steps back to an earlier scene a `↩ n` (and table rows), a session's last visit flows into
  "End of session", leaving the module into "Next module". Click a band → Sessions narrowed to those runs (`?path=`).
- **Subgroup filters** in the Filters menu and the URL: `build`, `headset`, `personalization`, `llm` (values `on` /
  `off` / `none` = not recorded), `site`, `course`. Each shows only when the data has more than one value. Every chart
  follows them (they narrow `a.sessions`).
- `site` and `course` have no data source yet: they are read from the run row (`site`, `course`) once Unity sends them
  (A1/A7), or will come from custom labels (PLAN §14, not built). Headset, personalization and LLM need Unity A7.
- `npm run fixture:builds` writes `fixtures/synthetic-builds.json` (builds 1.0 and 1.1) to try the filters:
  `VITE_FIXTURE=synthetic-builds npm run dev:fixture`.
