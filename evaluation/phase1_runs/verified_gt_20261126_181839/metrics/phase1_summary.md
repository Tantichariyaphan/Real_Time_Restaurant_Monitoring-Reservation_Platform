# Phase 1 table occupancy metrics

Generated: 2026-11-26T18:18:39  
Evaluation type: table-level occupancy (positive class = occupied). This is not a person-count result.

Valid rows: 525  
Excluded rows: 0

Predictions with no Ground Truth row (not evaluated): 2310  
Duplicate prediction rows ignored: 0

Threshold comparability: **comparable** (same frames, tables and Ground Truth for all thresholds)

## Overall by confidence threshold

| Threshold | n | TP | TN | FP | FN | Accuracy | Precision | Recall | F1 |
|---|---|---|---|---|---|---|---|---|---|
| 0.25 | 175 | 67 | 86 | 7 | 15 | 87.43% | 90.54% | 81.71% | 85.90% |
| 0.30 | 175 | 67 | 86 | 7 | 15 | 87.43% | 90.54% | 81.71% | 85.90% |
| 0.35 | 175 | 63 | 88 | 5 | 19 | 86.29% | 92.65% | 76.83% | 84.00% |

## Threshold 0.25

Confusion matrix (rows = Ground Truth, columns = prediction):

| | Pred occupied | Pred available |
|---|---|---|
| **GT occupied** | TP = 67 | FN = 15 |
| **GT available** | FP = 7 | TN = 86 |

| Scenario | n | Accuracy | FP | FN |
|---|---|---|---|---|
| empty_table | 56 | 94.64% | 3 | 0 |
| customer_sitting | 62 | 93.55% | 0 | 4 |
| staff_walking_past | 10 | 80.00% | 2 | 0 |
| customer_walking_past | 24 | 100.00% | 0 | 0 |
| customer_temporarily_leaving | 16 | 31.25% | 0 | 11 |
| customer_going_to_restroom | 0 | Not evaluated | 0 | 0 |
| multiple_customers | 0 | Not evaluated | 0 | 0 |
| customer_leaving_restaurant | 7 | 71.43% | 2 | 0 |

Pipeline stage comparison:

| Stage | n | Accuracy | FP | FN | Status changes |
|---|---|---|---|---|---|
| Ground Truth | - | - | - | - | 5 |
| bbox_overlap_status | 175 | 76.57% | 24 | 17 | 39 |
| point_in_zone_status | 175 | 86.29% | 5 | 19 | 19 |
| predicted_status (final) | 175 | 87.43% | 7 | 15 | 9 |

## Threshold 0.30

Confusion matrix (rows = Ground Truth, columns = prediction):

| | Pred occupied | Pred available |
|---|---|---|
| **GT occupied** | TP = 67 | FN = 15 |
| **GT available** | FP = 7 | TN = 86 |

| Scenario | n | Accuracy | FP | FN |
|---|---|---|---|---|
| empty_table | 56 | 94.64% | 3 | 0 |
| customer_sitting | 62 | 93.55% | 0 | 4 |
| staff_walking_past | 10 | 80.00% | 2 | 0 |
| customer_walking_past | 24 | 100.00% | 0 | 0 |
| customer_temporarily_leaving | 16 | 31.25% | 0 | 11 |
| customer_going_to_restroom | 0 | Not evaluated | 0 | 0 |
| multiple_customers | 0 | Not evaluated | 0 | 0 |
| customer_leaving_restaurant | 7 | 71.43% | 2 | 0 |

Pipeline stage comparison:

| Stage | n | Accuracy | FP | FN | Status changes |
|---|---|---|---|---|---|
| Ground Truth | - | - | - | - | 5 |
| bbox_overlap_status | 175 | 75.43% | 23 | 20 | 45 |
| point_in_zone_status | 175 | 84.57% | 5 | 22 | 23 |
| predicted_status (final) | 175 | 87.43% | 7 | 15 | 9 |

## Threshold 0.35

Confusion matrix (rows = Ground Truth, columns = prediction):

| | Pred occupied | Pred available |
|---|---|---|
| **GT occupied** | TP = 63 | FN = 19 |
| **GT available** | FP = 5 | TN = 88 |

| Scenario | n | Accuracy | FP | FN |
|---|---|---|---|---|
| empty_table | 56 | 98.21% | 1 | 0 |
| customer_sitting | 62 | 87.10% | 0 | 8 |
| staff_walking_past | 10 | 80.00% | 2 | 0 |
| customer_walking_past | 24 | 100.00% | 0 | 0 |
| customer_temporarily_leaving | 16 | 31.25% | 0 | 11 |
| customer_going_to_restroom | 0 | Not evaluated | 0 | 0 |
| multiple_customers | 0 | Not evaluated | 0 | 0 |
| customer_leaving_restaurant | 7 | 71.43% | 2 | 0 |

Pipeline stage comparison:

| Stage | n | Accuracy | FP | FN | Status changes |
|---|---|---|---|---|---|
| Ground Truth | - | - | - | - | 5 |
| bbox_overlap_status | 175 | 74.29% | 22 | 23 | 51 |
| point_in_zone_status | 175 | 82.86% | 5 | 25 | 27 |
| predicted_status (final) | 175 | 86.29% | 5 | 19 | 15 |

