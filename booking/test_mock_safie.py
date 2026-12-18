"""Tests for the Mock Safie camera simulator, provider routing and pipeline integration.

Run with the SQLite evaluation settings so the production MySQL DB is never touched:

    python manage.py test booking.test_mock_safie --settings=safie_ai.settings_mock_eval

The camera tests use a small synthetic video generated in a temp folder (a test fixture
for the playback mechanics only). The real restaurant video is used by the end-to-end
script evaluation/mock_safie/run_mock_safie_e2e.py, not here.
"""

import json
import os
import shutil
import tempfile
from unittest import mock

import cv2
import numpy as np
from django.test import Client, SimpleTestCase, TestCase, override_settings

from booking.services import detect
from booking.services import mock_safie as ms
from booking.services.camera_providers import (
    CameraUnavailable, MockSafieProvider, camera_health, provider_for_source, provider_name_for_source,
)

FPS = 10
N_FRAMES = 50          # 5 s of video
W, H = 160, 120


class FakeClock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def _write_video(path, n=N_FRAMES):
    writer = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*'MJPG'), FPS, (W, H))
    for i in range(n):
        frame = np.zeros((H, W, 3), dtype=np.uint8)
        # frame number as a white bar whose width encodes the index (robust to JPEG)
        frame[:, : 2 + i * 3] = 255
        writer.write(frame)
    writer.release()


def _bar_index(frame):
    """Recover the index encoded by _write_video from a decoded frame."""
    row = frame[H // 2, :, 0]
    width = int((row > 127).sum())
    return round((width - 2) / 3)


class _VideoFixture:
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.tmp = tempfile.mkdtemp(prefix='mock_safie_test_')
        cls.video = os.path.join(cls.tmp, 'clip.avi')
        _write_video(cls.video)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)
        super().tearDownClass()

    def make_camera(self, **overrides):
        cfg = dict(device_id='MOCK-TEST-1', video_path=self.video, playback_speed=1.0, loop=False, autostart=True)
        cfg.update(overrides)
        self.clock = FakeClock()
        cam = ms.MockSafieCamera(ms.MockSafieConfig(**cfg), clock=self.clock)
        self.addCleanup(cam.close)
        return cam

    def tick(self, cam, seconds):
        self.clock.t += seconds
        cam.advance()


