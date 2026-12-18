#!/usr/bin/env python3
"""
SAFIE AI - Phase 1 (Thesis Section 3.5.1): Table Occupancy Detection Accuracy.

Compares MANUALLY VERIFIED Ground Truth table status against the table status
predicted by the occupancy pipeline, one row per (frame, table).

This is a TABLE-LEVEL OCCUPANCY evaluation. It is deliberately separate from the
person-count evaluation (confidence_comparison.py / *_person_detection_results.json).
Person-count accuracy is never used as, or mixed into, occupancy accuracy.

Positive class = occupied, negative class = available.
  TP: GT occupied,  pred occupied      FP: GT available, pred occupied
  TN: GT available, pred available     FN: GT occupied,  pred available

Standard library only (Python 3.8+). It does not import or modify production code.

Usage
-----
  # One file that already holds ground_truth_status and predicted_status:
  python PHASE1_METRICS.py --input labels_with_predictions.csv

  # Ground Truth and predictions in separate files, joined on
  # (video_source, frame_offset_s, table_id) per confidence_threshold:
  python PHASE1_METRICS.py --gt ground_truth.csv --pred predictions.csv
  # Several thresholds at once (same GT paired with each):
  python PHASE1_METRICS.py --gt ground_truth.csv --pred pred_cf25.csv pred_cf30.csv pred_cf35.csv

  Options:
    --out DIR          output folder (default: results/phase1_<timestamp>); never overwritten
    --stage-columns    extra prediction columns to evaluate as pipeline stages,
                       e.g. raw_detection_status,point_in_zone_status
    --strict           exit with code 2 if any row was excluded

Outputs (in --out): phase1_metrics.json, phase1_summary.md, phase1_rows_evaluated.csv,
phase1_rows_excluded.csv.
"""
from __future__ import annotations

import argparse
import csv
import datetime as _dt
import json
import os
import sys
from collections import OrderedDict, defaultdict

STATUSES = ("occupied", "available")
SCENARIOS = (
    "empty_table",
    "customer_sitting",
    "staff_walking_past",
    "customer_walking_past",
    "customer_temporarily_leaving",
    "customer_going_to_restroom",
    "multiple_customers",
    "customer_leaving_restaurant",
)
REQUIRED_GT = ("sample_id", "table_id", "ground_truth_status", "scenario", "confidence_threshold")
# plus a time reference: timestamp, or video_source + frame_offset_s (checked in validate)
# Key that identifies "the same moment of the same table" across thresholds.
# video_source + frame_offset_s are preferred; timestamp is the fallback.
POSITION_KEYS = ("video_source", "frame_offset_s")
STATUS_ALIASES = {
    "occupied": "occupied", "occupy": "occupied", "busy": "occupied", "1": "occupied",
    "available": "available", "free": "available", "vacant": "available", "0": "available",
}


# --------------------------------------------------------------------------- loading
def load_rows(path):
    """Load a CSV or JSON file into a list of dicts with string values."""
    ext = os.path.splitext(path)[1].lower()
    if ext == ".json":
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            data = data.get("samples", data.get("rows"))
        if not isinstance(data, list):
            raise ValueError(f"{path}: JSON must be a list of objects or have a 'samples' list")
        rows = data
    elif ext in (".csv", ".txt"):
        with open(path, "r", encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))
    else:
        raise ValueError(f"{path}: unsupported file type '{ext}' (use .csv or .json)")
    out = []
    for i, r in enumerate(rows):
        if not isinstance(r, dict):
            raise ValueError(f"{path}: row {i + 1} is not an object")
        out.append({str(k).strip(): ("" if v is None else str(v).strip()) for k, v in r.items()
                    if k is not None})
    return out


def norm_status(value):
    """Return 'occupied' / 'available', or None when the value is missing or invalid."""
    if value is None:
        return None
    return STATUS_ALIASES.get(str(value).strip().lower())


def norm_threshold(value):
    try:
        return f"{float(value):.2f}"
    except (TypeError, ValueError):
        return None


def position_key(row):
    if all(row.get(k, "") != "" for k in POSITION_KEYS):
        try:
            return ("pos", row["video_source"], f"{float(row['frame_offset_s']):.3f}", row["table_id"])
        except ValueError:
            pass
    return ("ts", row.get("timestamp", ""), row.get("table_id", ""))


