import json
import logging

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt

from booking.models import Detection, DetectionZone, Restaurant, Table

logger = logging.getLogger(__name__)


def _parse_and_normalize_coords(
    t_data: dict,
    index: int,
    img_w: float,
    img_h: float,
) -> 'tuple[float, float, float, float] | str':
    """
    Parse x, y, width, height from a table payload entry and normalize to [0, 1].

    - If img_w > 1 or img_h > 1 the values are treated as pixels and divided by
      img_w / img_h respectively.
    - If img_w == 1 and img_h == 1 (default) the values are expected to already
      be normalized; they are only validated.
    - Returns (x, y, width, height) as floats in [0, 1] on success, or an error
      string on failure.
    """
    raw_values: dict[str, float] = {}
    errors = []

    for field in ('x', 'y', 'width', 'height'):
        raw = t_data.get(field)
        if raw is None:
            errors.append(f"'{field}' is missing")
            continue
        try:
            raw_values[field] = float(raw)
        except (TypeError, ValueError):
            errors.append(f"'{field}' must be a number, got {raw!r}")

    if errors:
        return f"Table {index}: " + "; ".join(errors)

    # Normalize pixel → [0, 1] when image dimensions are provided
    divisors = {'x': img_w, 'y': img_h, 'width': img_w, 'height': img_h}
    normalized: dict[str, float] = {}
    for field, divisor in divisors.items():
        normalized[field] = raw_values[field] / divisor if divisor > 1.0 else raw_values[field]

    # Clamp floating-point noise at the boundary (e.g. 1.0000001 → 1.0)
    for field in normalized:
        normalized[field] = max(0.0, min(1.0, normalized[field]))

    # Validate final normalized values
    for field in ('x', 'y', 'width', 'height'):
        v = normalized[field]
        if not (0.0 <= v <= 1.0):
            errors.append(f"'{field}' out of range after normalization: {v:.6f}")

    if normalized.get('width', 1) <= 0:
        errors.append(f"'width' must be > 0, got {normalized.get('width')}")
    if normalized.get('height', 1) <= 0:
        errors.append(f"'height' must be > 0, got {normalized.get('height')}")

    if errors:
        return f"Table {index}: " + "; ".join(errors)

    return normalized['x'], normalized['y'], normalized['width'], normalized['height']


@csrf_exempt
def get_layout(request, restaurant_id):
    """
    GET /api/layout/{restaurant_id}/
    Returns all tables for a specific restaurant. Uses DB integer PK as id.
    """
    if request.method != 'GET':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        restaurant = Restaurant.objects.get(id=restaurant_id)
        tables = Table.objects.filter(restaurant=restaurant).order_by('id')

        tables_list = []
        for table in tables:
            tables_list.append({
                'id': table.id,                          # INT primary key — the canonical identifier
                'name': table.name or 'Table',
                'seats': table.seats,
                'x': table.x,
                'y': table.y,
                'width': table.width,
                'height': table.height,
                'status': table.status,
            })

        logger.info('LAYOUT GET: restaurant=%s returned %s tables', restaurant_id, len(tables_list))
        return JsonResponse({'restaurantId': restaurant_id, 'tables': tables_list})
    except Restaurant.DoesNotExist:
        return JsonResponse({'error': f'Restaurant {restaurant_id} not found'}, status=404)
    except Exception as e:
        logger.exception('Error in get_layout restaurant=%s', restaurant_id)
        return JsonResponse({'error': str(e)}, status=500)


