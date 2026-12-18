#!/usr/bin/env python3
"""
SAFIE AI - Phase 1: offline table-occupancy prediction extractor (EVALUATION ONLY).

Reads a recorded restaurant video at fixed VIDEO offsets and, for every table zone,
records three pipeline stages so they can be compared against manual Ground Truth:

  bbox_overlap_status   evaluation-only baseline WITHOUT Point-in-Zone: a table counts
                        as occupied if ANY accepted person box intersects its zone.
  point_in_zone_status  production foot point + Point-in-Zone, per frame, BEFORE smoothing
                        (booking.services.detect.map_people_to_zones, unmodified).
  predicted_status      Point-in-Zone output AFTER temporal smoothing, using the
                        production thresholds _OCCUPY_THRESHOLD / _VACATE_THRESHOLD.

What is reused from production (imported, never modified):
  detect_people_with_details_in_frame()  YOLOv8n + class/confidence/min-size filters
  map_people_to_zones()                  foot point (bottom-centre) + rectangle test
  _OCCUPY_THRESHOLD, _VACATE_THRESHOLD   smoothing constants

What is replicated (because production smoothing is tied to the DB and the live loop):
  The streak state machine of run_realtime_detection_for_restaurant(). The replica below
  follows the same rules: raw hit -> occ_streak+1, miss_streak=0, confirm occupied at
  occ_streak >= _OCCUPY_THRESHOLD; raw miss -> miss_streak+1, occ_streak=0, confirm
  available at miss_streak >= _VACATE_THRESHOLD. It does NOT replicate the DB resync /
  manual override path, and every table starts as available (production seeds from DB).

One smoothing step = one processed video frame. In production one step = one detection
run, and runs are at least _DETECTION_COOLDOWN_SECONDS (10 s) apart and only happen when
the monitor endpoint or the worker calls them. Use --step-s 10 to approximate that cadence.

Nothing is written to the database. Ground Truth is NOT produced by this script.

Usage (from C:\\xampp\\htdocs\\safie_ai, with the project venv active):
  python evaluation\\PHASE1_EXTRACT_PREDICTIONS.py --video path\\to\\video.mp4 ^
      --zones evaluation\\zones.json --conf 0.30 --step-s 10 --out evaluation\\runs\\pred_cf30.csv

  # Export the current zones of a restaurant from the DB (read only) instead of a JSON file:
  python evaluation\\PHASE1_EXTRACT_PREDICTIONS.py --export-zones 1 --zones-out evaluation\\zones_r1.json

  # Write a BLANK Ground Truth sheet (statuses empty, for manual labelling) for the same
  # offsets and tables, and save the raw frames to label from:
  ... --gt-sheet evaluation\\runs\\gt_blank.csv --frames-dir evaluation\\runs\\frames

zones.json format: [{"table_id": 3, "table_name": "T1", "x": 0.1, "y": 0.2, "width": 0.15, "height": 0.1}]
(normalised 0-1, the same format DetectionZone stores and /api/biz/camera/ returns).
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from types import SimpleNamespace

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(HERE)


# --------------------------------------------------------------------------- pure helpers
class SmoothingReplica:
    """Offline copy of the production streak rules (see module docstring)."""

    def __init__(self, occupy_threshold: int, vacate_threshold: int, start_occupied: bool = False):
        self.occupy_threshold = occupy_threshold
        self.vacate_threshold = vacate_threshold
        self.occ_streak = occupy_threshold if start_occupied else 0
        self.miss_streak = 0 if start_occupied else vacate_threshold
        self.confirmed = start_occupied

    def step(self, raw: bool) -> bool:
        if raw:
            self.occ_streak += 1
            self.miss_streak = 0
            if self.occ_streak >= self.occupy_threshold:
                self.confirmed = True
        else:
            self.miss_streak += 1
            self.occ_streak = 0
            if self.miss_streak >= self.vacate_threshold:
                self.confirmed = False
        return self.confirmed


def bbox_overlaps_zone(bbox, zone, frame_w, frame_h) -> bool:
    x1, y1, x2, y2 = bbox
    bx1, by1, bx2, by2 = x1 / frame_w, y1 / frame_h, x2 / frame_w, y2 / frame_h
    zx1, zy1 = float(zone.x), float(zone.y)
    zx2, zy2 = zx1 + float(zone.width), zy1 + float(zone.height)
    return bx1 < zx2 and bx2 > zx1 and by1 < zy2 and by2 > zy1


def foot_in_zone_count(bbox, zone, frame_w, frame_h) -> bool:
    """Same foot-point test as map_people_to_zones, used only to count persons per zone."""
    x1, _, x2, y2 = bbox
    fx, fy = (x1 + x2) / 2.0 / frame_w, y2 / frame_h
    zx, zy, zw, zh = float(zone.x), float(zone.y), float(zone.width), float(zone.height)
    return zx <= fx <= zx + zw and zy <= fy <= zy + zh


def load_zones(path):
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if isinstance(data, dict):
        data = data.get("zones", [])
    zones = []
    for z in data:
        tid = z.get("table_id", z.get("tableId"))
        zones.append(SimpleNamespace(table_id=tid, table_name=z.get("table_name", z.get("tableName", "")),
                                     x=float(z["x"]), y=float(z["y"]),
                                     width=float(z["width"]), height=float(z["height"])))
    if not zones:
        raise SystemExit(f"No zones in {path}")
    for z in zones:
        for v in (z.x, z.y, z.width, z.height):
            if not 0.0 <= v <= 1.0:
                raise SystemExit(f"Zone for table {z.table_id} is not normalised (0-1): {z}")
    return zones


def offsets(start_s, end_s, step_s):
    if step_s <= 0:
        raise ValueError("step must be > 0")
    out, t = [], start_s
    while t <= end_s + 1e-9:
        out.append(round(t, 3))
        t += step_s
    return out


# --------------------------------------------------------------------------- Django / production
def setup_django():
    if PROJECT_ROOT not in sys.path:
        sys.path.insert(0, PROJECT_ROOT)
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "safie_ai.settings")
    import django
    django.setup()


def export_zones(restaurant_id, out_path):
    setup_django()
    from booking.models import DetectionZone
    rows = [{"table_id": z.table_id, "table_name": z.table.name, "x": z.x, "y": z.y,
             "width": z.width, "height": z.height}
            for z in DetectionZone.objects.filter(restaurant_id=restaurant_id).select_related("table")]
    if os.path.exists(out_path):
        raise SystemExit(f"Refusing to overwrite {out_path}")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"restaurant_id": restaurant_id, "zones": rows}, f, indent=2)
    print(f"Exported {len(rows)} zones to {out_path}")


def main(argv=None):
    ap = argparse.ArgumentParser(description="Phase 1 offline prediction extractor (evaluation only)")
    ap.add_argument("--export-zones", type=int, metavar="RESTAURANT_ID")
    ap.add_argument("--zones-out")
    ap.add_argument("--video")
    ap.add_argument("--zones")
    ap.add_argument("--conf", type=float, default=None, help="confidence threshold (default: production DEFAULT_CONFIDENCE)")
    ap.add_argument("--start-s", type=float, default=0.0)
    ap.add_argument("--end-s", type=float, default=None)
    ap.add_argument("--step-s", type=float, default=10.0)
    ap.add_argument("--warmup-steps", type=int, default=None,
                    help="steps processed but marked smoothing_warmup=true (default: _VACATE_THRESHOLD)")
    ap.add_argument("--out", help="predictions CSV (must not exist)")
    ap.add_argument("--gt-sheet", help="also write a BLANK Ground Truth sheet for these offsets/tables")
    ap.add_argument("--frames-dir", help="also save the raw (unannotated) frames used, for labelling")
    a = ap.parse_args(argv)

    if a.export_zones is not None:
        if not a.zones_out:
            ap.error("--export-zones needs --zones-out")
        export_zones(a.export_zones, a.zones_out)
        return 0
    if not (a.video and a.zones and a.out):
        ap.error("--video, --zones and --out are required")
    for p in (a.out, a.gt_sheet):
        if p and os.path.exists(p):
            raise SystemExit(f"Refusing to overwrite {p}")

    setup_django()
    import cv2
    from booking.services import detect as D

    conf = D.DEFAULT_CONFIDENCE if a.conf is None else a.conf
    zones = load_zones(a.zones)
    warmup = D._VACATE_THRESHOLD if a.warmup_steps is None else a.warmup_steps

    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened():
        raise SystemExit(f"Cannot open video {a.video}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 0
    n_frames = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
    duration = n_frames / fps if fps else None
    end_s = a.end_s if a.end_s is not None else (duration or 0)
    plan = offsets(a.start_s, end_s, a.step_s)
    smoothers = {z.table_id: SmoothingReplica(D._OCCUPY_THRESHOLD, D._VACATE_THRESHOLD) for z in zones}
    video_name = os.path.basename(a.video)
    if a.frames_dir:
        os.makedirs(a.frames_dir, exist_ok=True)

    cols = ["sample_id", "timestamp", "video_source", "frame_offset_s", "table_id", "table_name",
            "confidence_threshold", "yolo_person_count_frame", "persons_foot_in_zone",
            "bbox_overlap_status", "point_in_zone_status", "predicted_status",
            "smoothing_step", "smoothing_warmup", "occupy_threshold", "vacate_threshold", "frame_read_ok"]
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    out_f = open(a.out, "w", encoding="utf-8", newline="")
    w = csv.DictWriter(out_f, fieldnames=cols)
    w.writeheader()
    gt_rows = []
    thr_s = f"{conf:.2f}"
    for step, t in enumerate(plan):
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
        ok, frame = cap.read()
        if not ok or frame is None:
            # A missing frame is recorded, not skipped silently; smoothing is not advanced.
            for z in zones:
                w.writerow({"sample_id": f"{video_name}@{t:.1f}_T{z.table_id}", "video_source": video_name,
                            "frame_offset_s": t, "table_id": z.table_id, "table_name": z.table_name,
                            "confidence_threshold": thr_s, "smoothing_step": step, "frame_read_ok": False})
            continue
        if a.frames_dir:
            cv2.imwrite(os.path.join(a.frames_dir, f"{os.path.splitext(video_name)[0]}_{t:08.1f}s.jpg"), frame)
        h, wdt = frame.shape[:2]
        dets = D.detect_people_with_details_in_frame(frame, conf_threshold=conf)
        boxes = [list(d["bbox"]) for d in dets]
        piz_ids = D.map_people_to_zones(boxes, zones, frame.shape)
        for z in zones:
            raw = z.table_id in piz_ids
            smoothed = smoothers[z.table_id].step(raw)
            overlap = any(bbox_overlaps_zone(b, z, wdt, h) for b in boxes)
            sid = f"{video_name}@{t:.1f}_T{z.table_id}"
            w.writerow({
                "sample_id": sid, "timestamp": "", "video_source": video_name, "frame_offset_s": t,
                "table_id": z.table_id, "table_name": z.table_name, "confidence_threshold": thr_s,
                "yolo_person_count_frame": len(boxes),
                "persons_foot_in_zone": sum(foot_in_zone_count(b, z, wdt, h) for b in boxes),
                "bbox_overlap_status": "occupied" if overlap else "available",
                "point_in_zone_status": "occupied" if raw else "available",
                "predicted_status": "occupied" if smoothed else "available",
                "smoothing_step": step, "smoothing_warmup": step < warmup,
                "occupy_threshold": D._OCCUPY_THRESHOLD, "vacate_threshold": D._VACATE_THRESHOLD,
                "frame_read_ok": True,
            })
            if a.gt_sheet:
                gt_rows.append({"sample_id": sid, "timestamp": "", "video_source": video_name,
                                "frame_offset_s": t, "table_id": z.table_id, "ground_truth_status": "",
                                "predicted_status": "", "scenario": "", "confidence_threshold": "",
                                "labeler": "", "notes": ""})
        print(f"step {step} t={t:.1f}s persons={len(boxes)} piz={sorted(piz_ids)}", flush=True)
    out_f.close()
    cap.release()
    if a.gt_sheet:
        with open(a.gt_sheet, "w", encoding="utf-8", newline="") as f:
            gw = csv.DictWriter(f, fieldnames=list(gt_rows[0]) if gt_rows else ["sample_id"])
            gw.writeheader()
            gw.writerows(gt_rows)
        print(f"Blank Ground Truth sheet: {a.gt_sheet} (fill ground_truth_status and scenario by hand)")
    print(f"Predictions: {a.out}  fps={fps} duration_s={duration} conf={thr_s} steps={len(plan)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
