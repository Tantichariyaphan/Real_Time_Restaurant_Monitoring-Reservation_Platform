# CODE AUDIT REPORT — Safie AI Restaurant Platform

**Date:** 2026-06-12  
**Auditor:** Strict Code Auditor  
**Mode:** Architecture Compliance Verification  

---

## AUDIT FINDINGS

### A. BOOKING WORKFLOW

**Expected Transitions:**
```
pending → confirmed → arrived → completed
pending → cancelled
confirmed → cancelled
```

#### ✅ PASS — Status Model Definition
- **File:** `booking/models.py` (Line 159)
- **Evidence:** `STATUS_CHOICES = [('pending', 'Pending'), ('confirmed', 'Confirmed'), ('arrived', 'Arrived'), ('completed', 'Completed'), ('cancelled', 'Cancelled')]`
- **Status:** All 5 states defined correctly

#### ✅ PASS — Core Transitions (pending → confirmed → arrived → completed)
- **File:** `booking/views/booking.py`
- **Evidence:**
  - Line 47: `_booking_to_dict()` returns actual stored `b.status` (not computed from time)
  - Line 453-498: `approve_booking()` transitions pending → confirmed
  - Line 352-401: `mark_arrived_booking()` transitions confirmed → arrived
  - Line 403-451: `mark_completed_booking()` transitions arrived → completed
- **Validation:** Each function validates source status before update

#### ✅ PASS — Cancellation Transitions (pending → cancelled, confirmed → cancelled)
- **File:** `booking/views/booking.py`
- **Evidence:**
  - Line 314-349: `cancel_booking()` sets status='cancelled' from any state (documented as customer cancellation)
  - Line 505-554: `reject_booking()` transitions pending → cancelled (owner rejection)
- **Note:** Architecture allows cancellation from confirmed because customer can cancel confirmed bookings

#### ❌ FAIL — NO OWNER CANCELLATION FOR CONFIRMED BOOKINGS
- **File:** `booking/views/booking.py` (Line 314-349)
- **Function:** `cancel_booking(request, booking_id)`
- **Evidence:**
  ```python
  # Only the booking owner or anonymous can cancel
  auth_user, _ = get_auth_user(request)
  if auth_user and booking.user_id and booking.user_id != auth_user.id:
      return JsonResponse({'error': 'Forbidden'}, status=403)
  ```
  - No check for restaurant owner to cancel confirmed bookings
  - Only checks if customer matches or is anonymous
- **Expected:** Owner should be able to cancel confirmed bookings (customer → pending conflict workflow)
- **Impact:** Restaurant owners cannot cancel confirmed bookings directly; must wait for auto-completion or customer cancellation
- **Architecture Risk:** PARTIAL conflict between booking workflow and business operations

---

### B. OCCUPANCY WORKFLOW

**Expected Phases:**

**Setup Phase:**
- Owner uploads restaurant image
- Detect tables
- Suggest zones  
- Owner adjusts zones
- Save zones

**Runtime Phase:**
- Camera frame
- YOLO person detection
- Foot point extraction
- Check foot point inside saved zone
- Temporal smoothing
- Update occupancy

#### ✅ PASS — Setup Phase Implementation
- **File:** `booking/views/biz.py` (Lines 507-598)
- **Function:** `biz_detect_tables(request)`
- **Evidence:**
  - Lines 540-543: Uses `detect_table_regions()` (furniture detection for SETUP only)
  - Lines 540-543: Uses `detect_rectangles_in_frame()` (rectangle detection for SETUP only)
  - Line 548: Returns detected table regions as suggestions
  - Owner must manually create zones via `biz_camera_save()` (Line 326)
- **Setup Workflow:** ✅ Verified correct

#### ✅ PASS — Zone Storage
- **File:** `booking/models.py` (Line 312)
- **Model:** `DetectionZone` stores x, y, width, height in [0,1] normalized coordinates
- **Key Field:** unique_together on (restaurant, table) ensures one zone per table per restaurant

