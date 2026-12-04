# ViRLE Dashboard

Team-only live dashboard for the ViRLE VR training study. Quest headsets upload each session to the Firebase
Realtime Database under `virle/` (project `virle-vr-database`); this app reads that node in the browser and
shows each session's modules and scenes plus per-module and per-question views across sessions.

Status: milestones M0 (scaffold + fixtures), M1 (model) and M2 (Google sign-in + live Firebase source) are done.
The remaining pages and charts (M3) and deploy (M4) come next.

## Quick start

```sh
npm ci
npm run dev:fixture      # http://localhost:5173/sessions, reads fixtures/synthetic-200.json, no sign-in
npm test                 # Vitest (generates fixtures/synthetic-200.json first if missing)
npm run build            # type-check (tsc -b) + production build into dist/
npm run lint             # oxlint
```

`npm run dev` uses the live Firebase source: sign in with a Google account listed under `dashboardReaders/` in the
database (key = email lower-cased, every `.` replaced by `,`, value `true`). Other accounts see a "not on the reader
list" screen. Hosting config is in `firebase.json` / `.firebaserc` (project `virle-vr-database`).

To view the hand-written edge cases instead of the synthetic data, set `VITE_FIXTURE=cases` in `.env.fixture`
(or in a local `.env.fixture.local`, which git ignores).

## Fixtures

| File | What | In git |
|---|---|---|
| `fixtures/cases.json` | Hand-written runs, one per edge case: full M0→M4, quit in M2, SocialIssues replay, editor run, orphan row, stale run, `pending` participant, one optional M1 trade, M2 retries + pre/post gain, unpaired question, unknown scene, bad row. Written against "now" = 2026-12-02T12:00Z. | yes |
| `fixtures/synthetic-200.json` | 200 simulated runs (~4.9 MB), `npm run fixture` (= `tsx scripts/make-fixture.ts --sessions 200 --seed 1`). Deterministic for a given seed. | no, generated |

Both files hold `{ "virle": { … } }` in the exact schemaVersion-2 shape the headsets write. Never put real data
exports in `fixtures/` (`fixtures/local/` and `*.export.json` are git-ignored).

## Layout

| Path | What |
|---|---|
| `src/model/` | Pure TypeScript (no React, no Firebase, no `any`): `types.ts`, `normalize.ts` (raw `virle` → sessions, effective status, module states, scores, warnings), `aggregate.ts` (overview, module/scene/question/task/metric summaries, question pairs, item stats, weekly accuracy, percentiles, normalized gain), `filters.ts`, `csv.ts`, `pairs.ts`, `config.ts`. Shared by the app, the tests and a later Node job. |
| `src/config/modules.json` | Scene lists per module (required / optional / untracked) and tunables (`staleAfterHours`, `smallN`, `itemAnalysisMinN`, `questionPairs`). Update by hand when ModuleMenuConfig changes in Unity. |
| `src/data/` | Data sources (`firebase`, `fixture`) and the React provider that normalizes each snapshot; `useData()` also reports the live connection and error kind. |
| `src/auth/` | Google sign-in (`AuthProvider`, `useAuth()`), and the sign-in / not-on-list screens (`AccessGate`). |
| `src/pages/`, `src/components/` | UI. |
| `scripts/` | Fixture generator. |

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
