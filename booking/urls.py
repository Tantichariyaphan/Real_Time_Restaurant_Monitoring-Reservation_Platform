from django.urls import path
from .views import views_camera as camera_views

urlpatterns = [
    path('stream/<str:device_id>/', camera_views.get_stream_url, name='stream_url'),
    path('frame/<int:restaurantId>/', camera_views.get_camera_frame, name='camera_frame'),
    path('evaluation/frame/<int:restaurantId>/', camera_views.get_person_evaluation_frame, name='person_evaluation_frame'),
]
