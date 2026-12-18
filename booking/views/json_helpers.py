import json
from pathlib import Path
from typing import Any, Dict
from django.conf import settings

DATA_DIR = Path(settings.BASE_DIR) / 'data'


def get_data_file(category: str, restaurant_id: str, default: Dict[str, Any]) -> Path:
    directory = DATA_DIR / category
    directory.mkdir(parents=True, exist_ok=True)
    file_path = directory / f'{restaurant_id}.json'
    if not file_path.exists():
        file_path.write_text(json.dumps(default, indent=2, ensure_ascii=False), encoding='utf-8')
    return file_path


def load_json_file(file_path: Path, default: Dict[str, Any]) -> Dict[str, Any]:
    if not file_path.exists():
        return default
    try:
        return json.loads(file_path.read_text(encoding='utf-8'))
    except json.JSONDecodeError:
        return default


def save_json_file(file_path: Path, data: Dict[str, Any]) -> None:
    file_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding='utf-8')


def normalize_layout(layout: Dict[str, Any]) -> Dict[str, Any]:
    tables = []
    for table in layout.get('tables', []):
        tables.append({
            'id': str(table.get('id', '')).strip() or 'T1',
            'name': str(table.get('name', '') or table.get('id', 'Table')).strip() or str(table.get('id', 'Table')),
            'seats': int(table.get('seats', 4)) if str(table.get('seats', '')).isdigit() else 4,
            'x': float(table.get('x', 0) or 0),
            'y': float(table.get('y', 0) or 0),
            'width': float(table.get('width', 72) or 72),
            'height': float(table.get('height', 72) or 72),
        })
    return {
        'restaurantId': str(layout.get('restaurantId', '')).strip(),
        'tables': tables,
    }


def normalize_detection(detection: Dict[str, Any]) -> Dict[str, Any]:
    zones = []
    for zone in detection.get('zones', []):
        zones.append({
            'tableId': str(zone.get('tableId', '')).strip(),
            'x': float(zone.get('x', 0) or 0),
            'y': float(zone.get('y', 0) or 0),
            'width': float(zone.get('width', 0) or 0),
            'height': float(zone.get('height', 0) or 0),
            'occupied': bool(zone.get('occupied', False)),
        })
    return {
        'restaurantId': str(detection.get('restaurantId', '')).strip(),
        'zones': zones,
    }
