import json
import logging
from datetime import datetime, timedelta
from datetime import time as dt_time

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.utils import timezone
from django.db import transaction

from booking.models import Booking, Notification, Table, Restaurant
from booking.auth_utils import get_auth_user, require_auth

logger = logging.getLogger(__name__)

DEFAULT_SLOT_DURATION = 90
SUPPORTED_DURATIONS = {60, 90, 120}
SLOT_STEP_MINUTES = 30


def _compute_status(booking, now=None):
    now = now or timezone.now()
    if booking.status == 'cancelled':
        return 'cancelled'
    if now < booking.start_time:
        return 'upcoming'
    if booking.start_time <= now <= booking.end_time:
        return 'arrived'
    return 'completed'


def _create_notification(*, user, restaurant, booking, notification_type, title, message):
    if user is None:
        return
    Notification.objects.create(
        user=user,
        restaurant=restaurant,
        booking=booking,
        notification_type=notification_type,
        title=title,
        message=message,
    )


def _booking_to_dict(b):
    # Return actual stored status, not derived from time
    return {
        'id': b.id,
        'restaurantId': b.restaurant_id,
        'restaurantName': b.restaurant.name,
        'tableId': b.table_id,
        'tableName': b.table.name,
        'customer': b.customer_name,
        'customerPhone': b.customer_phone or '',
        'note': b.note or '',
        'startTime': b.start_time.isoformat(),
        'endTime': b.end_time.isoformat(),
        'status': b.status,
        'guestCount': b.guest_count,
        'createdAt': b.created_at.isoformat(),
    }


def _has_overlap(table_id, start_time, end_time, exclude_id=None):
    qs = Booking.objects.filter(
        table_id=table_id,
        status__in=['pending', 'confirmed', 'arrived'],
        start_time__lt=end_time,
        end_time__gt=start_time,
    )
    if exclude_id:
        qs = qs.exclude(id=exclude_id)
    return qs.exists()


def _parse_iso_datetime(value):
    parsed = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    if parsed.tzinfo is None:
        parsed = timezone.make_aware(parsed)
    return parsed


def _parse_duration(value):
    try:
        duration = int(value)
    except (TypeError, ValueError):
        raise ValueError('Duration must be an integer')

    if duration not in SUPPORTED_DURATIONS:
        raise ValueError('Duration must be one of 60, 90, or 120 minutes')
    return duration


def _slot_bounds_for_restaurant(restaurant, target_date, duration):
    weekday_index = target_date.weekday()
    opening_hours = restaurant.opening_hours.filter(day_of_week=weekday_index).first()

    if opening_hours and opening_hours.is_closed:
        return []

    open_time = opening_hours.open_time if opening_hours and opening_hours.open_time else restaurant.open_time
    close_time = opening_hours.close_time if opening_hours and opening_hours.close_time else restaurant.close_time

    if not open_time or not close_time:
        open_time = dt_time(hour=11, minute=0)
        close_time = dt_time(hour=22, minute=0)

    start_dt = timezone.make_aware(datetime.combine(target_date, open_time))
    end_boundary = timezone.make_aware(datetime.combine(target_date, close_time))
    if end_boundary <= start_dt:
        end_boundary += timedelta(days=1)

    slots = []
    current = start_dt
    while current + timedelta(minutes=duration) <= end_boundary:
        slots.append((current, current + timedelta(minutes=duration)))
        current += timedelta(minutes=SLOT_STEP_MINUTES)
    return slots


def _slot_to_dict(start_time, end_time, available):
    return {
        'start': start_time.strftime('%H:%M'),
        'end': end_time.strftime('%H:%M'),
        'available': available,
    }


def get_bookings(request, restaurant_id):
    """GET /api/bookings/<int:restaurant_id>/"""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = Restaurant.objects.get(id=restaurant_id, deleted_at__isnull=True)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    bookings = (
        Booking.objects
        .filter(restaurant=restaurant)
        .select_related('table', 'restaurant')
        .order_by('-start_time')
    )
    return JsonResponse({
        'restaurantId': restaurant.id,
        'bookings': [_booking_to_dict(b) for b in bookings],
    })