class MockSafieCameraTests(_VideoFixture, SimpleTestCase):
    def test_source_parsing(self):
        self.assertTrue(ms.is_mock_source('mock-safie://MOCK-SAFIE-001'))
        self.assertTrue(ms.is_mock_source('  MOCK-SAFIE://x '))
        self.assertFalse(ms.is_mock_source('http://cam/stream'))
        self.assertFalse(ms.is_mock_source('ABC123DEVICE'))
        self.assertEqual(ms.parse_mock_source('mock-safie://MOCK-SAFIE-001/'), 'MOCK-SAFIE-001')
        with self.assertRaises(ms.MockSafieError):
            ms.parse_mock_source('mock-safie://')

    def test_missing_video_is_reported_not_crashing(self):
        cam = self.make_camera(video_path=os.path.join(self.tmp, 'nope.mp4'))
        status = cam.connect()
        self.assertEqual(status['connection_status'], ms.CONN_ERROR)
        self.assertIn('not found', status['last_error'])
        self.assertFalse(status['healthy'])
        self.assertIsNone(cam.get_frame())

    def test_unconfigured_path(self):
        cam = self.make_camera(video_path='')
        self.assertIn('not configured', cam.connect()['last_error'])

    def test_invalid_video_file(self):
        bad = os.path.join(self.tmp, 'corrupt.mp4')
        with open(bad, 'wb') as f:
            f.write(b'this is not a video' * 100)
        cam = self.make_camera(video_path=bad)
        status = cam.connect()
        self.assertEqual(status['connection_status'], ms.CONN_ERROR)
        self.assertRegex(status['last_error'], 'invalid or corrupted')
        self.assertIsNone(cam.get_frame())

    def test_connect_then_start_serves_original_resolution_and_metadata(self):
        cam = self.make_camera()
        status = cam.connect()
        self.assertEqual(status['connection_status'], ms.CONN_CONNECTED)
        self.assertEqual(status['stream_status'], ms.STREAM_STOPPED)
        self.assertIsNone(cam.get_frame(), 'no frames before start')
        cam.start()
        got = cam.get_frame()
        self.assertEqual(got['frame'].shape, (H, W, 3))
        self.assertEqual(got['frame_index'], 0)
        self.assertEqual(got['position_s'], 0.0)
        self.assertIsNotNone(got['captured_at'])
        info = cam.info()
        self.assertTrue(info['is_mock'])
        self.assertEqual(info['provider'], 'mock_safie')
        self.assertEqual(info['resolution'], {'width': W, 'height': H})
        self.assertEqual(info['fps'], FPS)

    def test_playback_follows_virtual_clock(self):
        cam = self.make_camera()
        cam.start()
        self.tick(cam, 1.0)
        got = cam.get_frame()
        self.assertEqual(got['frame_index'], 10)
        self.assertEqual(_bar_index(got['frame']), 10, 'served pixels come from frame 10 of the file')
        self.tick(cam, 1.5)
        self.assertEqual(cam.get_frame()['frame_index'], 25)

    def test_speed(self):
        cam = self.make_camera(playback_speed=2.0)
        cam.start()
        self.tick(cam, 1.0)
        self.assertEqual(cam.get_frame()['frame_index'], 20)
        cam.set_speed(0.5)
        self.tick(cam, 2.0)
        self.assertEqual(cam.get_frame()['frame_index'], 30)
        with self.assertRaises(ms.MockSafieError):
            cam.set_speed(0)

    def test_pause_freezes_and_resume_continues(self):
        cam = self.make_camera()
        cam.start()
        self.tick(cam, 1.0)
        cam.pause()
        self.tick(cam, 3.0)
        got = cam.get_frame()
        self.assertEqual(got['frame_index'], 10, 'paused stream still shows the paused frame')
        self.assertTrue(cam.status()['healthy'])
        cam.resume()
        self.tick(cam, 0.5)
        self.assertEqual(cam.get_frame()['frame_index'], 15)
        with self.assertRaises(ms.MockSafieError):
            cam.resume()

    def test_disconnect_returns_no_frames_and_reconnect_resumes_at_live_position(self):
        cam = self.make_camera()
        cam.start()
        self.tick(cam, 1.0)
        status = cam.disconnect()
        self.assertEqual(status['connection_status'], ms.CONN_DISCONNECTED)
        self.assertFalse(status['healthy'])
        self.assertIsNone(cam.get_frame())
        self.clock.t += 2.0             # the "live" scene keeps going while offline
        cam.ensure_running()            # autostart must NOT undo a manual disconnect
        self.assertIsNone(cam.get_frame())
        cam.reconnect()
        cam.advance()
        got = cam.get_frame()
        self.assertEqual(got['frame_index'], 30)

    def test_stream_interruption_recovers_after_duration(self):
        cam = self.make_camera()
        cam.start()
        status = cam.inject_failure(ms.FAILURE_INTERRUPTION, duration_s=2)
        self.assertEqual(status['stream_status'], ms.STREAM_INTERRUPTED)
        self.assertIsNone(cam.get_frame())
        self.tick(cam, 1.0)
        self.assertIsNone(cam.get_frame())
        self.tick(cam, 1.5)
        got = cam.get_frame()
        self.assertIsNotNone(got)
        self.assertEqual(cam.status()['stream_status'], ms.STREAM_PLAYING)
        self.assertEqual(got['frame_index'], 25)

    def test_frame_read_failure_is_unhealthy(self):
        cam = self.make_camera()
        cam.start()
        cam.inject_failure(ms.FAILURE_FRAME_READ)
        status = cam.status()
        self.assertEqual(status['connection_status'], ms.CONN_CONNECTED)
        self.assertFalse(status['healthy'])
        self.assertIsNone(cam.get_frame())
        cam.clear_failure()
        self.assertIsNotNone(cam.get_frame())

    def test_injected_disconnect_auto_reconnects(self):
        cam = self.make_camera()
        cam.start()
        cam.inject_failure(ms.FAILURE_DISCONNECT, duration_s=1)
        self.assertIsNone(cam.get_frame())
        self.clock.t += 1.5
        self.assertEqual(cam.status()['connection_status'], ms.CONN_CONNECTED)
        cam.advance()
        self.assertEqual(cam.get_frame()['frame_index'], 15)

    def test_unknown_failure_kind(self):
        cam = self.make_camera()
        with self.assertRaises(ms.MockSafieError):
            cam.inject_failure('meteor')

    def test_end_of_video_without_loop(self):
        cam = self.make_camera()
        cam.start()
        self.tick(cam, 6.0)
        self.assertEqual(cam.status()['stream_status'], ms.STREAM_ENDED)
        self.assertIsNone(cam.get_frame(), 'an ended stream is not a live camera')
        self.assertFalse(cam.status()['healthy'])
        cam.restart()
        self.assertEqual(cam.get_frame()['frame_index'], 0)

    def test_loop_wraps_when_enabled(self):
        cam = self.make_camera(loop=True)
        cam.start()
        self.tick(cam, 5.5)
        got = cam.get_frame()
        self.assertEqual(cam.status()['stream_status'], ms.STREAM_PLAYING)
        self.assertEqual(got['frame_index'], 5)

    def test_seek(self):
        cam = self.make_camera()
        cam.start()
        cam.seek(3.0)
        self.assertEqual(cam.get_frame()['frame_index'], 30)
        with self.assertRaises(ms.MockSafieError):
            cam.seek(99)
        with self.assertRaises(ms.MockSafieError):
            cam.seek(-1)

    def test_stop_releases_and_resets(self):
        cam = self.make_camera()
        cam.start()
        self.tick(cam, 1.0)
        status = cam.stop()
        self.assertEqual(status['stream_status'], ms.STREAM_STOPPED)
        self.assertIsNone(cam._capture)
        self.assertIsNone(cam.get_frame())
        cam.start()
        self.assertEqual(cam.get_frame()['frame_index'], 0)

    def test_autostart_on_first_use(self):
        cam = self.make_camera()
        cam.ensure_running()
        self.assertEqual(cam.status()['stream_status'], ms.STREAM_PLAYING)
        cam2 = self.make_camera(autostart=False)
        cam2.ensure_running()
        self.assertEqual(cam2.status()['connection_status'], ms.CONN_DISCONNECTED)

    def test_restart_status_is_frame_zero_even_with_running_reader(self):
        import time
        cam = ms.MockSafieCamera(ms.MockSafieConfig(device_id='T2', video_path=self.video, playback_speed=8.0))
        self.addCleanup(cam.close)
        cam.start()
        time.sleep(0.3)
        for _ in range(20):
            self.assertEqual(cam.restart()['frame_index'], 0)

    def test_real_reader_thread_advances(self):
        """Uses the real clock and reader thread at 4x speed for ~0.6 s."""
        import time
        cam = ms.MockSafieCamera(ms.MockSafieConfig(device_id='T', video_path=self.video, playback_speed=4.0))
        self.addCleanup(cam.close)
        cam.start()
        time.sleep(0.6)
        idx = cam.get_frame()['frame_index']
        self.assertGreater(idx, 5)
        self.assertLess(idx, N_FRAMES)


