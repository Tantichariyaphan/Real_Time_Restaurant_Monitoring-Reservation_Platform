"""
Public restaurant endpoints:
    GET  /api/restaurants/                   -> list restaurants
  GET  /api/restaurants/<int:id>/          -> restaurant detail + tables + images + tags + reviews + packages
  POST /api/restaurants/create/            -> owner creates restaurant (multipart/form-data)
  POST /api/restaurants/update/            -> owner updates their restaurant
  POST /api/restaurants/upload-image/     -> add gallery image
  GET  /api/layout/<int:id>/              -> table layout
"""
import os
import uuid
from math import asin, cos, radians, sin, sqrt
import json

from django.db.models import Avg
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.conf import settings
from django.utils import timezone

from booking.models import Favorite, OpeningHour, Restaurant, RestaurantImage, Table
from booking.auth_utils import get_auth_user

API_BASE = 'http://127.0.0.1:8000'

ALLOWED_IMAGE_EXTS = {'.jpg', '.jpeg', '.png', '.gif', '.webp'}
WEEKDAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']


def _active_restaurants():
    return Restaurant.objects.filter(is_active=True, deleted_at__isnull=True)


def _serialize_opening_hours(restaurant):
    hour_map = {item.day_of_week: item for item in restaurant.opening_hours.all()}
    schedule = []
    for day_index, label in enumerate(WEEKDAY_LABELS):
        entry = hour_map.get(day_index)
        schedule.append({
            'dayOfWeek': day_index,
            'dayLabel': label,
            'openTime': str(entry.open_time) if entry and entry.open_time else None,
            'closeTime': str(entry.close_time) if entry and entry.close_time else None,
            'isClosed': bool(entry.is_closed) if entry else True,
        })
    return schedule


def _img(path_or_url):
    if not path_or_url:
        return None
    v = str(path_or_url)
    malformed_prefix = f"{API_BASE}/media/media/"
    if v.startswith(malformed_prefix):
        return f"{API_BASE}/media/{v[len(malformed_prefix):]}"
    if v.startswith('http'):
        return v

    path = v.lstrip('/')
    while path.startswith('media/'):
        path = path[len('media/'):]
    return f"{API_BASE}/media/{path}"


def _restaurant_to_dict(r, full=False, user=None):
    avg = r.reviews.aggregate(avg=Avg('rating'))['avg']
    hours = _serialize_opening_hours(r)
    today_hours = hours[timezone.localdate().weekday()] if hours else None
    data = {
        'id': r.id,
        'name': r.name,
        'description': r.description or '',
        'address': r.address or '',
        'lat': r.lat,
        'lng': r.lng,
        'phone': r.phone or '',
        'email': r.email or '',
        'openTime': today_hours['openTime'] if today_hours and not today_hours['isClosed'] else None,
        'closeTime': today_hours['closeTime'] if today_hours and not today_hours['isClosed'] else None,
        'open_time': today_hours['openTime'] if today_hours and not today_hours['isClosed'] else None,
        'close_time': today_hours['closeTime'] if today_hours and not today_hours['isClosed'] else None,
        'category': r.category or '',
        'priceRange': r.price_range or '',
        'price_range': r.price_range or '',
        'coverImage': _img(r.cover_image),
        'cover_image': _img(r.cover_image),
        'logo': _img(r.logo),
        'image': _img(r.image),
        'isActive': r.is_active,
        'locationComplete': bool(r.address and r.lat is not None and r.lng is not None),
        'location_complete': bool(r.address and r.lat is not None and r.lng is not None),
        'rating': round(float(avg), 2) if avg else 0.0,
        'createdAt': r.created_at.isoformat(),
        'openingHours': hours,
        'isFavorite': bool(user and Favorite.objects.filter(user=user, restaurant=r).exists()),
    }
    if full:
        data['images'] = [_img(ri.image_url) for ri in r.extra_images.all()]
        data['tags'] = [rt.tag.name for rt in r.restaurant_tags.select_related('tag')]
        data['reviews'] = [
            {
                'id': rv.id,
                'userId': rv.user_id,
                'userName': rv.user.get_full_name() or rv.user.email,
                'rating': rv.rating,
                'comment': rv.comment,
                'createdAt': rv.created_at.isoformat(),
            }
            for rv in r.reviews.select_related('user').order_by('-created_at')
        ]
        data['packages'] = [
            {
                'id': pkg.id,
                'name': pkg.name,
                'description': pkg.description,
                'price': float(pkg.price),
                'duration': pkg.duration,
                'isActive': pkg.is_active,
                'addons': [
                    {'id': a.id, 'name': a.name, 'price': float(a.price)}
                    for a in pkg.addons.all()
                ],
            }
            for pkg in r.packages.filter(is_active=True).prefetch_related('addons')
        ]
    return data