# --------------------------------------------------------------------------- validation
def merge_predictions(gt_rows, pred_rows, stage_columns=()):
    """Attach predicted_status (and stage columns) from pred_rows to gt_rows.

    Join key = position_key + confidence_threshold. Predictions that do not match
    any Ground Truth row are reported, never silently dropped.
    """
    index = {}
    dup_pred = []
    thresholds = set()
    for p in pred_rows:
        k = (position_key(p), norm_threshold(p.get("confidence_threshold")))
        if k in index:
            dup_pred.append(p)
            continue
        index[k] = p
        thresholds.add(k[1])
    used = set()
    merged = []
    for g in gt_rows:
        g_thr = norm_threshold(g.get("confidence_threshold"))
        # A Ground Truth row without a threshold is threshold-independent: it is
        # paired with the prediction of every threshold present (same GT for all).
        targets = [g_thr] if g_thr else sorted(t for t in thresholds if t)
        if not targets:
            targets = [None]
        for thr in targets:
            row = dict(g)
            if thr:
                row["confidence_threshold"] = thr
            k = (position_key(g), thr)
            p = index.get(k)
            if p is not None:
                used.add(k)
                row["predicted_status"] = p.get("predicted_status", "")
                for c, v in p.items():  # carry stage columns and run metadata
                    if c not in row or row.get(c, "") == "":
                        row[c] = v
            else:
                row["predicted_status"] = ""
            merged.append(row)
    unmatched = [p for k, p in index.items() if k not in used]
    return merged, {"duplicate_predictions": dup_pred, "unmatched_predictions": unmatched}


def validate(rows, stage_columns=()):
    """Split rows into (valid, excluded). Every excluded row carries a reason."""
    valid, excluded = [], []
    seen_ids, seen_keys = set(), set()
    for i, r in enumerate(rows, start=1):
        reasons = []
        for f in REQUIRED_GT:
            if r.get(f, "") == "":
                reasons.append(f"missing {f}")
        if r.get("timestamp", "") == "" and not all(r.get(k, "") != "" for k in POSITION_KEYS):
            reasons.append("missing timestamp (or video_source + frame_offset_s)")
        gt = norm_status(r.get("ground_truth_status"))
        if r.get("ground_truth_status", "") != "" and gt is None:
            reasons.append(f"invalid ground_truth_status '{r.get('ground_truth_status')}'")
        pred_raw = r.get("predicted_status", "")
        pred = norm_status(pred_raw)
        if pred_raw == "":
            reasons.append("missing predicted_status")
        elif pred is None:
            reasons.append(f"invalid predicted_status '{pred_raw}'")
        sc = r.get("scenario", "").strip().lower()
        if sc and sc not in SCENARIOS:
            reasons.append(f"unknown scenario '{r.get('scenario')}'")
        thr = norm_threshold(r.get("confidence_threshold"))
        if r.get("confidence_threshold", "") != "" and thr is None:
            reasons.append(f"invalid confidence_threshold '{r.get('confidence_threshold')}'")
        if str(r.get("smoothing_warmup", "")).strip().lower() in ("true", "1", "yes"):
            reasons.append("smoothing warm-up step")
        sid = (r.get("sample_id", ""), thr)
        key = (position_key(r), thr)
        if not reasons:
            if sid in seen_ids:
                reasons.append(f"duplicate sample_id '{r['sample_id']}' at threshold {thr}")
            elif key in seen_keys:
                reasons.append("duplicate (frame, table_id, threshold)")
        if reasons:
            excluded.append({"row_number": i, "reasons": "; ".join(reasons), **r})
            continue
        seen_ids.add(sid)
        seen_keys.add(key)
        clean = dict(r)
        clean["ground_truth_status"] = gt
        clean["predicted_status"] = pred
        clean["scenario"] = sc
        clean["confidence_threshold"] = thr
        for c in stage_columns:
            clean[c] = norm_status(r.get(c))  # None = stage value not available for this row
        valid.append(clean)
    return valid, excluded


# --------------------------------------------------------------------------- metrics
def _ratio(num, den):
    return None if den == 0 else num / den


