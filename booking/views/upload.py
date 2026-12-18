"""
Image upload endpoint:
  POST /api/upload/image/   → requires JWT auth (any role)
  Returns: { url: "/media/menu/<filename>" }
"""
import os
import uuid
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.conf import settings
from booking.auth_utils import require_auth

ALLOWED_TYPES = {'image/jpeg', 'image/png', 'image/webp', 'image/gif'}
MAX_SIZE_MB = 5


@csrf_exempt
@require_auth
def upload_image(request):
    """POST /api/upload/image/ — save uploaded image to media/menu/."""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    image_file = request.FILES.get('image')
    if not image_file:
        return JsonResponse({'error': 'No image file provided'}, status=400)

    if image_file.content_type not in ALLOWED_TYPES:
        return JsonResponse({'error': 'Unsupported file type'}, status=400)

    if image_file.size > MAX_SIZE_MB * 1024 * 1024:
        return JsonResponse({'error': f'File too large (max {MAX_SIZE_MB}MB)'}, status=400)

    # Build safe filename
    ext_map = {
        'image/jpeg': '.jpg',
        'image/png': '.png',
        'image/webp': '.webp',
        'image/gif': '.gif',
    }
    ext = ext_map.get(image_file.content_type, '.jpg')
    filename = f"{uuid.uuid4().hex}{ext}"

    # Ensure upload dir exists
    upload_dir = os.path.join(settings.MEDIA_ROOT, 'menu')
    os.makedirs(upload_dir, exist_ok=True)

    filepath = os.path.join(upload_dir, filename)
    with open(filepath, 'wb') as f:
        for chunk in image_file.chunks():
            f.write(chunk)

    url = f"{settings.MEDIA_URL}menu/{filename}"
    return JsonResponse({'url': url}, status=201)
