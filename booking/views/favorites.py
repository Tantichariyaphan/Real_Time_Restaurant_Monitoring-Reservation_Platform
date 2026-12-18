from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt

from booking.auth_utils import require_auth
from booking.models import Favorite, Restaurant
from booking.views.restaurants import _restaurant_to_dict


@csrf_exempt
@require_auth
def favorite_restaurant(request, restaurant_id):
    if request.method not in {'POST', 'DELETE'}:
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    if request.method == 'DELETE':
        Favorite.objects.filter(user=request.user, restaurant_id=restaurant_id).delete()
        return JsonResponse({'restaurantId': restaurant_id, 'isFavorite': False})

    try:
        restaurant = Restaurant.objects.get(id=restaurant_id, deleted_at__isnull=True)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    Favorite.objects.get_or_create(user=request.user, restaurant=restaurant)
    return JsonResponse({'restaurantId': restaurant.id, 'isFavorite': True})


@csrf_exempt
@require_auth
def my_favorites(request):
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    favorites = Favorite.objects.filter(
        user=request.user,
        restaurant__deleted_at__isnull=True,
    ).select_related('restaurant').prefetch_related(
        'restaurant__reviews',
        'restaurant__opening_hours',
    )

    return JsonResponse({
        'favorites': [_restaurant_to_dict(item.restaurant, user=request.user) for item in favorites],
    })