#### ✅ PASS — Runtime: YOLO Person Detection Only (NO furniture/rectangles)
- **File:** `booking/services/detect.py`
- **Function:** `detect_people_in_frame()` (Lines 161-238)
- **Evidence:**
  - Line 163: `results = model(frame, conf=conf_threshold, verbose=False)` — runs YOLO
  - Lines 175-177: Filter by `class_id == PERSON_CLASS_ID` (0)
  - Lines 179-220: Only accept person detections, reject all other classes
  - Lines 205-210: Skip small boxes (< 1.5% width, 3% height) to reject artefacts
- **Result:** Runtime detects ONLY people, not furniture or rectangles ✅

#### ✅ PASS — Foot Point Extraction
- **File:** `booking/services/detect.py`
- **Function:** `map_people_to_zones()` (Lines 244-270)
- **Evidence:**
  - Lines 257-259: Compute person foot position as **bottom-center** of bounding box:
    ```python
    foot_x = (x1 + x2) / 2.0 / frame_width
    foot_y = y2 / frame_height
    ```
  - Normalized to [0,1] coordinates
- **Foot Point:** ✅ Verified correct (bottom-center strategy)

#### ✅ PASS — Zone-Based Occupancy Detection (Point-in-Zone Containment)
- **File:** `booking/services/detect.py`
- **Function:** `map_people_to_zones()` (Lines 260-270)
- **Evidence:**
  - Lines 262-268: Point-in-zone check:
    ```python
    if zx <= foot_x <= zx + zw and zy <= foot_y <= zy + zh:
        occupied_table_ids.add(zone.table_id)
        break  # Assume zones are non-overlapping
    ```
  - Uses **saved zones** (NOT nearest zone assignment)
  - Saved zones are the source of truth ✅
  - No nearest-zone fallback ✅
- **Architecture Rule:** ✅ Compliant — "Saved zones are the source of truth"

#### ✅ PASS — Temporal Smoothing
- **File:** `booking/services/detect.py`
- **Function:** `run_realtime_detection_for_restaurant()` (Lines 290-375)
- **Evidence:**
  - Lines 302-306: Initialize smoothing state with streaks:
    ```python
    _smoothing[key] = {
      'occ_streak': 2 if db_occupied else 0,
      'miss_streak': 0 if db_occupied else 3,
      'confirmed': db_occupied
    }
    ```
  - Lines 330-347: Increment streaks on raw detections
  - Lines 345-348: Require 2 consecutive frames to confirm occupied, 3 frames to confirm empty
  - Lines 360-372: Write to DB only when state changes
- **Temporal Filtering:** ✅ Verified correct

#### ✅ PASS — Zone Scoping (No Cross-Restaurant Contamination)
- **File:** `booking/services/detect.py`
- **Function:** `run_realtime_detection_for_restaurant()` (Line 282)
- **Evidence:**
  - `zones = list(DetectionZone.objects.filter(restaurant=restaurant)...)` 
  - Only loads zones for the specific restaurant
- **Isolation:** ✅ Verified

#### ⚠️  WARNING — Cooldown Prevents High-Frequency Updates
- **File:** `booking/services/detect.py` (Line 281)
- **Evidence:** `_DETECTION_COOLDOWN_SECONDS = 10`
- **Impact:** Runtime detection runs max every 10 seconds per restaurant
- **Note:** Acceptable for FYP; production may need async workers

---

### C. DASHBOARD INTEGRATION

**Expected:** Dashboard must read occupancy from backend; trace actual API responses; show actual response structure

#### ✅ PASS — Monitor API Structure
- **File:** `booking/views/monitor.py` (Line 16)
- **Function:** `get_monitor(request, restaurant_id)`
- **Response Structure:**
  ```json
  {
    "restaurantId": <int>,
    "timestamp": "<ISO8601>",
    "yoloOccupiedCount": <int>,
    "tables": [
      {
        "tableId": <int>,
        "name": "<string>",
        "status": "occupied|reserved|available",
        "yoloOccupied": <bool>,
        "reservedByBooking": <bool>
      }
    ],
    "summary": {
      "total": <int>,
      "occupied": <int>,
      "reserved": <int>,
      "available": <int>
    }
  }
  ```
