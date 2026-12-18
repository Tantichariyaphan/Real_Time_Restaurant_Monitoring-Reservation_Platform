import json

from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt

from booking.auth_utils import require_auth
from booking.models import Notification


def _notification_to_dict(notification):
    return {
        'id': notification.id,
        'type': notification.notification_type,
        'title': notification.title,
        'message': notification.message,
        'isRead': notification.is_read,
        'bookingId': notification.booking_id,
        'restaurantId': notification.restaurant_id,
        'createdAt': notification.created_at.isoformat(),
        'readAt': notification.read_at.isoformat() if notification.read_at else None,
    }


@csrf_exempt
@require_auth
def get_notifications(request):
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    notifications = Notification.objects.filter(user=request.user).order_by('-created_at')[:20]
    unread_count = Notification.objects.filter(user=request.user, is_read=False).count()
    return JsonResponse({
        'notifications': [_notification_to_dict(item) for item in notifications],
        'unreadCount': unread_count,
    })


@csrf_exempt
@require_auth
def read_notifications(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        data = json.loads(request.body) if request.body else {}
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    notification_ids = data.get('notificationIds') or []
    qs = Notification.objects.filter(user=request.user, is_read=False)
    if notification_ids:
        qs = qs.filter(id__in=notification_ids)

    updated_count = qs.update(is_read=True, read_at=timezone.now())
    unread_count = Notification.objects.filter(user=request.user, is_read=False).count()
    return JsonResponse({'updatedCount': updated_count, 'unreadCount': unread_count})