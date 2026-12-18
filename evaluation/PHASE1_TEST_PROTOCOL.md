# Phase 1 Test Protocol: Occupancy Detection Accuracy (Thesis 3.5.1)

Question: does the system classify each table correctly as **Occupied** or **Available**?
Unit of evaluation: **one table at one moment of the video** (a frame with 6 tables gives 6 samples).
Positive class: `occupied`. Negative class: `available`.

This protocol does not use person-count accuracy. The earlier `sp1_*` person-count results stay in their own section.

---

## 0. Setup (once)

Run from `C:\xampp\htdocs\safie_ai` with the project virtual environment active (it already has `ultralytics`, `opencv-python`, Django and the MySQL driver). XAMPP's MySQL must be running.

1. Make sure the camera zones for the test restaurant are drawn and saved (Camera Setup screen).
2. Export those zones, read-only, so every run uses the same zones:
   ```
   python evaluation\PHASE1_EXTRACT_PREDICTIONS.py --export-zones <RESTAURANT_ID> --zones-out evaluation\phase1_runs\zones_r<ID>.json
   ```
   Keep this file. If zones are redrawn later, export a new file under a new name; never overwrite.
3. Put the 20-minute restaurant video somewhere stable, e.g. `evaluation\videos\restaurant_20min.mp4`.

## 1. Selecting video samples

- Sample the video at a **fixed step in video time**, not wall-clock time. Use `--step-s 10` to match the production minimum detection cadence (10 s cooldown, one smoothing step per run).
- Process the whole video so smoothing sees an unbroken sequence. The first 3 steps are flagged as warm-up and excluded automatically.
- Before labelling, skim the video and write down the time ranges for each of the 8 scenarios (below). Aim for **at least 10 table-samples per scenario**. If a scenario never appears in the video, record it as *Pending suitable video*; do not stage or invent it.

## 2. Generating predictions and the blank Ground Truth sheet

Run once per threshold, same video, same zones, same step:
```
python evaluation\PHASE1_EXTRACT_PREDICTIONS.py --video evaluation\videos\restaurant_20min.mp4 --zones evaluation\phase1_runs\zones_r<ID>.json --conf 0.30 --step-s 10 --out evaluation\phase1_runs\pred_cf30.csv --gt-sheet evaluation\phase1_runs\gt_blank.csv --frames-dir evaluation\phase1_runs\frames
python evaluation\PHASE1_EXTRACT_PREDICTIONS.py --video evaluation\videos\restaurant_20min.mp4 --zones evaluation\phase1_runs\zones_r<ID>.json --conf 0.25 --step-s 10 --out evaluation\phase1_runs\pred_cf25.csv
python evaluation\PHASE1_EXTRACT_PREDICTIONS.py --video evaluation\videos\restaurant_20min.mp4 --zones evaluation\phase1_runs\zones_r<ID>.json --conf 0.35 --step-s 10 --out evaluation\phase1_runs\pred_cf35.csv
```
The script refuses to overwrite an existing output file. Use new names for new runs.

## 3. Labelling Ground Truth by hand