def _owner_restaurant_payload(restaurant, user=None):
    data = _restaurant_to_dict(restaurant, full=True, user=user)
    data.update({
        'phone': restaurant.phone or '',
        'email': restaurant.email or '',
        'address': restaurant.address or '',
        'lat': restaurant.lat,
        'lng': restaurant.lng,
        'open_time': str(restaurant.open_time) if restaurant.open_time else None,
        'close_time': str(restaurant.close_time) if restaurant.close_time else None,
        'price_range': restaurant.price_range or '',
        'cover_image': _img(restaurant.cover_image),
        'logo': _img(restaurant.logo),
        'image': _img(restaurant.image),
        'validation': {
            'addressRequired': not bool(restaurant.address),
            'coordinatesRequired': restaurant.lat is None or restaurant.lng is None,
            'locationComplete': bool(restaurant.address and restaurant.lat is not None and restaurant.lng is not None),
        },
    })
    return data


def _distance_km(origin_lat, origin_lng, destination_lat, destination_lng):
    lat_delta = radians(destination_lat - origin_lat)
    lng_delta = radians(destination_lng - origin_lng)
    a = (
        sin(lat_delta / 2) ** 2
        + cos(radians(origin_lat)) * cos(radians(destination_lat)) * sin(lng_delta / 2) ** 2
    )
    return 6371 * 2 * asin(sqrt(a))


def list_restaurants(request):
    """GET /api/restaurants/"""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    user, _ = get_auth_user(request)
    qs = _active_restaurants().prefetch_related('reviews', 'opening_hours')

    category = request.GET.get('category', '').strip()
    if category:
        qs = qs.filter(category__icontains=category)

    origin_lat = request.GET.get('lat')
    origin_lng = request.GET.get('lng')
    has_origin = False
    try:
        if origin_lat not in (None, '') and origin_lng not in (None, ''):
            origin_lat = float(origin_lat)
            origin_lng = float(origin_lng)
            has_origin = True
    except (TypeError, ValueError):
        has_origin = False

    restaurants = list(qs.order_by('-created_at'))
    payload = []
    for restaurant in restaurants:
        item = _restaurant_to_dict(restaurant, user=user)
        if has_origin and restaurant.lat is not None and restaurant.lng is not None:
            item['distance'] = round(_distance_km(origin_lat, origin_lng, float(restaurant.lat), float(restaurant.lng)), 2)
        else:
            item['distance'] = None
        payload.append(item)

    if has_origin:
        payload.sort(key=lambda item: (item['distance'] is None, item['distance'] if item['distance'] is not None else float('inf'), item['name'].lower()))

    return JsonResponse({'restaurants': payload})


