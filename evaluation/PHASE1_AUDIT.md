# Phase 1 Audit: Occupancy Detection Accuracy (Thesis 3.5.1)

Audit date: 2026-11-19. Method: source code and files read directly from `C:\xampp\htdocs\safie_ai` and
`C:\KOSEN\Internship\evaluation`. Nothing in production code was changed. Statements below are what
the code does today, with file and line references, not what the thesis describes.

---

## 1. Existing implementation

| Pipeline step | Where | What the code actually does |
|---|---|---|
| Frame acquisition | `booking/services/camera_service.py`, `detect.py: fetch_camera_frame()` | One background `cv2.VideoCapture` reader per source. The frame handed to detection is a snapshot refreshed at most every `SNAPSHOT_INTERVAL_SECONDS = 5`. An `http(s)` `camera_url` is opened directly by OpenCV; **any other value is treated as an Imou device ID** and resolved to an HLS URL via `ImouService`. |
| YOLOv8 person detection | `detect.py: detect_people_with_details_in_frame()` | `yolov8n.pt`, class 0 only, `conf >= conf_threshold`, and boxes smaller than 1.5 % of frame width or 3.0 % of frame height are dropped. |
| Confidence threshold | `detect.py: DEFAULT_CONFIDENCE = 0.3`; `views/monitor.py` calls with `conf_threshold=0.3` | Runtime value is **0.30**. Not configurable from env or DB; changing it means editing code. |
| Foot point | `detect.py: map_people_to_zones()` | Bottom-centre of the box, normalised: `foot_x = (x1+x2)/2/W`, `foot_y = y2/H`. |
| Point-in-Zone | same function | Axis-aligned rectangle test `zx <= foot_x <= zx+zw and zy <= foot_y <= zy+zh`. A person is assigned to the **first** matching zone only (`break`). Output: set of table IDs with at least one foot inside. |
| Table zones | `DetectionZone` model (x, y, width, height normalised 0-1, one per table); saved by `views/biz.py: biz_camera_save()` | Saving zones **deletes and recreates all zones** for the restaurant, so zones can silently differ between experiments. No zone version/history is stored. |
| Temporal smoothing | `detect.py: run_realtime_detection_for_restaurant()` | Per table streak counters in process memory. Occupied after `_OCCUPY_THRESHOLD = 2` consecutive raw hits, available after `_VACATE_THRESHOLD = 3` consecutive raw misses. State is seeded from, and re-synced to, `DetectionZone.is_occupied` in the DB (manual edits override it). |
| Detection cadence | `detect.py: _DETECTION_COOLDOWN_SECONDS = 10` | A run is skipped if the previous run for that restaurant was < 10 s ago. Runs only happen when `GET /api/monitor/<id>/` is called or `manage.py run_detection_worker` is running (default poll 30 s). So **one smoothing step is one detection run, at least 10 s apart**, not one video frame. |
| Table occupancy status | `DetectionZone.is_occupied`, `Detection.is_occupied` (via `update_or_create`) | Only the **latest** smoothed state per table is stored. No history, no raw (pre-smoothing) value, no timestamps per sample. |
| Dashboard status | `views/monitor.py: get_monitor()` | `occupied` if smoothed YOLO or DB says occupied, else `reserved` if a confirmed/arrived booking covers now, else `available`. `reserved` is a booking state, not a detection output, so Phase 1 must use the detection status, not the monitor status. |

### Mismatches between documentation and code

- `AI_CONTEXT.md` says default confidence **0.35**; `WORKFLOW_VERIFICATION.md` shows `conf_threshold=0.35`. The code uses **0.30** (`DEFAULT_CONFIDENCE` and the hard-coded monitor call).
- `run_detection_worker.py` docstring says the per-restaurant cooldown is **120 s**; the code is **10 s**.
- The thesis refers to a **Safie** camera. No Safie API integration exists in the source; supported sources are Imou device IDs and HTTP(S) stream/image URLs.

## 2. Existing evaluation tools

