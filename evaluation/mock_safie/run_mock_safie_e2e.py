#!/usr/bin/env python3
"""
SAFIE AI - Mock Safie end-to-end test on a real recorded video (EVALUATION ONLY).

Plays the video through the Mock Safie camera as if it were a live camera and drives the
UNMODIFIED production pipeline:

  MockSafieCamera -> detect.fetch_camera_frame() -> detect_people_in_frame() (YOLOv8n)
  -> map_people_to_zones() (foot point + Point-in-Zone) -> temporal smoothing + DB writes
  (run_realtime_detection_for_restaurant) -> GET /api/monitor/<id>/ (Django API)

and exercises the camera controls and failure cases along the way (disconnect, reconnect,
stream interruption, frame-read failure, end of video, restart, stop).

Safety: uses safie_ai.settings_mock_eval -> a NEW SQLite file in the output folder. The
production MySQL database and real camera settings are never touched.

What is replaced: nothing in the detection algorithm. YOLO is only wrapped by a spy that
records the boxes it returned so the per-frame Point-in-Zone result can be logged.
The only private state touched is detect._last_detection_run (cleared before each step)
so that one detection runs per --step-s of VIDEO time even at fast playback speeds.

Usage (from C:\\xampp\\htdocs\\safie_ai, venv active):
  python evaluation\\mock_safie\\run_mock_safie_e2e.py ^
      --video "C:\\KOSEN\\Internship\\gfrestaurant2.MP4" ^
      --zones evaluation\\mock_safie\\DRAFT_zones_gfrestaurant2.json ^
      --speed 4 --out evaluation\\mock_safie\\runs\\e2e_run1
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(os.path.dirname(HERE))


def log(msg):
    print('[{0}] {1}'.format(datetime.now().strftime('%H:%M:%S'), msg), flush=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description='Mock Safie end-to-end test (evaluation only)')
    ap.add_argument('--video', default=os.environ.get('MOCK_SAFIE_VIDEO_PATH'), help='video file (or MOCK_SAFIE_VIDEO_PATH)')
    ap.add_argument('--zones', required=True, help='zones JSON (PHASE1 format, normalised 0-1)')
    ap.add_argument('--out', required=True, help='output folder (must not exist)')
    ap.add_argument('--speed', type=float, default=1.0, help='playback speed (1.0 = real time)')
    ap.add_argument('--step-s', type=float, default=10.0, help='video seconds between detection runs (production cooldown = 10)')
    ap.add_argument('--device-id', default='MOCK-SAFIE-001')
    ap.add_argument('--disconnect-at', type=float, default=300.0, help='video s to simulate a disconnect (<0 = skip)')
    ap.add_argument('--disconnect-for', type=float, default=30.0, help='video s the camera stays offline')
    ap.add_argument('--interrupt-at', type=float, default=600.0, help='video s to inject a stream interruption (<0 = skip)')
    ap.add_argument('--interrupt-for', type=float, default=20.0)
    ap.add_argument('--readfail-at', type=float, default=900.0, help='video s to inject frame-read failure (<0 = skip)')
    ap.add_argument('--readfail-for', type=float, default=20.0)
    ap.add_argument('--max-video-s', type=float, default=None, help='stop early at this video position')
    a = ap.parse_args(argv)

    if not a.video:
        ap.error('--video or MOCK_SAFIE_VIDEO_PATH is required')
    if os.path.exists(a.out):
        raise SystemExit('Refusing to overwrite {0}'.format(a.out))
    os.makedirs(a.out)

    os.environ['DJANGO_SETTINGS_MODULE'] = 'safie_ai.settings_mock_eval'
    os.environ['MOCK_EVAL_DB_PATH'] = os.path.join(os.path.abspath(a.out), 'e2e.sqlite3')
    if PROJECT_ROOT not in sys.path:
        sys.path.insert(0, PROJECT_ROOT)
    os.chdir(PROJECT_ROOT)  # yolov8n.pt is loaded relative to the project root, as in production
    import django
    django.setup()
    from django.core.management import call_command
    from django.test import Client
    from django.test.utils import setup_test_environment

    call_command('migrate', run_syncdb=True, verbosity=0)
    setup_test_environment()  # allows the test Client to talk to the app in-process

    from booking.models import Detection, DetectionZone, Restaurant, Table
    from booking.services import detect as D
    from booking.services import mock_safie as ms
    from booking.services.camera_providers import camera_health

    sys.path.insert(0, os.path.join(PROJECT_ROOT, 'evaluation'))
    from PHASE1_EXTRACT_PREDICTIONS import load_zones  # reuse, do not duplicate

    zones_in = load_zones(a.zones)
    restaurant = Restaurant.objects.create(name='Mock Safie E2E (evaluation)', camera_url=ms.mock_source_for(a.device_id))
    table_by_zone = {}
    for z in zones_in:
        t = Table.objects.create(restaurant=restaurant, name=z.table_name or 'T{0}'.format(z.table_id))
        DetectionZone.objects.create(restaurant=restaurant, table=t, x=z.x, y=z.y, width=z.width, height=z.height)
        table_by_zone[t.id] = z
    with open(os.path.join(a.out, 'zones_used.json'), 'w', encoding='utf-8') as f:
        json.dump({'source': os.path.abspath(a.zones),
                   'zones': [dict(vars(z), db_table_id=tid) for tid, z in table_by_zone.items()]}, f, indent=2)

    cam = ms.MockSafieCamera(ms.MockSafieConfig(device_id=a.device_id, video_path=a.video,
                                                playback_speed=a.speed, loop=False, autostart=False))
    ms.registry.register(cam)
    client = Client()
    api = '/api/mock-safie/devices/{0}/'.format(a.device_id)
    checks = []
    events = open(os.path.join(a.out, 'events.jsonl'), 'w', encoding='utf-8')

    def check(name, ok, detail=''):
        checks.append({'check': name, 'result': 'PASS' if ok else 'FAIL', 'detail': str(detail)})
        log('{0} {1} {2}'.format('PASS' if ok else 'FAIL', name, detail))

    def record(kind, **kw):
        kw.update(event=kind, at=datetime.now().isoformat(), video_s=cam.status()['virtual_position_s'])
        events.write(json.dumps(kw, default=str) + '\n')
        events.flush()

    # ---------------------------------------------------------------- discovery / info / connect
    r = client.get('/api/mock-safie/devices/')
    devices = r.json().get('devices', []) if r.status_code == 200 else []
    check('1 discover mock camera', r.status_code == 200 and any(d['device_id'] == a.device_id for d in devices),
          'HTTP {0}, {1} device(s)'.format(r.status_code, len(devices)))
    r = client.post(api + 'connect/')
    st = r.json()
    check('3 connect', st.get('connection_status') == 'connected', st.get('last_error') or 'connected')
    if st.get('connection_status') != 'connected':
        _finish(a, checks, [], events)
        return 1
    info = client.get(api).json()
    check('2 camera info', info.get('is_mock') is True and info.get('resolution') is not None,
          '{0} {1} fps={2} duration_s={3}'.format(info.get('video_file'), info.get('resolution'), info.get('fps'), info.get('duration_s')))
    record('info', info=info)
    # load YOLO before playback starts so the first run does not lag the live stream
    import numpy as np
    D.detect_people_in_frame(np.zeros((info['resolution']['height'], info['resolution']['width'], 3), dtype=np.uint8))
    st = client.post(api + 'start/').json()
    check('4 frames readable', st['stream_status'] == 'playing' and st['frame_index'] == 0,
          'frame_index={0}'.format(st['frame_index']))
    snap = client.get(api + 'snapshot.jpg')
    check('4b snapshot endpoint', snap.status_code == 200 and snap['Content-Type'] == 'image/jpeg',
          '{0} bytes'.format(len(snap.content)))

    # ---------------------------------------------------------------- detection loop
    spy = {'boxes': None, 'frame_shape': None, 'calls': 0}
    real_detect = D.detect_people_in_frame

    def detect_spy(frame, conf_threshold=D.DEFAULT_CONFIDENCE):
        boxes = real_detect(frame, conf_threshold=conf_threshold)
        spy.update(boxes=boxes, frame_shape=frame.shape, calls=spy['calls'] + 1)
        return boxes
    D.detect_people_in_frame = detect_spy

    rows = []
    zones_db = list(DetectionZone.objects.filter(restaurant=restaurant).select_related('table'))
    next_run = 0.0
    disconnect_done = interrupt_done = readfail_done = False
    duration = info.get('duration_s') or 0
    end_at = min(duration, a.max_video_s) if a.max_video_s else duration
    t_start = time.time()
    last_state = {}

    def run_step(note=''):
        before = {z.table_id: z.is_occupied for z in DetectionZone.objects.filter(restaurant=restaurant)}
        spy.update(boxes=None, frame_shape=None)
        D._last_detection_run.pop(restaurant.id, None)
        t0 = time.time()
        confirmed = D.run_realtime_detection_for_restaurant(restaurant)
        elapsed = time.time() - t0
        mon = client.get('/api/monitor/{0}/'.format(restaurant.id)).json()
        health = camera_health.status(restaurant.camera_url)
        st = cam.status()
        raw = set()
        if spy['boxes'] is not None:
            raw = D.map_people_to_zones(spy['boxes'], zones_db, spy['frame_shape'])
        after = {z.table_id: z.is_occupied for z in DetectionZone.objects.filter(restaurant=restaurant)}
        mon_by_id = {t['tableId']: t for t in mon['tables']}
        for z in zones_db:
            rows.append({
                'wall_time': datetime.now().isoformat(timespec='seconds'),
                'video_position_s': health.get('videoPositionS') if spy['boxes'] is not None else '',
                'frame_index': health.get('frameIndex') if spy['boxes'] is not None else '',
                'virtual_position_s': st['virtual_position_s'],
                'connection_status': st['connection_status'], 'stream_status': st['stream_status'],
                'active_failure': (st['active_failure'] or {}).get('kind', ''),
                'camera_health': health['status'], 'camera_error': health.get('lastError') or '',
                'yolo_ran': spy['boxes'] is not None,
                'persons_in_frame': len(spy['boxes']) if spy['boxes'] is not None else '',
                'table_id': z.table_id, 'table_name': z.table.name,
                'point_in_zone_raw': ('occupied' if z.table_id in raw else 'available') if spy['boxes'] is not None else '',
                'smoothed_db_before': 'occupied' if before[z.table_id] else 'available',
                'smoothed_db_after': 'occupied' if after[z.table_id] else 'available',
                'monitor_status': mon_by_id[z.table_id]['status'],
                'monitor_occupancy_status': mon_by_id[z.table_id]['occupancyStatus'],
                'detect_seconds': round(elapsed, 3), 'note': note,
            })
        return {'before': before, 'after': after, 'health': health, 'monitor': mon, 'yolo': spy['boxes'] is not None,
                'confirmed': confirmed, 'status': st}

    log('Playing {0} at {1}x; one production detection run every {2}s of video'.format(
        os.path.basename(a.video), a.speed, a.step_s))
    first_yolo_checked = False
    smoothing_seen = False
    while True:
        st = cam.status()
        pos = st['virtual_position_s']
        if st['stream_status'] == 'ended' or (end_at and pos >= end_at):
            break
        if time.time() - t_start > (end_at / a.speed) * 3 + 600:
            check('loop watchdog', False, 'playback did not reach the end in time')
            break

        # ---- failure scenarios (video-time triggers)
        if not disconnect_done and a.disconnect_at >= 0 and pos >= a.disconnect_at:
            disconnect_done = True
            client.post(api + 'disconnect/')
            record('disconnect')
            res = run_step('during disconnect')
            check('12 disconnect shown as camera offline (not healthy)', res['health']['status'] == 'offline'
                  and res['monitor']['camera']['status'] == 'offline', res['health'].get('lastError'))
            check('12b disconnect does not run YOLO or change tables', not res['yolo'] and res['before'] == res['after'],
                  'tables unchanged' if res['before'] == res['after'] else 'CHANGED')
            unknown = all(t['occupancyStatus'] == 'unknown' for t in res['monitor']['tables'])
            check('12c AI occupancy reported unknown while offline', unknown, '')
            _sleep_video(cam, a.disconnect_for, a.speed)
            client.post(api + 'reconnect/')
            record('reconnect')
            time.sleep(0.3)
            res = run_step('after reconnect')
            jumped = res['health'].get('videoPositionS') or 0
            check('13 reconnection restores frame acquisition', res['yolo'] and res['health']['status'] == 'online',
                  'resumed at video {0}s (live position, disconnected at {1}s)'.format(jumped, a.disconnect_at))
            next_run = (res['status']['virtual_position_s'] or pos) + a.step_s
            continue
        if not interrupt_done and a.interrupt_at >= 0 and pos >= a.interrupt_at:
            interrupt_done = True
            client.post(api + 'failure/', data=json.dumps({'type': 'stream_interruption', 'duration_s': a.interrupt_for / a.speed}),
                        content_type='application/json')
            record('stream_interruption')
            res = run_step('during stream interruption')
            check('8.6 stream interruption -> offline, tables unchanged',
                  res['health']['status'] == 'offline' and res['before'] == res['after'], res['health'].get('lastError'))
            _sleep_video(cam, a.interrupt_for + 1, a.speed)
            res = run_step('after interruption recovered')
            check('8.7 recovery after interruption', res['yolo'] and res['health']['status'] == 'online', '')
            next_run = res['status']['virtual_position_s'] + a.step_s
            continue
        if not readfail_done and a.readfail_at >= 0 and pos >= a.readfail_at:
            readfail_done = True
            client.post(api + 'failure/', data=json.dumps({'type': 'frame_read_failure'}), content_type='application/json')
            record('frame_read_failure')
            res = run_step('during frame-read failure')
            check('8.5 frame acquisition failure -> offline, tables unchanged',
                  res['health']['status'] == 'offline' and res['before'] == res['after'], res['health'].get('lastError'))
            _sleep_video(cam, a.readfail_for, a.speed)
            client.post(api + 'clear-failure/')
            res = run_step('after frame-read failure cleared')
            check('8.5b recovery after frame-read failure', res['yolo'] and res['health']['status'] == 'online', '')
            next_run = res['status']['virtual_position_s'] + a.step_s
            continue

        if pos >= next_run:
            res = run_step()
            next_run = pos + a.step_s
            if res['yolo'] and not first_yolo_checked:
                first_yolo_checked = True
                check('5 frames reach production YOLO', spy['frame_shape'] is not None,
                      'frame shape {0}'.format(spy['frame_shape']))
            if res['before'] != res['after']:
                smoothing_seen = True
            changed = {k: v for k, v in res['after'].items() if last_state.get(k) != v}
            last_state = res['after']
            log('video {0:7.1f}s persons={1} raw={2} confirmed={3} changed={4} ({5:.2f}s)'.format(
                res['health'].get('videoPositionS') or 0, len(spy['boxes'] or []),
                sorted(D.map_people_to_zones(spy['boxes'] or [], zones_db, spy['frame_shape'] or (1, 1))),
                sorted(res['confirmed']), changed, rows[-1]['detect_seconds']))
        else:
            time.sleep(0.05)

    D.detect_people_in_frame = real_detect

    # ---------------------------------------------------------------- end of video / restart / stop
    st = cam.status()
    if not a.max_video_s:
        res = run_step('after end of video')
        check('14 end of video -> stream ended, camera not reported healthy, tables unchanged',
              st['stream_status'] == 'ended' and res['health']['status'] == 'offline' and res['before'] == res['after'],
              'stream_status={0} health={1}'.format(st['stream_status'], res['health']['status']))
    st = client.post(api + 'restart/').json()
    check('restart from beginning', st['stream_status'] == 'playing' and st['frame_index'] == 0, 'frame_index={0}'.format(st['frame_index']))
    st = client.post(api + 'pause/').json()
    check('pause', st['stream_status'] == 'paused', '')
    st = client.post(api + 'resume/').json()
    check('resume', st['stream_status'] == 'playing', '')
    st = client.post(api + 'stop/').json()
    check('9 stop releases the video', st['stream_status'] == 'stopped' and cam._capture is None, '')

    ran = [r for r in rows if r['yolo_ran']]
    check('6 person detection ran on real frames', any((r['persons_in_frame'] or 0) > 0 for r in ran),
          '{0} detection runs, max persons in a frame = {1}'.format(
              len({r['wall_time'] + str(r['video_position_s']) for r in ran}), max([r['persons_in_frame'] or 0 for r in ran] or [0])))
    check('7/8 foot point + Point-in-Zone produced table hits', any(r['point_in_zone_raw'] == 'occupied' for r in ran), '')
    check('9 temporal smoothing changed DB state during playback', smoothing_seen, '')
    check('10 occupancy reached Django DB and /api/monitor/', any(r['monitor_status'] == 'occupied' for r in ran)
          and Detection.objects.filter(restaurant=restaurant).exists(), '')
    _finish(a, checks, rows, events)
    return 0 if all(c['result'] == 'PASS' for c in checks) else 2


def _sleep_video(cam, video_seconds, speed):
    """Wait until the virtual clock has advanced by video_seconds."""
    start = cam.status()['virtual_position_s']
    deadline = time.time() + video_seconds / speed + 30
    while cam.status()['virtual_position_s'] - start < video_seconds and time.time() < deadline:
        time.sleep(0.05)


def _finish(a, checks, rows, events):
    events.close()
    if rows:
        with open(os.path.join(a.out, 'detection_log.csv'), 'w', encoding='utf-8', newline='') as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
    with open(os.path.join(a.out, 'checks.csv'), 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=['check', 'result', 'detail'])
        w.writeheader()
        w.writerows(checks)
    with open(os.path.join(a.out, 'SUMMARY.md'), 'w', encoding='utf-8') as f:
        f.write('# Mock Safie end-to-end run\n\n')
        f.write('Generated: {0}  \nVideo: `{1}`  \nZones: `{2}`  \nPlayback speed: {3}x, detection every {4}s of video\n\n'.format(
            datetime.now().isoformat(timespec='seconds'), a.video, a.zones, a.speed, a.step_s))
        f.write('Database: separate SQLite file in this folder (production DB not used).\n\n')
        f.write('| Check | Result | Detail |\n|---|---|---|\n')
        for c in checks:
            f.write('| {check} | {result} | {detail} |\n'.format(**c))
        f.write('\nThese checks show the pipeline runs end to end. They are NOT accuracy results: '
                'accuracy needs manually labelled Ground Truth (see MOCK_SAFIE_README.md).\n')
    passed = sum(c['result'] == 'PASS' for c in checks)
    log('Done: {0}/{1} checks passed. Output: {2}'.format(passed, len(checks), a.out))


if __name__ == '__main__':
    sys.exit(main())
