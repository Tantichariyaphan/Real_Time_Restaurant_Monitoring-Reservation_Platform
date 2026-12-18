from decimal import Decimal, InvalidOperation

from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt

from booking.auth_utils import require_auth
from booking.models import Booking, Notification, Payment


def _payment_to_dict(payment):
    return {
        'id': payment.id,
        'bookingId': payment.booking_id,
        'restaurantId': payment.restaurant_id,
        'amount': float(payment.amount),
        'currency': payment.currency,
        'paymentMethod': payment.payment_method,
        'status': payment.status,
        'paidAt': payment.paid_at.isoformat() if payment.paid_at else None,
        'createdAt': payment.created_at.isoformat(),
    }


def _notify(user, restaurant, booking, notification_type, title, message):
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


@csrf_exempt
@require_auth
def create_payment(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    import json

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, ValueError):
        return JsonResponse({'error': 'Invalid JSON'}, status=400)

    booking_id = data.get('bookingId')
    amount_raw = data.get('amount')
    currency = (data.get('currency') or 'USD').strip() or 'USD'
    payment_method = (data.get('paymentMethod') or 'manual').strip() or 'manual'

    if not booking_id or amount_raw is None:
        return JsonResponse({'error': 'bookingId and amount are required'}, status=400)

    try:
        amount = Decimal(str(amount_raw))
    except (InvalidOperation, TypeError, ValueError):
        return JsonResponse({'error': 'Invalid amount'}, status=400)

    try:
        booking = Booking.objects.select_related('restaurant').get(id=booking_id)
    except Booking.DoesNotExist:
        return JsonResponse({'error': 'Booking not found'}, status=404)

    if booking.user_id and booking.user_id != request.user.id and booking.restaurant.owner_id != request.user.id:
        return JsonResponse({'error': 'Forbidden'}, status=403)

    payment = Payment.objects.create(
        booking=booking,
        restaurant=booking.restaurant,
        user=request.user,
        amount=amount,
        currency=currency,
        payment_method=payment_method,
        status='pending',
    )

    _notify(
        booking.user,
        booking.restaurant,
        booking,
        'payment_created',
        'Payment created',
        f'Payment #{payment.id} was created for booking #{booking.id}.',
    )

    return JsonResponse(_payment_to_dict(payment), status=201)


@csrf_exempt
@require_auth
def confirm_payment(request, payment_id):
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        payment = Payment.objects.select_related('booking', 'restaurant').get(id=payment_id)
    except Payment.DoesNotExist:
        return JsonResponse({'error': 'Payment not found'}, status=404)

    if payment.booking.user_id and payment.booking.user_id != request.user.id and payment.restaurant.owner_id != request.user.id:
        return JsonResponse({'error': 'Forbidden'}, status=403)

    payment.status = 'paid'
    payment.paid_at = timezone.now()
    payment.save(update_fields=['status', 'paid_at', 'updated_at'])

    _notify(
        payment.booking.user,
        payment.restaurant,
        payment.booking,
        'payment_confirmed',
        'Payment confirmed',
        f'Payment #{payment.id} for booking #{payment.booking_id} is now marked as paid.',
    )
    _notify(
        payment.restaurant.owner,
        payment.restaurant,
        payment.booking,
        'payment_confirmed',
        'Payment confirmed',
        f'Payment #{payment.id} for booking #{payment.booking_id} has been confirmed.',
    )

    return JsonResponse(_payment_to_dict(payment))