def confusion(pairs):
    """pairs = iterable of (gt, pred) with values 'occupied'/'available'."""
    c = OrderedDict(TP=0, TN=0, FP=0, FN=0)
    for gt, pred in pairs:
        if gt == "occupied" and pred == "occupied":
            c["TP"] += 1
        elif gt == "available" and pred == "available":
            c["TN"] += 1
        elif gt == "available" and pred == "occupied":
            c["FP"] += 1
        elif gt == "occupied" and pred == "available":
            c["FN"] += 1
        else:
            raise ValueError(f"unexpected pair {(gt, pred)}")
    return c


def metrics_from_confusion(c):
    """Accuracy / precision / recall / F1. Undefined values are None, with a note."""
    tp, tn, fp, fn = c["TP"], c["TN"], c["FP"], c["FN"]
    n = tp + tn + fp + fn
    acc = _ratio(tp + tn, n)
    prec = _ratio(tp, tp + fp)
    rec = _ratio(tp, tp + fn)
    if prec is None or rec is None:
        f1 = None
    elif prec + rec == 0:
        f1 = 0.0
    else:
        f1 = 2 * prec * rec / (prec + rec)
    notes = []
    if n == 0:
        notes.append("no valid samples")
    if tp + fp == 0:
        notes.append("precision undefined: no occupied predictions")
    if tp + fn == 0:
        notes.append("recall undefined: no occupied Ground Truth samples")
    if f1 is None and n:
        notes.append("F1 undefined because precision or recall is undefined")
    return OrderedDict(n=n, **c, accuracy=acc, precision=prec, recall=rec, f1=f1, notes=notes)


def evaluate(rows, pred_field="predicted_status"):
    usable = [r for r in rows if r.get(pred_field) in STATUSES]
    overall = metrics_from_confusion(confusion((r["ground_truth_status"], r[pred_field]) for r in usable))
    by_scen = OrderedDict()
    for sc in SCENARIOS:
        sub = [r for r in usable if r["scenario"] == sc]
        m = metrics_from_confusion(confusion((r["ground_truth_status"], r[pred_field]) for r in sub))
        by_scen[sc] = m
    by_table = OrderedDict()
    for t in sorted({r["table_id"] for r in usable}):
        sub = [r for r in usable if r["table_id"] == t]
        by_table[t] = metrics_from_confusion(confusion((r["ground_truth_status"], r[pred_field]) for r in sub))
    return OrderedDict(overall=overall, by_scenario=by_scen, by_table=by_table,
                       rows_without_value=len(rows) - len(usable))


def status_changes(rows, field):
    """Count status changes per table over time (instability measure)."""
    per_table = defaultdict(list)
    for r in rows:
        if r.get(field) in STATUSES:
            order = (r.get("video_source", ""), _sort_num(r.get("frame_offset_s")), r.get("timestamp", ""))
            per_table[r["table_id"]].append((order, r[field]))
    total = 0
    detail = OrderedDict()
    for t in sorted(per_table):
        seq = [s for _, s in sorted(per_table[t])]
        ch = sum(1 for a, b in zip(seq, seq[1:]) if a != b)
        detail[t] = ch
        total += ch
    return OrderedDict(total=total, per_table=detail)


def _sort_num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return float("inf")


def threshold_comparability(valid):
    """A threshold comparison is valid only if every threshold covers the same
    (frame, table) keys with the same Ground Truth status and scenario."""
    by_thr = defaultdict(dict)
    for r in valid:
        by_thr[r["confidence_threshold"]][position_key(r)] = (r["ground_truth_status"], r["scenario"])
    thrs = sorted(by_thr)
    if len(thrs) < 2:
        return OrderedDict(thresholds=thrs, comparable=None,
                           reason="fewer than two thresholds present; no comparison")
    ref = by_thr[thrs[0]]
    problems = []
    for t in thrs[1:]:
        cur = by_thr[t]
        only_ref = set(ref) - set(cur)
        only_cur = set(cur) - set(ref)
        diff_gt = [k for k in set(ref) & set(cur) if ref[k] != cur[k]]
        if only_ref or only_cur:
            problems.append(f"{thrs[0]} vs {t}: {len(only_ref)} keys only in {thrs[0]}, "
                            f"{len(only_cur)} keys only in {t}")
        if diff_gt:
            problems.append(f"{thrs[0]} vs {t}: {len(diff_gt)} shared keys have different "
                            f"Ground Truth or scenario")
    return OrderedDict(thresholds=thrs, comparable=not problems,
                       reason="same frames, tables and Ground Truth for all thresholds"
                       if not problems else "; ".join(problems))


