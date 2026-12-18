import logging
import os
from datetime import datetime
from importlib import import_module

from django.utils import timezone

from booking.models import Detection, DetectionZone, Restaurant
from booking.services.imou_service import ImouService

logger = logging.getLogger(__name__)

PERSON_CLASS_ID = 0
DEFAULT_CONFIDENCE = 0.3  # Runtime person detection threshold (0.35–0.40 recommended for FYP accuracy)
ENABLE_PERSON_EVALUATION = os.getenv('ENABLE_PERSON_EVALUATION', '').lower() in {'1', 'true', 'yes', 'on'}

# COCO class IDs useful for table-area inference
_CHAIR_CLASS_ID = 56        # chair
_DINING_TABLE_CLASS_ID = 60  # dining table
_FURNITURE_CLASSES = {56, 57, 60}  # chair, couch, dining table

_model = None
_cv2_module = None
_np_module = None
_requests_module = None
_yolo_cls = None

_DETECTION_COOLDOWN_SECONDS = 10
_last_detection_run: dict[int, float] = {}

# ── Temporal smoothing state ──────────────────────────────────────────────────
# Keyed by (restaurant_id, table_id).
# 'occ_streak'  – consecutive frames where a person was detected in this zone
# 'miss_streak' – consecutive frames where no person was detected
# 'confirmed'   – the smoothed, DB-written state
_OCCUPY_THRESHOLD = 2   # frames needed to confirm occupied
_VACATE_THRESHOLD = 3   # frames needed to confirm empty
_smoothing: dict[tuple[int, int], dict] = {}


def _get_cv_stack():
    global _cv2_module, _np_module, _requests_module, _yolo_cls
    try:
        if _cv2_module is None:
            _cv2_module = import_module('cv2')
        if _np_module is None:
            _np_module = import_module('numpy')
        if _requests_module is None:
            _requests_module = import_module('requests')
        if _yolo_cls is None:
            _yolo_cls = import_module('ultralytics').YOLO
    except Exception:
        logger.exception('CV stack import failed. Please install numpy, opencv-python, and ultralytics.')
        return None, None, None, None

    return _cv2_module, _np_module, _requests_module, _yolo_cls


def _get_model():
    global _model
    _, _, _, yolo_cls = _get_cv_stack()
    if yolo_cls is None:
        return None
    if _model is None:
        logger.info('Loading YOLO model yolov8n.pt')
        _model = yolo_cls('yolov8n.pt')
    return _model


def _is_http_url(value: str) -> bool:
    return value.startswith('http://') or value.startswith('https://')


def _fetch_frame_from_image_url(url: str):
    cv2, np, requests, _ = _get_cv_stack()
    if cv2 is None or np is None or requests is None:
        logger.warning('OpenCV not available, cannot decode camera image URL')
        return None
    response = requests.get(url, timeout=10)
    response.raise_for_status()
    image_bytes = np.frombuffer(response.content, dtype=np.uint8)
    frame = cv2.imdecode(image_bytes, cv2.IMREAD_COLOR)
    return frame


def _fetch_frame_from_stream(stream_url: str):
    cv2, _, _, _ = _get_cv_stack()
    if cv2 is None:
        logger.warning('OpenCV not available, cannot read camera stream URL')
        return None
    capture = cv2.VideoCapture(stream_url)
    try:
        if not capture.isOpened():
            logger.warning('VideoCapture failed to open stream_url=%s', stream_url)
            return None

        ok, frame = capture.read()
        logger.info('Camera stream frame fetch result ok=%s', ok)
        if not ok:
            return None
        return frame
    finally:
        capture.release()


