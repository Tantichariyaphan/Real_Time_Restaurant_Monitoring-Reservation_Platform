"""Local HTTP API for the Mock Safie camera simulator (development only).

These are PROPOSED LOCAL CONTRACTS for SAFIE AI, not official Safie endpoints. Every route
returns 404 unless settings.DEBUG is true and the mock provider is enabled.

  GET  /api/mock-safie/devices/
  GET  /api/mock-safie/devices/<id>/
  GET  /api/mock-safie/devices/<id>/status/
  GET  /api/mock-safie/devices/<id>/stream/          stream access description (JSON)
  GET  /api/mock-safie/devices/<id>/stream.mjpg      MJPEG live view
  GET  /api/mock-safie/devices/<id>/snapshot.jpg     latest frame (JPEG)
  POST /api/mock-safie/devices/<id>/<action>/        connect, start, pause, resume, stop,
                                                     restart, disconnect, reconnect,
                                                     seek {position_s}, speed {playback_speed},
                                                     failure {type, duration_s}, clear-failure
"""

from __future__ import annotations

import json
import logging
import time

from django.http import HttpResponse, JsonResponse, StreamingHttpResponse
from django.views.decorators.csrf import csrf_exempt

from booking.services import mock_safie
from booking.services.camera_providers import CameraUnavailable, MockSafieProvider

logger = logging.getLogger(__name__)

_provider = MockSafieProvider()


def _disabled():
    return JsonResponse(
        {'error': 'Mock Safie is disabled. Set DEBUG=True and MOCK_SAFIE_ENABLED=true.', 'code': 'MOCK_DISABLED'},
        status=404,
    )


def _guard(view):
    def wrapper(request, *args, **kwargs):
        if not mock_safie.mock_safie_enabled():
            return _disabled()
        try:
            return view(request, *args, **kwargs)
        except CameraUnavailable as exc:
            code = 404 if exc.reason == 'unknown_device' else 503
            return JsonResponse({'error': str(exc), 'code': exc.reason.upper()}, status=code)
        except mock_safie.MockSafieError as exc:
            return JsonResponse({'error': str(exc), 'code': 'BAD_REQUEST'}, status=400)
    wrapper.__name__ = view.__name__
    wrapper.__doc__ = view.__doc__
    return csrf_exempt(wrapper)


def _body(request):
    if not request.body:
        return {}
    if 'application/json' not in (request.content_type or ''):
        return request.POST.dict()  # form posts / empty multipart bodies
    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, ValueError):
        raise mock_safie.MockSafieError('Invalid JSON body')
    if not isinstance(data, dict):
        raise mock_safie.MockSafieError('JSON body must be an object')
    return data


@_guard
def list_devices(request):
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    return JsonResponse({'is_mock': True, 'devices': _provider.list_cameras()})


@_guard
def device_detail(request, device_id):
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    return JsonResponse(_provider.get_camera_info(device_id))


@_guard
def device_status(request, device_id):
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    return JsonResponse(_provider.get_camera_status(device_id))


@_guard
def device_stream(request, device_id):
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    data = _provider.get_stream(device_id)
    data['stream_url'] = request.build_absolute_uri(data.pop('stream_path'))
    data['snapshot_url'] = request.build_absolute_uri(data.pop('snapshot_path'))
    return JsonResponse(data)


@_guard
def device_snapshot(request, device_id):
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    import cv2
    result = _provider.get_frame(device_id)
    ok, jpeg = cv2.imencode('.jpg', result['frame'])
    if not ok:
        return JsonResponse({'error': 'JPEG encoding failed'}, status=503)
    response = HttpResponse(jpeg.tobytes(), content_type='image/jpeg')
    response['X-Mock-Safie'] = 'true'
    response['X-Frame-Index'] = str(result['frame_index'])
    response['X-Video-Position-S'] = str(result['position_s'])
    response['Cache-Control'] = 'no-store'
    return response


@_guard
def device_mjpeg(request, device_id):
    """MJPEG view of the simulated live stream (about 5 fps, downscaled to 960 px wide)."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    import cv2
    _provider.get_camera_info(device_id)  # 404 early for unknown devices

    def frames():
        last_index = None
        idle_since = time.monotonic()
        while time.monotonic() - idle_since < 30:  # close after 30 s without frames
            try:
                result = _provider.get_frame(device_id)
            except CameraUnavailable:
                time.sleep(0.5)
                continue
            if result['frame_index'] == last_index:
                time.sleep(0.05)
                continue
            last_index = result['frame_index']
            idle_since = time.monotonic()
            frame = result['frame']
            h, w = frame.shape[:2]
            if w > 960:
                frame = cv2.resize(frame, (960, int(h * 960 / w)))
            ok, jpeg = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 75])
            if ok:
                data = jpeg.tobytes()
                yield (b'--frame\r\nContent-Type: image/jpeg\r\nContent-Length: '
                       + str(len(data)).encode() + b'\r\n\r\n' + data + b'\r\n')
            time.sleep(0.2)

    return StreamingHttpResponse(frames(), content_type='multipart/x-mixed-replace; boundary=frame')


_ACTIONS = {
    'connect': lambda cam, body: cam.connect(),
    'start': lambda cam, body: cam.start(),
    'pause': lambda cam, body: cam.pause(),
    'resume': lambda cam, body: cam.resume(),
    'stop': lambda cam, body: cam.stop(),
    'restart': lambda cam, body: cam.restart(),
    'disconnect': lambda cam, body: cam.disconnect(),
    'reconnect': lambda cam, body: cam.reconnect(),
    'seek': lambda cam, body: cam.seek(body.get('position_s')),
    'speed': lambda cam, body: cam.set_speed(body.get('playback_speed')),
    'failure': lambda cam, body: cam.inject_failure(body.get('type'), body.get('duration_s')),
    'clear-failure': lambda cam, body: cam.clear_failure(),
}


@_guard
def device_action(request, device_id, action):
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    handler = _ACTIONS.get(action)
    if handler is None:
        return JsonResponse({'error': 'Unknown action {0!r}'.format(action), 'actions': sorted(_ACTIONS)}, status=404)
    if not mock_safie.mock_safie_enabled():
        return _disabled()
    try:
        camera = _provider.registry.get(device_id)
    except mock_safie.MockSafieError as exc:
        return JsonResponse({'error': str(exc), 'code': 'UNKNOWN_DEVICE'}, status=404)
    status = handler(camera, _body(request))
    logger.info('MOCK_SAFIE action=%s device=%s -> conn=%s stream=%s', action, device_id,
                status['connection_status'], status['stream_status'])
    return JsonResponse(status)
