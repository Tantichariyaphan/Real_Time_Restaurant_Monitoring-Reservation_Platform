"""Mock Safie camera: a LOCAL SIMULATION that plays a recorded video as a live camera.

This is NOT the official Safie API and does not claim to reproduce its endpoints or
response formats. It only simulates the application-facing workflow that SAFIE AI needs
from any camera provider (discover a device, read its info and status, open a stream,
read frames), so the existing detection pipeline can be developed and evaluated before a
physical Safie camera and production credentials exist.

What is simulated: the camera / stream access layer only.
What is NOT simulated: YOLO detections, table occupancy, Ground Truth. Every frame served
comes unmodified from the configured video file, decoded with OpenCV.

Live-camera semantics
---------------------
A real camera keeps recording while nobody is watching. The simulator therefore keeps a
*virtual clock*: once playback starts, the video position follows wall-clock time multiplied
by the playback speed, also while the simulated camera is disconnected or interrupted. After
a reconnect the stream continues at the position a live camera would be at, not where it
stopped. ``pause`` is the exception: it freezes the virtual clock (a development control a
real camera does not have).

Safety
------
The simulator only runs when ``settings.DEBUG`` is true and the mock provider is enabled
(``MOCK_SAFIE_ENABLED=true`` or ``CAMERA_PROVIDER=mock_safie``). All metadata it returns is
marked ``is_mock: true``; it never invents a Safie serial number, token or production ID.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone as dt_timezone
from typing import Any, Callable, Dict, Optional

logger = logging.getLogger(__name__)

MOCK_SOURCE_PREFIX = 'mock-safie://'
DEFAULT_DEVICE_ID = 'MOCK-SAFIE-001'

# connection_status values
CONN_DISCONNECTED = 'disconnected'
CONN_CONNECTED = 'connected'
CONN_ERROR = 'error'

# stream_status values
STREAM_STOPPED = 'stopped'
STREAM_PLAYING = 'playing'
STREAM_PAUSED = 'paused'
STREAM_ENDED = 'ended'
STREAM_INTERRUPTED = 'interrupted'
STREAM_ERROR = 'error'

# failure injection kinds
FAILURE_FRAME_READ = 'frame_read_failure'      # connected, playing, but reads return nothing
FAILURE_INTERRUPTION = 'stream_interruption'   # stream drops, recovers after duration
FAILURE_DISCONNECT = 'disconnect'              # camera offline, optional auto-reconnect
FAILURE_KINDS = (FAILURE_FRAME_READ, FAILURE_INTERRUPTION, FAILURE_DISCONNECT)


class MockSafieError(Exception):
    """Raised for invalid control requests (unknown device, bad seek, etc.)."""


def _env_bool(name: str, default: bool = False) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in {'1', 'true', 'yes', 'on'}


def _utc_iso(ts: Optional[float]) -> Optional[str]:
    if ts is None:
        return None
    return datetime.fromtimestamp(ts, tz=dt_timezone.utc).isoformat()


def is_mock_source(source: Optional[str]) -> bool:
    return bool(source) and str(source).strip().lower().startswith(MOCK_SOURCE_PREFIX)


def parse_mock_source(source: str) -> str:
    """``mock-safie://MOCK-SAFIE-001`` -> ``MOCK-SAFIE-001``."""
    if not is_mock_source(source):
        raise MockSafieError('Not a mock Safie source: {0!r}'.format(source))
    device_id = str(source).strip()[len(MOCK_SOURCE_PREFIX):].strip().strip('/')
    if not device_id:
        raise MockSafieError('Mock Safie source has no device id')
    return device_id


def mock_source_for(device_id: str) -> str:
    return MOCK_SOURCE_PREFIX + device_id