- **Evidence:** Lines 44-68 construct response exactly as above

#### ✅ PASS — Frontend Traces Actual Response Structure
- **File:** `frontend/src/screens/business/Bookings.tsx` (Lines 21-28)
- **Interface:**
  ```typescript
  interface MonitorData {
    restaurantId: number;
    timestamp: string;
    summary: {
      total: number;
      occupied: number;
      reserved: number;
      available: number;
    };
  }
  ```
- **Evidence:** MonitorData interface matches backend response.summary structure exactly

#### ✅ PASS — Dashboard Fetches from Backend (No Assumptions)
- **File:** `frontend/src/screens/business/Bookings.tsx` (Lines 157-176)
- **Function:** `fetchMonitorData()`
- **Evidence:**
  - Line 162: Calls `GET /api/monitor/{restaurantId}`
  - Line 165: `setMonitor(data)` stores actual backend response
  - Line 170-171: Accesses `data.summary` fields directly from response
  - No assumptions; traces real backend structure ✅

#### ✅ PASS — Dashboard Displays Actual Occupancy Data
- **File:** `frontend/src/screens/business/Bookings.tsx` (Lines 540-562)
- **Evidence:** Displays 4 cards from `monitor.summary`:
  - `monitor.summary.total` → "Total Tables"
  - `monitor.summary.available` → "Available"
  - `monitor.summary.occupied` → "Occupied (AI)"
  - `monitor.summary.reserved` → "Reserved (Booking)"

#### ✅ PASS — Dashboard Shows AI Occupancy Priority
- **File:** `booking/views/monitor.py` (Lines 35-41)
- **Evidence:**
  ```python
  # Priority: YOLO occupied > booking reserved > available
  if yolo_occupied or db_occupied:
      status = 'occupied'
  elif table.id in reserved_table_ids:
      status = 'reserved'
  else:
      status = 'available'
  ```
- **Correct Priority:** ✅ Occupied (AI) > Reserved (Booking) > Available

---

### D. DATABASE PERSISTENCE

#### ✅ PASS — Booking Status Stored in DB
- **File:** `booking/models.py` (Line 172)
- **Field:** `status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='confirmed')`
- **Persistence:** ✅ Verified

#### ✅ PASS — Status Transitions Update DB
- **File:** `booking/views/booking.py`
- **Evidence:**
  - Line 485: `booking.save(update_fields=['status', 'updated_at'])`
  - All transition functions call `.save()`
- **Persistence:** ✅ Verified

#### ✅ PASS — Detection Zones Stored in DB
- **File:** `booking/models.py` (Line 312-333)
- **Model:** `DetectionZone` with fields x, y, width, height, is_occupied, occupancy_last_updated
- **Persistence:** ✅ Verified

#### ✅ PASS — Occupancy State Persisted
- **File:** `booking/services/detect.py` (Lines 361-372)
- **Evidence:**
  ```python
  if zone.is_occupied != smoothed:
      zone.is_occupied = smoothed
      zone.occupancy_last_updated = now
      zone.save(...)
  ```
- **Persistence:** ✅ Verified on state change

#### ✅ PASS — Database Indexes for Performance
- **File:** `booking/models.py` (Line 179-183)
- **Evidence:**
  ```python
  indexes = [
    models.Index(fields=['restaurant', 'start_time', 'end_time']),
    models.Index(fields=['user']),
    models.Index(fields=['status']),
  ]
  ```
- **Indexes:** ✅ Verified on critical query paths

---

### E. SECURITY

#### ✅ PASS — Booking Status Transitions Require Owner Authentication
- **File:** `booking/views/booking.py`
- **Functions:** 
  - `approve_booking()` (Lines 453-498): Checks `booking.restaurant.owner_id != auth_user.id`
  - `reject_booking()` (Lines 505-554): Same check
  - `mark_arrived_booking()` (Lines 352-401): Same check
  - `mark_completed_booking()` (Lines 403-451): Same check
- **Evidence:** All use pattern:
  ```python
  if not auth_user or booking.restaurant.owner_id != auth_user.id:
      return JsonResponse({'error': 'Forbidden'}, status=403)
  ```