def fetch_camera_frame(camera_url: str):
    """
    Fetch a frame from either:
    - direct image URL
    - stream URL
    - Imou device ID
    """
    if not camera_url:
        logger.warning('Camera URL/device is empty')
        return None

    source = camera_url.strip()

    # Camera-provider routing (mock-safie:// and safie:// only). Existing HTTP and Imou
    # sources fall through to the original code below unchanged. Health is recorded so
    # the API can report "camera unavailable" instead of treating it as empty tables.
    from booking.services.camera_providers import (
        CameraUnavailable, camera_health, provider_for_source,
    )
    provider, provider_camera_id = provider_for_source(source)
    if provider is not None:
        try:
            result = provider.get_frame(provider_camera_id)
        except CameraUnavailable as exc:
            camera_health.record_failure(source, exc.reason)
            logger.warning('Camera provider=%s source=%s unavailable reason=%s', provider.name, source, exc.reason)
            return None
        frame = result['frame']
        camera_health.record_success(source, {k: v for k, v in result.items() if k != 'frame'})
        logger.info(
            'Frame fetched provider=%s source=%s shape=%s frame_index=%s video_pos_s=%s',
            provider.name, source, frame.shape, result.get('frame_index'), result.get('position_s'),
        )
        return frame

    try:
        from booking.services.camera_service import _default_camera_service

        frame = None
        if _is_http_url(source):
            frame = _default_camera_service.get_latest_frame(source)
        else:
            stream_url = ImouService.get_device_stream_url(source, protocol='hls')
            logger.info('Resolved Imou device stream for device_id=%s success=%s', source, bool(stream_url))
            if stream_url:
                frame = _default_camera_service.get_latest_frame(stream_url)

        if frame is None:
            logger.warning('Frame fetch returned empty frame source=%s', source)
            camera_health.record_failure(source, 'empty_frame')
            return None

        logger.info('Frame fetched successfully source=%s shape=%s', source, frame.shape)
        camera_health.record_success(source)
        return frame
    except Exception:
        logger.exception('Failed to fetch camera frame source=%s', source)
        camera_health.record_failure(source, 'exception')
        return None


# Minimum box dimensions as a fraction of frame size.  Anything smaller is
# likely a false positive (distant reflection, artefact, etc.).
_MIN_PERSON_BOX_W_FRAC = 0.015   # 1.5 % of frame width
_MIN_PERSON_BOX_H_FRAC = 0.030   # 3.0 % of frame height


def detect_people_with_details_in_frame(frame, conf_threshold: float = DEFAULT_CONFIDENCE) -> list[dict]:
    """Return accepted production-detector person boxes with metadata.

    Boxes are filtered by:
    - class == PERSON (0)
    - confidence >= conf_threshold  (enforced again explicitly)
    - minimum physical size to reject distant artefacts
    """
    model = _get_model()
    if model is None:
        logger.warning('YOLO model unavailable; skipping detection')
        return []
    results = model(frame, conf=conf_threshold, verbose=False)

    frame_h, frame_w = frame.shape[:2]
    min_box_w = _MIN_PERSON_BOX_W_FRAC * frame_w
    min_box_h = _MIN_PERSON_BOX_H_FRAC * frame_h

    detections = []
    all_classes = []
    skipped_small = 0
    skipped_conf = 0

    for result in results:
        boxes = getattr(result, 'boxes', None)
        if boxes is None:
            continue
        for box in boxes:
            class_id = int(box.cls[0])
            all_classes.append(class_id)
            if class_id != PERSON_CLASS_ID:
                continue
            conf = float(box.conf[0])
            if conf < conf_threshold:
                skipped_conf += 1
                continue
            x1, y1, x2, y2 = (float(v) for v in box.xyxy[0])
            box_w = x2 - x1
            box_h = y2 - y1
            if box_w < min_box_w or box_h < min_box_h:
                logger.debug(
                    'Skipping small person box w=%.1fpx h=%.1fpx min_w=%.1f min_h=%.1f',
                    box_w, box_h, min_box_w, min_box_h,
                )
                skipped_small += 1
                continue
            detections.append({
                'bbox': (x1, y1, x2, y2),
                'confidence': conf,
                'class_id': class_id,
                'class_name': 'person',
            })

    logger.info(
        'YOLO frame_size=(%s,%s) total_detections=%s persons_accepted=%s '
        'skipped_small=%s skipped_conf=%s all_classes=%s conf_threshold=%.2f',
        frame_w, frame_h, len(all_classes), len(detections),
        skipped_small, skipped_conf, all_classes, conf_threshold,
    )
    return detections


def detect_people_in_frame(frame, conf_threshold: float = DEFAULT_CONFIDENCE):
    """Return person bounding boxes as [x1,y1,x2,y2] in pixel coordinates."""
    return [
        list(detection['bbox'])
        for detection in detect_people_with_details_in_frame(frame, conf_threshold)
    ]