@override_settings(DEBUG=True, MOCK_SAFIE_ENABLED=True)
class ProviderAndPipelineTests(_VideoFixture, SimpleTestCase):
    def setUp(self):
        camera_health.reset()
        self.cam = self.make_camera(device_id='MOCK-SAFIE-001')
        ms.registry.register(self.cam)
        self.addCleanup(ms.registry.reset)

    def test_routing_leaves_existing_sources_alone(self):
        self.assertEqual(provider_for_source('http://x/y.mjpg'), (None, None))
        self.assertEqual(provider_for_source('8F0ABC1234'), (None, None))
        provider, cid = provider_for_source('mock-safie://MOCK-SAFIE-001')
        self.assertIsInstance(provider, MockSafieProvider)
        self.assertEqual(cid, 'MOCK-SAFIE-001')
        self.assertEqual(provider_name_for_source('8F0ABC1234'), 'imou')
        self.assertEqual(provider_name_for_source('https://a'), 'http')
        self.assertEqual(provider_name_for_source('safie://abc'), 'safie')

    def test_real_safie_provider_is_explicitly_not_implemented(self):
        provider, cid = provider_for_source('safie://some-device')
        with self.assertRaises(CameraUnavailable) as ctx:
            provider.get_frame(cid)
        self.assertEqual(ctx.exception.reason, 'provider_not_implemented')

    @override_settings(DEBUG=False)
    def test_disabled_outside_debug(self):
        provider, cid = provider_for_source('mock-safie://MOCK-SAFIE-001')
        with self.assertRaises(CameraUnavailable) as ctx:
            provider.get_frame(cid)
        self.assertEqual(ctx.exception.reason, 'mock_disabled')
        self.assertIsNone(detect.fetch_camera_frame('mock-safie://MOCK-SAFIE-001'))

    @override_settings(MOCK_SAFIE_ENABLED=False, CAMERA_PROVIDER='')
    def test_disabled_without_flag(self):
        self.assertIsNone(detect.fetch_camera_frame('mock-safie://MOCK-SAFIE-001'))

    def test_fetch_camera_frame_uses_mock_and_never_imou(self):
        with mock.patch.object(detect.ImouService, 'get_device_stream_url') as imou:
            frame = detect.fetch_camera_frame('mock-safie://MOCK-SAFIE-001')
        imou.assert_not_called()
        self.assertEqual(frame.shape, (H, W, 3))
        self.assertEqual(camera_health.status('mock-safie://MOCK-SAFIE-001')['status'], 'online')

    def test_disconnect_is_reported_offline_not_empty(self):
        detect.fetch_camera_frame('mock-safie://MOCK-SAFIE-001')
        self.cam.disconnect()
        self.assertIsNone(detect.fetch_camera_frame('mock-safie://MOCK-SAFIE-001'))
        health = camera_health.status('mock-safie://MOCK-SAFIE-001')
        self.assertEqual(health['status'], 'offline')
        self.assertEqual(health['lastError'], 'camera_disconnected')
        self.assertTrue(health['isMock'])

    def test_unknown_device(self):
        self.assertIsNone(detect.fetch_camera_frame('mock-safie://NOPE'))
        self.assertEqual(camera_health.status('mock-safie://NOPE')['lastError'], 'unknown_device')

    def test_production_constants_unchanged(self):
        self.assertEqual(detect.DEFAULT_CONFIDENCE, 0.3)
        self.assertEqual(detect._OCCUPY_THRESHOLD, 2)
        self.assertEqual(detect._VACATE_THRESHOLD, 3)
        self.assertEqual(detect._DETECTION_COOLDOWN_SECONDS, 10)