@csrf_exempt
def save_layout(request):
    """
    POST /api/layout/save/
    Replaces all tables for a restaurant with the provided list.

    Payload:
        restaurantId  – required
        tables        – list of table objects with x, y, width, height, name, seats
        imageWidth    – optional; pixel width of the reference image (default: 1)
        imageHeight   – optional; pixel height of the reference image (default: 1)

    Coordinates may be sent as pixels (imageWidth/imageHeight > 1) or already
    normalized (0–1). All values are stored as normalized floats.
    Returns newly created tables with their real DB integer IDs.
    Each table is guaranteed to have exactly one DetectionZone.
    """
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    try:
        data = json.loads(request.body)
        restaurant_id = data.get('restaurantId')
        tables_data = data.get('tables', [])

        # Image dimensions for pixel → normalized conversion.
        # Default to 1 so coords are treated as already normalized.
        try:
            img_w = float(data.get('imageWidth') or 1)
            img_h = float(data.get('imageHeight') or 1)
        except (TypeError, ValueError):
            return JsonResponse({'error': 'imageWidth and imageHeight must be numbers'}, status=400)

        if img_w <= 0 or img_h <= 0:
            return JsonResponse({'error': 'imageWidth and imageHeight must be > 0'}, status=400)

        if not restaurant_id:
            return JsonResponse({'error': 'restaurantId is required'}, status=400)

        try:
            restaurant = Restaurant.objects.get(id=restaurant_id)
        except Restaurant.DoesNotExist:
            return JsonResponse({'error': f'Restaurant {restaurant_id} not found'}, status=404)

        logger.debug('LAYOUT SAVE: raw payload restaurant=%s tables=%s', restaurant_id, tables_data)

        # ── 1. Validate + normalize all coordinates before touching the DB ────
        using_pixels = img_w > 1.0 or img_h > 1.0
        logger.info(
            'LAYOUT SAVE: coordinate mode=%s img_w=%s img_h=%s restaurant=%s',
            'pixels' if using_pixels else 'normalized', img_w, img_h, restaurant_id,
        )

        validated = []
        for i, t_data in enumerate(tables_data, 1):
            result = _parse_and_normalize_coords(t_data, i, img_w, img_h)
            if isinstance(result, str):
                logger.warning(
                    'LAYOUT SAVE: invalid payload restaurant=%s — %s | raw=%s',
                    restaurant_id, result, t_data,
                )
                return JsonResponse({'error': result}, status=400)
            validated.append((t_data, *result))

        # ── 2. Resolve which tables to keep, update, create, or delete ────────
        # The frontend sends positive IDs for existing tables and negative IDs
        # for new (unsaved) ones.  We update existing rows in-place so their
        # DetectionZone (camera drawing) links are preserved.
        submitted_ids = set()
        for t_data, *_ in validated:
            raw_id = t_data.get('id')
            if raw_id is not None and int(raw_id) > 0:
                submitted_ids.add(int(raw_id))

        # Tables in DB that are NOT in the submitted list should be removed.
        # Cascade delete will also remove their Detection + DetectionZone rows.
        existing_ids = set(
            Table.objects.filter(restaurant=restaurant).values_list('id', flat=True)
        )
        ids_to_delete = existing_ids - submitted_ids
        if ids_to_delete:
            Detection.objects.filter(restaurant=restaurant, table_id__in=ids_to_delete).delete()
            DetectionZone.objects.filter(restaurant=restaurant, table_id__in=ids_to_delete).delete()
            deleted_count = Table.objects.filter(restaurant=restaurant, id__in=ids_to_delete).delete()[0]
            logger.info(
                'LAYOUT SAVE: removed %s stale tables restaurant=%s ids=%s',
                deleted_count, restaurant_id, ids_to_delete,
            )

        # ── 3. Update existing tables / create new ones ───────────────────────
        # DetectionZone rows are intentionally NOT touched here — they are
        # managed exclusively by the camera-setup endpoint (biz_camera_save).
        saved = []
        for i, (t_data, x, y, width, height) in enumerate(validated, 1):
            raw_id = t_data.get('id')
            table_id = int(raw_id) if raw_id is not None else None

            if table_id and table_id > 0 and table_id in existing_ids:
                # Update existing row — preserves PK → DetectionZone intact
                Table.objects.filter(id=table_id, restaurant=restaurant).update(
                    name=t_data.get('name', f'Table {i}'),
                    seats=int(t_data.get('seats', 2)),
                    x=x, y=y, width=width, height=height,
                )
                table = Table.objects.get(id=table_id)
                logger.info('LAYOUT SAVE: updated table_id=%s coords=(%.4f,%.4f,%.4f,%.4f)', table_id, x, y, width, height)
            else:
                # Create new row
                table = Table.objects.create(
                    restaurant=restaurant,
                    name=t_data.get('name', f'Table {i}'),
                    seats=int(t_data.get('seats', 2)),
                    x=x, y=y, width=width, height=height,
                    status='available',
                )
                logger.info('LAYOUT SAVE: created table_id=%s coords=(%.4f,%.4f,%.4f,%.4f)', table.id, x, y, width, height)

            saved.append({
                'id': table.id,
                'name': table.name,
                'seats': table.seats,
                'x': table.x,
                'y': table.y,
                'width': table.width,
                'height': table.height,
                'status': table.status,
            })

        logger.info(
            'LAYOUT SAVE: complete restaurant=%s tables_saved=%s',
            restaurant_id, len(saved),
        )
        return JsonResponse({'status': 'success', 'restaurantId': restaurant_id, 'tables': saved})

    except json.JSONDecodeError:
        return JsonResponse({'error': 'Invalid JSON'}, status=400)
    except Exception as e:
        logger.exception('Error in save_layout restaurant=%s', data.get('restaurantId') if 'data' in dir() else '?')
        return JsonResponse({'error': str(e)}, status=500)