def get_table_availability(request, restaurant_id):
    """GET /api/tables/<int:restaurant_id>/availability/?date=YYYY-MM-DD&duration=90"""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    date_str = (request.GET.get('date') or '').strip()
    if not date_str:
        return JsonResponse({'error': 'date is required'}, status=400)

    try:
        target_date = datetime.strptime(date_str, '%Y-%m-%d').date()
        duration = _parse_duration(request.GET.get('duration', DEFAULT_SLOT_DURATION))
    except ValueError as exc:
        return JsonResponse({'error': str(exc)}, status=400)

    try:
        restaurant = Restaurant.objects.prefetch_related('opening_hours', 'tables').get(id=restaurant_id, deleted_at__isnull=True)
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': 'Restaurant not found'}, status=404)

    slots = _slot_bounds_for_restaurant(restaurant, target_date, duration)
    if not slots:
        return JsonResponse({'restaurantId': restaurant.id, 'date': date_str, 'duration': duration, 'tables': []})

    slot_start = slots[0][0]
    slot_end = slots[-1][1]
    overlapping_bookings = list(
        Booking.objects.filter(
            restaurant=restaurant,
            status__in=['pending', 'confirmed', 'arrived'],
            start_time__lt=slot_end,
            end_time__gt=slot_start,
        ).select_related('table')
    )

    availability = []
    for table in restaurant.tables.all().order_by('name', 'id'):
        table_slots = []
        for start_time, end_time in slots:
            available = not any(
                booking.table_id == table.id
                and booking.start_time < end_time
                and booking.end_time > start_time
                for booking in overlapping_bookings
            )
            table_slots.append(_slot_to_dict(start_time, end_time, available))

        availability.append({
            'tableId': table.id,
            'tableName': table.name,
            'seats': table.seats,
            'availableSlots': table_slots,
        })

    return JsonResponse({
        'restaurantId': restaurant.id,
        'date': date_str,
        'duration': duration,
        'tables': availability,
    })


@csrf_exempt
def create_booking(request):
    """
    POST /api/bookings/create/
    Payload: { tableId, startTime, duration, customerName, customerPhone, guestCount?, note? }
    restaurantId is derived from tableId.
    """
    if request.method == 'OPTIONS':
        return JsonResponse({'status': 'ok'})
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    auth_user, _ = get_auth_user(request)
    if auth_user is None:
        return JsonResponse({'error': 'Authentication required'}, status=403)

    try:
        table_id = int(data.get('tableId'))
        start_time_str = data.get('startTime')
        duration = _parse_duration(data.get('duration', DEFAULT_SLOT_DURATION))
        customer_name = (data.get('customerName') or '').strip() or auth_user.first_name or auth_user.email or 'Guest'
        customer_phone = (data.get('customerPhone') or '').strip()
        guest_count = int(data.get('guestCount', 1))
        note = (data.get('note') or '').strip()
    except (TypeError, ValueError) as exc:
        return JsonResponse({'error': str(exc) or 'Invalid booking request'}, status=400)

    if not start_time_str:
        return JsonResponse({'error': 'startTime is required'}, status=400)

    try:
        start_time = _parse_iso_datetime(start_time_str)
    except ValueError:
        return JsonResponse({'error': 'Invalid startTime format'}, status=400)

    end_time = start_time + timedelta(minutes=duration)

    try:
        table = Table.objects.select_related('restaurant').get(id=table_id)
    except Table.DoesNotExist:
        return JsonResponse({'error': f'Table {table_id} not found'}, status=404)

    restaurant = table.restaurant

    try:
        with transaction.atomic():
            # Lock the table row to prevent concurrent bookings for the same slot
            Table.objects.select_for_update().get(id=table_id)

            if _has_overlap(table.id, start_time, end_time):
                return JsonResponse({'error': 'Table is already booked for this time slot'}, status=409)

            booking = Booking.objects.create(
                restaurant=restaurant,
                table=table,
                user=auth_user,
                customer_name=customer_name,
                customer_phone=customer_phone or None,
                note=note or None,
                start_time=start_time,
                end_time=end_time,
                status='confirmed',
                guest_count=guest_count,
            )

            # Send notifications after commit so they don't extend the row lock
            def _send_notifications(b=booking, u=auth_user, r=restaurant):
                _create_notification(
                    user=u,
                    restaurant=r,
                    booking=b,
                    notification_type='booking_created',
                    title='Booking confirmed',
                    message=f'Your booking at {r.name} for {b.start_time.isoformat()} has been created.',
                )
                _create_notification(
                    user=r.owner,
                    restaurant=r,
                    booking=b,
                    notification_type='booking_created',
                    title='New booking received',
                    message=f'{b.customer_name} booked {b.table.name} for {b.start_time.isoformat()}.',
                )

            transaction.on_commit(_send_notifications)

    except Exception as exc:
        logger.exception('Failed to create booking for table_id=%s restaurant_id=%s', table.id, restaurant.id)
        error_message = str(exc) if settings.DEBUG else 'Unable to create booking'
        return JsonResponse({'error': error_message}, status=500)

    return JsonResponse(_booking_to_dict(booking), status=200)


