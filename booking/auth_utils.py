"""
JWT Auth utilities for all booking views.
Usage:
    user, profile = get_auth_user(request)   → None if unauthenticated
    @require_auth                              → 401 if missing
    @require_role('owner')                     → 403 if wrong role
"""
from django.http import JsonResponse
from django.contrib.auth.models import AnonymousUser
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken
from rest_framework_simplejwt.exceptions import TokenError, InvalidToken
from django.contrib.auth.models import User
from booking.models import UserProfile
import functools


def get_tokens_for_user(user: User) -> dict:
    """Generate access + refresh tokens with role claim embedded."""
    refresh = RefreshToken.for_user(user)
    try:
        role = user.profile.role
    except UserProfile.DoesNotExist:
        role = 'customer'
    refresh['role'] = role
    return {
        'refresh': str(refresh),
        'access': str(refresh.access_token),
    }


def get_auth_user(request):
    """
    Extract and validate JWT from Authorization header.
    Returns (User, UserProfile) or (None, None) if unauthenticated.
    """
    auth_header = request.headers.get('Authorization', '')
    if not auth_header.startswith('Bearer '):
        request.user = AnonymousUser()
        return None, None
    token_str = auth_header.split(' ', 1)[1].strip()
    try:
        token = AccessToken(token_str)
        user_id = token['user_id']
        user = User.objects.select_related('profile').get(id=user_id)
        profile = user.profile
        request.user = user
        return user, profile
    except (TokenError, InvalidToken, User.DoesNotExist, UserProfile.DoesNotExist, KeyError):
        request.user = AnonymousUser()
        return None, None


def require_auth(func):
    """Decorator: 401 if not authenticated."""
    @functools.wraps(func)
    def wrapper(request, *args, **kwargs):
        user, profile = get_auth_user(request)
        if user is None:
            return JsonResponse({'error': 'Authentication required'}, status=401)
        request.auth_user = user
        request.auth_profile = profile
        request.user = user
        return func(request, *args, **kwargs)
    return wrapper


def require_role(role: str):
    """Decorator factory: 403 if authenticated but wrong role."""
    def decorator(func):
        @functools.wraps(func)
        def wrapper(request, *args, **kwargs):
            user, profile = get_auth_user(request)
            if user is None:
                return JsonResponse({'error': 'Authentication required'}, status=401)
            if profile.role != role:
                return JsonResponse({'error': f'Role "{role}" required'}, status=403)
            request.auth_user = user
            request.auth_profile = profile
            request.user = user
            return func(request, *args, **kwargs)
        return wrapper
    return decorator
