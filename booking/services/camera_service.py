"""Reusable, thread-safe camera capture service.

The service deliberately only owns video capture and JPEG encoding.  It does
not inspect frames or attach any application-specific behaviour to them.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from typing import Any, Dict, Optional, Union

import cv2


CameraSource = Union[str, int]
SNAPSHOT_INTERVAL_SECONDS = 5


@dataclass
class _CameraStream:
    """State for one source, maintained by a single reader thread."""

    source: CameraSource
    capture: Optional[cv2.VideoCapture] = None
    latest_frame: Optional[Any] = None
    latest_snapshot: Optional[Any] = None
    last_snapshot_time: float = 0.0
    lock: threading.RLock = field(default_factory=threading.RLock)
    frame_ready: threading.Event = field(default_factory=threading.Event)
    stop_event: threading.Event = field(default_factory=threading.Event)
    reader: Optional[threading.Thread] = None


class CameraService:
    """Keeps one continuously-read ``cv2.VideoCapture`` for each source.

    OpenCV accepts local MP4 paths as well as HTTP(S) MJPEG/HLS and RTSP URLs,
    so sources are passed through unchanged.  A failed read releases and opens
    that source again, allowing cameras and network streams to recover.
    """

    def __init__(self, reconnect_delay: float = 1.0, initial_frame_timeout: float = 2.0) -> None:
        self.reconnect_delay = max(0.0, reconnect_delay)
        self.initial_frame_timeout = max(0.0, initial_frame_timeout)
        self._streams: Dict[CameraSource, _CameraStream] = {}
        self._streams_lock = threading.RLock()

    def get_latest_frame(self, camera_url: CameraSource) -> Optional[Any]:
        """Return the newest frame for *camera_url*, or ``None`` if unavailable.

        The returned image is copied so callers cannot mutate the frame shared
        by the capture thread.
        """
        stream = self._get_or_start_stream(camera_url)
        if not stream.frame_ready.is_set():
            stream.frame_ready.wait(self.initial_frame_timeout)

        with stream.lock:
            if stream.latest_snapshot is None:
                return None
            return stream.latest_snapshot.copy()

    def get_snapshot_jpeg(self, camera_url: CameraSource) -> Optional[bytes]:
        """Encode the latest frame for *camera_url* as JPEG bytes."""
        frame = self.get_latest_frame(camera_url)
        if frame is None:
            return None

        encoded, buffer = cv2.imencode(".jpg", frame)
        return buffer.tobytes() if encoded else None

    def close(self, camera_url: Optional[CameraSource] = None) -> None:
        """Stop one source, or all sources when no source is supplied."""
        with self._streams_lock:
            if camera_url is None:
                streams = list(self._streams.values())
                self._streams.clear()
            else:
                stream = self._streams.pop(camera_url, None)
                streams = [stream] if stream is not None else []

        for stream in streams:
            stream.stop_event.set()
            with stream.lock:
                if stream.capture is not None:
                    stream.capture.release()
                    stream.capture = None

    def _get_or_start_stream(self, camera_url: CameraSource) -> _CameraStream:
        with self._streams_lock:
            stream = self._streams.get(camera_url)
            if stream is None:
                stream = _CameraStream(source=camera_url)
                stream.reader = threading.Thread(
                    target=self._read_frames,
                    args=(stream,),
                    name="camera-reader-{0}".format(camera_url),
                    daemon=True,
                )
                self._streams[camera_url] = stream
                stream.reader.start()
            return stream

    def _read_frames(self, stream: _CameraStream) -> None:
        while not stream.stop_event.is_set():
            capture = cv2.VideoCapture(stream.source)
            with stream.lock:
                stream.capture = capture

            if not capture.isOpened():
                self._release_capture(stream, capture)
                self._wait_to_reconnect(stream)
                continue

            while not stream.stop_event.is_set():
                success, frame = capture.read()
                if not success or frame is None:
                    break
                with stream.lock:
                    stream.latest_frame = frame
                    now = time.monotonic()
                    if (
                        stream.latest_snapshot is None
                        or now - stream.last_snapshot_time >= SNAPSHOT_INTERVAL_SECONDS
                    ):
                        stream.latest_snapshot = frame.copy()
                        stream.last_snapshot_time = now
                        stream.frame_ready.set()

            self._release_capture(stream, capture)
            self._wait_to_reconnect(stream)

    def _release_capture(self, stream: _CameraStream, capture: cv2.VideoCapture) -> None:
        with stream.lock:
            capture.release()
            if stream.capture is capture:
                stream.capture = None

    def _wait_to_reconnect(self, stream: _CameraStream) -> None:
        stream.stop_event.wait(self.reconnect_delay)


_default_camera_service = CameraService()


def get_latest_frame(camera_url: CameraSource) -> Optional[Any]:
    """Return the most recent frame using the shared camera service."""
    return _default_camera_service.get_latest_frame(camera_url)


def get_snapshot_jpeg(camera_url: CameraSource) -> Optional[bytes]:
    """Return a JPEG snapshot using the shared camera service."""
    return _default_camera_service.get_snapshot_jpeg(camera_url)