@override_settings(DEBUG=True, MOCK_SAFIE_ENABLED=True)
class MockSafieApiTests(_VideoFixture, SimpleTestCase):
    def setUp(self):
        self.cam = self.make_camera(device_id='MOCK-SAFIE-001')
        ms.registry.register(self.cam)
        self.addCleanup(ms.registry.reset)
        self.client = Client()

    def post(self, action, body=None):
        return self.client.post('/api/mock-safie/devices/MOCK-SAFIE-001/{0}/'.format(action),
                                data=json.dumps(body or {}), content_type='application/json')

    def test_discovery_info_status(self):
        r = self.client.get('/api/mock-safie/devices/')
        self.assertEqual(r.status_code, 200)
        devices = r.json()['devices']
        self.assertEqual(devices[0]['device_id'], 'MOCK-SAFIE-001')
        self.assertTrue(devices[0]['is_mock'])
        r = self.client.get('/api/mock-safie/devices/MOCK-SAFIE-001/')
        self.assertEqual(r.json()['video_file'], 'clip.avi')
        r = self.client.get('/api/mock-safie/devices/MOCK-SAFIE-001/status/')
        self.assertEqual(r.json()['connection_status'], 'disconnected')
        self.assertEqual(self.client.get('/api/mock-safie/devices/NOPE/').status_code, 404)

    def test_controls(self):
        self.assertEqual(self.post('connect').json()['connection_status'], 'connected')
        self.assertEqual(self.post('start').json()['stream_status'], 'playing')
        self.assertEqual(self.post('pause').json()['stream_status'], 'paused')
        self.assertEqual(self.post('resume').json()['stream_status'], 'playing')
        self.assertEqual(self.post('seek', {'position_s': 2}).json()['frame_index'], 20)
        self.assertEqual(self.post('seek', {'position_s': 999}).status_code, 400)
        self.assertEqual(self.post('failure', {'type': 'stream_interruption', 'duration_s': 5}).json()['stream_status'],
                         'interrupted')
        self.assertEqual(self.post('clear-failure').json()['stream_status'], 'playing')
        self.assertEqual(self.post('disconnect').json()['connection_status'], 'disconnected')
        self.assertEqual(self.client.get('/api/mock-safie/devices/MOCK-SAFIE-001/snapshot.jpg').status_code, 503)
        self.assertEqual(self.post('reconnect').json()['connection_status'], 'connected')
        r = self.client.get('/api/mock-safie/devices/MOCK-SAFIE-001/snapshot.jpg')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r['Content-Type'], 'image/jpeg')
        self.assertEqual(r['X-Mock-Safie'], 'true')
        self.assertEqual(self.post('restart').json()['frame_index'], 0)
        self.assertEqual(self.post('stop').json()['stream_status'], 'stopped')
        self.assertEqual(self.post('explode').status_code, 404)
        self.assertEqual(self.client.get('/api/mock-safie/devices/MOCK-SAFIE-001/start/').status_code, 405)

    def test_stream_description(self):
        r = self.client.get('/api/mock-safie/devices/MOCK-SAFIE-001/stream/')
        data = r.json()
        self.assertTrue(data['stream_url'].endswith('/api/mock-safie/devices/MOCK-SAFIE-001/stream.mjpg'))
        self.assertTrue(data['is_mock'])

    @override_settings(DEBUG=False)
    def test_api_hidden_outside_debug(self):
        self.assertEqual(self.client.get('/api/mock-safie/devices/').status_code, 404)
        self.assertEqual(self.post('connect').status_code, 404)