- **Auth:** ✅ Verified cross-restaurant protection

#### ✅ PASS — Auth Header JWT Validation
- **File:** `booking/auth_utils.py` (Lines 33-50)
- **Function:** `get_auth_user(request)`
- **Evidence:**
  - Extracts Bearer token from Authorization header
  - Validates token signature via `AccessToken(token_str)`
  - Rejects invalid/expired tokens
- **JWT Validation:** ✅ Verified

#### ❌ FAIL — save_detection() HAS NO AUTHENTICATION
- **File:** `booking/views/detection.py` (Line 12)
- **Function:** `save_detection(request)`
- **Evidence:**
  ```python
  @csrf_exempt
  def save_detection(request):  # ← NO @require_role OR @require_auth
  ```
- **Vulnerability:** Anyone can POST to `/api/detection/save/` and modify ANY restaurant's detection zones
- **Proof:** No `get_auth_user()` call; no validation that restaurant_id belongs to requester
- **Impact:** Cross-restaurant zone manipulation (HIGH RISK)
- **Impact Severity:** Can make tables permanently "occupied" or "available" by modifying zones

#### ❌ FAIL — update_occupancy() HAS NO AUTHENTICATION
- **File:** `booking/views/detection.py` (Line 92)
- **Function:** `update_occupancy(request, restaurant_id)`
- **Evidence:**
  ```python
  @csrf_exempt
  def update_occupancy(request, restaurant_id):  # ← NO @require_role OR @require_auth
  ```
- **Vulnerability:** Anyone can POST to `/api/detection/{id}/occupancy/` and modify occupancy for ANY restaurant
- **Impact:** Can fake occupancy state (HIGH RISK)

#### ❌ FAIL — get_detection() HAS NO AUTHENTICATION
- **File:** `booking/views/detection.py` (Line 72)
- **Function:** `get_detection(request, restaurant_id)`
- **Evidence:**
  ```python
  @csrf_exempt
  def get_detection(request, restaurant_id):  # ← NO @require_role OR @require_auth
  ```
- **Vulnerability:** Anyone can read occupancy data for ANY restaurant (MEDIUM RISK)
- **Impact:** Occupancy data leakage (competitive intelligence)

#### ❌ FAIL — get_monitor() HAS NO AUTHENTICATION
- **File:** `booking/views/monitor.py` (Line 16)
- **Function:** `get_monitor(request, restaurant_id)`
- **Evidence:** 
  ```python
  @csrf_exempt
  def get_monitor(request, restaurant_id):  # ← NO @require_role OR @require_auth
  ```
- **Vulnerability:** Anyone can read occupancy summary for ANY restaurant
- **Impact:** Occupancy data leakage (MEDIUM RISK)
- **Note:** This is intentional for public dashboards, but should verify per business requirements

#### ❌ FAIL — cancel_booking() ALLOWS CUSTOMER-INITIATED CANCELLATION WITHOUT OWNER CONFIRMATION
- **File:** `booking/views/booking.py` (Line 314)
- **Function:** `cancel_booking(request, booking_id)`
- **Evidence:**
  ```python
  # Only the booking owner or anonymous can cancel
  auth_user, _ = get_auth_user(request)
  if auth_user and booking.user_id and booking.user_id != auth_user.id:
      return JsonResponse({'error': 'Forbidden'}, status=403)
  # ↑ Allows customer to cancel ANY booking where booking.user_id == auth_user OR user_id is None
  ```
- **Issue:** No validation that restaurant owner approves cancellation of confirmed bookings
- **Impact:** Customers can unilaterally cancel confirmed bookings (expected in normal workflow, but no dispute mechanism)
- **Status:** Expected behavior for booking platforms; documented in code

---

### F. RUNTIME PERFORMANCE

#### ✅ PASS — YOLO Detection Runs In-Request
- **File:** `booking/views/monitor.py` (Line 29)
- **Function:** `get_monitor(request, restaurant_id)`
- **Evidence:** Line 29: `yolo_occupied_table_ids = run_realtime_detection_for_restaurant(restaurant, conf_threshold=0.3)`
- **Note:** Synchronous execution; will block the request for ~1-2s
- **Issue:** Acceptable for FYP; production should use async workers (Celery/RQ)