Open `gt_blank.csv` (copy it first to `gt_labelled.csv`). For every row, look at the matching **raw** frame in `frames\` (and the video around that time when needed) and fill:

| Column | Values | Rule |
|---|---|---|
| `ground_truth_status` | `occupied` / `available` | `occupied` = a customer is using this table (seated, or their belongings show they are mid-meal and coming back). `available` = nobody is using it, even if someone is standing or walking next to it. |
| `scenario` | one of the 8 labels | What is happening **at this table** at this moment. |
| `labeler` | your initials | |
| `notes` | free text | Occlusion, doubtful cases, etc. |

Leave `confidence_threshold` and `predicted_status` empty: the same GT is paired with every threshold automatically.

Rules that protect validity:
- Label from the raw frame, **never from the prediction CSV or annotated boxes**. Do not open `pred_*.csv` while labelling.
- Never copy a prediction into the GT column.
- If you cannot decide, leave `ground_truth_status` empty and write why in `notes`. The row is excluded and counted as excluded.
- Ideally a second person labels a random 20 % of rows; report agreement.

Scenario labels:

| Label | Expected GT | What it tests |
|---|---|---|
| `empty_table` | available | Baseline TN |
| `customer_sitting` | occupied | Baseline TP |
| `staff_walking_past` | available | Point-in-Zone FP rejection |
| `customer_walking_past` | available | Point-in-Zone FP rejection |
| `customer_temporarily_leaving` | occupied (if they are coming back) | Smoothing hold |
| `customer_going_to_restroom` | occupied | Smoothing hold over a longer absence |
| `multiple_customers` | occupied | Occlusion, several people per zone |
| `customer_leaving_restaurant` | available once they have left | Release of the table |

For the two "leaving" scenarios, GT follows the **real** situation (the table is still in use during a restroom break). Do not adjust GT to match what the system is designed to do.

## 4. Running the evaluation

```
python evaluation\PHASE1_METRICS.py --gt evaluation\phase1_runs\gt_labelled.csv --pred evaluation\phase1_runs\pred_cf25.csv --stage-columns bbox_overlap_status,point_in_zone_status --out evaluation\phase1_runs\metrics_cf25
```
Repeat for `pred_cf30.csv` and `pred_cf35.csv`. For the threshold comparison, pass all three files in one run; the report then states whether the thresholds are comparable:
```
python evaluation\PHASE1_METRICS.py --gt evaluation\phase1_runs\gt_labelled.csv --pred evaluation\phase1_runs\pred_cf25.csv evaluation\phase1_runs\pred_cf30.csv evaluation\phase1_runs\pred_cf35.csv --stage-columns bbox_overlap_status,point_in_zone_status --out evaluation\phase1_runs\metrics_threshold_comparison
```

Each output folder contains `phase1_summary.md` (tables for the thesis), `phase1_metrics.json` (all numbers), `phase1_rows_evaluated.csv` (every row with a `correct` flag) and `phase1_rows_excluded.csv` (every excluded row with its reason). Output folders are never overwritten.

Software tests (run before the experiment):
```
cd evaluation
python -m unittest test_phase1_metrics -v
```

## 5. How metrics are calculated

TP: GT occupied, predicted occupied. TN: GT available, predicted available. FP: GT available, predicted occupied. FN: GT occupied, predicted available.

- Accuracy = (TP + TN) / (TP + TN + FP + FN)
- Precision = TP / (TP + FP)
- Recall = TP / (TP + FN)
- F1 = 2 × Precision × Recall / (Precision + Recall)

When a denominator is 0 the value is reported as *Not evaluated (undefined)* with the reason, never as 0 % or 100 %.
Rows are excluded, and listed with a reason, when: GT or prediction is missing or invalid, the scenario label is unknown, the row is a duplicate, the frame could not be read, or it is a smoothing warm-up step.

## 6. Comparing scenarios

Use the per-scenario table (n, accuracy, FP, FN). Read it together with the expected GT column above: e.g. FPs concentrated in `staff_walking_past` mean the zone/foot-point logic is accepting passers-by; FNs concentrated in `customer_going_to_restroom` mean the table is released too early.
Report n with every percentage; a scenario with fewer than about 10 samples is indicative only.

## 7. Comparing pipeline stages (Point-in-Zone and smoothing)

From the same run:
- `bbox_overlap_status` vs `point_in_zone_status`: effect of using the foot point instead of "any box overlap". Compare FP in the two walking-past scenarios.
- `point_in_zone_status` vs `predicted_status`: effect of smoothing. Compare accuracy and the **status changes** count against the GT status-change count (more changes than GT = flicker).
Draw a conclusion only if the difference is visible in the measured numbers, and state n.

## 8. Comparing confidence thresholds

Valid only when the report says **comparable**: same video, same offsets, same zones file, same GT, same step. Compare F1 first, then FP and FN by scenario. Do not pick a "best" threshold if the differences are within a few samples; say so. Changing the production threshold is a separate decision and is not part of Phase 1.

## 9. Interpreting FP and FN

- **FP** (shown occupied, actually free): the restaurant may turn away walk-in customers or not seat people at a free table. Typical causes: people walking or standing in the zone, staff serving, zone drawn too large.
- **FN** (shown free, actually in use): the restaurant may seat new customers at a table that is in use. Usually more harmful operationally. Typical causes: occlusion, seated person's feet outside the zone, YOLO misses, smoothing releasing a table during a short absence.

## 10. Live camera / Safie (pending)

Not runnable now. When a camera stream is available: set `booking.services.detect` logging to DEBUG for the session, run the dashboard or the worker, record a video of the same period, and label GT from that recording at the logged run times. Report it separately from the video-based controlled experiment.
