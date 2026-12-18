# views/camera_views.py
from django.views.decorators.http import require_GET
from django.views.decorators.csrf import csrf_exempt
from django.http import HttpResponse, JsonResponse
from django.core.cache import cache
from django.utils import timezone
import cv2
import logging
from ..services.imou_service import ImouService
from ..models import Restaurant
from ..services.camera_service import _default_camera_service
from ..services.camera_providers import provider_for_source
from ..services.detect import (
    ENABLE_PERSON_EVALUATION,
    annotate_person_evaluation_frame,
    fetch_camera_frame,
)

logger = logging.getLogger(__name__)


@require_GET
@csrf_exempt
def get_camera_frame(request, restaurantId):
    """Return the latest camera frame for a restaurant as a JPEG image."""
    try:
        restaurant = Restaurant.objects.get(pk=restaurantId)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    camera_source = (restaurant.camera_url or '').strip()
    if not camera_source:
        return JsonResponse({'error': 'Camera source is not configured'}, status=404)

    if provider_for_source(camera_source)[0] is not None:
        # mock-safie:// / safie:// sources are served by their provider, not by OpenCV URLs
        frame = fetch_camera_frame(camera_source)
        encoded, jpeg = cv2.imencode('.jpg', frame) if frame is not None else (False, None)
        snapshot = jpeg.tobytes() if encoded else None
    else:
        snapshot = _default_camera_service.get_snapshot_jpeg(camera_source)
    if snapshot is None:
        return JsonResponse({'error': 'Camera frame is unavailable'}, status=503)

    return HttpResponse(snapshot, content_type='image/jpeg')


@require_GET
@csrf_exempt
def get_person_evaluation_frame(request, restaurantId):
    """Return a production-detector snapshot annotated for manual evaluation."""
    if not ENABLE_PERSON_EVALUATION:
        return JsonResponse({'error': 'Person evaluation mode is disabled'}, status=404)

    try:
        restaurant = Restaurant.objects.get(pk=restaurantId)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    frame = fetch_camera_frame(restaurant.camera_url or '')
    if frame is None:
        return JsonResponse({'error': 'Camera frame is unavailable'}, status=503)

    annotated_frame, detections = annotate_person_evaluation_frame(frame)
    if annotated_frame is None:
        return JsonResponse({'error': 'OpenCV is unavailable'}, status=503)

    encoded, jpeg = cv2.imencode('.jpg', annotated_frame)
    if not encoded:
        return JsonResponse({'error': 'Unable to encode evaluation frame'}, status=503)

    response = HttpResponse(jpeg.tobytes(), content_type='image/jpeg')
    response['X-AI-Person-Count'] = str(len(detections))
    response['X-Evaluation-Timestamp'] = timezone.now().isoformat()
    return response

@require_GET
@csrf_exempt  # สำหรับ API endpoint (ใช้ token authentication จริงๆ)
def get_stream_url(request, device_id):
    """
    Get camera stream URL for specific device
    
    GET /api/stream/{device_id}/?protocol=hls
    """
    try:
        # Validate device_id
        if not device_id or len(device_id) < 5:
            return JsonResponse({
                'error': 'Invalid device ID',
                'code': 'INVALID_DEVICE_ID'
            }, status=400)
        
        # Optional protocol parameter
        protocol = request.GET.get('protocol', 'hls')
        if protocol not in ['hls', 'rtmp', 'flv']:
            protocol = 'hls'
        
        # Rate limiting check (optional)
        rate_limit_key = f"stream_rate_limit_{request.META.get('REMOTE_ADDR')}"
        rate_limit = cache.get(rate_limit_key)
        if rate_limit and rate_limit > 30:  # 30 requests per minute
            return JsonResponse({
                'error': 'Rate limit exceeded. Please try again later.',
                'code': 'RATE_LIMIT_EXCEEDED'
            }, status=429)
        
        # Increment rate limit counter
        cache.set(rate_limit_key, (rate_limit or 0) + 1, timeout=60)
        
        # Get stream URL from Imou service
        stream_url = ImouService.get_device_stream_url(device_id, protocol)
        
        if stream_url:
            return JsonResponse({
                'success': True,
                'data': {
                    'stream_url': stream_url,
                    'protocol': protocol,
                    'device_id': device_id,
                    'expires_in': 240  # 4 minutes
                }
            })
        else:
            return JsonResponse({
                'success': False,
                'error': 'Unable to fetch camera stream',
                'code': 'STREAM_UNAVAILABLE'
            }, status=503)
            
    except Exception as e:
        logger.error(f"Stream URL error for device {device_id}: {str(e)}")
        return JsonResponse({
            'success': False,
            'error': 'Internal server error',
            'code': 'INTERNAL_ERROR'
        }, status=500)
