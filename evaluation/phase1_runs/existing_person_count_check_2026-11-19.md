# Existing person-count runs: read-only check

These files measure frame-level PERSON COUNT (AI count vs manual count). They contain no table ID and no occupancy status, so they are not table occupancy results.

| File | n | Declared interval | Median gap (s) | Window | Exact % (stored / recomputed) | MAE (stored / recomputed) | Under / Over (recomputed) |
|---|---|---|---|---|---|---|---|
| sp1_cf35_person_detection_results.json | 91 | 4.0 s | 4.91 | 18:28:01 to 18:37:20 | 41.76 / 41.76 | 0.901 / 0.901 | 40 / 13 |
| sp1_cf30_person_detection_results.json | 89 | 4.0 s | 5.62 | 18:43:36 to 18:52:59 | 49.44 / 49.44 | 0.674 / 0.674 | 29 / 16 |
| sp1_cf25_person_detection_results.json | 87 | 4.0 s | 5.55 | 18:58:18 to 19:08:51 | 44.83 / 44.83 | 0.77 / 0.77 | 14 / 34 |
| sp1_cf30_person_detection_results2.json | 107 | 2.0 s | 3.66 | 19:21:04 to 19:28:19 | 44.86 / 44.86 | 0.757 / 0.757 | 33 / 26 |

| File | Fields | table_id | occupancy status | confidence field | GT count distribution |
|---|---|---|---|---|---|
| sp1_cf35_person_detection_results.json | absolute_error, ai_person_count, correct, difference, ground_truth_count, relative_error_pct, sample_number, timestamp | False | False | False | {0: 15, 1: 13, 2: 28, 3: 16, 4: 14, 5: 5} |
| sp1_cf30_person_detection_results.json | absolute_error, ai_person_count, correct, difference, ground_truth_count, relative_error_pct, sample_number, timestamp | False | False | False | {0: 14, 1: 9, 2: 31, 3: 23, 4: 9, 5: 3} |
| sp1_cf25_person_detection_results.json | absolute_error, ai_person_count, correct, difference, ground_truth_count, relative_error_pct, sample_number, timestamp | False | False | False | {0: 14, 1: 12, 2: 32, 3: 16, 4: 11, 5: 2} |
| sp1_cf30_person_detection_results2.json | absolute_error, ai_person_count, correct, difference, ground_truth_count, relative_error_pct, sample_number, timestamp | False | False | False | {0: 12, 1: 16, 2: 30, 3: 36, 4: 9, 5: 4} |

Shared sample timestamps (to the second) between runs:

- sp1_cf35_person_detection_results.json vs sp1_cf30_person_detection_results.json: 0
- sp1_cf35_person_detection_results.json vs sp1_cf25_person_detection_results.json: 0
- sp1_cf35_person_detection_results.json vs sp1_cf30_person_detection_results2.json: 0
- sp1_cf30_person_detection_results.json vs sp1_cf25_person_detection_results.json: 0
- sp1_cf30_person_detection_results.json vs sp1_cf30_person_detection_results2.json: 0
- sp1_cf25_person_detection_results.json vs sp1_cf30_person_detection_results2.json: 0

Stored summaries that disagree with their own samples: none

