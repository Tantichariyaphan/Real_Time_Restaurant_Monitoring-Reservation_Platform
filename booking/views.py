from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
import json
import os

def get_tables(request):
    data = [
        {"id": 1, "name": "T1", "status": "available"},
        {"id": 2, "name": "T2", "status": "occupied"},
    ]
    return JsonResponse(data, safe=False)

@csrf_exempt
def save_layout(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    try:
        data = json.loads(request.body)
        restaurant_id = data.get('restaurantId')
        if not restaurant_id:
            return JsonResponse({'error': 'restaurantId required'}, status=400)
        layout_dir = os.path.join('data', 'layouts')
        os.makedirs(layout_dir, exist_ok=True)
        file_path = os.path.join(layout_dir, f'{restaurant_id}.json')
        with open(file_path, 'w') as f:
            json.dump(data, f)
        return JsonResponse({'status': 'saved'})
    except Exception as e:
        return JsonResponse({'error': str(e)}, status=500)

def load_layout(request, restaurant_id):
    try:
        file_path = os.path.join('data', 'layouts', f'{restaurant_id}.json')
        if not os.path.exists(file_path):
            return JsonResponse({'error': 'Layout not found'}, status=404)
        with open(file_path, 'r') as f:
            data = json.load(f)
        return JsonResponse(data)
    except Exception as e:
        return JsonResponse({'error': str(e)}, status=500)