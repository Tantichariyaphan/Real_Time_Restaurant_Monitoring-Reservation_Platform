# Phase 1 Results: Occupancy Detection Accuracy (Thesis 3.5.1)

Status date: 2026-11-19. **No table occupancy accuracy has been measured yet.** Every occupancy metric below is
`Not evaluated` until the prediction extractor is run on the video and the Ground Truth sheet is labelled by hand.

---

## A. Results already available (before Phase 1)

**Person count only, not table occupancy.** Source: `sp1_*_person_detection_results.json` (2026-08-20). Numbers re-checked
against the per-sample rows by `PHASE1_CHECK_PERSON_COUNT_RUNS.py` and they match.

| Threshold | Samples | Exact person-count accuracy | MAE (persons/frame) | Under-count | Over-count |
|---|---|---|---|---|---|
| 0.25 | 87 | 44.83 % | 0.770 | 14 | 34 |
| 0.30 | 89 | 49.44 % | 0.674 | 29 | 16 |
| 0.30 (rerun, 2 s) | 107 | 44.86 % | 0.757 | 33 | 26 |
| 0.35 | 91 | 41.76 % | 0.901 | 40 | 13 |

These runs are **not comparable with each other**: they cover different time windows (18:28, 18:43, 18:58, 19:21),
share no sample timestamps, have different Ground Truth count distributions, and the rerun uses a different
interval. The two 0.30 runs differ by 4.6 points on their own, which is about as large as the gaps between thresholds.
They must not be used to select a threshold, and they say nothing about table occupancy. The existing
`summary_report.txt` statement that 0.30 is the optimal choice is not supported by a like-for-like comparison.

## B. Results newly measured in Phase 1

| What | Result | Where |
|---|---|---|
| Software tests of the metrics code (**synthetic data, not experimental results**) | 25 of 25 passed. Run on the laptop's Linux workspace (Python 3.10.12), not the Windows venv. | `phase1_runs/software_tests_device_2026-11-19.txt` |
| Consistency check of existing person-count runs | Stored summaries match samples; 0 shared timestamps between any pair of runs | `phase1_runs/existing_person_count_check_2026-11-19.md` |

## C. Not yet measured

### Overall table occupancy (per threshold)

| Threshold | n | TP | TN | FP | FN | Accuracy | Precision | Recall | F1 |
|---|---|---|---|---|---|---|---|---|---|
| 0.25 | Not evaluated | | | | | Not evaluated | Not evaluated | Not evaluated | Not evaluated |
| 0.30 | Not evaluated | | | | | Not evaluated | Not evaluated | Not evaluated | Not evaluated |
| 0.35 | Not evaluated | | | | | Not evaluated | Not evaluated | Not evaluated | Not evaluated |

### Pipeline stages (Step 4)

| Stage | Accuracy | FP (walking past) | Status changes vs GT |
|---|---|---|---|
| Box overlap, no Point-in-Zone (evaluation baseline) | Not evaluated | Not evaluated | Not evaluated |
| Point-in-Zone, before smoothing | Not evaluated | Not evaluated | Not evaluated |
| After temporal smoothing (final) | Not evaluated | Not evaluated | Not evaluated |

No claim is made yet that Point-in-Zone or smoothing improves accuracy.

### Scenario status

| # | Scenario | Video-based (controlled) | Live camera |
|---|---|---|---|
| 1 | `empty_table` | Ready to evaluate | Pending real camera |
| 2 | `customer_sitting` | Ready to evaluate | Pending real camera |
| 3 | `staff_walking_past` | Ready to evaluate | Pending real camera |
| 4 | `customer_walking_past` | Ready to evaluate | Pending real camera |
| 5 | `customer_temporarily_leaving` | Ready to evaluate | Pending real camera |
| 6 | `customer_going_to_restroom` | Ready to evaluate, if the video shows a full absence and return; otherwise Pending suitable video | Pending real camera |
| 7 | `multiple_customers` | Ready to evaluate | Pending real camera |
| 8 | `customer_leaving_restaurant` | Ready to evaluate | Pending real camera |

"Ready to evaluate" means the tools are in place and the 20-minute video is reported to contain the scenario.
It has not been checked frame by frame; any scenario not found while labelling moves to *Pending suitable video*.

### Expected behaviour from the code (to be tested, not a result)

With production settings (2 runs to occupy, 3 runs to vacate, runs at least 10 s apart):
- A person walking through a zone becomes Occupied only if their foot point is inside the zone in 2 consecutive runs.
- A table is released after 3 consecutive empty runs, so roughly 20 to 30 s or more of absence. A restroom break
  is usually longer than that, so the current logic will likely mark the table **Available during a restroom break**.
  This conflicts with the stated requirement and should be confirmed or ruled out by the `customer_going_to_restroom` results.

## D. Pending real Safie camera access

- All live-camera rows above.
- Basic connectivity: the code has no Safie integration (only Imou device IDs and HTTP(S) URLs), so a Safie stream must
  first be reachable as a URL OpenCV can open.
- The video results are a controlled experiment and are not evidence of real-restaurant or Safie performance.