@csrf_exempt
def cancel_booking(request, booking_id):
    """POST /api/bookings/<int:booking_id>/cancel/"""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        booking = Booking.objects.get(id=booking_id)
    except Booking.DoesNotExist:
        return JsonResponse({'error': 'Booking not found'}, status=404)

    # Only the booking owner or anonymous can cancel
    auth_user, _ = get_auth_user(request)
    if auth_user and booking.user_id and booking.user_id != auth_user.id:
        return JsonResponse({'error': 'Forbidden'}, status=403)

    booking.status = 'cancelled'
    booking.save(update_fields=['status', 'updated_at'])

    _create_notification(
        user=booking.user,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_cancelled',
        title='Booking cancelled',
        message=f'Your booking at {booking.restaurant.name} has been cancelled.',
    )
    _create_notification(
        user=booking.restaurant.owner,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_cancelled',
        title='Booking cancelled',
        message=f'{booking.customer_name} cancelled booking #{booking.id}.',
    )

    return JsonResponse({'id': booking.id, 'status': 'cancelled'})


def mark_arrived_booking(request, booking_id):
    """POST /api/bookings/<int:booking_id>/mark-arrived/
    
    Transitions a booking from 'confirmed' to 'arrived'.
    Only the restaurant owner can perform this action.
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        booking = Booking.objects.select_related('restaurant').get(id=booking_id)
    except Booking.DoesNotExist:
        return JsonResponse({'error': 'Booking not found'}, status=404)

    # Check authentication: must be the restaurant owner
    auth_user, _ = get_auth_user(request)
    if not auth_user or booking.restaurant.owner_id != auth_user.id:
        return JsonResponse({'error': 'Forbidden'}, status=403)

    # Validate current status
    if booking.status != 'confirmed':
        return JsonResponse(
            {'error': f'Cannot mark arrived: booking status is {booking.status}, expected confirmed'},
            status=400
        )

    # Update status
    booking.status = 'arrived'
    booking.save(update_fields=['status', 'updated_at'])

    # Create notifications
    _create_notification(
        user=booking.user,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_arrived',
        title='Party arrived',
        message=f'Your party has been marked as arrived at {booking.restaurant.name}.',
    )
    _create_notification(
        user=booking.restaurant.owner,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_arrived',
        title='Party arrived',
        message=f'{booking.customer_name} party has arrived at {booking.table.name}.',
    )

    return JsonResponse(_booking_to_dict(booking))


def mark_completed_booking(request, booking_id):
    """POST /api/bookings/<int:booking_id>/mark-completed/
    
    Transitions a booking from 'arrived' to 'completed'.
    Only the restaurant owner can perform this action.
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        booking = Booking.objects.select_related('restaurant').get(id=booking_id)
    except Booking.DoesNotExist:
        return JsonResponse({'error': 'Booking not found'}, status=404)

    # Check authentication: must be the restaurant owner
    auth_user, _ = get_auth_user(request)
    if not auth_user or booking.restaurant.owner_id != auth_user.id:
        return JsonResponse({'error': 'Forbidden'}, status=403)

    # Validate current status
    if booking.status != 'arrived':
        return JsonResponse(
            {'error': f'Cannot mark completed: booking status is {booking.status}, expected arrived'},
            status=400
        )

    # Update status
    booking.status = 'completed'
    booking.save(update_fields=['status', 'updated_at'])

    # Create notifications
    _create_notification(
        user=booking.user,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_completed',
        title='Meal completed',
        message=f'Your meal at {booking.restaurant.name} has been completed.',
    )
    _create_notification(
        user=booking.restaurant.owner,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_completed',
        title='Table cleared',
        message=f'{booking.customer_name} has completed their meal at {booking.table.name}.',
    )

    return JsonResponse(_booking_to_dict(booking))


