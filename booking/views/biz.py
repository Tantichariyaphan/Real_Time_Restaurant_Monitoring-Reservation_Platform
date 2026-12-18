"""
Business owner endpoints (all require JWT + role='owner'):
  GET  /api/biz/me/           -> owner's restaurant info + stats
  GET  /api/biz/bookings/     -> all bookings for owner's restaurant
    GET  /api/biz/analytics/    -> daily production analytics for owner's restaurant
  GET  /api/biz/layout/       -> owner's restaurant layout
  POST /api/biz/layout/save/  -> save layout
  GET  /api/biz/camera/       -> camera zones + cameraUrl
  POST /api/biz/camera/save/  -> save camera zones + cameraUrl
"""
import json
from decimal import Decimal
from datetime import datetime, time

from django.db import transaction
from django.db.models import Sum
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.utils import timezone

from booking.auth_utils import require_role
from booking.models import AnalyticsDaily, Booking, Detection, DetectionZone, Payment, Restaurant, Table
from booking.services.detect import fetch_camera_frame, _get_model, PERSON_CLASS_ID, DEFAULT_CONFIDENCE, detect_table_regions, detect_rectangles_in_frame


def _get_restaurant(user):
    """Return the first active restaurant owned by user, or None."""
    return Restaurant.objects.filter(owner=user, deleted_at__isnull=True).first()


def _compute_status(booking, now):
    if booking.status == 'cancelled':
        return 'cancelled'
    if now < booking.start_time:
        return 'upcoming'
    if booking.start_time <= now <= booking.end_time:
        return 'arrived'
    return 'completed'


def _upsert_daily_analytics(restaurant):
    today = timezone.localdate()
    day_start = timezone.make_aware(datetime.combine(today, time.min))
    day_end = timezone.make_aware(datetime.combine(today, time.max))

    total_bookings = Booking.objects.filter(
        restaurant=restaurant,
        created_at__gte=day_start,
        created_at__lte=day_end,
    ).count()

    revenue = Payment.objects.filter(
        booking__restaurant=restaurant,
        status='paid',
        created_at__gte=day_start,
        created_at__lte=day_end,
    ).aggregate(total=Sum('amount'))['total'] or Decimal('0')

    total_tables = Table.objects.filter(restaurant=restaurant).count() or 1
    occupied = Detection.objects.filter(restaurant=restaurant, is_occupied=True).count()
    occupancy_rate = Decimal(occupied * 100 / total_tables).quantize(Decimal('0.01'))

    return {
        'date': today,
        'bookings_today': total_bookings,
        'revenue_today': revenue,
        'occupancy_rate': occupancy_rate,
    }


@csrf_exempt
@require_role('owner')
def biz_me(request):
    """GET /api/biz/me/ — owner's restaurant summary."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    table_count = Table.objects.filter(restaurant=restaurant).count()
    now = timezone.now()
    active_bookings = sum(
        1 for booking in Booking.objects.filter(restaurant=restaurant)
        if _compute_status(booking, now) in {'upcoming', 'arrived'}
    )

    # Occupancy %
    total_tables = table_count or 1
    occupied = Detection.objects.filter(restaurant=restaurant, is_occupied=True).count()
    occupancy_pct = round(occupied / total_tables * 100)

    return JsonResponse({
        'restaurant': {
            'id': restaurant.id,
            'name': restaurant.name,
            'category': restaurant.category or '',
            'description': restaurant.description or '',
            'address': restaurant.address or '',
            'phone': restaurant.phone or '',
            'email': restaurant.email or '',
            'priceRange': restaurant.price_range or '',
            'isActive': restaurant.is_active,
            'cameraUrl': restaurant.camera_url or '',
        },
        'stats': {
            'tableCount': table_count,
            'activeBookings': active_bookings,
            'occupancyPct': occupancy_pct,
        },
    })


@csrf_exempt
@require_role('owner')
def biz_bookings(request):
    """GET /api/biz/bookings/ — all bookings for the owner's restaurant."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    bookings_qs = (
        Booking.objects
        .filter(restaurant=restaurant)
        .select_related('table')
        .order_by('-start_time')
    )
    now = timezone.now()
    bookings_list = [
        {
            'id': b.id,
            'restaurantId': restaurant.id,
            'tableId': b.table.id,
            'tableName': b.table.name,
            'customer': b.customer_name,
            'customerPhone': b.customer_phone or '',
            'note': b.note or '',
            'startTime': b.start_time.isoformat(),
            'endTime': b.end_time.isoformat(),
            'status': _compute_status(b, now),
            'guestCount': b.guest_count,
            'createdAt': b.created_at.isoformat(),
        }
        for b in bookings_qs
    ]

    return JsonResponse({'restaurantId': restaurant.id, 'bookings': bookings_list})


