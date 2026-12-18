# Sandbox runs, 2026-11-19

Run by Claude in a Linux cloud sandbox (not on the laptop) on a copy of this project and the real
`gfrestaurant2.MP4`. Python 3.13, Django 5.2.19, ultralytics 8.4.215, opencv-python-headless 5.1,
CPU only, the project's own `yolov8n.pt`. Library versions differ from the laptop venv, so rerun
on the laptop for the thesis numbers.

- `e2e/` : `run_mock_safie_e2e.py --speed 4 --step-s 10` with DRAFT zones, failure scenarios at
  300 s (disconnect 30 s), 600 s (stream interruption 20 s), 900 s (frame-read failure 20 s).
  Result: 23/23 checks passed. SQLite database, not included.
- `phase1/` : `PHASE1_EXTRACT_PREDICTIONS.py --step-s 10` at conf 0.25 / 0.30 / 0.35 with the DRAFT
  zones (135 steps x 7 tables = 945 rows each) and the BLANK Ground Truth sheet. No metrics were
  computed: Ground Truth has not been labelled yet.
