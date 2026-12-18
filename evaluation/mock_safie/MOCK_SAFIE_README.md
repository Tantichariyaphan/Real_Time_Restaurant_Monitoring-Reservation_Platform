# Mock Safie camera: play a recorded video as a live camera

**What this is:** a local simulation of the camera access layer, so SAFIE AI can run the full
YOLOv8 → Foot Point → Point-in-Zone → Temporal Smoothing → Table Occupancy → Dashboard
pipeline on `gfrestaurant2.MP4` before a physical Safie camera and credentials exist.

**What this is not:** it is not the official Safie API. The endpoints below are proposed local
contracts for this project. No Safie endpoint, response format, serial number or token has been
copied or invented. Only the camera / stream access is simulated. YOLO detections, occupancy and
Ground Truth are never simulated: every frame comes unmodified from the video file.

---

## 1. Architecture (Phase A findings)

Before this change:

| Piece | Where | Behaviour |
|---|---|---|
| Camera source | `Restaurant.camera_url` | `http(s)://...` → OpenCV via `CameraService`; anything else → treated as an Imou device id |
| Frame acquisition | `detect.fetch_camera_frame()` | Called by `run_realtime_detection_for_restaurant()` |
| Detection trigger | `GET /api/monitor/<id>/` (LiveMonitor polls every 5 s) and `manage.py run_detection_worker` | Per-restaurant cooldown 10 s |
| Detection | `detect_people_with_details_in_frame()` | YOLOv8n, person class, conf 0.30, min box size |
| Assignment | `map_people_to_zones()` | Foot point = bottom-centre, rectangle Point-in-Zone |
| Smoothing | `run_realtime_detection_for_restaurant()` | 2 hits → occupied, 3 misses → available; latest state only |
| Failure handling | same | Empty frame → detection skipped, DB unchanged, but nothing told the API the camera was down |

Safest integration point: `fetch_camera_frame()`. A new `camera_url` prefix routes to the mock
provider; every existing source keeps its original code path.

```
gfrestaurant2.MP4
   │  cv2.VideoCapture (reader thread, virtual live clock, playback speed, pause/seek)
   ▼
MockSafieCamera  (booking/services/mock_safie.py)
   │
MockSafieProvider (booking/services/camera_providers.py)   ← CameraProvider interface
   │                                                          SafieProvider = placeholder
detect.fetch_camera_frame("mock-safie://MOCK-SAFIE-001")   ← only new branch in detect.py
   │  + camera_health.record_success / record_failure
   ▼
run_realtime_detection_for_restaurant()   UNCHANGED
   detect_people_in_frame (YOLOv8n 0.30) → map_people_to_zones → smoothing 2/3 → DB
   ▼
GET /api/monitor/<id>/   + "camera" block, + per-table occupancyStatus (occupied/available/unknown)
   ▼
LiveMonitor.tsx          + small camera-status strip ("Simulated camera", offline warning)
```

## 2. Files

New:

| File | Purpose |
|---|---|
| `booking/services/mock_safie.py` | The simulated camera (video playback, controls, failure injection) |
| `booking/services/camera_providers.py` | `CameraProvider` interface, `MockSafieProvider`, `SafieProvider` placeholder, camera health registry |
| `booking/views/mock_safie_views.py` | `/api/mock-safie/...` endpoints (404 unless enabled) |
| `booking/management/commands/mock_safie_camera.py` | Attach / detach the mock camera to a restaurant, with a backup of the real `camera_url` |
| `booking/test_mock_safie.py` | 37 tests (camera, provider, API, pipeline integration, attach command) |
| `safie_ai/settings_mock_eval.py` | SQLite settings for tests and evaluation (never touches MySQL) |
| `evaluation/mock_safie/run_mock_safie_e2e.py` | End-to-end run on the real video with failure scenarios |
| `evaluation/mock_safie/DRAFT_zones_gfrestaurant2.json` | Draft zones for this camera view (evaluation only, see §7) |
| `evaluation/mock_safie/SCENARIO_CANDIDATES_gfrestaurant2.csv` | Candidate time ranges for the scenarios, from viewing the video |
| `evaluation/mock_safie/C08_V2_absence_evidence.jpg` | Crops behind candidate C08 |
| `evaluation/mock_safie/originals_before_mock_safie/` | Copies of every modified file before the change (the folder is not a git repo) |