| Tool | Location | What it does | Limits |
|---|---|---|---|
| Person evaluation endpoint | `GET /api/camera/evaluation/frame/<restaurantId>/` (`views/views_camera.py`), enabled only with env `ENABLE_PERSON_EVALUATION=1` | Returns the current frame annotated with production person boxes, header `X-AI-Person-Count`, `X-Evaluation-Timestamp`. | Person count only. No table/zone output. Uses `DEFAULT_CONFIDENCE`. |
| `confidence_comparison.py` | `safie_ai\evaluation\` and `C:\KOSEN\Internship\evaluation\` | Reads each run's stored `summary` and plots/tables accuracy, MAE, under/over counts. | The `safie_ai` copy points to `person_detection_results_0.25.json` etc., which do not exist, so its output `confidence_comparison\summary_metrics.csv` there is **empty (2 bytes)**. The KOSEN copy points to the `sp1_*` files and produced the uploaded outputs. Uses the stored summaries, not the samples. |
| Collector that produced the `sp1_*` JSON files | **Not found** in either folder | | The tool that captured frames and recorded the manual counts is not in the project, so how GT counts were entered cannot be verified from code. |

## 3. Existing experiment data

All four runs (identical copies in both folders) are **person-count** experiments on 2026-08-20:

| File | Samples | Declared interval | Measured median gap | Time window | Exact count accuracy | MAE |
|---|---|---|---|---|---|---|
| `sp1_cf35_…json` | 91 | 4 s | 4.91 s | 18:28-18:37 | 41.76 % | 0.901 |
| `sp1_cf30_…json` | 89 | 4 s | 5.62 s | 18:43-18:52 | 49.44 % | 0.674 |
| `sp1_cf25_…json` | 87 | 4 s | 5.55 s | 18:58-19:08 | 44.83 % | 0.770 |
| `sp1_cf30_…results2.json` | 107 | 2 s | 3.66 s | 19:21-19:28 | 44.86 % | 0.757 |

Fields recorded per sample: `sample_number, timestamp, ai_person_count, ground_truth_count, difference, absolute_error, relative_error_pct, correct`.

| Field asked for in the Phase 1 spec | Present? |
|---|---|
| Sample timestamp | Yes, but **wall-clock** time, not video position |
| Table ID | **No** |
| Ground Truth occupancy | **No** (GT is a person count for the whole frame) |
| Predicted occupancy | **No** |
| YOLO person count | Yes (`ai_person_count`) |
| Confidence threshold | **No** (only in the file name) |
| Temporal smoothing status | **No** |
| Correct / incorrect | Yes, for exact person count only |

Re-computing every summary from its samples gives the same numbers as stored (checked by
`PHASE1_CHECK_PERSON_COUNT_RUNS.py`; output in `phase1_runs/existing_person_count_check_2026-11-19.md`).

**The three thresholds are not comparable with each other:** the runs share **zero** sample timestamps, cover
different time windows, have different GT count distributions (so different frames were labelled), and the
second 0.30 run uses a different interval. Because the camera service reads a video file at decode speed and
only refreshes the snapshot every 5 s of wall-clock time, a wall-clock timestamp also cannot be mapped back to a
position in the video. These results describe person counting, not table occupancy, and must stay in a separate
section of the thesis.

No table-level Ground Truth exists anywhere in either folder. No video file was found in either folder.

## 4. Missing evaluation components

1. Table-level Ground Truth (per frame, per table, manually labelled, with scenario).
2. A way to get predicted table status for **known video positions**, so GT and predictions refer to the same frame.
3. Per-table intermediate outputs (raw Point-in-Zone before smoothing). Production keeps only the latest smoothed state; raw per-table values appear only in a `DEBUG` log line.
4. A no-Point-in-Zone baseline, needed to show whether Point-in-Zone reduces walk-past false positives.
5. A record of the zones used for each run.
6. Table occupancy metrics (accuracy, precision, recall, F1, confusion matrix, per-scenario FP/FN).

## 5. What can be evaluated immediately

- Software correctness of the new metrics code (25 synthetic tests, passed on the device).
- Consistency of the existing person-count files (done, read-only).
- Table occupancy accuracy, Point-in-Zone vs baseline, smoothing vs raw, and the 0.25/0.30/0.35 comparison **as soon as**
  (a) `PHASE1_EXTRACT_PREDICTIONS.py` is run on the 20-minute video on the laptop and (b) the blank GT sheet it produces is labelled by hand.

## 6. What required additional implementation (added, evaluation-only)

| File | Purpose |
|---|---|
| `PHASE1_EXTRACT_PREDICTIONS.py` | Reads the video at fixed **video offsets**, calls the production `detect_people_with_details_in_frame()` and `map_people_to_zones()` unmodified, applies a replica of the 2/3 smoothing rules using the production constants, and writes per-table `bbox_overlap_status` (no-PiZ baseline), `point_in_zone_status` (raw), `predicted_status` (smoothed). Can also write a **blank** GT sheet and the raw frames for labelling, and export zones from the DB read-only. No DB writes. |
| `PHASE1_METRICS.py` | Joins GT and predictions, validates, and computes all Phase 1 metrics, per threshold, per scenario, per table and per stage, plus status-change counts. |
| `PHASE1_CHECK_PERSON_COUNT_RUNS.py` | Read-only consistency/comparability check of the existing person-count JSONs. |
| `test_phase1_metrics.py` | Synthetic software tests. |

Known limitation of the replica: one smoothing step = one processed frame. With `--step-s 10` it approximates the
production minimum cadence; it does not reproduce the DB seed/resync path, and every table starts as available
(the first `_VACATE_THRESHOLD` steps are flagged as warm-up and excluded from metrics).

Proposed smallest safe capture for the **live** pipeline (not implemented, no behaviour change): set the
`booking.services.detect` logger to `DEBUG` in logging settings during a test session and parse the
`Smoothing table_id=… raw=… confirmed=…` lines. This gives raw and smoothed state per table per run with a timestamp.

## 7. What requires real Safie camera testing

- Any claim about accuracy in the real restaurant (camera angle, lighting, occlusion).
- Whether a Safie camera can be read at all: there is no Safie integration in the code, so this first needs a working stream URL that OpenCV can open (or an integration, which is outside Phase 1).
- Behaviour of the live cadence (10 s cooldown, 5 s snapshot) with real people, including restroom breaks and leaving.

The video-based evaluation is a controlled experiment and is not evidence of performance with a real Safie camera.
