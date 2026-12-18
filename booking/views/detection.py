import json

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.utils import timezone

from booking.models import Detection, DetectionZone, Table, Restaurant


@csrf_exempt
def save_detection(request):
    """
    POST /api/detection/save/
    Saves camera detection zones (coordinates per table) used by CameraSetup.
    Payload: { "restaurantId": 1, "zones": [{"tableId":1,"x":100,"y":100,"width":150,"height":100}] }
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    restaurant_id = data.get('restaurantId')
    zones = data.get('zones', [])

    if not restaurant_id:
        return JsonResponse({'error': 'restaurantId is required'}, status=400)

    try:
        restaurant = Restaurant.objects.get(id=restaurant_id)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    saved = []
    for zd in zones:
        table_id = zd.get('tableId')
        try:
            table = Table.objects.get(id=table_id, restaurant=restaurant)
        except Table.DoesNotExist:
            return JsonResponse({'error': f'Table {table_id} not found'}, status=404)

        zone, _ = DetectionZone.objects.update_or_create(
            restaurant=restaurant,
            table=table,
            defaults={
                'x': float(zd.get('x', 0)),
                'y': float(zd.get('y', 0)),
                'width': float(zd.get('width', 150)),
                'height': float(zd.get('height', 100)),
                'is_occupied': zd.get('isOccupied', False),
                'occupancy_last_updated': timezone.now(),
            },
        )
        saved.append({'tableId': table.id, 'x': zone.x, 'y': zone.y, 'width': zone.width, 'height': zone.height})

    return JsonResponse({'status': 'success', 'restaurantId': restaurant_id, 'zones': saved})


@csrf_exempt
def get_detection(request, restaurant_id):
    """
    GET /api/detection/<int:restaurant_id>/
    Returns current AI occupancy state per table.
    """
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = Restaurant.objects.get(id=restaurant_id)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    detections = Detection.objects.filter(restaurant=restaurant).select_related('table')
    return JsonResponse({
        'restaurantId': restaurant.id,
        'detections': [
            {
                'tableId': d.table_id,
                'tableName': d.table.name,
                'isOccupied': d.is_occupied,
                'updatedAt': d.updated_at.isoformat(),
            }
            for d in detections
        ],
    })


@csrf_exempt
def update_occupancy(request, restaurant_id):
    """
    POST /api/detection/<int:restaurant_id>/occupancy/
    AI camera pushes occupancy updates.
    Payload: { "zones": [{"tableId": 1, "isOccupied": true}] }
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    try:
        restaurant = Restaurant.objects.get(id=restaurant_id)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    updated = []
    for zd in data.get('zones', []):
        table_id = zd.get('tableId')
        is_occupied = bool(zd.get('isOccupied', False))
        try:
            table = Table.objects.get(id=table_id, restaurant=restaurant)
        except Table.DoesNotExist:
            continue

        Detection.objects.update_or_create(
            restaurant=restaurant,
            table=table,
            defaults={'is_occupied': is_occupied},
        )
        updated.append({'tableId': table_id, 'isOccupied': is_occupied})

    return JsonResponse({'status': 'success', 'updated': updated})