Modified (small, additive):

| File | Change |
|---|---|
| `booking/services/detect.py` | `fetch_camera_frame()`: route `mock-safie://` / `safie://` to the provider; record camera health. Nothing else changed: model, conf 0.30, filters, foot point, Point-in-Zone, smoothing 2/3, cooldown 10 s, DB writes are identical |
| `booking/views/monitor.py` | Response adds `camera` and per-table `occupancyStatus` / `lastKnownOccupied`. Existing fields unchanged |
| `booking/views/views_camera.py` | `/api/camera/frame/<id>/` serves mock sources through the provider |
| `safie_ai/urls.py` | `api/mock-safie/...` routes |
| `safie_ai/settings.py` | `CAMERA_PROVIDER`, `MOCK_SAFIE_*` settings read from `.env` (mock is off by default) |
| `frontend/src/screens/business/LiveMonitor.tsx` | Reads `camera` from the monitor response and shows a one-line status strip |

To undo everything: copy the files in `originals_before_mock_safie/` back and delete the new files.

## 3. Configuration

Add to `.env` (mock stays off without these):

```env
CAMERA_PROVIDER=mock_safie
MOCK_SAFIE_VIDEO_PATH=C:\KOSEN\Internship\gfrestaurant2.MP4
MOCK_SAFIE_DEVICE_ID=MOCK-SAFIE-001
MOCK_SAFIE_PLAYBACK_SPEED=1.0
MOCK_SAFIE_LOOP=false
MOCK_SAFIE_AUTOSTART=true
```

Safeguards:
- The mock only works when `DEBUG = True` **and** `CAMERA_PROVIDER=mock_safie` (or `MOCK_SAFIE_ENABLED=true`). Otherwise all `/api/mock-safie/` routes return 404 and a `mock-safie://` camera returns no frames (reported as `mock_disabled`).
- A restaurant only uses the mock if its `camera_url` is `mock-safie://...`. Use the attach command, which saves the real `camera_url` first and refuses to overwrite a backup.
- All metadata is marked `is_mock: true` and "Not an official Safie API response".

## 4. Running it on your laptop

```bat
cd C:\xampp\htdocs\safie_ai
.venv\Scripts\activate

:: 1. tests (SQLite, no MySQL needed)
python manage.py test booking.test_mock_safie --settings=safie_ai.settings_mock_eval

:: 2. end-to-end on the real video (SQLite, ~6 min at 4x)
python evaluation\mock_safie\run_mock_safie_e2e.py --video "C:\KOSEN\Internship\gfrestaurant2.MP4" --zones evaluation\mock_safie\DRAFT_zones_gfrestaurant2.json --speed 4 --out evaluation\mock_safie\runs\e2e_laptop_1

:: 3. dashboard with the simulated camera (XAMPP MySQL running, .env lines above added)
python manage.py mock_safie_camera --status
python manage.py mock_safie_camera --attach <RESTAURANT_ID>
python manage.py runserver
::    then open the frontend (npm run dev in frontend\) and go to Live Monitor
::    when done:
python manage.py mock_safie_camera --detach <RESTAURANT_ID>
```

Use a test restaurant for step 3 if you can. Its zones must be drawn for this camera view
(Camera Setup screen, using a snapshot from `/api/camera/frame/<id>/`).

With the mock, let the Live Monitor page drive detection (it polls `/api/monitor/` every 5 s,
detection runs at most every 10 s). Do not also start `run_detection_worker`: it is a separate
process and would play its own copy of the video, ignoring the controls you send to the server.

## 5. API (local contract, DEBUG only)