@dataclass
class MockSafieConfig:
    device_id: str = DEFAULT_DEVICE_ID
    video_path: str = ''
    playback_speed: float = 1.0
    loop: bool = False
    autostart: bool = True
    name: str = 'Restaurant Test Camera'

    @classmethod
    def from_settings(cls) -> 'MockSafieConfig':
        """Read configuration from Django settings, falling back to environment variables."""
        try:
            from django.conf import settings
            get = lambda key, default: getattr(settings, key, os.environ.get(key, default))  # noqa: E731
        except Exception:  # Django not configured (plain unit tests)
            get = lambda key, default: os.environ.get(key, default)  # noqa: E731

        def as_bool(value, default):
            if isinstance(value, bool):
                return value
            if value is None:
                return default
            return str(value).strip().lower() in {'1', 'true', 'yes', 'on'}

        try:
            speed = float(get('MOCK_SAFIE_PLAYBACK_SPEED', 1.0))
        except (TypeError, ValueError):
            speed = 1.0
        return cls(
            device_id=str(get('MOCK_SAFIE_DEVICE_ID', DEFAULT_DEVICE_ID) or DEFAULT_DEVICE_ID),
            video_path=str(get('MOCK_SAFIE_VIDEO_PATH', '') or ''),
            playback_speed=speed if speed > 0 else 1.0,
            loop=as_bool(get('MOCK_SAFIE_LOOP', False), False),
            autostart=as_bool(get('MOCK_SAFIE_AUTOSTART', True), True),
            name=str(get('MOCK_SAFIE_DEVICE_NAME', 'Restaurant Test Camera') or 'Restaurant Test Camera'),
        )


def mock_safie_enabled() -> bool:
    """True only in DEBUG with the mock provider switched on."""
    try:
        from django.conf import settings
        debug = bool(getattr(settings, 'DEBUG', False))
        enabled = getattr(settings, 'MOCK_SAFIE_ENABLED', None)
        provider = str(getattr(settings, 'CAMERA_PROVIDER', '') or '')
    except Exception:
        debug = _env_bool('DEBUG', False)
        enabled = None
        provider = ''
    if enabled is None:
        enabled = _env_bool('MOCK_SAFIE_ENABLED', False)
    provider = provider or os.environ.get('CAMERA_PROVIDER', '')
    return debug and (bool(enabled) or provider.strip().lower() == 'mock_safie')


