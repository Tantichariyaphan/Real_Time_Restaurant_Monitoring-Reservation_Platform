import logging

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.utils import timezone
from booking.models import Restaurant, Table, Booking, Detection
from booking.services.detect import run_realtime_detection_for_restaurant
from booking.services.camera_providers import camera_health

logger = logging.getLogger(__name__)


@csrf_exempt
def get_monitor(request, restaurant_id):
    """
    GET /api/monitor/<restaurant_id>/
    Returns real-time table statuses for the monitor screen.
    Status priority: occupied (AI detection) > reserved (active booking) > available
    """
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = Restaurant.objects.get(id=restaurant_id)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    now = timezone.now()
    tables = Table.objects.filter(restaurant=restaurant)

    # Get active bookings overlapping NOW — only confirmed/arrived block the table
    active_bookings = Booking.objects.filter(
        restaurant=restaurant,
        status__in=['confirmed', 'arrived'],   # 'pending' does NOT block a table
        start_time__lte=now,
        end_time__gt=now,
    )
    reserved_table_ids = set(b.table_id for b in active_bookings)

    yolo_occupied_table_ids = set()
    try:
        # Run real-time YOLO detection first so monitor reflects live camera occupancy.
        yolo_occupied_table_ids = run_realtime_detection_for_restaurant(restaurant, conf_threshold=0.3)
    except Exception:
        logger.exception('Realtime YOLO detection failed for restaurant_id=%s', restaurant.id)

    # Fallback AI detections from DB if YOLO could not update in this request.
    detections = {d.table_id: d for d in Detection.objects.filter(restaurant=restaurant)}

    # Camera health: when the camera is not delivering frames, the stored AI occupancy is
    # only the last known state. It is reported as 'unknown' (never as 'available').
    camera = camera_health.status(restaurant.camera_url)
    ai_occupancy_known = camera['status'] == 'online'

    result = []
    for table in tables:
        detection = detections.get(table.id)
        yolo_occupied = table.id in yolo_occupied_table_ids
        db_occupied = bool(detection and detection.is_occupied)

        # Priority: YOLO occupied > booking reserved > available
        if yolo_occupied or db_occupied:
            status = 'occupied'
        elif table.id in reserved_table_ids:
            status = 'reserved'
        else:
            status = 'available'

        result.append({
            'tableId': table.id,
            'name': table.name,
            'x': table.x,
            'y': table.y,
            'width': table.width,
            'height': table.height,
            'seats': table.seats,
            'status': status,
            'yoloOccupied': yolo_occupied,
            'reservedByBooking': table.id in reserved_table_ids,
            # AI-only physical occupancy: occupied / available / unknown (camera not online)
            'occupancyStatus': (
                ('occupied' if (yolo_occupied or db_occupied) else 'available')
                if ai_occupancy_known else 'unknown'
            ),
            'lastKnownOccupied': db_occupied,
        })
        logger.info(
            'MONITOR table_id=%s name=%s status=%s yolo=%s booking_reserved=%s',
            table.id,
            table.name,
            status,
            yolo_occupied,
            table.id in reserved_table_ids,
        )

    occupied = sum(1 for t in result if t['status'] == 'occupied')
    reserved = sum(1 for t in result if t['status'] == 'reserved')
    available = sum(1 for t in result if t['status'] == 'available')

    return JsonResponse({
        'restaurantId': restaurant_id,
        'timestamp': now.isoformat(),
        'yoloOccupiedCount': len(yolo_occupied_table_ids),
        'camera': camera,
        'tables': result,
        'summary': {
            'total': len(result),
            'occupied': occupied,
            'reserved': reserved,
            'available': available,
        },
    })