def annotate_person_evaluation_frame(frame, conf_threshold: float = DEFAULT_CONFIDENCE):
    """Annotate a frame using the exact production person-detection pipeline."""
    cv2, _, _, _ = _get_cv_stack()
    if cv2 is None:
        return None, []

    detections = detect_people_with_details_in_frame(frame, conf_threshold)
    annotated = frame.copy()
    for index, detection in enumerate(detections):
        x1, y1, x2, y2 = (int(value) for value in detection['bbox'])
        cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 255, 0), 2)
        cv2.putText(
            annotated,
            'Person {0} - {1:.2f}'.format(index, detection['confidence']),
            (x1, max(22, y1 - 8)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            (0, 255, 0),
            2,
            cv2.LINE_AA,
        )

    cv2.rectangle(annotated, (10, 10), (390, 50), (0, 0, 0), -1)
    cv2.putText(
        annotated,
        'PERSONS DETECTED: {0}'.format(len(detections)),
        (18, 39),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.8,
        (0, 255, 0),
        2,
        cv2.LINE_AA,
    )
    return annotated, detections





def map_people_to_zones(people_boxes: list[list[float]], zones: list[DetectionZone], frame_shape):
    """
    Assign each detected person to a detection zone using point-in-zone containment.

    Uses the person's *bottom-center* (foot position) in normalised [0,1]
    coordinates. A person is marked as occupying a table only if their foot
    position falls strictly within the zone's bounding box.
    
    This ensures saved table zones are the source of truth and prevents
    false assignments to incorrect tables.
    """
    frame_height, frame_width = frame_shape[:2]
    occupied_table_ids = set()

    for person_box in people_boxes:
        x1, y1, x2, y2 = person_box
        # Normalised foot position (bottom-center of bounding box)
        foot_x = (x1 + x2) / 2.0 / frame_width
        foot_y = y2 / frame_height

        # Check point-in-zone containment: foot must be strictly inside zone bounds
        for zone in zones:
            zx  = float(zone.x)
            zy  = float(zone.y)
            zw  = float(zone.width)
            zh  = float(zone.height)
            
            # Point-in-zone: check if foot falls within zone rectangle
            if zx <= foot_x <= zx + zw and zy <= foot_y <= zy + zh:
                occupied_table_ids.add(zone.table_id)
                logger.debug(
                    'Person foot (%.3f,%.3f) → inside zone table_id=%s bounds=(%.3f,%.3f,%.3f,%.3f)',
                    foot_x, foot_y, zone.table_id, zx, zy, zx + zw, zy + zh,
                )
                # Note: A person can theoretically be in multiple overlapping zones,
                # but this should not happen if zones are properly non-overlapping.
                break  # Assume zones are non-overlapping; assign to first match only

    logger.info(
        'Zone mapping persons=%s zones=%s matched_tables=%s frame_size=(%s,%s)',
        len(people_boxes), len(zones), len(occupied_table_ids),
        frame_width, frame_height,
    )
    return occupied_table_ids


def run_realtime_detection_for_restaurant(restaurant: Restaurant, conf_threshold: float = DEFAULT_CONFIDENCE):
    """
    Fetch frame -> YOLO person detection -> map centers into zones -> update DB.
    Returns occupied table ids detected by YOLO.
    """
    import time
    now_ts = time.monotonic()
    last_run = _last_detection_run.get(restaurant.id)
    if last_run is not None and (now_ts - last_run) < _DETECTION_COOLDOWN_SECONDS:
        logger.debug(
            'Skipping detection for restaurant_id=%s (cooldown, %.0fs remaining)',
            restaurant.id,
            _DETECTION_COOLDOWN_SECONDS - (now_ts - last_run),
        )
        return set()
    _last_detection_run[restaurant.id] = now_ts

    zones = list(DetectionZone.objects.filter(restaurant=restaurant).select_related('table'))
    if not zones:
        logger.info('No detection zones configured for restaurant_id=%s', restaurant.id)
        return set()

    frame = fetch_camera_frame(restaurant.camera_url or '')
    if frame is None:
        logger.warning('Skipping detection because frame is empty restaurant_id=%s', restaurant.id)
        return set()

    people = detect_people_in_frame(frame, conf_threshold=conf_threshold)
    raw_occupied_ids = map_people_to_zones(people, zones, frame.shape)

    now = timezone.now()
    confirmed_occupied_ids: set = set()

    for zone in zones:
        key = (restaurant.id, zone.table_id)

        if key not in _smoothing:
            # Seed streaks from DB so state survives process restarts and
            # manually-edited DB records.
            #
            # If the zone is confirmed occupied in DB → pre-fill occ_streak to
            # threshold so the confirmed state is honoured immediately without
            # requiring another full run of detections.
            db_occupied = bool(zone.is_occupied)
            _smoothing[key] = {
                'occ_streak': _OCCUPY_THRESHOLD if db_occupied else 0,
                'miss_streak': 0 if db_occupied else _VACATE_THRESHOLD,
                'confirmed': db_occupied,
            }
        else:
            # If the DB value was changed externally (manual override, admin
            # panel, etc.) while the server was running, resync in-memory state.
            state = _smoothing[key]
            db_occupied = bool(zone.is_occupied)
            if state['confirmed'] != db_occupied:
                logger.info(
                    'Smoothing state resynced from DB table_id=%s old_confirmed=%s db=%s',
                    zone.table_id, state['confirmed'], db_occupied,
                )
                state['confirmed'] = db_occupied
                state['occ_streak'] = _OCCUPY_THRESHOLD if db_occupied else 0
                state['miss_streak'] = 0 if db_occupied else _VACATE_THRESHOLD

        state = _smoothing[key]
        raw = zone.table_id in raw_occupied_ids

        if raw:
            state['occ_streak'] += 1
            state['miss_streak'] = 0
            if state['occ_streak'] >= _OCCUPY_THRESHOLD:
                state['confirmed'] = True
        else:
            state['miss_streak'] += 1
            state['occ_streak'] = 0
            if state['miss_streak'] >= _VACATE_THRESHOLD:
                state['confirmed'] = False

        smoothed = state['confirmed']
        if smoothed:
            confirmed_occupied_ids.add(zone.table_id)

        logger.debug(
            'Smoothing table_id=%s raw=%s occ_streak=%s miss_streak=%s confirmed=%s',
            zone.table_id, raw, state['occ_streak'], state['miss_streak'], smoothed,
        )

        # Only write to DB when the confirmed state actually changes
        if zone.is_occupied != smoothed:
            zone.is_occupied = smoothed
            zone.occupancy_last_updated = now
            zone.updated_at = now
            zone.save(update_fields=['is_occupied', 'occupancy_last_updated', 'updated_at'])
        else:
            zone.occupancy_last_updated = now
            zone.updated_at = now
            zone.save(update_fields=['occupancy_last_updated', 'updated_at'])

        Detection.objects.update_or_create(
            restaurant=restaurant,
            table=zone.table,
            defaults={'is_occupied': smoothed},
        )

    logger.info(
        'Realtime detection updated restaurant_id=%s persons=%s raw_occupied=%s confirmed_occupied=%s timestamp=%s',
        restaurant.id,
        len(people),
        len(raw_occupied_ids),
        len(confirmed_occupied_ids),
        datetime.utcnow().isoformat(),
    )

    return confirmed_occupied_ids


def detect_people(image_path):
    """Legacy helper retained for compatibility."""
    model = _get_model() 
    if model is None:
        logger.warning('YOLO model unavailable; legacy detection skipped')
        return []
    results = model(image_path, conf=DEFAULT_CONFIDENCE, verbose=False)
    people = []

    for result in results:
        boxes = getattr(result, 'boxes', None)
        if boxes is None:
            continue
        for box in boxes:
            if int(box.cls[0]) == PERSON_CLASS_ID:
                x1, y1, x2, y2 = box.xyxy[0]
                people.append([float(x1), float(y1), float(x2), float(y2)])

    return people


# ── Improved table-region detection ───────────────────────────────────────────

def _cluster_boxes(boxes: list[dict], distance_threshold: float = 0.22) -> list[list[dict]]:
    """
    Greedy single-linkage clustering of boxes by center distance (normalized).
    Boxes in each cluster are close enough to share a table area.
    """
    if not boxes:
        return []
    assigned = [False] * len(boxes)
    clusters: list[list[dict]] = []
    for i, b in enumerate(boxes):
        if assigned[i]:
            continue
        cluster = [b]
        assigned[i] = True
        ci = (b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
        for j, c in enumerate(boxes):
            if assigned[j]:
                continue
            cj = (c['x'] + c['width'] / 2, c['y'] + c['height'] / 2)
            dist = ((ci[0] - cj[0]) ** 2 + (ci[1] - cj[1]) ** 2) ** 0.5
            if dist < distance_threshold:
                cluster.append(c)
                assigned[j] = True
        clusters.append(cluster)
    return clusters


def detect_table_regions(frame, conf_threshold: float = 0.25) -> list[dict]:
    """
    Detect potential table regions in a frame.

    Strategy:
    1. Run YOLO at a lower confidence threshold, accepting dining tables (60)
       and chairs (56) — chairs cluster around tables.
    2. Dining table boxes are returned directly.
    3. Chair boxes are spatially clustered; each cluster's bounding box
       (with a small margin) becomes a candidate table region.
    4. Merge nearby candidates with NMS.

    Returns a list of normalized dicts:
      { x, y, width, height, confidence, method, classId }
    """
    model = _get_model()
    if model is None:
        return []

    results = model(frame, conf=conf_threshold, verbose=False)
    frame_h, frame_w = frame.shape[:2]

    table_boxes: list[dict] = []
    chair_boxes: list[dict] = []

    for result in results:
        boxes_obj = getattr(result, 'boxes', None)
        if boxes_obj is None:
            continue
        for box in boxes_obj:
            class_id = int(box.cls[0])
            conf = float(box.conf[0])
            x1, y1, x2, y2 = (float(v) for v in box.xyxy[0])
            norm = {
                'x': x1 / frame_w,
                'y': y1 / frame_h,
                'width': (x2 - x1) / frame_w,
                'height': (y2 - y1) / frame_h,
                'confidence': conf,
            }
            if class_id == _DINING_TABLE_CLASS_ID:
                table_boxes.append({**norm, 'method': 'direct', 'classId': class_id})
            elif class_id == _CHAIR_CLASS_ID:
                chair_boxes.append(norm)

    # Cluster chairs → infer table bounding boxes
    clusters = _cluster_boxes(chair_boxes, distance_threshold=0.22)
    for cluster in clusters:
        min_x = min(c['x'] for c in cluster)
        min_y = min(c['y'] for c in cluster)
        max_x = max(c['x'] + c['width'] for c in cluster)
        max_y = max(c['y'] + c['height'] for c in cluster)
        margin = 0.025
        avg_conf = sum(c['confidence'] for c in cluster) / len(cluster)
        table_boxes.append({
            'x': max(0.0, min_x - margin),
            'y': max(0.0, min_y - margin),
            'width': min(1.0, max_x - min_x + 2 * margin),
            'height': min(1.0, max_y - min_y + 2 * margin),
            'confidence': avg_conf,
            'method': 'chair_cluster',
            'classId': _CHAIR_CLASS_ID,
        })

    logger.info(
        'detect_table_regions frame=(%s,%s) direct=%s chair_clusters=%s total=%s conf=%.2f',
        frame_w, frame_h, len([b for b in table_boxes if b.get('method') == 'direct']),
        len(clusters), len(table_boxes), conf_threshold,
    )
    return table_boxes


def detect_rectangles_in_frame(frame) -> list[dict]:
    """
    OpenCV contour-based rectangle detection as fallback when YOLO finds nothing.

    Finds large, roughly rectangular regions in the image that could be
    table surfaces. Works well on overhead/bird's-eye camera views.

    Returns normalized dicts: { x, y, width, height, confidence, method, classId }
    """
    cv2, np, _, _ = _get_cv_stack()
    if cv2 is None or np is None:
        return []

    frame_h, frame_w = frame.shape[:2]
    min_area = 0.005 * frame_w * frame_h   # at least 0.5% of frame
    max_area = 0.4  * frame_w * frame_h    # at most 40% of frame

    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (7, 7), 0)
    edges = cv2.Canny(blurred, 40, 120)

    # Dilate edges slightly to close small gaps
    kernel = np.ones((3, 3), np.uint8)
    edges = cv2.dilate(edges, kernel, iterations=1)

    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    rects = []
    for cnt in contours:
        area = cv2.contourArea(cnt)
        if area < min_area or area > max_area:
            continue

        peri = cv2.arcLength(cnt, True)
        approx = cv2.approxPolyDP(cnt, 0.04 * peri, True)

        # Accept contours approximated as 4-6 sided polygons (roughly rectangular)
        if not (4 <= len(approx) <= 8):
            continue

        bx, by, bw, bh = cv2.boundingRect(cnt)
        # Filter out very thin slivers (aspect ratio guard)
        aspect = bw / bh if bh > 0 else 0
        if aspect < 0.25 or aspect > 6.0:
            continue

        # Solidity: filled area / bounding area  (tables should be relatively solid)
        solidity = area / (bw * bh) if bw * bh > 0 else 0
        if solidity < 0.4:
            continue

        rects.append({
            'x': bx / frame_w,
            'y': by / frame_h,
            'width': bw / frame_w,
            'height': bh / frame_h,
            'confidence': float(solidity),
            'method': 'contour',
            'classId': -1,
        })

    # Sort by area descending, keep top 20
    rects.sort(key=lambda r: r['width'] * r['height'], reverse=True)
    logger.info('detect_rectangles_in_frame found %s candidates', len(rects))
    return rects[:20]
