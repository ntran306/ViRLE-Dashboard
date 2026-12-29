# Physiology tab

The tab uses the dashboard's existing session filters, including Show dev trials. Select a session and import a review on the researcher computer. The file stays in memory, and the dashboard makes no additional Firebase or network requests for it. This tab is for recorded reviews. Continuous streaming needs an approved connection to the EmotiBit service.

## Open a recorded session

Select the session and import its completed EmotiBit session ZIP. The tab reads just the workload review and session manifest. If the ZIP is over 128 MB, generate a compact JSON using the steps below. Bundles need to have been exported with 60-second window start and end timestamps.

## Generate a compact review

Use the Python research backend with the December 27 workload-window update or later. End the session and download its bundle. Extract session.jsonl and emotibit_samples.csv. Run:

    python scripts/make-physiology-review.py --backend PATH_TO_RESEARCH_INTEGRATION --session-log session.jsonl --raw-samples emotibit_samples.csv --output physiology-review.json

At collection, use the same pseudonymous participant ID and stable Unity session ID in both systems. The dashboard reads `sessionID` from the top-level Unity run record and matches the export to that session across retries and continuations. For run records without that field, the import uses the run ID as the legacy match. For older exports with different IDs, establish the run linkage with the study team before analysis. The normal dashboard sessions CSV lists runs and cannot supply a sensor review.

Review the marked task's preceding 60 seconds. Baseline, pause, assessment, activity and run-transition flags are preserved. The review retains the run ID for each check-in when the linked Unity event supplies it. The tab displays recorded coverage and learner ratings. It does not control automatic feedback or report calibrated workload estimates.

## Shared backend connection

For live monitoring, pair on the participant and stable Unity session ID. Include the current run ID on telemetry to distinguish continuations from previous runs. Reuse the existing authorized lab service pattern or another approved transport. Exchange per-window sample coverage, baseline status, timestamped workload marks and estimates with validity and model version. Set access and retention rules with the team before transmitting physiological data to Firebase. Keep feedback disabled during recording-only collection.

## Local replay verification

1. Run `npm run dev:fixture` and open the Physiology tab. Show dev trials and choose a synthetic fixture session. The replay panel appears only in development fixture mode.
2. In another terminal run `python scripts/replay-physiology.py --backend PATH_TO_RESEARCH_INTEGRATION --participant FIXTURE_PARTICIPANT_ID --run FIXTURE_RUN_ID`. The local replay occupies port 8769, the same port as the lab service. Leave the production lab service separate from this test. For a fixture with a top-level `sessionID`, also pass `--study-session FIXTURE_STUDY_SESSION_ID`. If Vite uses a different port, pass `--dashboard-port`.
3. Enter the temporary key shown by the script. Verify coverage, baseline and the last sample time. Type `hold` to stop samples, `disconnect` to simulate sensor loss, `resume` to restart, `switch OTHER_RUN_ID` to exercise a run mismatch, and `end` to end the test session. The preview should clear measurements on loss, staleness and run mismatch. Quit with `quit`.

The replay calls the research backend's existing rolling-window code with generated samples. It tests the dashboard connection and guardrails without a Quest, physiological recordings, a model, or Firebase. The localhost endpoint is read-only and requires the replay key. A production service on the lab laptop still needs a supported integration.

## Session and evaluation handoff

- Use the pseudonymous participant ID and top-level Unity session ID unchanged across both systems. Include the individual Unity run ID on events. Scene-visit session IDs are local to their module records. Send module and step boundaries, assessment state, pause start/end, and UTC event timestamps through the agreed Unity telemetry path. Keep monotonic time when supplied. Verify reconnect and late delivery before relying on activity boundaries.
- Anchor the evaluation window to the researcher’s task-end mark. Compare ratings only against predictions derived from the same 60-second window. Record any absent prediction and keep flagged windows out of the primary analysis.
- In the first evaluation, report how many saved ratings matched, how many were excluded by reason and how many participants contributed. Compare prediction and simple baseline errors on the same held-out participants and check-ins. The replay verifies transport and display only.