@csrf_exempt
@require_role('owner')
def biz_analytics(request):
    """GET /api/biz/analytics/ — daily bookings, revenue, and occupancy."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    analytics = _upsert_daily_analytics(restaurant)
    return JsonResponse({
        'restaurantId': restaurant.id,
        'date': analytics['date'].isoformat(),
        'bookingsToday': analytics['bookings_today'],
        'revenueToday': float(analytics['revenue_today']),
        'occupancyRate': float(analytics['occupancy_rate']),
    })


@csrf_exempt
@require_role('owner')
def biz_layout(request):
    """GET /api/biz/layout/ — owner's restaurant table layout."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    tables = Table.objects.filter(restaurant=restaurant).order_by('id')
    return JsonResponse({
        'restaurantId': restaurant.id,
        'tables': [
            {
                'id': t.id,
                'name': t.name,
                'seats': t.seats,
                'x': t.x,
                'y': t.y,
                'width': t.width,
                'height': t.height,
                'status': t.status,
            }
            for t in tables
        ],
    })


@csrf_exempt
@require_role('owner')
def biz_layout_save(request):
    """POST /api/biz/layout/save/ — save table positions."""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    try:
        data = json.loads(request.body)
        tables_data = data.get('tables', [])
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON body'}, status=400)

    # Resolve which tables the frontend considers current (positive IDs = existing DB rows)
    submitted_ids = set()
    for t_data in tables_data:
        raw_id = t_data.get('id')
        try:
            tid = int(raw_id)
            if tid > 0:
                submitted_ids.add(tid)
        except (TypeError, ValueError):
            pass

    # Delete only tables that were explicitly removed by the user.
    # Cascade will remove their DetectionZone rows automatically.
    # Tables still in submitted_ids are updated in-place so camera zones survive.
    existing_ids = set(
        Table.objects.filter(restaurant=restaurant).values_list('id', flat=True)
    )
    ids_to_delete = existing_ids - submitted_ids
    if ids_to_delete:
        Table.objects.filter(restaurant=restaurant, id__in=ids_to_delete).delete()

    saved = []
    for i, t_data in enumerate(tables_data, 1):
        raw_id = t_data.get('id')
        try:
            table_id = int(raw_id)
        except (TypeError, ValueError):
            table_id = None

        if table_id and table_id > 0 and table_id in existing_ids:
            # Update existing row — DetectionZone link (camera zone) is preserved
            Table.objects.filter(id=table_id, restaurant=restaurant).update(
                name=t_data.get('name', f'Table {i}'),
                seats=int(t_data.get('seats', 2)),
                x=float(t_data.get('x', 0)),
                y=float(t_data.get('y', 0)),
                width=float(t_data.get('width', 72)),
                height=float(t_data.get('height', 72)),
            )
            table = Table.objects.get(id=table_id)
        else:
            # New table (negative or null ID from frontend)
            table = Table.objects.create(
                restaurant=restaurant,
                name=t_data.get('name', f'Table {i}'),
                seats=int(t_data.get('seats', 2)),
                x=float(t_data.get('x', 0)),
                y=float(t_data.get('y', 0)),
                width=float(t_data.get('width', 72)),
                height=float(t_data.get('height', 72)),
            )
        saved.append({
            'id': table.id,
            'name': table.name,
            'seats': table.seats,
            'x': table.x,
            'y': table.y,
            'width': table.width,
            'height': table.height,
        })

    return JsonResponse({
        'message': f'Saved {len(saved)} tables',
        'restaurantId': restaurant.id,
        'tables': saved,
    })


