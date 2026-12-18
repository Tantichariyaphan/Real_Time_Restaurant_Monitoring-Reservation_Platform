# Mock Safie end-to-end run

Generated: 2026-11-19T13:45:28  
Video: `/mnt/user-data/uploads/Internship/gfrestaurant2.MP4`  
Zones: `evaluation/mock_safie/DRAFT_zones_gfrestaurant2.json`  
Playback speed: 4.0x, detection every 10.0s of video

Database: separate SQLite file in this folder (production DB not used).

| Check | Result | Detail |
|---|---|---|
| 1 discover mock camera | PASS | HTTP 200, 1 device(s) |
| 3 connect | PASS | connected |
| 2 camera info | PASS | gfrestaurant2.MP4 {'width': 1920, 'height': 1080} fps=20.0111769308148 duration_s=1342.05 |
| 4 frames readable | PASS | frame_index=0 |
| 4b snapshot endpoint | PASS | 726407 bytes |
| 5 frames reach production YOLO | PASS | frame shape (1080, 1920, 3) |
| 12 disconnect shown as camera offline (not healthy) | PASS | camera_disconnected |
| 12b disconnect does not run YOLO or change tables | PASS | tables unchanged |
| 12c AI occupancy reported unknown while offline | PASS |  |
| 13 reconnection restores frame acquisition | PASS | resumed at video 332.164s (live position, disconnected at 300.0s) |
| 8.6 stream interruption -> offline, tables unchanged | PASS | stream_interruption |
| 8.7 recovery after interruption | PASS |  |
| 8.5 frame acquisition failure -> offline, tables unchanged | PASS | frame_read_failure |
| 8.5b recovery after frame-read failure | PASS |  |
| 14 end of video -> stream ended, camera not reported healthy, tables unchanged | PASS | stream_status=ended health=offline |
| restart from beginning | PASS | frame_index=0 |
| pause | PASS |  |
| resume | PASS |  |
| 9 stop releases the video | PASS |  |
| 6 person detection ran on real frames | PASS | 127 detection runs, max persons in a frame = 5 |
| 7/8 foot point + Point-in-Zone produced table hits | PASS |  |
| 9 temporal smoothing changed DB state during playback | PASS |  |
| 10 occupancy reached Django DB and /api/monitor/ | PASS |  |

These checks show the pipeline runs end to end. They are NOT accuracy results: accuracy needs manually labelled Ground Truth (see MOCK_SAFIE_README.md).
