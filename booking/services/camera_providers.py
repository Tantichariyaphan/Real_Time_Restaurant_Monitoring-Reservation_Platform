"""Camera provider abstraction.

The detection pipeline only needs "give me the latest frame for this restaurant's camera".
A restaurant's ``camera_url`` decides which provider serves it:

  http(s)://...          existing HTTP / MJPEG / HLS path (CameraService)       unchanged
  mock-safie://<id>      MockSafieProvider (local video simulation, DEBUG only)  new
  safie://<id>           SafieProvider (real Safie, NOT IMPLEMENTED yet)         placeholder
  anything else          existing Imou device-id path (ImouService)             unchanged

Only the two new prefixes are routed here; existing sources keep their original code path
in ``detect.fetch_camera_frame`` so nothing changes for current Imou / HTTP cameras.
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Dict, List, Optional

from booking.services import mock_safie

logger = logging.getLogger(__name__)

SAFIE_SOURCE_PREFIX = 'safie://'


class CameraUnavailable(Exception):
    """A provider could not deliver a frame. ``reason`` is machine-readable."""

    def __init__(self, reason: str, message: str = '') -> None:
        super().__init__(message or reason)
        self.reason = reason


class CameraProvider:
    """Interface every camera provider implements."""

    name = 'base'
    is_mock = False

    def list_cameras(self) -> List[Dict[str, Any]]:
        raise NotImplementedError

    def get_camera_info(self, camera_id: str) -> Dict[str, Any]:
        raise NotImplementedError

    def get_camera_status(self, camera_id: str) -> Dict[str, Any]:
        raise NotImplementedError

    def get_stream(self, camera_id: str) -> Dict[str, Any]:
        """Describe how to access the live stream (URL, protocol, expiry...)."""
        raise NotImplementedError

    def get_frame(self, camera_id: str) -> Dict[str, Any]:
        """Return ``{'frame': ndarray, ...metadata}`` or raise CameraUnavailable."""
        raise NotImplementedError


class MockSafieProvider(CameraProvider):
    name = 'mock_safie'
    is_mock = True

    def __init__(self, registry: Optional[mock_safie.MockSafieRegistry] = None) -> None:
        self.registry = registry or mock_safie.registry

    def _camera(self, camera_id: str) -> mock_safie.MockSafieCamera:
        if not mock_safie.mock_safie_enabled():
            raise CameraUnavailable('mock_disabled', 'Mock Safie is disabled (needs DEBUG and MOCK_SAFIE_ENABLED)')
        try:
            return self.registry.get(camera_id)
        except mock_safie.MockSafieError as exc:
            raise CameraUnavailable('unknown_device', str(exc))

    def list_cameras(self):
        if not mock_safie.mock_safie_enabled():
            return []
        return [dict(cam.info(), connection_status=cam.connection_status, stream_status=cam.stream_status)
                for cam in self.registry.list()]

    def get_camera_info(self, camera_id):
        cam = self._camera(camera_id)
        return dict(cam.info(), connection_status=cam.connection_status, stream_status=cam.stream_status)

    def get_camera_status(self, camera_id):
        return self._camera(camera_id).status()

    def get_stream(self, camera_id):
        cam = self._camera(camera_id)
        status = cam.status()
        return {
            'device_id': camera_id,
            'protocol': 'mjpeg',
            # relative paths; the view turns them into absolute URLs
            'stream_path': '/api/mock-safie/devices/{0}/stream.mjpg'.format(camera_id),
            'snapshot_path': '/api/mock-safie/devices/{0}/snapshot.jpg'.format(camera_id),
            'expires_in': None,
            'stream_status': status['stream_status'],
            'connection_status': status['connection_status'],
            'is_mock': True,
        }

    def get_frame(self, camera_id):
        cam = self._camera(camera_id)
        cam.ensure_running()
        result = cam.get_frame()
        if result is None:
            status = cam.status()
            failure = (status.get('active_failure') or {}).get('kind')
            if status['connection_status'] != mock_safie.CONN_CONNECTED:
                reason = 'camera_error' if status['connection_status'] == mock_safie.CONN_ERROR else 'camera_disconnected'
            elif failure:
                reason = failure
            else:
                reason = 'stream_' + status['stream_status']
            raise CameraUnavailable(reason, status.get('last_error') or reason)
        return dict(result, provider=self.name, device_id=camera_id, is_mock=True)


class SafieProvider(CameraProvider):
    """Placeholder for the real Safie integration.

    Deliberately unimplemented: the official Safie API (authentication, device discovery,
    stream URL format and expiry, rate limits) must be verified from Safie's documentation
    and credentials before writing this. See evaluation/mock_safie/MOCK_SAFIE_README.md,
    section "Switching to a real Safie provider".
    """

    name = 'safie'

    def _not_ready(self, *args, **kwargs):
        raise CameraUnavailable('provider_not_implemented', 'Real Safie provider is not implemented yet')

    list_cameras = get_camera_info = get_camera_status = get_stream = get_frame = _not_ready


_mock_provider = MockSafieProvider()
_safie_provider = SafieProvider()


def provider_for_source(source: Optional[str]):
    """Return ``(provider, camera_id)`` for the new prefixes, or ``(None, None)`` for
    existing HTTP / Imou sources (which keep their original code path)."""
    if not source:
        return None, None
    value = str(source).strip()
    if mock_safie.is_mock_source(value):
        return _mock_provider, mock_safie.parse_mock_source(value)
    if value.lower().startswith(SAFIE_SOURCE_PREFIX):
        return _safie_provider, value[len(SAFIE_SOURCE_PREFIX):].strip('/')
    return None, None


def provider_name_for_source(source: Optional[str]) -> str:
    provider, _ = provider_for_source(source)
    if provider is not None:
        return provider.name
    value = (source or '').strip()
    if not value:
        return 'none'
    if value.startswith('http://') or value.startswith('https://'):
        return 'http'
    return 'imou'


# ---------------------------------------------------------------------------- health
class CameraHealthRegistry:
    """Remembers the outcome of the latest frame fetch per camera source, so the API can
    tell 'camera unavailable' apart from 'tables available'. In-memory, per process."""

    STALE_AFTER_SECONDS = 60.0

    def __init__(self, clock=time.time) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._state: Dict[str, Dict[str, Any]] = {}

    def record_success(self, source: str, meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            entry = self._state.setdefault(source, {'consecutive_failures': 0})
            entry['last_ok_at'] = self._clock()
            entry['consecutive_failures'] = 0
            entry['last_frame_meta'] = meta or {}

    def record_failure(self, source: str, reason: str) -> None:
        with self._lock:
            entry = self._state.setdefault(source, {'consecutive_failures': 0})
            entry['last_fail_at'] = self._clock()
            entry['last_error'] = reason
            entry['consecutive_failures'] = entry.get('consecutive_failures', 0) + 1

    def status(self, source: Optional[str]) -> Dict[str, Any]:
        """``online`` = latest fetch succeeded recently; ``offline`` = latest fetch failed;
        ``stale`` = last success too old; ``unknown`` = never fetched in this process;
        ``not_configured`` = no camera source."""
        from datetime import datetime, timezone as dt_tz

        def iso(ts):
            return datetime.fromtimestamp(ts, tz=dt_tz.utc).isoformat() if ts else None

        if not source:
            return {'status': 'not_configured', 'provider': 'none', 'isMock': False}
        with self._lock:
            entry = dict(self._state.get(source.strip(), {}))
        now = self._clock()
        ok_at, fail_at = entry.get('last_ok_at'), entry.get('last_fail_at')
        if ok_at is None and fail_at is None:
            state = 'unknown'
        elif fail_at is not None and (ok_at is None or fail_at >= ok_at):
            state = 'offline'
        elif now - ok_at > self.STALE_AFTER_SECONDS:
            state = 'stale'
        else:
            state = 'online'
        meta = entry.get('last_frame_meta') or {}
        return {
            'status': state,
            'provider': provider_name_for_source(source),
            'isMock': provider_name_for_source(source) == 'mock_safie',
            'lastFrameAt': iso(ok_at),
            'lastFailureAt': iso(fail_at),
            'lastError': entry.get('last_error') if state == 'offline' else None,
            'consecutiveFailures': entry.get('consecutive_failures', 0),
            'videoPositionS': meta.get('position_s'),
            'frameIndex': meta.get('frame_index'),
        }

    def reset(self) -> None:
        with self._lock:
            self._state.clear()


camera_health = CameraHealthRegistry()