| Method | Path | Result |
|---|---|---|
| GET | `/api/mock-safie/devices/` | Device list |
| GET | `/api/mock-safie/devices/{id}/` | Info: resolution, fps, duration, video file, `is_mock` |
| GET | `/api/mock-safie/devices/{id}/status/` | `connection_status`, `stream_status`, `healthy`, position, frame index, active failure, recent events |
| GET | `/api/mock-safie/devices/{id}/stream/` | Stream access description (MJPEG URL, snapshot URL) |
| GET | `/api/mock-safie/devices/{id}/stream.mjpg` | Live MJPEG view (open in a browser) |
| GET | `/api/mock-safie/devices/{id}/snapshot.jpg` | Latest frame; headers `X-Frame-Index`, `X-Video-Position-S` |
| POST | `.../{id}/connect/` | Open the video (stream stays stopped) |
| POST | `.../{id}/start/` | Play (connects if needed) |
| POST | `.../{id}/pause/`, `.../resume/` | Freeze / continue the clock |
| POST | `.../{id}/stop/` | Stop and release the file, position back to 0 |
| POST | `.../{id}/restart/` | Play from 0 |
| POST | `.../{id}/disconnect/`, `.../reconnect/` | Simulated offline camera. Live semantics: on reconnect the stream is where a live camera would be now |
| POST | `.../{id}/seek/` `{"position_s": 230}` | Jump to a video time |
| POST | `.../{id}/speed/` `{"playback_speed": 4}` | Change speed |
| POST | `.../{id}/failure/` `{"type": "...", "duration_s": 20}` | `frame_read_failure`, `stream_interruption`, `disconnect` (omit duration = until cleared) |
| POST | `.../{id}/clear-failure/` | End the injected failure |

Example (PowerShell):
```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/mock-safie/devices/MOCK-SAFIE-001/status/
Invoke-RestMethod -Method Post http://127.0.0.1:8000/api/mock-safie/devices/MOCK-SAFIE-001/disconnect/
Invoke-RestMethod -Method Post http://127.0.0.1:8000/api/mock-safie/devices/MOCK-SAFIE-001/failure/ -ContentType application/json -Body '{"type":"stream_interruption","duration_s":30}'
```

## 6. Failure simulation and what the system reports

| Case | How | Camera health in `/api/monitor/` | Tables |
|---|---|---|---|
| Camera disconnected | `disconnect/` or failure `disconnect` | `offline`, `camera_disconnected` | Keep last state; `occupancyStatus: unknown` |
| Stream unavailable / temporary interruption | failure `stream_interruption` | `offline`, `stream_interruption` | same |
| Frame acquisition failure | failure `frame_read_failure` | `offline`, `frame_read_failure` | same |
| Video file missing | wrong `MOCK_SAFIE_VIDEO_PATH` | `offline`, `camera_error` (status shows "Video file not found") | same |
| Invalid / corrupted video | point at a non-video file | `offline`, `camera_error` ("invalid or corrupted") | same |
| Reconnection | `reconnect/` or failure with `duration_s` | back to `online` on the next detection | normal smoothing resumes |
| End of video | `MOCK_SAFIE_LOOP=false` | `offline`, `stream_ended` | same |
| Worker stop / restart | `stop/` then `start/` / `restart/` | `offline` while stopped | same |

A camera failure never marks tables available: detection is skipped, the stored state is kept,
and the API labels it as unknown. `status` (the existing field) still shows the last known value
so nothing in the current UI changes meaning.

## 7. The six scenarios on this video

`SCENARIO_CANDIDATES_gfrestaurant2.csv` lists candidate time ranges I found by viewing the video
every 10 s (and full-resolution crops for C08). They are candidates for the labeller to confirm,
not Ground Truth. Table names V1–V7 refer to `DRAFT_zones_gfrestaurant2.json`.

| # | Scenario | Video-based status | Candidates |
|---|---|---|---|
| 1 | empty_table | Ready to label | C01 (V3 whole video), C02, C03 |
| 2 | customer_sitting | Ready to label | C04, C10, C12, (C18) |
| 3 | staff_walking_past | Ready to label | C06, C07, C09 |
| 4 | customer_walking_past | Ready to label | C05, C13, C14, C15, C19 |
| 5 | customer_temporarily_leaving | Ready to label | C08 (strong: belongings stay, same two customers return), C16 (partial) |
| 6 | customer_going_to_restroom | **Pending suitable video evidence** | C08 is a full absence and return, but where they went is not visible |