@override_settings(DEBUG=True, MOCK_SAFIE_ENABLED=True)
class OccupancyIntegrationTests(_VideoFixture, TestCase):
    """Production run_realtime_detection_for_restaurant() with frames from the mock camera.

    Only the YOLO call is replaced here (to keep the unit test fast and deterministic);
    Foot Point, Point-in-Zone, smoothing and DB writes are the unmodified production code.
    Real YOLO on the real video is exercised by evaluation/mock_safie/run_mock_safie_e2e.py.
    """

    def setUp(self):
        from booking.models import DetectionZone, Restaurant, Table
        camera_health.reset()
        detect._smoothing.clear()
        detect._last_detection_run.clear()
        self.cam = self.make_camera(device_id='MOCK-SAFIE-001')
        ms.registry.register(self.cam)
        self.addCleanup(ms.registry.reset)
        self.restaurant = Restaurant.objects.create(name='Mock eval', camera_url='mock-safie://MOCK-SAFIE-001')
        self.table = Table.objects.create(restaurant=self.restaurant, name='T1')
        self.zone = DetectionZone.objects.create(restaurant=self.restaurant, table=self.table,
                                                 x=0.25, y=0.5, width=0.5, height=0.5)

    def run_once(self, boxes):
        detect._last_detection_run.clear()  # tests step faster than the 10 s cooldown
        with mock.patch.object(detect, 'detect_people_in_frame', return_value=boxes) as yolo:
            result = detect.run_realtime_detection_for_restaurant(self.restaurant)
        return result, yolo

    def test_smoothing_and_disconnect_keep_last_state(self):
        from booking.models import DetectionZone
        foot_in_zone = [[60.0, 40.0, 100.0, 100.0]]   # foot (80, 100) -> (0.5, 0.83) inside
        r1, yolo = self.run_once(foot_in_zone)
        yolo.assert_called_once()
        self.assertEqual(yolo.call_args[0][0].shape, (H, W, 3), 'YOLO received the mock frame')
        self.assertEqual(r1, set(), 'one hit is not enough (_OCCUPY_THRESHOLD=2)')
        r2, _ = self.run_once(foot_in_zone)
        self.assertEqual(r2, {self.table.id})
        self.assertTrue(DetectionZone.objects.get(pk=self.zone.pk).is_occupied)

        # camera goes offline: no detection, table keeps its last state, API says unknown
        self.cam.disconnect()
        r3, yolo = self.run_once([])
        yolo.assert_not_called()
        self.assertEqual(r3, set())
        self.assertTrue(DetectionZone.objects.get(pk=self.zone.pk).is_occupied,
                        'camera failure must not mark the table available')
        body = Client().get('/api/monitor/{0}/'.format(self.restaurant.id)).json()
        self.assertEqual(body['camera']['status'], 'offline')
        self.assertTrue(body['camera']['isMock'])
        self.assertEqual(body['tables'][0]['occupancyStatus'], 'unknown')
        self.assertTrue(body['tables'][0]['lastKnownOccupied'])

        # reconnect: three misses are needed to release the table (_VACATE_THRESHOLD=3)
        self.cam.reconnect()
        for expected in (True, True, False):
            self.run_once([])
            self.assertEqual(DetectionZone.objects.get(pk=self.zone.pk).is_occupied, expected)
        body = Client().get('/api/monitor/{0}/'.format(self.restaurant.id)).json()
        self.assertEqual(body['camera']['status'], 'online')
        self.assertEqual(body['tables'][0]['occupancyStatus'], 'available')

    def test_person_walking_outside_zone_is_ignored(self):
        foot_outside = [[0.0, 0.0, 30.0, 40.0]]        # foot (15, 40) -> (0.09, 0.33) outside
        for _ in range(3):
            r, _ = self.run_once(foot_outside)
        self.assertEqual(r, set())

    def test_camera_frame_endpoint_serves_mock_jpeg(self):
        r = Client().get('/api/camera/frame/{0}/'.format(self.restaurant.id))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r['Content-Type'], 'image/jpeg')
        self.cam.disconnect()
        self.assertEqual(Client().get('/api/camera/frame/{0}/'.format(self.restaurant.id)).status_code, 503)