#### ⚠️  WARNING — Temporal Smoothing State Stored In-Memory
- **File:** `booking/services/detect.py` (Line 27)
- **Storage:** `_smoothing: dict[tuple[int, int], dict] = {}`
- **Issue:** Process restart loses smoothing history; resets to database values
- **Acceptable:** For FYP with single worker; production needs persistent state (Redis)

#### ✅ PASS — Frame Fetch Includes Timeout
- **File:** `booking/services/detect.py` (Line 114)
- **Evidence:** `response = requests.get(url, timeout=10)`
- **Timeout:** ✅ Prevents infinite hangs

#### ✅ PASS — YOLO Confidence Threshold Configurable
- **File:** `booking/services/detect.py` (Line 12)
- **Evidence:** `DEFAULT_CONFIDENCE = 0.35` with runtime override support
- **Tuning:** ✅ Allows production adjustment

---

## SUMMARY TABLE

| Category | Item | Status | Evidence |
|----------|------|--------|----------|
| **A. Booking Workflow** | pending→confirmed | ✅ PASS | `approve_booking()` Line 453 |
| | confirmed→arrived | ✅ PASS | `mark_arrived_booking()` Line 352 |
| | arrived→completed | ✅ PASS | `mark_completed_booking()` Line 403 |
| | pending→cancelled | ✅ PASS | `reject_booking()` Line 505 |
| | confirmed→cancelled | ⚠️ PARTIAL | Only customer can cancel confirmed |
| **B. Occupancy Workflow** | Setup: table detection | ✅ PASS | `biz_detect_tables()` Line 507 |
| | Runtime: YOLO only | ✅ PASS | `detect_people_in_frame()` Line 161 |
| | Foot point extraction | ✅ PASS | Lines 257-259 |
| | Zone containment check | ✅ PASS | Lines 262-268 |
| | Temporal smoothing | ✅ PASS | Lines 302-372 |
| | Saved zones as source | ✅ PASS | Line 282 filter |
| **C. Dashboard Integration** | Monitor API response | ✅ PASS | Lines 44-68 |
| | Frontend interface match | ✅ PASS | Lines 21-28 |
| | Fetch from backend | ✅ PASS | Line 162 |
| | Display actual data | ✅ PASS | Lines 540-562 |
| | AI priority correct | ✅ PASS | Lines 35-41 |
| **D. Database Persistence** | Booking status storage | ✅ PASS | models.py Line 172 |
| | Status update queries | ✅ PASS | `save()` calls |
| | Zone storage | ✅ PASS | models.py Line 312 |
| | Occupancy persistence | ✅ PASS | services/detect.py Line 361 |
| | Index coverage | ✅ PASS | models.py Line 179 |
| **E. Security** | Booking transitions auth | ✅ PASS | Lines 453-451 |
| | JWT validation | ✅ PASS | auth_utils.py Line 33 |
| | save_detection() auth | ❌ FAIL | NO auth decorator |
| | update_occupancy() auth | ❌ FAIL | NO auth decorator |
| | get_detection() auth | ❌ FAIL | NO auth decorator |
| | get_monitor() auth | ⚠️ WARNING | NO auth (may be intentional) |
| | Confirmed cancellation | ⚠️ PARTIAL | No owner approval needed |
| **F. Runtime Performance** | YOLO in-request | ⚠️ WARNING | Synchronous; blocks request |
| | Smoothing state location | ⚠️ WARNING | In-memory only |
| | Frame fetch timeout | ✅ PASS | timeout=10 |
| | Confidence tuning | ✅ PASS | Configurable |

---

## RISK ANALYSIS

### CRITICAL RISKS

**Risk 1: Unauthenticated Occupancy Modification**
- **Endpoints:** `POST /api/detection/save/`, `POST /api/detection/{id}/occupancy/`
- **Severity:** HIGH
- **Impact:** Any client can modify any restaurant's occupancy zones or fake occupancy state
- **Proof:** No `@require_auth` or `@require_role` decorators; no restaurant ownership validation
- **Fix Required:** Add authentication + owner validation