Important facts about this recording:
- It is 1342 s (22 min 22 s), 1920×1080, 20 fps.
- The burned-in CCTV clock jumps several times (e.g. 3:40→3:50 of video = 11:51:27→11:52:53, 7:10→7:20 = 11:57:57→12:09:15). It is an event-triggered recording, so 10 s of video is not always 10 s of real time. Smoothing in the mock follows video time.
- The zones are a draft drawn by me for this view. For results in the thesis, draw zones in Camera Setup and export them (`PHASE1_EXTRACT_PREDICTIONS.py --export-zones`).

## 8. Ground Truth and metrics (reuses the Phase 1 scripts, nothing duplicated)

```bat
:: predictions for three thresholds + blank GT sheet + raw frames to label from
python evaluation\PHASE1_EXTRACT_PREDICTIONS.py --video "C:\KOSEN\Internship\gfrestaurant2.MP4" --zones evaluation\mock_safie\DRAFT_zones_gfrestaurant2.json --conf 0.30 --step-s 10 --out evaluation\mock_safie\phase1\pred_cf30.csv --gt-sheet evaluation\mock_safie\phase1\gt_blank.csv --frames-dir evaluation\mock_safie\phase1\frames
python evaluation\PHASE1_EXTRACT_PREDICTIONS.py --video "C:\KOSEN\Internship\gfrestaurant2.MP4" --zones evaluation\mock_safie\DRAFT_zones_gfrestaurant2.json --conf 0.25 --step-s 10 --out evaluation\mock_safie\phase1\pred_cf25.csv
python evaluation\PHASE1_EXTRACT_PREDICTIONS.py --video "C:\KOSEN\Internship\gfrestaurant2.MP4" --zones evaluation\mock_safie\DRAFT_zones_gfrestaurant2.json --conf 0.35 --step-s 10 --out evaluation\mock_safie\phase1\pred_cf35.csv

:: copy gt_blank.csv to gt_labelled.csv, label every row from the raw frames (not from predictions),
:: fill ground_truth_status, scenario, labeler, notes. Then:
python evaluation\PHASE1_METRICS.py --gt evaluation\mock_safie\phase1\gt_labelled.csv --pred evaluation\mock_safie\phase1\pred_cf25.csv evaluation\mock_safie\phase1\pred_cf30.csv evaluation\mock_safie\phase1\pred_cf35.csv --stage-columns bbox_overlap_status,point_in_zone_status --out evaluation\mock_safie\phase1\metrics_threshold_comparison
```

The sandbox copies of those prediction files and the blank sheet are in `runs/sandbox_2026-11-19/phase1/`.
Every GT row records sample id (video + offset + table), offset, table, status, scenario, labeler and notes.
The same GT sheet is paired with all three thresholds.

## 9. Switching to a real Safie provider later

1. Read Safie's official developer documentation and confirm: authentication, device discovery and authorisation, metadata, how a live stream or still image is obtained (format, URL expiry), rate limits, error codes and reconnection rules.
2. Implement `SafieProvider` in `camera_providers.py` (`list_cameras`, `get_camera_info`, `get_camera_status`, `get_stream`, `get_frame`). If Safie gives an HLS/RTSP URL, `get_frame` can reuse the existing `CameraService` exactly like the Imou path. Raise `CameraUnavailable(reason)` on failure so health reporting keeps working.
3. Set the restaurant's `camera_url` to `safie://<device-id>` and put credentials in `.env`.
4. No change to YOLO, Point-in-Zone or smoothing is needed.

## 10. Known limitations

- Mock state lives in one process. Controls sent to `runserver` do not affect a separately running `run_detection_worker`.
- Camera health is in memory; after a server restart it reads `unknown` until the first frame fetch.
- At high playback speeds on a slow CPU, decoding can lag the virtual clock; the stream then serves the newest frame it reached (like a lagging live camera). 1x is the faithful setting.
- `SafieProvider` is a placeholder and returns `provider_not_implemented`.
- The repo's Django migrations lag behind `models.py` (e.g. `Restaurant.deleted_at` has no migration). The SQLite eval settings build tables from the models directly; the MySQL schema is untouched.