@override_settings(DEBUG=True, MOCK_SAFIE_ENABLED=True)
class AttachCommandTests(_VideoFixture, TestCase):
    def test_attach_then_detach_restores_real_camera(self):
        from django.core.management import call_command
        from django.core.management.base import CommandError
        from booking.management.commands import mock_safie_camera as cmd
        from booking.models import Restaurant
        r = Restaurant.objects.create(name='Real place', camera_url='8F0REALIMOU1')
        backup_dir = os.path.join(self.tmp, 'backups')
        with mock.patch.object(cmd, 'BACKUP_DIR', backup_dir), \
                override_settings(MOCK_SAFIE_VIDEO_PATH=self.video, MOCK_SAFIE_DEVICE_ID='MOCK-SAFIE-001'):
            call_command('mock_safie_camera', attach=r.id, stdout=open(os.devnull, 'w'))
            r.refresh_from_db()
            self.assertEqual(r.camera_url, 'mock-safie://MOCK-SAFIE-001')
            with self.assertRaises(CommandError):
                Restaurant.objects.filter(pk=r.id).update(camera_url='other')
                call_command('mock_safie_camera', attach=r.id, stdout=open(os.devnull, 'w'))
            Restaurant.objects.filter(pk=r.id).update(camera_url='mock-safie://MOCK-SAFIE-001')
            call_command('mock_safie_camera', detach=r.id, stdout=open(os.devnull, 'w'))
            r.refresh_from_db()
            self.assertEqual(r.camera_url, '8F0REALIMOU1')
            with self.assertRaises(CommandError):
                call_command('mock_safie_camera', detach=r.id, stdout=open(os.devnull, 'w'))

    @override_settings(DEBUG=False)
    def test_refuses_outside_debug(self):
        from django.core.management import call_command
        from django.core.management.base import CommandError
        with self.assertRaises(CommandError):
            call_command('mock_safie_camera', status=True)
