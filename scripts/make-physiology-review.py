"""Create a dashboard review from an ended ViRLE session and its EmotiBit CSV."""
import argparse
import json
from pathlib import Path
import sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--backend", type=Path, required=True, help="Research backend Integration directory")
parser.add_argument("--session-log", type=Path, required=True)
parser.add_argument("--raw-samples", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
args = parser.parse_args()
sys.path.insert(0, str(args.backend.resolve()))
from workload_quality import prepare_check_ins

with args.session_log.open(encoding="utf-8-sig") as log, args.raw_samples.open(encoding="utf-8-sig", newline="") as samples:
    rows = [json.loads(line) for line in log if line.strip()]
    report = prepare_check_ins(rows, samples)
for row in report["checkIns"]:
    row.pop("features", None)
    row.pop("baselineDelta", None)
    if row["status"] in ("review", "ready_for_review") and not row.get("sensorWindowStartUtc"):
        parser.error("Use the December 27 or later research backend with exact window timestamps.")
with args.output.open("x", encoding="utf-8") as output:
    json.dump(report, output, allow_nan=False, indent=2)
    output.write("\n")