def run(valid, excluded, stage_columns=(), merge_info=None):
    report = OrderedDict()
    report["generated_at"] = _dt.datetime.now().isoformat(timespec="seconds")
    report["evaluation_type"] = "table-level occupancy (not person count)"
    report["positive_class"] = "occupied"
    report["valid_rows"] = len(valid)
    report["excluded_rows"] = len(excluded)
    report["exclusion_reasons"] = _count_reasons(excluded)
    if merge_info:
        report["duplicate_predictions"] = len(merge_info["duplicate_predictions"])
        report["unmatched_predictions"] = len(merge_info["unmatched_predictions"])
    report["threshold_comparability"] = threshold_comparability(valid)
    per_thr = OrderedDict()
    for thr in sorted({r["confidence_threshold"] for r in valid}):
        sub = [r for r in valid if r["confidence_threshold"] == thr]
        block = OrderedDict()
        block["final_status"] = evaluate(sub, "predicted_status")
        block["status_changes"] = OrderedDict(
            ground_truth=status_changes(sub, "ground_truth_status"),
            final_status=status_changes(sub, "predicted_status"))
        stages = OrderedDict()
        for c in stage_columns:
            stages[c] = evaluate(sub, c)
            block["status_changes"][c] = status_changes(sub, c)
        if stages:
            block["stages"] = stages
        per_thr[thr] = block
    report["by_threshold"] = per_thr
    return report


def _count_reasons(excluded):
    c = defaultdict(int)
    for e in excluded:
        for reason in e["reasons"].split("; "):
            # group "invalid x 'foo'" style messages by their prefix
            c[reason.split(" '")[0]] += 1
    return dict(sorted(c.items()))


# --------------------------------------------------------------------------- output
def fmt(v):
    if v is None:
        return "Not evaluated (undefined)"
    if isinstance(v, float):
        return f"{v * 100:.2f}%"
    return str(v)


def summary_markdown(rep):
    L = ["# Phase 1 table occupancy metrics", "",
         f"Generated: {rep['generated_at']}  ",
         "Evaluation type: table-level occupancy (positive class = occupied). "
         "This is not a person-count result.", "",
         f"Valid rows: {rep['valid_rows']}  ", f"Excluded rows: {rep['excluded_rows']}", ""]
    if "unmatched_predictions" in rep:
        L += [f"Predictions with no Ground Truth row (not evaluated): {rep['unmatched_predictions']}  ",
              f"Duplicate prediction rows ignored: {rep['duplicate_predictions']}", ""]
    if rep["exclusion_reasons"]:
        L += ["| Exclusion reason | Rows |", "|---|---|"]
        L += [f"| {k} | {v} |" for k, v in rep["exclusion_reasons"].items()]
        L.append("")
    tc = rep["threshold_comparability"]
    L += [f"Threshold comparability: **{ {True: 'comparable', False: 'NOT comparable', None: 'n/a'}[tc['comparable']] }** "
          f"({tc['reason']})", ""]
    if rep["by_threshold"]:
        L += ["## Overall by confidence threshold", "",
              "| Threshold | n | TP | TN | FP | FN | Accuracy | Precision | Recall | F1 |",
              "|---|---|---|---|---|---|---|---|---|---|"]
        for thr, b in rep["by_threshold"].items():
            o = b["final_status"]["overall"]
            L.append(f"| {thr} | {o['n']} | {o['TP']} | {o['TN']} | {o['FP']} | {o['FN']} | "
                     f"{fmt(o['accuracy'])} | {fmt(o['precision'])} | {fmt(o['recall'])} | {fmt(o['f1'])} |")
        L.append("")
        if tc["comparable"] is False:
            L += ["> The thresholds above were NOT evaluated on identical samples. "
                  "Do not rank them against each other.", ""]
    for thr, b in rep["by_threshold"].items():
        o = b["final_status"]["overall"]
        L += [f"## Threshold {thr}", "", "Confusion matrix (rows = Ground Truth, columns = prediction):", "",
              "| | Pred occupied | Pred available |", "|---|---|---|",
              f"| **GT occupied** | TP = {o['TP']} | FN = {o['FN']} |",
              f"| **GT available** | FP = {o['FP']} | TN = {o['TN']} |", ""]
        if o["notes"]:
            L += ["Notes: " + "; ".join(o["notes"]), ""]
        L += ["| Scenario | n | Accuracy | FP | FN |", "|---|---|---|---|---|"]
        for sc, m in b["final_status"]["by_scenario"].items():
            acc = fmt(m["accuracy"]) if m["n"] else "Not evaluated"
            L.append(f"| {sc} | {m['n']} | {acc} | {m['FP']} | {m['FN']} |")
        L.append("")
        if "stages" in b:
            L += ["Pipeline stage comparison:", "",
                  "| Stage | n | Accuracy | FP | FN | Status changes |", "|---|---|---|---|---|---|"]
            sc_ch = b["status_changes"]
            L.append(f"| Ground Truth | - | - | - | - | {sc_ch['ground_truth']['total']} |")
            for name, ev in b["stages"].items():
                o2 = ev["overall"]
                L.append(f"| {name} | {o2['n']} | {fmt(o2['accuracy'])} | {o2['FP']} | {o2['FN']} | "
                         f"{sc_ch[name]['total']} |")
            L.append(f"| predicted_status (final) | {o['n']} | {fmt(o['accuracy'])} | {o['FP']} | "
                     f"{o['FN']} | {sc_ch['final_status']['total']} |")
            L.append("")
    return "\n".join(L) + "\n"


