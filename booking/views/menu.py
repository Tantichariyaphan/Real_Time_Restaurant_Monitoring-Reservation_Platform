"""
Menu endpoints:
  GET  /api/menu/{restaurantId}/        → public: all menu items for a restaurant
  POST /api/biz/menu/create/            → owner only: create item
  PUT  /api/biz/menu/update/{id}/       → owner only: update item
  DELETE /api/biz/menu/{id}/            → owner only: delete item
"""
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from booking.auth_utils import require_role
from booking.models import MenuItem, Restaurant
import json


def _item_to_dict(item):
    return {
        'id': item.id,
        'restaurantId': item.restaurant_id,
        'name': item.name,
        'description': item.description,
        'price': float(item.price),
        'image': item.image or '',
        'isAvailable': item.is_available,
        'createdAt': item.created_at.isoformat(),
    }


@csrf_exempt
def public_menu(request, restaurant_id):
    """GET /api/menu/{restaurantId}/ — public, no auth."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = Restaurant.objects.get(id=restaurant_id)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    items = MenuItem.objects.filter(restaurant=restaurant, is_available=True)
    return JsonResponse({'restaurantId': restaurant_id, 'items': [_item_to_dict(i) for i in items]})


@csrf_exempt
@require_role('owner')
def biz_menu_create(request):
    """POST /api/biz/menu/create/ — owner only."""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = request.auth_user.restaurant
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'No restaurant'}, status=404)

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    name = (data.get('name') or '').strip()
    if not name:
        return JsonResponse({'error': 'name is required'}, status=400)

    try:
        price = float(data.get('price', 0))
        if price < 0:
            raise ValueError
    except (TypeError, ValueError):
        return JsonResponse({'error': 'price must be a non-negative number'}, status=400)

    item = MenuItem.objects.create(
        restaurant=restaurant,
        name=name,
        description=(data.get('description') or '').strip(),
        price=price,
        image=data.get('image') or None,
        is_available=bool(data.get('isAvailable', True)),
    )
    return JsonResponse({'item': _item_to_dict(item)}, status=201)


@csrf_exempt
@require_role('owner')
def biz_menu_update(request, item_id):
    """PUT /api/biz/menu/update/{id}/ — owner only."""
    if request.method != 'PUT':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = request.auth_user.restaurant
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'No restaurant'}, status=404)

    try:
        item = MenuItem.objects.get(id=item_id, restaurant=restaurant)
    except MenuItem.DoesNotExist:
        return JsonResponse({'error': 'Item not found'}, status=404)

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    if 'name' in data:
        name = (data['name'] or '').strip()
        if not name:
            return JsonResponse({'error': 'name cannot be empty'}, status=400)
        item.name = name

    if 'description' in data:
        item.description = (data['description'] or '').strip()

    if 'price' in data:
        try:
            price = float(data['price'])
            if price < 0:
                raise ValueError
            item.price = price
        except (TypeError, ValueError):
            return JsonResponse({'error': 'price must be a non-negative number'}, status=400)

    if 'image' in data:
        item.image = data['image'] or None

    if 'isAvailable' in data:
        item.is_available = bool(data['isAvailable'])

    item.save()
    return JsonResponse({'item': _item_to_dict(item)})


@csrf_exempt
@require_role('owner')
def biz_menu_delete(request, item_id):
    """DELETE /api/biz/menu/{id}/ — owner only."""
    if request.method != 'DELETE':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = request.auth_user.restaurant
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'No restaurant'}, status=404)

    try:
        item = MenuItem.objects.get(id=item_id, restaurant=restaurant)
    except MenuItem.DoesNotExist:
        return JsonResponse({'error': 'Item not found'}, status=404)

    item.delete()
    return JsonResponse({'message': 'Deleted'})
