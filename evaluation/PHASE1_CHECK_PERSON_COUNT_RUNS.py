#!/usr/bin/env python3
"""
SAFIE AI - Phase 1 helper: read-only check of the EXISTING person-count experiments
(*_person_detection_results.json). These are PERSON COUNT results, not table occupancy.

It (1) recomputes each file's summary from its per-sample rows, and (2) checks whether the
runs can be compared with each other (shared sample timestamps, sampling gap, Ground Truth
count distribution). It never modifies the input files.

Usage:  python PHASE1_CHECK_PERSON_COUNT_RUNS.py file1.json file2.json ... [--out report.md]
"""
import argparse
import datetime as dt
import json
import os
import statistics
import sys
from collections import Counter


def analyse(path):
    with open(path, "r", encoding="utf-8") as f:
        d = json.load(f)
    s = d.get("samples", [])
    n = len(s)
    ts = [dt.datetime.fromisoformat(r["timestamp"]) for r in s]
    gaps = [(b - a).total_seconds() for a, b in zip(ts, ts[1:])]
    correct = sum(r["ai_person_count"] == r["ground_truth_count"] for r in s)
    under = sum(r["ai_person_count"] < r["ground_truth_count"] for r in s)
    over = sum(r["ai_person_count"] > r["ground_truth_count"] for r in s)
    mae = sum(abs(r["ai_person_count"] - r["ground_truth_count"]) for r in s) / n if n else None
    fields = sorted({k for r in s for k in r})
    summ = d.get("summary", {})
    return {
        "file": os.path.basename(path), "experiment": d.get("experiment"),
        "declared_interval_s": d.get("sample_interval_seconds"), "n": n,
        "first": ts[0].isoformat() if ts else None, "last": ts[-1].isoformat() if ts else None,
        "median_gap_s": round(statistics.median(gaps), 2) if gaps else None,
        "min_gap_s": round(min(gaps), 2) if gaps else None, "max_gap_s": round(max(gaps), 2) if gaps else None,
        "recomputed_exact_pct": round(100 * correct / n, 2) if n else None,
        "recomputed_mae": round(mae, 3) if mae is not None else None,
        "recomputed_under": under, "recomputed_over": over,
        "stored_exact_pct": summ.get("exact_accuracy_percent"), "stored_mae": summ.get("mean_absolute_error_mae"),
        "stored_under": summ.get("under_counting_instances"), "stored_over": summ.get("over_counting_instances"),
        "correct_flag_mismatches": sum(r.get("correct") != (r["ai_person_count"] == r["ground_truth_count"]) for r in s),
        "gt_count_distribution": dict(sorted(Counter(r["ground_truth_count"] for r in s).items())),
        "fields": fields,
        "has_table_id": "table_id" in fields, "has_occupancy_status": any("status" in f for f in fields),
        "has_confidence_field": any("conf" in f for f in fields),
        "_ts": {t.replace(microsecond=0) for t in ts},
    }


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    res = [analyse(p) for p in a.files]
    L = ["# Existing person-count runs: read-only check", "",
         "These files measure frame-level PERSON COUNT (AI count vs manual count). "
         "They contain no table ID and no occupancy status, so they are not table occupancy results.", "",
         "| File | n | Declared interval | Median gap (s) | Window | Exact % (stored / recomputed) | MAE (stored / recomputed) | Under / Over (recomputed) |",
         "|---|---|---|---|---|---|---|---|"]
    for r in res:
        L.append(f"| {r['file']} | {r['n']} | {r['declared_interval_s']} s | {r['median_gap_s']} | "
                 f"{r['first'][11:19]} to {r['last'][11:19]} | {r['stored_exact_pct']} / {r['recomputed_exact_pct']} | "
                 f"{r['stored_mae']} / {r['recomputed_mae']} | {r['recomputed_under']} / {r['recomputed_over']} |")
    L += ["", "| File | Fields | table_id | occupancy status | confidence field | GT count distribution |",
          "|---|---|---|---|---|---|"]
    for r in res:
        L.append(f"| {r['file']} | {', '.join(r['fields'])} | {r['has_table_id']} | {r['has_occupancy_status']} | "
                 f"{r['has_confidence_field']} | {r['gt_count_distribution']} |")
    L += ["", "Shared sample timestamps (to the second) between runs:", ""]
    for i in range(len(res)):
        for j in range(i + 1, len(res)):
            L.append(f"- {res[i]['file']} vs {res[j]['file']}: {len(res[i]['_ts'] & res[j]['_ts'])}")
    mism = [r["file"] for r in res if r["correct_flag_mismatches"] or r["stored_under"] != r["recomputed_under"]
            or r["stored_over"] != r["recomputed_over"] or r["stored_exact_pct"] != r["recomputed_exact_pct"]]
    L += ["", f"Stored summaries that disagree with their own samples: {mism or 'none'}", ""]
    text = "\n".join(L) + "\n"
    print(text)
    if a.out:
        if os.path.exists(a.out):
            raise SystemExit(f"Refusing to overwrite {a.out}")
        with open(a.out, "w", encoding="utf-8") as f:
            f.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
