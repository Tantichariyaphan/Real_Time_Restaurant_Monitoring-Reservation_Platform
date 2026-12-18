#!/usr/bin/env python3
"""
Phase 1: measure table occupancy on REVIEWED Ground Truth only (one command).

What it does, in order:
  1. Reads the reviewed sheet exported from gt_review/review.html (or edited in Excel):
       review = ok         -> Ground Truth = proposed_status (the draft label is confirmed)
       review = occupied   -> Ground Truth = occupied  (corrected by the reviewer)
       review = available  -> Ground Truth = available (corrected by the reviewer)
       review = exclude    -> row is NOT used (uncertain)
       review = (blank)    -> row is NOT used (not reviewed yet)
     review_scenario, when filled, replaces the proposed scenario.
     Rows are checked against GT_DRAFT_gfrestaurant2.csv so an accidental edit of the
     draft columns is caught instead of silently becoming Ground Truth.
  2. Writes gt_verified.csv (verified=yes rows only) into a NEW run folder.
  3. Runs PHASE1_EXTRACT_PREDICTIONS.py on the video for conf 0.25, 0.30 and 0.35
     (same video offsets, same zones), unless --pred-dir points at existing files.
  4. Runs PHASE1_METRICS.py with the SAME Ground Truth for all three thresholds,
     including the stage columns (box overlap / Point-in-Zone before smoothing).
  5. Writes the results into evaluation/PHASE1_RESULTS.md between the markers
     <!-- VERIFIED_GT_RESULTS:START --> / <!-- VERIFIED_GT_RESULTS:END -->
     (a copy of the previous file is kept in the run folder first).

Ground Truth never comes from YOLO or pipeline output: only rows a person reviewed are used.
Nothing is written to the database. Earlier run folders are never overwritten.

Usage (from C:\\xampp\\htdocs\\safie_ai, with the project venv active):
  python evaluation\\mock_safie\\run_verified_metrics.py --review path\\to\\GT_REVIEWED_gfrestaurant2.csv
  # check the sheet only, run nothing:
  python evaluation\\mock_safie\\run_verified_metrics.py --review ... --check-only
"""
from __future__ import annotations

import argparse
import csv
import datetime as _dt
import hashlib
import json
import os
import shutil
import subprocess
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
EVAL_DIR = os.path.dirname(HERE)
PROJECT_ROOT = os.path.dirname(EVAL_DIR)
EXTRACT = os.path.join(EVAL_DIR, "PHASE1_EXTRACT_PREDICTIONS.py")
METRICS = os.path.join(EVAL_DIR, "PHASE1_METRICS.py")
DRAFT = os.path.join(HERE, "gt_review", "GT_DRAFT_gfrestaurant2.csv")
DEFAULT_ZONES = os.path.join(HERE, "DRAFT_zones_gfrestaurant2.json")
DEFAULT_VIDEO = r"C:\KOSEN\Internship\gfrestaurant2.MP4"
DEFAULT_RESULTS = os.path.join(EVAL_DIR, "PHASE1_RESULTS.md")
THRESHOLDS = ("0.25", "0.30", "0.35")
STAGES = "bbox_overlap_status,point_in_zone_status"
SCENARIOS = ("empty_table", "customer_sitting", "staff_walking_past", "customer_walking_past",
             "customer_temporarily_leaving", "customer_going_to_restroom", "multiple_customers",
             "customer_leaving_restaurant")
STATUSES = ("occupied", "available")
REVIEW_VALUES = ("ok", "occupied", "available", "exclude", "")
LOCKED = ("sample_id", "video_source", "frame_offset_s", "table_id", "proposed_status", "proposed_scenario")
START, END = "<!-- VERIFIED_GT_RESULTS:START -->", "<!-- VERIFIED_GT_RESULTS:END -->"
GT_COLUMNS = ["sample_id", "timestamp", "video_source", "frame_offset_s", "table_id", "table_name",
              "ground_truth_status", "predicted_status", "scenario", "confidence_threshold",
              "labeler", "verified", "review_action", "proposed_status", "proposed_scenario",
              "candidate_id", "video_time", "notes", "review_note"]