class MockSafieCamera:
    """One simulated camera backed by one video file.

    Thread-safe. A single reader thread decodes frames; callers only read the latest one.
    ``clock`` and ``sleep`` are injectable so tests can run without real time passing.
    """

    def __init__(
        self,
        config: MockSafieConfig,
        clock: Callable[[], float] = time.monotonic,
        wall_clock: Callable[[], float] = time.time,
        cv2_module: Any = None,
    ) -> None:
        self.config = config
        self._clock = clock
        self._wall = wall_clock
        self._cv2 = cv2_module
        self._lock = threading.RLock()
        self._capture = None
        self._reader: Optional[threading.Thread] = None
        self._stop_event = threading.Event()
        self._wake_event = threading.Event()

        self.connection_status = CONN_DISCONNECTED
        self.stream_status = STREAM_STOPPED
        self.manually_disconnected = False
        self.last_error: Optional[str] = None

        # video properties (filled on connect)
        self.fps = 0.0
        self.frame_count = 0
        self.width = 0
        self.height = 0

        # virtual clock: video position (s) = anchor_pos + (clock - anchor_clock) * speed
        self._anchor_pos_s = 0.0
        self._anchor_clock: Optional[float] = None  # None = clock frozen (stopped/paused)

        self._latest_frame = None
        self._latest_index = -1
        self._latest_pos_s = 0.0
        self._latest_wall_ts: Optional[float] = None
        self._decoded_index = -1  # last frame index decoded from the capture

        self._failure: Optional[Dict[str, Any]] = None
        self.frames_served = 0
        self.frames_decoded = 0
        self.events: list = []  # small ring buffer of control/failure events

    # ------------------------------------------------------------------ helpers
    def _cv(self):
        if self._cv2 is None:
            import cv2  # local import keeps Django start-up light
            self._cv2 = cv2
        return self._cv2

    def _event(self, kind: str, **details) -> None:
        entry = {'at': _utc_iso(self._wall()), 'event': kind}
        entry.update(details)
        self.events.append(entry)
        del self.events[:-50]
        logger.info('MOCK_SAFIE device=%s event=%s %s', self.config.device_id, kind, details or '')

    def _duration_s(self) -> Optional[float]:
        if self.fps > 0 and self.frame_count > 0:
            return self.frame_count / self.fps
        return None

    def _virtual_pos_s(self) -> float:
        if self._anchor_clock is None:
            return self._anchor_pos_s
        return self._anchor_pos_s + (self._clock() - self._anchor_clock) * self.config.playback_speed

    def _freeze_clock(self) -> None:
        self._anchor_pos_s = self._virtual_pos_s()
        self._anchor_clock = None

    def _run_clock(self) -> None:
        if self._anchor_clock is None:
            self._anchor_clock = self._clock()

    def _open_capture(self) -> bool:
        path = self.config.video_path
        if not path:
            self._set_error('MOCK_SAFIE_VIDEO_PATH is not configured')
            return False
        if not os.path.isfile(path):
            self._set_error('Video file not found: {0}'.format(path))
            return False
        cv2 = self._cv()
        capture = cv2.VideoCapture(path)
        if not capture.isOpened():
            capture.release()
            self._set_error('Video file could not be opened (invalid or corrupted): {0}'.format(path))
            return False
        fps = float(capture.get(cv2.CAP_PROP_FPS) or 0.0)
        count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        ok, first = capture.read()
        if not ok or first is None or fps <= 0:
            capture.release()
            self._set_error('Video file has no readable frames (invalid or corrupted): {0}'.format(path))
            return False
        self._capture = capture
        self.fps = fps
        self.frame_count = count
        self.height, self.width = first.shape[:2]
        self._decoded_index = 0
        self._store_frame(first, 0)
        return True

    def _release_capture(self) -> None:
        if self._capture is not None:
            try:
                self._capture.release()
            finally:
                self._capture = None
        self._decoded_index = -1

    def _set_error(self, message: str) -> None:
        self.last_error = message
        self.connection_status = CONN_ERROR
        self.stream_status = STREAM_ERROR
        self._event('error', message=message)

    def _store_frame(self, frame, index: int) -> None:
        self._latest_frame = frame
        self._latest_index = index
        self._latest_pos_s = index / self.fps if self.fps else 0.0
        self._latest_wall_ts = self._wall()
        self.frames_decoded += 1

    def _start_reader(self) -> None:
        if self._reader is not None and self._reader.is_alive():
            return
        self._stop_event.clear()
        self._reader = threading.Thread(
            target=self._reader_loop, name='mock-safie-{0}'.format(self.config.device_id), daemon=True
        )
        self._reader.start()

    def _stop_reader(self) -> None:
        self._stop_event.set()
        self._wake_event.set()
        reader = self._reader
        if reader is not None and reader is not threading.current_thread():
            reader.join(timeout=2.0)
        self._reader = None

    # ------------------------------------------------------------------ frame advancement
    def advance(self) -> None:
        """Decode up to the frame the virtual clock points at. Called by the reader thread
        (and directly by tests). Uses grab() to skip frames cheaply at high speeds."""
        with self._lock:
            self._expire_failure()
            if self._capture is None or self.connection_status != CONN_CONNECTED:
                return
            if self.stream_status not in (STREAM_PLAYING, STREAM_INTERRUPTED):
                return
            pos = self._virtual_pos_s()
            duration = self._duration_s()
            if duration is not None and pos >= duration:
                if self.config.loop:
                    self._anchor_pos_s = pos % duration
                    self._anchor_clock = self._clock()
                    pos = self._anchor_pos_s
                    self._seek_capture(int(pos * self.fps))
                    self._event('looped')
                else:
                    self._freeze_clock()
                    self._anchor_pos_s = duration
                    self.stream_status = STREAM_ENDED
                    self._event('ended', frame_index=self._latest_index)
                    return
            target = int(pos * self.fps)
            if target < self._decoded_index:
                self._seek_capture(target)
            skipped = 0
            while self._decoded_index < target - 1:
                if not self._capture.grab():
                    break
                self._decoded_index += 1
                skipped += 1
                if skipped > 2000:  # keep each step bounded; next call continues
                    break
            if self._decoded_index < target:
                ok, frame = self._capture.read()
                if not ok or frame is None:
                    # end of a file whose header over-reports the frame count, or a decode error
                    self._freeze_clock()
                    self.stream_status = STREAM_ENDED
                    self._event('ended', frame_index=self._decoded_index, reason='read returned no frame')
                    return
                self._decoded_index += 1
                self._store_frame(frame, self._decoded_index)

    def _seek_and_read(self, index: int) -> None:
        """Seek and immediately decode that frame so the latest frame matches the position."""
        self._seek_capture(index)
        ok, frame = self._capture.read()
        if ok and frame is not None:
            self._decoded_index += 1
            self._store_frame(frame, self._decoded_index)

    def _seek_capture(self, index: int) -> None:
        cv2 = self._cv()
        index = max(0, index)
        self._capture.set(cv2.CAP_PROP_POS_FRAMES, index)
        self._decoded_index = index - 1

    def _reader_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.advance()
            except Exception:  # never let the reader die silently
                logger.exception('MOCK_SAFIE reader error device=%s', self.config.device_id)
                with self._lock:
                    self._set_error('Reader thread error (see server log)')
                    self._release_capture()
                return
            interval = 1.0 / (self.fps * self.config.playback_speed) if self.fps else 0.05
            self._wake_event.wait(min(max(interval, 0.005), 0.2))
            self._wake_event.clear()

    def _expire_failure(self) -> None:
        failure = self._failure
        if not failure or failure.get('until') is None:
            return
        if self._clock() < failure['until']:
            return
        kind = failure['kind']
        self._failure = None
        if kind == FAILURE_INTERRUPTION and self.stream_status == STREAM_INTERRUPTED:
            self.stream_status = STREAM_PLAYING
            self._event('recovered', failure=kind)
        elif kind == FAILURE_DISCONNECT and self.connection_status == CONN_DISCONNECTED:
            self._event('auto_reconnect', failure=kind)
            self._connect_locked(resume=True)
        else:
            self._event('recovered', failure=kind)

    # ------------------------------------------------------------------ controls
    def connect(self) -> Dict[str, Any]:
        """Open the video and initialise the simulated camera (stream stays stopped/paused)."""
        with self._lock:
            self.manually_disconnected = False
            self._connect_locked(resume=False)
            return self.status()

    def _connect_locked(self, resume: bool) -> None:
        if self.connection_status == CONN_CONNECTED and self._capture is not None:
            return
        self.last_error = None
        if not self._open_capture():
            return
        self.connection_status = CONN_CONNECTED
        if resume and self._anchor_clock is not None:
            # live semantics: continue from where the virtual clock is now
            self.stream_status = STREAM_PLAYING
            self._seek_capture(int(self._virtual_pos_s() * self.fps))
        elif self.stream_status in (STREAM_PLAYING, STREAM_INTERRUPTED):
            self._seek_capture(int(self._virtual_pos_s() * self.fps))
        elif self.stream_status not in (STREAM_PAUSED,):
            self.stream_status = STREAM_STOPPED
        self._event('connected', video=os.path.basename(self.config.video_path), fps=self.fps,
                    frames=self.frame_count, size='{0}x{1}'.format(self.width, self.height))
        self._start_reader()

    def start(self) -> Dict[str, Any]:
        """Begin playback (connects first if needed)."""
        with self._lock:
            if self.connection_status != CONN_CONNECTED:
                self.manually_disconnected = False
                self._connect_locked(resume=False)
                if self.connection_status != CONN_CONNECTED:
                    return self.status()
            if self.stream_status in (STREAM_PLAYING, STREAM_INTERRUPTED):
                return self.status()
            if self.stream_status == STREAM_ENDED:
                self._anchor_pos_s = 0.0
                self._seek_and_read(0)
            self.stream_status = STREAM_PLAYING
            self._run_clock()
            self._event('started', position_s=round(self._virtual_pos_s(), 3))
            status = self.status()  # snapshot before the reader thread advances
        self._wake_event.set()
        return status

    def pause(self) -> Dict[str, Any]:
        with self._lock:
            if self.stream_status != STREAM_PLAYING:
                raise MockSafieError('Can only pause while playing (stream_status={0})'.format(self.stream_status))
            self._freeze_clock()
            self.stream_status = STREAM_PAUSED
            self._event('paused', position_s=round(self._anchor_pos_s, 3))
            return self.status()

    def resume(self) -> Dict[str, Any]:
        with self._lock:
            if self.stream_status != STREAM_PAUSED:
                raise MockSafieError('Can only resume while paused (stream_status={0})'.format(self.stream_status))
            self.stream_status = STREAM_PLAYING
            self._run_clock()
            self._event('resumed', position_s=round(self._anchor_pos_s, 3))
            status = self.status()  # snapshot before the reader thread advances
        self._wake_event.set()
        return status

    def stop(self) -> Dict[str, Any]:
        """Stop playback and release the video. Position resets to 0."""
        with self._lock:
            self.connection_status = CONN_DISCONNECTED
            self._stop_reader_locked()
            self._release_capture()
            self._anchor_pos_s = 0.0
            self._anchor_clock = None
            self._latest_frame = None
            self._latest_index = -1
            self._failure = None
            self.stream_status = STREAM_STOPPED
            self.connection_status = CONN_DISCONNECTED
            self._event('stopped')
            return self.status()

    def _stop_reader_locked(self) -> None:
        # release lock while joining so the reader can finish its step
        self._lock.release()
        try:
            self._stop_reader()
        finally:
            self._lock.acquire()

    def restart(self) -> Dict[str, Any]:
        """Start again from the beginning."""
        with self._lock:
            if self.connection_status != CONN_CONNECTED:
                self.manually_disconnected = False
                self._connect_locked(resume=False)
                if self.connection_status != CONN_CONNECTED:
                    return self.status()
            self._failure = None
            self._anchor_pos_s = 0.0
            self._anchor_clock = self._clock()
            self._seek_and_read(0)
            self.stream_status = STREAM_PLAYING
            self._event('restarted')
            status = self.status()  # snapshot before the reader thread advances
        self._wake_event.set()
        return status

    def disconnect(self) -> Dict[str, Any]:
        """Simulate the camera going offline. The virtual clock keeps running if playing."""
        with self._lock:
            self.manually_disconnected = True
            self._disconnect_locked(reason='manual')
            return self.status()

    def _disconnect_locked(self, reason: str) -> None:
        self.connection_status = CONN_DISCONNECTED  # first, so the reader stops decoding
        self._latest_frame = None
        self._stop_reader_locked()
        self._release_capture()
        self._event('disconnected', reason=reason)

    def reconnect(self) -> Dict[str, Any]:
        """Restore the connection. If playback was running, continue at the live position."""
        with self._lock:
            self.manually_disconnected = False
            self._failure = None
            self._connect_locked(resume=True)
            status = self.status()  # snapshot before the reader thread advances
        self._wake_event.set()
        return status

    def seek(self, position_s: float) -> Dict[str, Any]:
        with self._lock:
            try:
                position_s = float(position_s)
            except (TypeError, ValueError):
                raise MockSafieError('position_s must be a number')
            duration = self._duration_s()
            if position_s < 0 or (duration is not None and position_s >= duration):
                raise MockSafieError('position_s out of range 0..{0}'.format(duration))
            if self.connection_status != CONN_CONNECTED:
                raise MockSafieError('Camera is not connected')
            self._anchor_pos_s = position_s
            if self._anchor_clock is not None:
                self._anchor_clock = self._clock()
            if self.stream_status == STREAM_ENDED:
                self.stream_status = STREAM_PAUSED
            self._seek_and_read(int(position_s * self.fps))
            self._event('seeked', position_s=position_s)
            status = self.status()  # snapshot before the reader thread advances
        self._wake_event.set()
        return status

    def set_speed(self, speed: float) -> Dict[str, Any]:
        with self._lock:
            speed = float(speed)
            if not 0 < speed <= 64:
                raise MockSafieError('playback_speed must be in (0, 64]')
            running = self._anchor_clock is not None
            self._freeze_clock()
            self.config.playback_speed = speed
            if running:
                self._run_clock()
            self._event('speed_changed', playback_speed=speed)
            return self.status()

    def inject_failure(self, kind: str, duration_s: Optional[float] = None) -> Dict[str, Any]:
        """Simulate a failure. ``duration_s`` None = until cleared / reconnected."""
        if kind not in FAILURE_KINDS:
            raise MockSafieError('Unknown failure kind {0!r}; use one of {1}'.format(kind, FAILURE_KINDS))
        with self._lock:
            until = self._clock() + float(duration_s) if duration_s else None
            self._failure = {'kind': kind, 'until': until, 'started_at': _utc_iso(self._wall()),
                             'duration_s': duration_s}
            if kind == FAILURE_INTERRUPTION:
                if self.stream_status == STREAM_PLAYING:
                    self.stream_status = STREAM_INTERRUPTED
            elif kind == FAILURE_DISCONNECT:
                self._disconnect_locked(reason='injected')
            self._event('failure_injected', failure=kind, duration_s=duration_s)
            return self.status()

    def clear_failure(self) -> Dict[str, Any]:
        with self._lock:
            failure, self._failure = self._failure, None
            if failure:
                if failure['kind'] == FAILURE_INTERRUPTION and self.stream_status == STREAM_INTERRUPTED:
                    self.stream_status = STREAM_PLAYING
                if failure['kind'] == FAILURE_DISCONNECT and not self.manually_disconnected:
                    self._connect_locked(resume=True)
                self._event('failure_cleared', failure=failure['kind'])
            return self.status()

    # ------------------------------------------------------------------ reading
    def ensure_running(self) -> None:
        """Autostart for the detection pipeline: connect + play on first use, but never
        override an explicit disconnect, pause or stop by the operator."""
        with self._lock:
            if not self.config.autostart or self.manually_disconnected:
                return
            if self.connection_status == CONN_DISCONNECTED and self.stream_status == STREAM_STOPPED \
                    and self._failure is None and self._latest_index < 0:
                self._connect_locked(resume=False)
                if self.connection_status == CONN_CONNECTED:
                    self.stream_status = STREAM_PLAYING
                    self._run_clock()
                    self._event('autostarted')

    def get_frame(self) -> Optional[Dict[str, Any]]:
        """Return ``{'frame', 'frame_index', 'position_s', 'captured_at'}`` or ``None``.

        ``None`` means *no frame is available* (disconnected, interrupted, read failure,
        ended, error). Callers must treat that as camera unavailable, never as an empty room.
        """
        with self._lock:
            self._expire_failure()
            if self.connection_status != CONN_CONNECTED:
                return None
            if self._failure and self._failure['kind'] == FAILURE_FRAME_READ:
                return None
            if self.stream_status in (STREAM_INTERRUPTED, STREAM_ENDED, STREAM_ERROR, STREAM_STOPPED):
                return None
            if self._latest_frame is None:
                return None
            self.frames_served += 1
            return {
                'frame': self._latest_frame.copy(),
                'frame_index': self._latest_index,
                'position_s': round(self._latest_pos_s, 3),
                'captured_at': _utc_iso(self._latest_wall_ts),
            }

    def info(self) -> Dict[str, Any]:
        duration = self._duration_s()
        return {
            'device_id': self.config.device_id,
            'name': self.config.name,
            'provider': 'mock_safie',
            'model': 'Mock Safie Camera (local simulation)',
            'source_type': 'local_video',
            'video_file': os.path.basename(self.config.video_path) if self.config.video_path else None,
            'resolution': {'width': self.width, 'height': self.height} if self.width else None,
            'fps': self.fps or None,
            'frame_count': self.frame_count or None,
            'duration_s': round(duration, 3) if duration else None,
            'playback_speed': self.config.playback_speed,
            'loop': self.config.loop,
            'camera_source': mock_source_for(self.config.device_id),
            'is_mock': True,
            'notice': 'Simulated camera for local development. Not an official Safie API response.',
        }

    def status(self) -> Dict[str, Any]:
        with self._lock:
            self._expire_failure()
            healthy = (
                self.connection_status == CONN_CONNECTED
                and self.stream_status in (STREAM_PLAYING, STREAM_PAUSED)
                and not (self._failure and self._failure['kind'] == FAILURE_FRAME_READ)
                and self._latest_frame is not None
            )
            failure = None
            if self._failure:
                failure = {k: v for k, v in self._failure.items() if k != 'until'}
                if self._failure.get('until') is not None:
                    failure['remaining_s'] = round(max(0.0, self._failure['until'] - self._clock()), 2)
            return {
                'device_id': self.config.device_id,
                'provider': 'mock_safie',
                'is_mock': True,
                'connection_status': self.connection_status,
                'stream_status': self.stream_status,
                'healthy': healthy,
                'manually_disconnected': self.manually_disconnected,
                'virtual_position_s': round(self._virtual_pos_s(), 3),
                'frame_index': self._latest_index if self._latest_index >= 0 else None,
                'frame_position_s': round(self._latest_pos_s, 3) if self._latest_index >= 0 else None,
                'frame_captured_at': _utc_iso(self._latest_wall_ts),
                'playback_speed': self.config.playback_speed,
                'loop': self.config.loop,
                'active_failure': failure,
                'last_error': self.last_error,
                'frames_decoded': self.frames_decoded,
                'frames_served': self.frames_served,
                'recent_events': list(self.events[-10:]),
            }

    def close(self) -> None:
        with self._lock:
            self._stop_reader_locked()
            self._release_capture()


class MockSafieRegistry:
    """Process-wide set of simulated cameras, keyed by device id."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._cameras: Dict[str, MockSafieCamera] = {}

    def _default_config(self) -> MockSafieConfig:
        return MockSafieConfig.from_settings()

    def ensure_configured(self) -> None:
        with self._lock:
            if not self._cameras:
                config = self._default_config()
                self._cameras[config.device_id] = MockSafieCamera(config)

    def register(self, camera: MockSafieCamera) -> MockSafieCamera:
        with self._lock:
            old = self._cameras.get(camera.config.device_id)
            if old is not None and old is not camera:
                old.close()
            self._cameras[camera.config.device_id] = camera
            return camera

    def list(self):
        self.ensure_configured()
        with self._lock:
            return list(self._cameras.values())

    def get(self, device_id: str) -> MockSafieCamera:
        self.ensure_configured()
        with self._lock:
            camera = self._cameras.get(device_id)
        if camera is None:
            raise MockSafieError('Unknown mock device {0!r}'.format(device_id))
        return camera

    def reset(self) -> None:
        with self._lock:
            for camera in self._cameras.values():
                camera.close()
            self._cameras.clear()


registry = MockSafieRegistry()