@csrf_exempt
@require_role('owner')
def biz_camera_get(request):
    """GET /api/biz/camera/"""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    zones = DetectionZone.objects.filter(restaurant=restaurant).select_related('table')
    return JsonResponse({
        'restaurantId': restaurant.id,
        'cameraUrl': restaurant.camera_url or '',
        'zones': [
            {
                'tableId': z.table.id,
                'tableName': z.table.name,
                'x': z.x,
                'y': z.y,
                'width': z.width,
                'height': z.height,
                'isOccupied': z.is_occupied,
            }
            for z in zones
        ],
    })


@csrf_exempt
@require_role('owner')
def biz_camera_save(request):
    """POST /api/biz/camera/save/"""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    camera_url = data.get('cameraUrl')
    if camera_url is not None:
        restaurant.camera_url = camera_url.strip()
        restaurant.save(update_fields=['camera_url'])

    zones_data = data.get('zones', [])

    # Validate all tableIds before making any DB changes
    validated = []
    for zone_data in zones_data:
        raw_id = zone_data.get('tableId')
        if raw_id is None:
            continue
        try:
            table = Table.objects.get(id=int(raw_id), restaurant=restaurant)
        except (Table.DoesNotExist, ValueError, TypeError):
            return JsonResponse({'error': f'Table {raw_id} not found'}, status=400)
        validated.append((table, zone_data))

    # Atomic: delete then recreate so a validation error never leaves zones empty
    with transaction.atomic():
        DetectionZone.objects.filter(restaurant=restaurant).delete()
        saved_zones = []
        for table, zone_data in validated:
            zone = DetectionZone.objects.create(
                restaurant=restaurant,
                table=table,
                x=float(zone_data.get('x', 0)),
                y=float(zone_data.get('y', 0)),
                width=float(zone_data.get('width', 0.15)),
                height=float(zone_data.get('height', 0.1)),
                is_occupied=False,
            )
            saved_zones.append({
                'tableId': table.id,
                'tableName': table.name,
                'x': zone.x,
                'y': zone.y,
                'width': zone.width,
                'height': zone.height,
            })

    return JsonResponse({
        'status': 'success',
        'restaurantId': restaurant.id,
        'zones': saved_zones,
    })


@csrf_exempt
@require_role('owner')
def biz_delete_zone(request):
    """POST /api/biz/zone/delete/ — Remove a single detection zone by tableId."""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    table_id = data.get('tableId')
    if table_id is None:
        return JsonResponse({'error': 'tableId is required'}, status=400)

    try:
        deleted_count, _ = DetectionZone.objects.filter(
            restaurant=restaurant, table_id=int(table_id)
        ).delete()
    except (ValueError, TypeError):
        return JsonResponse({'error': 'Invalid tableId'}, status=400)

    return JsonResponse({'status': 'success', 'deleted': deleted_count > 0, 'tableId': int(table_id)})


