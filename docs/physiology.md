# Physiology tab

The tab uses the dashboard's existing session filters, including Show dev trials. Select a session and import a review on the researcher computer. The file stays in memory, and the dashboard makes no additional Firebase or network requests for it. This tab is for recorded reviews. Continuous streaming needs an approved connection to the EmotiBit service.

## Open a recorded session

Select the session and import its completed EmotiBit session ZIP. The tab reads just the workload review and session manifest. If the ZIP is over 128 MB, generate a compact JSON using the steps below. Bundles need to have been exported with 60-second window start and end timestamps.

## Generate a compact review

Use the Python research backend with the December 27 workload-window update or later. End the session and download its bundle. Extract session.jsonl and emotibit_samples.csv. Run:

    python scripts/make-physiology-review.py --backend PATH_TO_RESEARCH_INTEGRATION --session-log session.jsonl --raw-samples emotibit_samples.csv --output physiology-review.json

At collection, use the same pseudonymous participant ID and exact Unity run ID as the physiological study session ID. The import checks both. For older exports with different IDs, establish the run linkage with the study team before analysis. The normal dashboard sessions CSV lists runs and cannot supply a sensor review.

Review the marked task's preceding 60 seconds. Baseline, pause, assessment and activity-transition flags are preserved. The tab displays recorded coverage and learner ratings. It does not control automatic feedback or report calibrated workload estimates.

## Shared backend connection

For live monitoring, agree on a single run ID across Unity, the EmotiBit service and dashboard. Reuse the existing authorized lab service pattern or another approved transport. Exchange per-window sample coverage, baseline status, timestamped workload marks and estimates with validity and model version. Set access and retention rules with the team before transmitting physiological data to Firebase. Keep feedback disabled during recording-only collection.
