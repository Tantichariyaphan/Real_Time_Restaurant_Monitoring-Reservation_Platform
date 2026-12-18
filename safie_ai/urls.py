from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static

from booking.views.auth_views import register, login, me, logout, update_profile
from booking.views.restaurants import (
    list_restaurants, create_restaurant, update_restaurant,
    get_restaurant, get_restaurant_hours, upload_restaurant_image, get_layout, get_my_restaurant,
)
from booking.views.booking import get_bookings, create_booking, cancel_booking, my_bookings, get_table_availability, mark_arrived_booking, mark_completed_booking, approve_booking, reject_booking
from booking.views.biz import biz_me, biz_bookings, biz_analytics, biz_layout, biz_layout_save, biz_camera_get, biz_camera_save, biz_detect_tables, biz_delete_zone, biz_autofill_zones
from booking.views.favorites import favorite_restaurant, my_favorites
from booking.views.notifications import get_notifications, read_notifications
from booking.views.payments import confirm_payment, create_payment
from booking.views.layout import save_layout
from booking.views.monitor import get_monitor
from booking.views.detection import get_detection, save_detection, update_occupancy
from booking.views.menu import public_menu, biz_menu_create, biz_menu_update, biz_menu_delete
from booking.views.upload import upload_image
from booking.views import views_camera
from booking.views import mock_safie_views

urlpatterns = [
    path('admin/', admin.site.urls),

    # ── Auth ──────────────────────────────────────────────────────────────────
    path('api/auth/register/', register),
    path('api/auth/login/', login),
    path('api/auth/me/', me),
    path('api/auth/logout/', logout),
    path('api/auth/profile/', update_profile),
    path('api/users/me/', me),
    path('api/users/update/', update_profile),

    # ── Public restaurants ────────────────────────────────────────────────────
    path('api/restaurants/', list_restaurants),
    path('api/restaurants/create/', create_restaurant),
    path('api/restaurants/update/', update_restaurant),
    path('api/restaurants/upload-image/', upload_restaurant_image),
    path('api/restaurants/me/', get_my_restaurant),
    path('api/restaurants/<int:restaurant_id>/hours/', get_restaurant_hours),
    path('api/restaurants/<int:restaurant_id>/favorite/', favorite_restaurant),
    path('api/restaurants/<int:restaurant_id>/', get_restaurant),
    path('api/users/me/favorites/', my_favorites),

    # ── Business owner ────────────────────────────────────────────────────────
    path('api/biz/me/', biz_me),
    path('api/biz/bookings/', biz_bookings),
    path('api/biz/analytics/', biz_analytics),
    path('api/biz/layout/', biz_layout),
    path('api/biz/layout/save/', biz_layout_save),
    path('api/biz/camera/', biz_camera_get),
    path('api/biz/camera/save/', biz_camera_save),
    path('api/biz/detect-tables/', biz_detect_tables),
    path('api/biz/zone/delete/', biz_delete_zone),
    path('api/biz/autofill-zones/', biz_autofill_zones),
    path('api/biz/menu/create/', biz_menu_create),
    path('api/biz/menu/update/<int:item_id>/', biz_menu_update),
    path('api/biz/menu/<int:item_id>/', biz_menu_delete),

    # ── Bookings ──────────────────────────────────────────────────────────────
    path('api/bookings/my/', my_bookings),
    path('api/bookings/mine/', my_bookings),   # alias kept for backwards compat
    path('api/bookings/create/', create_booking),
    path('api/tables/<int:restaurant_id>/availability/', get_table_availability),
    path('api/bookings/<int:booking_id>/cancel/', cancel_booking),
    path('api/bookings/<int:booking_id>/mark-arrived/', mark_arrived_booking),
    path('api/bookings/<int:booking_id>/mark-completed/', mark_completed_booking),
    path('api/bookings/<int:booking_id>/approve/', approve_booking),
    path('api/bookings/<int:booking_id>/reject/', reject_booking),
    path('api/bookings/<int:restaurant_id>/', get_bookings),

    # ── Payments ──────────────────────────────────────────────────────────────
    path('api/payments/create/', create_payment),
    path('api/payments/<int:payment_id>/confirm/', confirm_payment),

    # ── Notifications ─────────────────────────────────────────────────────────
    path('api/notifications/', get_notifications),
    path('api/notifications/read/', read_notifications),

    # ── Layout ────────────────────────────────────────────────────────────────
    path('api/layout/save/', save_layout),
    path('api/layout/<int:restaurant_id>/', get_layout),

    # ── Monitor ───────────────────────────────────────────────────────────────
    path('api/monitor/<int:restaurant_id>/', get_monitor),

    # ── Detection ─────────────────────────────────────────────────────────────
    path('api/detection/save/', save_detection),
    path('api/detection/<int:restaurant_id>/occupancy/', update_occupancy),
    path('api/detection/<int:restaurant_id>/', get_detection),

    # ── Public Menu ───────────────────────────────────────────────────────────
    path('api/menu/<int:restaurant_id>/', public_menu),

    # ── Image Upload ──────────────────────────────────────────────────────────
    path('api/upload/image/', upload_image),

    # ── IMOU Camera ──────────────────────────────────────────────────────────
    path('api/camera/', include('booking.urls')),

    # ── Mock Safie camera (local simulation; 404 unless DEBUG + MOCK_SAFIE_ENABLED) ──
    path('api/mock-safie/devices/', mock_safie_views.list_devices),
    path('api/mock-safie/devices/<str:device_id>/', mock_safie_views.device_detail),
    path('api/mock-safie/devices/<str:device_id>/status/', mock_safie_views.device_status),
    path('api/mock-safie/devices/<str:device_id>/stream/', mock_safie_views.device_stream),
    path('api/mock-safie/devices/<str:device_id>/stream.mjpg', mock_safie_views.device_mjpeg),
    path('api/mock-safie/devices/<str:device_id>/snapshot.jpg', mock_safie_views.device_snapshot),
    path('api/mock-safie/devices/<str:device_id>/<str:action>/', mock_safie_views.device_action),
] + static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