def write_outputs(out_dir, rep, valid, excluded):
    if os.path.exists(out_dir) and os.listdir(out_dir):
        raise SystemExit(f"Refusing to overwrite non-empty output folder: {out_dir}")
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "phase1_metrics.json"), "w", encoding="utf-8") as f:
        json.dump(rep, f, indent=2, ensure_ascii=False)
    with open(os.path.join(out_dir, "phase1_summary.md"), "w", encoding="utf-8") as f:
        f.write(summary_markdown(rep))
    for name, rows in (("phase1_rows_evaluated.csv", valid), ("phase1_rows_excluded.csv", excluded)):
        cols = []
        for r in rows:
            for k in r:
                if k not in cols:
                    cols.append(k)
        if valid and name == "phase1_rows_evaluated.csv":
            cols.append("correct")
        with open(os.path.join(out_dir, name), "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols or ["row_number"], extrasaction="ignore")
            w.writeheader()
            for r in rows:
                rr = dict(r)
                if name == "phase1_rows_evaluated.csv":
                    rr["correct"] = r["ground_truth_status"] == r["predicted_status"]
                w.writerow(rr)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Phase 1 table occupancy accuracy")
    ap.add_argument("--input", help="combined CSV/JSON with ground_truth_status and predicted_status")
    ap.add_argument("--gt", help="Ground Truth CSV/JSON")
    ap.add_argument("--pred", nargs="+", help="one or more predictions CSV/JSON files (e.g. one per threshold)")
    ap.add_argument("--out", help="output folder (must not exist or be empty)")
    ap.add_argument("--stage-columns", default="",
                    help="comma-separated extra stage columns, e.g. raw_detection_status,point_in_zone_status")
    ap.add_argument("--strict", action="store_true", help="exit 2 if any row is excluded")
    a = ap.parse_args(argv)
    stages = [c.strip() for c in a.stage_columns.split(",") if c.strip()]

    merge_info = None
    if a.input and not (a.gt or a.pred):
        rows = load_rows(a.input)
    elif a.gt and a.pred and not a.input:
        preds = [r for p in a.pred for r in load_rows(p)]
        rows, merge_info = merge_predictions(load_rows(a.gt), preds, stages)
    else:
        ap.error("use either --input, or both --gt and --pred")

    valid, excluded = validate(rows, stages)
    rep = run(valid, excluded, stages, merge_info)
    out = a.out or os.path.join("results", "phase1_" + _dt.datetime.now().strftime("%Y%m%d_%H%M%S"))
    write_outputs(out, rep, valid, excluded)
    print(summary_markdown(rep))
    print(f"Outputs written to: {os.path.abspath(out)}")
    if a.strict and excluded:
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
