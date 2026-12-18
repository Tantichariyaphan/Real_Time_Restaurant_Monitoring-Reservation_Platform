"""
Authentication endpoints:
  POST /api/auth/register/  → create account (customer or owner)
  POST /api/auth/login/     → returns JWT tokens
  GET  /api/auth/me/        → returns current user info (JWT required)
  POST /api/auth/logout/    → client-side only (returns success)
"""
import json
import re
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.contrib.auth.models import User
from django.contrib.auth import authenticate
from django.db import transaction
from booking.models import UserProfile, CustomerProfile, Restaurant
from booking.auth_utils import get_tokens_for_user, get_auth_user


def _validate_email(email: str) -> bool:
    pattern = r'^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$'
    return bool(re.match(pattern, email))


def _user_payload(user, profile):
    role = profile.role
    if role == 'customer':
        customer_profile, _ = CustomerProfile.objects.get_or_create(
            user=user,
            defaults={'name': user.first_name or user.email, 'phone': ''},
        )
        return {
            'id': user.id,
            'email': user.email,
            'role': role,
            'name': customer_profile.name or user.first_name or user.email,
            'phone': customer_profile.phone or '',
            'avatar': user.last_name or None,
        }

    restaurant = Restaurant.objects.filter(owner=user, deleted_at__isnull=True).first()
    return {
        'id': user.id,
        'email': user.email,
        'role': role,
        'name': user.first_name or user.email,
        'avatar': user.last_name or None,
        'restaurantId': restaurant.id if restaurant else None,
        'restaurantName': restaurant.name if restaurant else None,
    }


@csrf_exempt
def register(request):
    """
    POST /api/auth/register/
    Body:
      {
        "email": "...",
        "password": "...",
        "role": "customer" | "owner",
        "name": "...",           (required for customer)
        "phone": "...",          (optional for customer)
        "restaurantName": "..."  (required for owner)
      }
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON body'}, status=400)

    email = data.get('email', '').strip().lower()
    password = data.get('password', '')
    role = data.get('role', 'customer')
    name = data.get('name', '').strip()
    phone = data.get('phone', '').strip()
    restaurant_name = data.get('restaurantName', '').strip()

    # ── Validate inputs ────────────────────────────────────────────────────────
    if not email or not _validate_email(email):
        return JsonResponse({'error': 'Valid email is required'}, status=400)

    if not password or len(password) < 6:
        return JsonResponse({'error': 'Password must be at least 6 characters'}, status=400)

    if role not in ('customer', 'owner'):
        return JsonResponse({'error': 'Role must be "customer" or "owner"'}, status=400)

    if role == 'customer' and not name:
        return JsonResponse({'error': 'Name is required for customer registration'}, status=400)

    if User.objects.filter(username=email).exists():
        return JsonResponse({'error': 'An account with this email already exists'}, status=409)

    # ── Create user + profile ──────────────────────────────────────────────────
    try:
        with transaction.atomic():
            user = User.objects.create_user(
                username=email,
                email=email,
                password=password,
                first_name=name,
            )
            UserProfile.objects.create(user=user, role=role)

            if role == 'customer':
                CustomerProfile.objects.create(user=user, name=name, phone=phone)
                display_name = name
            else:
                # Owner: just store personal name (restaurant created at onboarding)
                display_name = name or email

        tokens = get_tokens_for_user(user)
        return JsonResponse({
            'message': 'Account created successfully',
            'access': tokens['access'],
            'refresh': tokens['refresh'],
            'user': {
                'id': user.id,
                'email': user.email,
                'role': role,
                'name': display_name,
            }
        }, status=201)

    except Exception as e:
        return JsonResponse({'error': f'Registration failed: {str(e)}'}, status=500)


@csrf_exempt
def login(request):
    """
    POST /api/auth/login/
    Body: { "email": "...", "password": "..." }
    Returns: { "access": "...", "refresh": "...", "user": {...} }
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON body'}, status=400)

    email = data.get('email', '').strip().lower()
    password = data.get('password', '')

    if not email or not password:
        return JsonResponse({'error': 'Email and password are required'}, status=400)

    user = authenticate(request, username=email, password=password)
    if user is None:
        return JsonResponse({'error': 'Invalid email or password'}, status=401)

    try:
        profile = user.profile
    except UserProfile.DoesNotExist:
        return JsonResponse({'error': 'Account profile not found'}, status=500)

    # Get display name
    role = profile.role
    if role == 'customer':
        try:
            display_name = user.customer_profile.name
        except CustomerProfile.DoesNotExist:
            display_name = user.first_name or user.email
    else:
        display_name = user.first_name or user.email

    tokens = get_tokens_for_user(user)

    if role == 'owner':
        restaurant = Restaurant.objects.filter(owner=user, deleted_at__isnull=True).first()
        restaurant_id = restaurant.id if restaurant else None
        redirect_url = '/biz/dashboard' if restaurant else '/biz/onboarding'
        return JsonResponse({
            'access': tokens['access'],
            'refresh': tokens['refresh'],
            'redirect': redirect_url,
            'user': {
                'id': user.id,
                'email': user.email,
                'role': role,
                'name': display_name,
                'avatar': user.last_name or None,
                'restaurantId': restaurant_id,
                'restaurantName': restaurant.name if restaurant else None,
            }
        })

    return JsonResponse({
        'access': tokens['access'],
        'refresh': tokens['refresh'],
        'user': {
            'id': user.id,
            'email': user.email,
            'role': role,
            'name': display_name,
            'avatar': user.last_name or None,
        }
    })


@csrf_exempt
def me(request):
    """
    GET /api/auth/me/
    Returns current user info from JWT token.
    """
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    user, profile = get_auth_user(request)
    if user is None:
        return JsonResponse({'error': 'Authentication required'}, status=401)

    return JsonResponse(_user_payload(user, profile))


@csrf_exempt
def logout(request):
    """POST /api/auth/logout/ — Token invalidation is client-side (remove from localStorage)."""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    return JsonResponse({'message': 'Logged out successfully'})


@csrf_exempt
def update_profile(request):
    """
    PATCH /api/auth/profile/
    PUT /api/users/update/
    Updates the current user's profile data.
    Customer/Owner: name, email, avatar
    """
    if request.method not in {'PATCH', 'PUT'}:
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    user, profile = get_auth_user(request)
    if user is None:
        return JsonResponse({'error': 'Authentication required'}, status=401)

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON body'}, status=400)

    role = profile.role

    try:
        with transaction.atomic():
            name = data.get('name', '').strip()
            email = data.get('email', '').strip().lower()
            avatar = data.get('avatar', '').strip()

            if not name:
                return JsonResponse({'error': 'Name is required'}, status=400)
            if not email or not _validate_email(email):
                return JsonResponse({'error': 'Valid email is required'}, status=400)
            if User.objects.exclude(id=user.id).filter(username=email).exists():
                return JsonResponse({'error': 'An account with this email already exists'}, status=409)

            user.first_name = name
            user.email = email
            user.username = email
            user.last_name = avatar
            user.save(update_fields=['first_name', 'email', 'username', 'last_name'])

            if role == 'customer':
                phone = data.get('phone', '').strip()
                cp, _ = CustomerProfile.objects.get_or_create(
                    user=user,
                    defaults={'name': name, 'phone': phone},
                )
                cp.name = name
                cp.phone = phone
                cp.save(update_fields=['name', 'phone'])
            return JsonResponse(_user_payload(user, profile))
    except Exception as e:
        return JsonResponse({'error': f'Update failed: {str(e)}'}, status=500)