def get_my_restaurant(request):
    """GET /api/restaurants/me/ — owner editable restaurant profile."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    user, profile = get_auth_user(request)
    if user is None:
        return JsonResponse({'error': 'Authentication required'}, status=401)
    if profile.role != 'owner':
        return JsonResponse({'error': 'Forbidden'}, status=403)

    restaurant = (
        _active_restaurants()
        .prefetch_related('extra_images', 'restaurant_tags__tag', 'reviews__user', 'packages__addons', 'opening_hours')
        .filter(owner=user)
        .first()
    )
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found'}, status=404)

    return JsonResponse(_owner_restaurant_payload(restaurant, user=user))


@csrf_exempt
def create_restaurant(request):
    """POST /api/restaurants/create/ — owner creates their restaurant."""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    user, profile = get_auth_user(request)
    if user is None:
        return JsonResponse({'error': 'Authentication required'}, status=401)
    if profile.role != 'owner':
        return JsonResponse({'error': 'Only restaurant owners can create restaurants'}, status=403)
    if _active_restaurants().filter(owner=user).exists():
        return JsonResponse({'error': 'You already have a restaurant'}, status=409)

    name = request.POST.get('name', '').strip()
    if not name:
        return JsonResponse({'error': 'Restaurant name is required'}, status=400)

    image_path = _save_upload(request.FILES.get('image'), 'restaurants')
    cover_path = _save_upload(request.FILES.get('coverImage'), 'restaurants')
    logo_path = _save_upload(request.FILES.get('logo'), 'restaurants')

    restaurant = Restaurant.objects.create(
        owner=user,
        name=name,
        description=request.POST.get('description', '').strip(),
        address=request.POST.get('address', '').strip() or None,
        lat=_float_or_none(request.POST.get('lat')),
        lng=_float_or_none(request.POST.get('lng')),
        phone=request.POST.get('phone', '').strip() or None,
        email=request.POST.get('email', '').strip() or None,
        open_time=request.POST.get('openTime') or None,
        close_time=request.POST.get('closeTime') or None,
        category=request.POST.get('category', '').strip() or None,
        price_range=request.POST.get('priceRange', '').strip() or None,
        image=image_path or None,
        cover_image=cover_path or None,
        logo=logo_path or None,
    )

    for day_index in range(7):
        OpeningHour.objects.get_or_create(
            restaurant=restaurant,
            day_of_week=day_index,
            defaults={'is_closed': True},
        )

    return JsonResponse(_restaurant_to_dict(restaurant, full=True, user=user), status=201)


@csrf_exempt
def update_restaurant(request):
    """POST/PUT /api/restaurants/update/ — owner updates their restaurant."""
    if request.method not in {'POST', 'PUT', 'PATCH'}:
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    user, profile = get_auth_user(request)
    if user is None:
        return JsonResponse({'error': 'Authentication required'}, status=401)
    if profile.role != 'owner':
        return JsonResponse({'error': 'Forbidden'}, status=403)

    restaurant = _active_restaurants().filter(owner=user).first()
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found'}, status=404)

    if request.method in {'PUT', 'PATCH'}:
        try:
            data = json.loads(request.body or '{}')
        except (json.JSONDecodeError, ValueError):
            return JsonResponse({'error': 'Invalid JSON body'}, status=400)

        if 'name' in data:
            restaurant.name = (data.get('name') or '').strip()
        if 'description' in data:
            restaurant.description = (data.get('description') or '').strip()
        if 'address' in data:
            restaurant.address = (data.get('address') or '').strip() or None
        if 'lat' in data:
            restaurant.lat = _float_or_none(data.get('lat'))
        if 'lng' in data:
            restaurant.lng = _float_or_none(data.get('lng'))
        if 'phone' in data:
            restaurant.phone = (data.get('phone') or '').strip() or None
        if 'email' in data:
            restaurant.email = (data.get('email') or '').strip() or None
        if 'open_time' in data:
            restaurant.open_time = data.get('open_time') or None
        if 'close_time' in data:
            restaurant.close_time = data.get('close_time') or None
        if 'category' in data:
            restaurant.category = (data.get('category') or '').strip() or None
        if 'price_range' in data:
            restaurant.price_range = (data.get('price_range') or '').strip() or None
        if 'image' in data:
            restaurant.image = (data.get('image') or '').strip() or None
        if 'cover_image' in data:
            restaurant.cover_image = (data.get('cover_image') or '').strip() or None
        if 'logo' in data:
            restaurant.logo = (data.get('logo') or '').strip() or None
    else:
        if request.POST.get('name'):
            restaurant.name = request.POST['name'].strip()
        if request.POST.get('description') is not None:
            restaurant.description = request.POST['description'].strip()
        if request.POST.get('address') is not None:
            restaurant.address = request.POST['address'].strip() or None
        if request.POST.get('lat') is not None:
            restaurant.lat = _float_or_none(request.POST['lat'])
        if request.POST.get('lng') is not None:
            restaurant.lng = _float_or_none(request.POST['lng'])
        if request.POST.get('phone') is not None:
            restaurant.phone = request.POST['phone'].strip() or None
        if request.POST.get('email') is not None:
            restaurant.email = request.POST['email'].strip() or None
        if request.POST.get('openTime') is not None:
            restaurant.open_time = request.POST['openTime'] or None
        if request.POST.get('closeTime') is not None:
            restaurant.close_time = request.POST['closeTime'] or None
        if request.POST.get('category') is not None:
            restaurant.category = request.POST['category'].strip() or None
        if request.POST.get('priceRange') is not None:
            restaurant.price_range = request.POST['priceRange'].strip() or None

        if request.FILES.get('image'):
            restaurant.image = _save_upload(request.FILES['image'], 'restaurants')
        if request.FILES.get('coverImage'):
            restaurant.cover_image = _save_upload(request.FILES['coverImage'], 'restaurants')
        if request.FILES.get('logo'):
            restaurant.logo = _save_upload(request.FILES['logo'], 'restaurants')

    if not (restaurant.name or '').strip():
        return JsonResponse({'error': 'Restaurant name is required'}, status=400)
    if not (restaurant.category or '').strip():
        return JsonResponse({'error': 'Category is required'}, status=400)

    if not restaurant.image:
        restaurant.image = restaurant.cover_image or restaurant.logo

    restaurant.save()

    if restaurant.open_time and restaurant.close_time:
        for day_index in range(7):
            OpeningHour.objects.update_or_create(
                restaurant=restaurant,
                day_of_week=day_index,
                defaults={
                    'open_time': restaurant.open_time,
                    'close_time': restaurant.close_time,
                    'is_closed': False,
                },
            )

    return JsonResponse(_owner_restaurant_payload(restaurant, user=user))


@csrf_exempt
def upload_restaurant_image(request):
    """POST /api/restaurants/upload-image/ — add a gallery image."""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    user, profile = get_auth_user(request)
    if user is None:
        return JsonResponse({'error': 'Authentication required'}, status=401)

    restaurant = _active_restaurants().filter(owner=user).first()
    if not restaurant:
        return JsonResponse({'error': 'No restaurant found'}, status=404)

    img = request.FILES.get('image')
    if not img:
        return JsonResponse({'error': 'image file required'}, status=400)

    path = _save_upload(img, 'restaurants/gallery')
    if not path:
        return JsonResponse({'error': 'Invalid file type'}, status=400)

    ri = RestaurantImage.objects.create(restaurant=restaurant, image_url=path)
    return JsonResponse({'id': ri.id, 'url': _img(path)}, status=201)


def get_restaurant(request, restaurant_id):
    """GET /api/restaurants/<int:id>/ — full restaurant detail."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    user, _ = get_auth_user(request)
    try:
        restaurant = (
            _active_restaurants()
            .prefetch_related(
                'extra_images',
                'restaurant_tags__tag',
                'reviews__user',
                'packages__addons',
                'opening_hours',
            )
            .get(id=restaurant_id)
        )
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    data = _restaurant_to_dict(restaurant, full=True, user=user)

    tables = Table.objects.filter(restaurant=restaurant)
    data['tables'] = [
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
    ]

    return JsonResponse(data)