@csrf_exempt
@require_role('owner')
def biz_autofill_zones(request):
    """
    POST /api/biz/autofill-zones/
    Create detection zones from the existing table layout positions.
    Each table's floor-plan coords (x, y, width, height) are used directly
    as the zone boundaries — always aligned with the layout.
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    tables = Table.objects.filter(restaurant=restaurant, deleted_at__isnull=True)
    if not tables.exists():
        return JsonResponse({'error': 'No tables in layout yet. Set up the floor plan first.'}, status=400)

    with transaction.atomic():
        DetectionZone.objects.filter(restaurant=restaurant).delete()
        saved_zones = []
        for table in tables:
            # Use table layout coords directly; fall back to even grid if missing
            x = float(table.x) if table.x is not None else 0.0
            y = float(table.y) if table.y is not None else 0.0
            w = float(table.width) if table.width is not None else 0.12
            h = float(table.height) if table.height is not None else 0.12
            zone = DetectionZone.objects.create(
                restaurant=restaurant,
                table=table,
                x=x, y=y, width=w, height=h,
                is_occupied=False,
            )
            saved_zones.append({
                'tableId': table.id,
                'tableName': table.name,
                'x': zone.x, 'y': zone.y,
                'width': zone.width, 'height': zone.height,
            })

    return JsonResponse({
        'status': 'success',
        'restaurantId': restaurant.id,
        'zones': saved_zones,
        'count': len(saved_zones),
    })




def _iou(a, b):
    """Intersection-over-Union for two [x,y,w,h] boxes (normalized)."""
    ax2, ay2 = a[0]+a[2], a[1]+a[3]
    bx2, by2 = b[0]+b[2], b[1]+b[3]
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0, ix2-ix1) * max(0, iy2-iy1)
    if inter == 0:
        return 0.0
    union = a[2]*a[3] + b[2]*b[3] - inter
    return inter / union if union > 0 else 0.0


def _nms(boxes, iou_threshold=0.45):
    """Simple greedy NMS; boxes is list of dicts with x,y,width,height,confidence."""
    boxes = sorted(boxes, key=lambda b: b['confidence'], reverse=True)
    kept = []
    suppressed = set()
    for i, b in enumerate(boxes):
        if i in suppressed:
            continue
        kept.append(b)
        for j, c in enumerate(boxes[i+1:], i+1):
            if j in suppressed:
                continue
            if _iou([b['x'], b['y'], b['width'], b['height']],
                    [c['x'], c['y'], c['width'], c['height']]) > iou_threshold:
                suppressed.add(j)
    return kept


# ── Detect tables endpoint ────────────────────────────────────────────────────

_DETECT_CONF = 0.20   # lower threshold → catch more candidates; NMS deduplicates


@csrf_exempt
@require_role('owner')
def biz_detect_tables(request):
    """
    POST /api/biz/detect-tables/
    Multi-strategy table region detection:
      1. YOLO chairs (56) + dining tables (60) at lower confidence → chair clusters
      2. OpenCV contour-based rectangle fallback (works for overhead views)
    Body (optional): { "imageUrl": "http://..." }
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    restaurant = _get_restaurant(request.auth_user)
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found for this account'}, status=404)

    try:
        body = json.loads(request.body) if request.body.strip() else {}
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    camera_source = body.get('imageUrl') or restaurant.camera_url or ''
    if not camera_source:
        return JsonResponse({'error': 'No camera URL configured for this restaurant'}, status=400)

    frame = fetch_camera_frame(camera_source)
    if frame is None:
        return JsonResponse({'error': 'Could not fetch camera frame'}, status=503)

    frame_h, frame_w = frame.shape[:2]

    # Strategy 1: YOLO — chairs + dining tables at lowered confidence
    yolo_boxes = detect_table_regions(frame, conf_threshold=_DETECT_CONF)

    # Strategy 2: OpenCV rectangle detection (fallback / supplement)
    cv_boxes = detect_rectangles_in_frame(frame) if not yolo_boxes else []

    raw_boxes = yolo_boxes + cv_boxes

    # Hint: also include restaurant's existing layout table count so frontend
    # can suggest how many zones to create
    table_count = Table.objects.filter(restaurant=restaurant, deleted_at__isnull=True).count()

    if not raw_boxes:
        return JsonResponse({
            'restaurantId': restaurant.id,
            'frameSize': {'width': frame_w, 'height': frame_h},
            'totalDetected': 0,
            'boxes': [],
            'tableCount': table_count,
            'message': (
                'No table regions detected. Try: (1) ensure chairs/tables are visible, '
                '(2) use "Auto-fill from Layout" to copy zone positions from the floor plan.'
            ),
        })

    boxes_after_nms = _nms(raw_boxes, iou_threshold=0.4)

    return JsonResponse({
        'restaurantId': restaurant.id,
        'frameSize': {'width': frame_w, 'height': frame_h},
        'totalDetected': len(raw_boxes),
        'boxes': boxes_after_nms,
        'tableCount': table_count,
    })