def approve_booking(request, booking_id):
    """POST /api/bookings/<int:booking_id>/approve/
    
    Approves a pending booking and transitions it to confirmed.
    Only the restaurant owner can perform this action.
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        booking = Booking.objects.select_related('restaurant').get(id=booking_id)
    except Booking.DoesNotExist:
        return JsonResponse({'error': 'Booking not found'}, status=404)

    # Check authentication: must be the restaurant owner
    auth_user, _ = get_auth_user(request)
    if not auth_user or booking.restaurant.owner_id != auth_user.id:
        return JsonResponse({'error': 'Forbidden'}, status=403)

    # Validate current status
    if booking.status != 'pending':
        return JsonResponse(
            {'error': f'Cannot approve: booking status is {booking.status}, expected pending'},
            status=400
        )

    # Update status
    booking.status = 'confirmed'
    booking.save(update_fields=['status', 'updated_at'])

    # Create notifications
    _create_notification(
        user=booking.user,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_approved',
        title='Booking approved',
        message=f'Your booking at {booking.restaurant.name} for {booking.start_time.isoformat()} has been approved.',
    )
    _create_notification(
        user=booking.restaurant.owner,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_approved',
        title='Booking approved',
        message=f'{booking.customer_name} booking #{booking.id} has been approved.',
    )

    return JsonResponse(_booking_to_dict(booking))


def reject_booking(request, booking_id):
    """POST /api/bookings/<int:booking_id>/reject/
    
    Rejects a pending booking and cancels it.
    Only the restaurant owner can perform this action.
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        booking = Booking.objects.select_related('restaurant').get(id=booking_id)
    except Booking.DoesNotExist:
        return JsonResponse({'error': 'Booking not found'}, status=404)

    # Check authentication: must be the restaurant owner
    auth_user, _ = get_auth_user(request)
    if not auth_user or booking.restaurant.owner_id != auth_user.id:
        return JsonResponse({'error': 'Forbidden'}, status=403)

    # Validate current status
    if booking.status != 'pending':
        return JsonResponse(
            {'error': f'Cannot reject: booking status is {booking.status}, expected pending'},
            status=400
        )

    # Update status to cancelled
    booking.status = 'cancelled'
    booking.save(update_fields=['status', 'updated_at'])

    # Create notifications
    _create_notification(
        user=booking.user,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_rejected',
        title='Booking rejected',
        message=f'Your booking at {booking.restaurant.name} for {booking.start_time.isoformat()} has been rejected.',
    )
    _create_notification(
        user=booking.restaurant.owner,
        restaurant=booking.restaurant,
        booking=booking,
        notification_type='booking_rejected',
        title='Booking rejected',
        message=f'{booking.customer_name} booking #{booking.id} has been rejected.',
    )

    return JsonResponse(_booking_to_dict(booking))


@csrf_exempt
@require_auth
def my_bookings(request):
    """GET /api/bookings/my/ — bookings for the logged-in user."""
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    bookings = (
        Booking.objects
        .filter(user=request.auth_user)
        .select_related('table', 'restaurant')
        .order_by('-start_time')
    )
    return JsonResponse({'bookings': [_booking_to_dict(b) for b in bookings]})