def read_csv(path):
    with open(path, "r", encoding="utf-8-sig", newline="") as f:
        return [{(k or "").strip(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def num_key(v):
    try:
        return f"{float(v):.1f}"
    except ValueError:
        return v


def build_verified(review_rows, draft_rows):
    """Return (verified_rows, counts, problems). Problems abort the run."""
    draft = {r["sample_id"]: r for r in draft_rows}
    problems, seen = [], set()
    out, counts = [], Counter()
    for i, r in enumerate(review_rows, start=2):  # line 1 is the header
        sid = r.get("sample_id", "")
        if sid in seen:
            problems.append(f"line {i}: duplicate sample_id {sid}")
            continue
        seen.add(sid)
        d = draft.get(sid)
        if d is None:
            problems.append(f"line {i}: sample_id {sid!r} is not in the draft sheet")
            continue
        for c in LOCKED:
            a, b = r.get(c, ""), d.get(c, "")
            if c in ("frame_offset_s",):
                a, b = num_key(a), num_key(b)
            if a != b:
                problems.append(f"line {i} ({sid}): column {c} was changed ({b!r} -> {a!r}); "
                                f"put corrections in the 'review' column instead")
        rv = r.get("review", "").lower()
        if rv in ("yes", "y", "correct", "ถูก", "ถูกต้อง"):
            rv = "ok"
        if rv not in REVIEW_VALUES:
            problems.append(f"line {i} ({sid}): review must be ok / occupied / available / exclude / blank, got {rv!r}")
            continue
        rsc = r.get("review_scenario", "").lower()
        if rsc and rsc not in SCENARIOS:
            problems.append(f"line {i} ({sid}): unknown review_scenario {rsc!r}")
            continue
        if rv == "":
            counts["not_reviewed"] += 1
            continue
        if rv == "exclude":
            counts["excluded_by_reviewer"] += 1
            continue
        proposed = d["proposed_status"]
        if rv == "ok":
            gt, action = proposed, "confirmed"
            counts["confirmed"] += 1
        else:
            gt = rv
            action = "confirmed" if rv == proposed else f"corrected {proposed}->{rv}"
            counts["confirmed" if rv == proposed else "corrected"] += 1
        scenario = rsc or d["proposed_scenario"]
        if rsc and rsc != d["proposed_scenario"]:
            counts["scenario_changed"] += 1
        out.append({
            "sample_id": sid, "timestamp": "", "video_source": d["video_source"],
            "frame_offset_s": d["frame_offset_s"], "table_id": d["table_id"], "table_name": d.get("table_name", ""),
            "ground_truth_status": gt, "predicted_status": "", "scenario": scenario, "confidence_threshold": "",
            "labeler": "claude_visual_draft+user_review", "verified": "yes", "review_action": action,
            "proposed_status": proposed, "proposed_scenario": d["proposed_scenario"],
            "candidate_id": d.get("candidate_id", ""), "video_time": d.get("video_time", ""),
            "notes": d.get("notes", ""), "review_note": r.get("review_note", ""),
        })
    missing = set(draft) - seen
    if missing:
        counts["not_in_review_file"] = len(missing)
    counts["used"] = len(out)
    counts["draft_rows"] = len(draft)
    return out, counts, problems


def run(cmd):
    print("+", " ".join(f'"{c}"' if " " in c else c for c in cmd), flush=True)
    res = subprocess.run(cmd, cwd=PROJECT_ROOT)
    if res.returncode != 0:
        raise SystemExit(f"Command failed with exit code {res.returncode}")


def pct(v):
    return "undefined" if v is None else f"{v * 100:.2f}%"


def results_block(rep, info):
    c = info["gt_counts"]
    L = [START, "",
         f"## Table occupancy measured on reviewed Ground Truth ({info['run_date']})", "",
         "Auto-generated by `evaluation/mock_safie/run_verified_metrics.py`. For video `gfrestaurant2.MP4`, this section "
         "replaces the `Not evaluated` rows of section C. Re-running the command replaces this section "
         "(the previous file is kept in the run folder).", "",
         "| Item | Value |", "|---|---|",
         f"| Run folder | `{info['run_dir_rel']}` |",
         f"| Video | `{info['video_name']}` (SHA-256 `{info['video_sha256'][:16]}…`) |",
         f"| Zones | `{info['zones_rel']}` (SHA-256 `{info['zones_sha256'][:16]}…`){' **DRAFT zones, not owner-configured**' if info['zones_draft'] else ''} |",
         "| Ground Truth | Draft labels by Claude from the video frames (labeler `claude_visual_draft`, no YOLO output used), "
         "each row confirmed or corrected by the reviewer; uncertain and unreviewed rows are not used |",
         f"| GT rows | {c.get('draft_rows', 0)} drafted, {c.get('confirmed', 0)} confirmed, {c.get('corrected', 0)} corrected, "
         f"{c.get('excluded_by_reviewer', 0)} excluded as uncertain, {c.get('not_reviewed', 0) + c.get('not_in_review_file', 0)} not reviewed; "
         f"**{c.get('used', 0)} used** |",
         f"| Sampling | Every 10 s of video (production cooldown cadence); offsets inside smoothing warm-up are excluded |",
         f"| Rows excluded by the metrics script | {rep['excluded_rows']} ({', '.join(f'{k}: {v}' for k, v in rep['exclusion_reasons'].items()) or 'none'}) |",
         f"| Threshold comparison | {'comparable' if rep['threshold_comparability']['comparable'] else 'NOT comparable'}: "
         f"{rep['threshold_comparability']['reason']} |", ""]
    L += ["### Overall (final status after smoothing)", "",
          "| Threshold | n | TP | TN | FP | FN | Accuracy | Precision | Recall | F1 |",
          "|---|---|---|---|---|---|---|---|---|---|"]
    for thr, b in rep["by_threshold"].items():
        o = b["final_status"]["overall"]
        L.append(f"| {thr} | {o['n']} | {o['TP']} | {o['TN']} | {o['FP']} | {o['FN']} | {pct(o['accuracy'])} | "
                 f"{pct(o['precision'])} | {pct(o['recall'])} | {pct(o['f1'])} |")
    thrs = list(rep["by_threshold"])
    L += ["", "### By scenario (accuracy, n, FP, FN)", "",
          "| Scenario | " + " | ".join(thrs) + " |", "|---|" + "---|" * len(thrs)]
    for sc in SCENARIOS:
        cells = []
        for thr in thrs:
            m = rep["by_threshold"][thr]["final_status"]["by_scenario"][sc]
            cells.append("no samples" if m["n"] == 0 else f"{pct(m['accuracy'])} (n={m['n']}, FP={m['FP']}, FN={m['FN']})")
        if sc == "customer_going_to_restroom" and all(c == "no samples" for c in cells):
            cells = ["Pending suitable video evidence"] * len(thrs)
        L.append(f"| `{sc}` | " + " | ".join(cells) + " |")
    L += ["", "### Pipeline stages (same rows)", "",
          "| Threshold | Stage | Accuracy | FP | FN | Status changes (GT: n) |", "|---|---|---|---|---|---|"]
    names = {"bbox_overlap_status": "Box overlap, no Point-in-Zone",
             "point_in_zone_status": "Point-in-Zone, before smoothing"}
    for thr, b in rep["by_threshold"].items():
        ch = b["status_changes"]
        gt_ch = ch["ground_truth"]["total"]
        for st, ev in b.get("stages", {}).items():
            o = ev["overall"]
            L.append(f"| {thr} | {names.get(st, st)} | {pct(o['accuracy'])} | {o['FP']} | {o['FN']} | {ch[st]['total']} (GT: {gt_ch}) |")
        o = b["final_status"]["overall"]
        L.append(f"| {thr} | After smoothing (final) | {pct(o['accuracy'])} | {o['FP']} | {o['FN']} | {ch['final_status']['total']} (GT: {gt_ch}) |")
    L += ["", "Status changes are counted over the reviewed samples only, which are not evenly spaced, so they are a rough "
          "stability indicator, not a flicker rate.", "",
          "### Limits of this result", "",
          "- One recorded video in a controlled replay, not the live Safie camera and not a whole service day.",
          "- Samples were chosen around scenario moments, not at random, so the overall accuracy is not a population estimate.",
          "- The smoothing replica starts every table as available and steps once per 10 s of video; the recording has clock "
          "jumps, so some 10 s video steps span more real time.",
          f"- Zones: {'DRAFT, drawn by Claude for evaluation; redrawing the zones changes the predictions and these numbers must be re-run' if info['zones_draft'] else 'as given in the zones file above'}.",
          "- Full per-row output: `metrics/phase1_rows_evaluated.csv` in the run folder.", "", END]
    return "\n".join(L) + "\n"


def write_results_md(path, block, backup_path):
    text = ""
    if os.path.exists(path):
        shutil.copy2(path, backup_path)
        with open(path, "r", encoding="utf-8", newline="") as f:
            text = f.read()
    nl = "\r\n" if "\r\n" in text else "\n"
    block = block.replace("\n", nl)
    if START in text and END in text:
        a = text.index(START)
        b = text.index(END) + len(END)
        # drop the line break that followed the old block, the new block brings its own
        if text[b:b + len(nl)] == nl:
            b += len(nl)
        text = text[:a] + block + text[b:]
    else:
        # insert right after the first heading line so it is the first thing a reader sees
        first = text.find(nl)
        if text.startswith("#") and first != -1:
            text = text[:first + len(nl)] + nl + block + text[first + len(nl):]
        else:
            text = block + nl + text
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Phase 1 metrics on reviewed Ground Truth only (0.25 / 0.30 / 0.35)")
    ap.add_argument("--review", required=True, help="reviewed CSV (GT_REVIEWED_gfrestaurant2.csv)")
    ap.add_argument("--draft", default=DRAFT, help="draft sheet the review must match")
    ap.add_argument("--video", default=DEFAULT_VIDEO)
    ap.add_argument("--zones", default=DEFAULT_ZONES)
    ap.add_argument("--pred-dir", help="reuse pred_cf25.csv / pred_cf30.csv / pred_cf35.csv from this folder "
                                       "(must have been made with the same video and zones)")
    ap.add_argument("--results-md", default=DEFAULT_RESULTS)
    ap.add_argument("--runs-dir", default=os.path.join(EVAL_DIR, "phase1_runs"))
    ap.add_argument("--check-only", action="store_true", help="validate the review sheet and stop")
    a = ap.parse_args(argv)
    for k in ("review", "draft", "video", "zones", "pred_dir", "results_md", "runs_dir"):
        if getattr(a, k):
            setattr(a, k, os.path.abspath(getattr(a, k)))

    review_rows = read_csv(a.review)
    draft_rows = read_csv(a.draft)
    verified, counts, problems = build_verified(review_rows, draft_rows)
    print("Review sheet:", ", ".join(f"{k}={v}" for k, v in sorted(counts.items())))
    print("Ground Truth by status:", dict(Counter(r["ground_truth_status"] for r in verified)))
    print("Ground Truth by scenario:", dict(Counter(r["scenario"] for r in verified)))
    if problems:
        print("\nThe review sheet has problems; nothing was run:")
        for p in problems[:50]:
            print("  -", p)
        if len(problems) > 50:
            print(f"  ... and {len(problems) - 50} more")
        return 2
    if not verified:
        print("\nNo reviewed rows (review = ok / occupied / available). Nothing to measure; nothing was run.")
        return 2
    if a.check_only:
        print("\nCheck only: the sheet is valid. Run again without --check-only to measure.")
        return 0

    for p in (a.video, a.zones):
        if not os.path.exists(p):
            raise SystemExit(f"Not found: {p}")
    with open(a.zones, "r", encoding="utf-8") as f:
        zones_doc = json.load(f)
    zones_draft = isinstance(zones_doc, dict) and "DRAFT" in str(zones_doc.get("_comment", ""))

    stamp = _dt.datetime.now().strftime("%Y%m%d_%H%M%S")
    run_dir = os.path.join(a.runs_dir, f"verified_gt_{stamp}")
    if os.path.exists(run_dir):
        raise SystemExit(f"Refusing to overwrite {run_dir}")
    os.makedirs(run_dir)
    shutil.copy2(a.review, os.path.join(run_dir, "review_input.csv"))
    shutil.copy2(a.zones, os.path.join(run_dir, "zones_used.json"))
    gt_path = os.path.join(run_dir, "gt_verified.csv")
    with open(gt_path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=GT_COLUMNS)
        w.writeheader()
        w.writerows(verified)

    preds = []
    for thr in THRESHOLDS:
        name = f"pred_cf{thr[2:]}.csv"
        if a.pred_dir:
            src = os.path.join(a.pred_dir, name)
            if not os.path.exists(src):
                raise SystemExit(f"--pred-dir has no {name}")
            dst = os.path.join(run_dir, name)
            shutil.copy2(src, dst)
        else:
            dst = os.path.join(run_dir, name)
            run([sys.executable, EXTRACT, "--video", a.video, "--zones", a.zones, "--conf", thr,
                 "--step-s", "10", "--out", dst])
        preds.append(dst)

    out_dir = os.path.join(run_dir, "metrics")
    run([sys.executable, METRICS, "--gt", gt_path, "--pred", *preds, "--stage-columns", STAGES, "--out", out_dir])
    with open(os.path.join(out_dir, "phase1_metrics.json"), "r", encoding="utf-8") as f:
        rep = json.load(f)

    info = {
        "run_date": _dt.datetime.now().strftime("%Y-%m-%d %H:%M"),
        "run_dir_rel": os.path.relpath(run_dir, PROJECT_ROOT).replace("\\", "/"),
        "video_name": os.path.basename(a.video), "video_sha256": sha256(a.video),
        "zones_rel": os.path.relpath(os.path.abspath(a.zones), PROJECT_ROOT).replace("\\", "/"),
        "zones_sha256": sha256(a.zones), "zones_draft": zones_draft,
        "gt_counts": dict(counts), "preds_reused_from": a.pred_dir or None,
        "thresholds": list(THRESHOLDS),
    }
    with open(os.path.join(run_dir, "run_info.json"), "w", encoding="utf-8") as f:
        json.dump(info, f, indent=2)
    write_results_md(a.results_md, results_block(rep, info), os.path.join(run_dir, "PHASE1_RESULTS.before.md"))
    print(f"\nRun folder: {run_dir}")
    print(f"Results written into: {a.results_md} (previous copy: {os.path.join(run_dir, 'PHASE1_RESULTS.before.md')})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