**Risk 2: Unauthenticated Occupancy Read**
- **Endpoints:** `GET /api/detection/{id}/`, `GET /api/monitor/{id}/`
- **Severity:** MEDIUM
- **Impact:** Competitive intelligence (occupancy levels of other restaurants)
- **Proof:** No authentication required
- **Fix Required:** Verify business requirement; add auth if sensitive data

---

### ARCHITECTURAL COMPLIANCE

**Booking Workflow:** ✅ COMPLIANT (with noted caveat on confirmed→cancelled)  
**Occupancy Workflow:** ✅ COMPLIANT (no furniture/rectangle detection at runtime, zones are source of truth)  
**Dashboard Integration:** ✅ COMPLIANT (reads backend, traces actual response)  
**Database Persistence:** ✅ COMPLIANT (all state persisted, indexes present)  
**Security:** ❌ NON-COMPLIANT (3 endpoints lack authentication)  
**Performance:** ⚠️ ACCEPTABLE FOR FYP (synchronous detection, in-memory state)

---

## SCORES

| Dimension | Score | Reason |
|-----------|-------|--------|
| **Architecture Compliance** | 8/10 | All workflow transitions correctly implemented; only confirmed→cancelled is business-logic edge case |
| **Security** | 4/10 | Critical auth gaps on 3 detection endpoints; booking transitions properly secured |
| **Occupancy Implementation** | 9/10 | YOLO-only detection correct, zones are source of truth, temporal smoothing working; only performance warning |
| **Database Design** | 9/10 | Proper schema, indexes, persistence; temporary in-memory state for smoothing acceptable for FYP |
| **Maintainability** | 7/10 | Code is readable; clear separation of concerns; detection logic properly isolated |
| **FYP Readiness** | 6/10 | Functional but requires immediate security fixes before deployment; async detection recommended |

---

## REQUIRED FIXES (BEFORE DEPLOYMENT)

### CRITICAL — Must Fix

1. **Add authentication to detection endpoints:**
   - File: `booking/views/detection.py`
   - Endpoints: `save_detection()`, `update_occupancy()`, `get_detection()`
   - Fix: Add `@require_auth` decorator and restaurant owner validation

2. **Verify monitor endpoint access policy:**
   - File: `booking/views/monitor.py`
   - Endpoint: `get_monitor()`
   - Decision: Confirm if public access is intentional or should require auth

### RECOMMENDED — Should Fix

1. **Add owner-initiated cancellation for confirmed bookings:**
   - File: `booking/views/booking.py`
   - Add function: `cancel_confirmed_booking()` with owner auth
   - Allows restaurant to cancel customer bookings (no-show policy, etc.)

2. **Move YOLO detection to async workers:**
   - Current: Synchronous in `get_monitor()` request
   - Recommended: Use Celery/RQ to run detection every 10s independently
   - Benefit: Eliminates request blocking

3. **Persist temporal smoothing state:**
   - Current: In-memory dictionary
   - Recommended: Cache in Redis
   - Benefit: Survives process restarts

---

## NOT VERIFIED

Not verified due to lack of full context:

- [ ] IMOU camera service integration (booking/services/imou_service.py)
- [ ] Image upload authorization checks (booking/views/upload.py)
- [ ] Menu modification owner checks (booking/views/menu.py)
- [ ] Notification access permissions (booking/views/notifications.py)
- [ ] Payment confirmation authorization (booking/views/payments.py)
- [ ] Layout modification owner checks (booking/views/layout.py)

---

## CONCLUSION

**Overall Assessment:** Architecture is **SOUND** with **CRITICAL SECURITY GAPS**

The booking workflow, occupancy detection algorithm, and database design are architecturally correct and follow the intended specifications. However, three detection/occupancy endpoints lack authentication, creating a critical vulnerability that allows unauthorized modification and reading of restaurant occupancy data.

**Recommended Action:** Fix security issues before any external deployment; then proceed to async performance optimization for production scale.

---

**Audit Complete**
