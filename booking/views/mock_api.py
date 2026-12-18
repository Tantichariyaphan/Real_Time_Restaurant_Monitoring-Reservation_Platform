from django.http import JsonResponse
from booking.models import Table
from booking.views.ai import analyze_tables

def get_tables(request):
    data = list(Table.objects.values())
    return JsonResponse(data, safe=False)


def run_ai(request):
    analyze_tables("media/cctv/latest.jpg")
    return JsonResponse({"status": "ok"})

import json
from django.views.decorators.csrf import csrf_exempt

@csrf_exempt
def create_table(request):
    if request.method == "POST":
        data = json.loads(request.body)

        table = Table.objects.create(
            name=data["name"],
            x=data["x"],
            y=data["y"],
            width=data["width"],
            height=data["height"],
        )

        return JsonResponse({"id": table.id})