def get_restaurant_hours(request, restaurant_id):
    """GET /api/restaurants/<int:id>/hours/ — weekly opening schedule."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = _active_restaurants().prefetch_related('opening_hours').get(id=restaurant_id)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    return JsonResponse({'restaurantId': restaurant.id, 'hours': _serialize_opening_hours(restaurant)})


def get_layout(request, restaurant_id):
    """GET /api/layout/<int:id>/ — tables for floor plan."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = _active_restaurants().get(id=restaurant_id)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    tables = Table.objects.filter(restaurant=restaurant)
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


# ── Helpers ──────────────────────────────────────────────────────────────────

def _float_or_none(val):
    try:
        return float(val) if val else None
    except (ValueError, TypeError):
        return None


def _save_upload(file_obj, subfolder='restaurants'):
    if file_obj is None:
        return None
    ext = os.path.splitext(file_obj.name)[1].lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        return None
    filename = f"{subfolder}/{uuid.uuid4().hex}{ext}"
    full_dir = os.path.join(settings.MEDIA_ROOT, subfolder)
    os.makedirs(full_dir, exist_ok=True)
    full_path = os.path.join(settings.MEDIA_ROOT, filename)
    with open(full_path, 'wb') as f:
        for chunk in file_obj.chunks():
            f.write(chunk)
    return filename
