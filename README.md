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
npm test                 # Vitest (generates fixtures/synthetic-200.json first if missing)
npm run build            # type-check (tsc -b) + production build into dist/ (served from /)
npm run build:pages      # the GitHub Pages build: base /ViRLE-Dashboard/, 404.html fallback, then checks dist/
npm run lint             # oxlint
```

`npm run dev` uses the live Firebase source: sign in with a Google account listed under `dashboardReaders/` in the
database (key = email lower-cased, every `.` replaced by `,`, value `true`). Other accounts see a "not on the reader
list" screen.

To view the hand-written edge cases instead of the synthetic data, set `VITE_FIXTURE=cases` in `.env.fixture`
(or in a local `.env.fixture.local`, which git ignores).

## Deploy (GitHub Pages)

Every push to `main` runs `.github/workflows/deploy-pages.yml`: `npm ci`, `npm test`, `npm run build:pages`, then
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

## Read-only

The dashboard never writes to the database: it only calls `onValue(ref(db, 'virle'))` and `.info/connected`.
The rules can't enforce this (anyone may create rows under `virle/`, which is how the headsets upload), so
`src/data/readOnly.test.ts` scans `src/` and fails on any `firebase/database` write API (`set`, `update`, `push`,
`remove`, `runTransaction`, `setWithPriority`, `setPriority`, `onDisconnect`), namespace or dynamic import of it, any
other Firebase module (Firestore, Storage, compat, …), raw HTTP (`fetch`, XHR, `sendBeacon`, PUT/POST/PATCH/DELETE)
or a database URL outside `src/firebaseConfig.ts`.

## Fixtures

| File | What | In git |
|---|---|---|
| `fixtures/cases.json` | Hand-written runs, one per edge case: full M0→M4, quit in M2, SocialIssues replay, editor run, orphan row, stale run, `pending` participant, one optional M1 trade, M2 retries + pre/post gain, unpaired question, unknown scene, bad row. Written against "now" = 2026-12-02T12:00Z. | yes |
| `fixtures/synthetic-200.json` | 200 simulated runs (~4.9 MB), `npm run fixture` (= `tsx scripts/make-fixture.ts --sessions 200 --seed 1`). Deterministic for a given seed. | no, generated |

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
| `src/config/modules.json` | Scene lists per module (required / optional / untracked) and tunables (`staleAfterHours`, `smallN`, `itemAnalysisMinN`, `questionPairs`, `pairRequiresSameTopic`, `studyFilter`). Update by hand when ModuleMenuConfig changes in Unity. |
| `src/data/` | Data sources (`firebase`, `fixture`) and the React provider that normalizes each snapshot; `useData()` also reports the live connection and error kind. |
| `src/auth/` | Google sign-in (`AuthProvider`, `useAuth()`), and the sign-in / not-on-list screens (`AccessGate`). |
| `src/pages/`, `src/components/` | UI: one page per route (`/`, `/sessions`, `/sessions/:runId`, `/modules/:moduleId`, `/questions`) under `Layout` (four tabs, a Filters menu, Show dev trials, live indicator). Each page's title is the question it answers. The Overview's collapsible **Data checks** strip (`DataChecks.tsx`, `?checks=1`) replaces the old Health page; the **Export CSV** menu on Sessions and Modules (`ExportMenu.tsx`, `?export=1`) replaces the old Export page. `/health` redirects to `/?checks=1` and `/export` to `/sessions?export=1`, both keeping the filters. |
| `src/styles/motion.css` | Short CSS-only motion: 150 ms route fade (in-app navigation only), 120 ms hover/focus, 180 ms disclosures, 200 ms chart fade on first draw. All off under `prefers-reduced-motion: reduce`. |
| `src/charts/` | The v1 charts (Observable Plot; the session timeline and answer grid are plain SVG/HTML). |
| `src/state/` | URL filters (`url.ts`: every link keeps the query string), cached per-filter analysis, theme. |
| `src/styles/viz.css` | Chart colour tokens, light and dark. |
| `scripts/` | Fixture generator; `check-pages-build.ts` (checks `dist/` after `build:pages`). |

## Study sessions and dev trials

Every page shows **study sessions** only unless the top bar's **Show dev trials** is on (`?dev=1`). The rule is
`studyFilter` in `modules.json` (`src/model/studyFilter.ts`): a session is study data only if its environment is
listed (`device`), it started on or after `startedOnOrAfter` (local midnight), its participant is `User<n>` with
n ≥ `minParticipantNumber`, and its run id is not in `excludeRunIds`; `includeRunIds` overrides the rule. Everything
else is a dev trial, shown with a "Dev trial (auto)" badge and its reasons; the Overview's Data checks strip lists them grouped by reason, and a
dev trial's session page still opens by direct link. The environment select (`?env=device`) is an extra filter.
`cases.json` has only User1–User10, so with the committed rule it shows 0 study sessions: turn on Show dev trials.

With `pairRequiresSameTopic`, per-question pre→post pairs (V10) are compared only when the id after `pre<n>_` /
`post<n>_` matches; the others are listed under the chart as "different topics, not compared" (an explicit
`questionPairs` entry still compares them). Module-level pre % vs post % (V4, V14) use every graded pre/post question.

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
