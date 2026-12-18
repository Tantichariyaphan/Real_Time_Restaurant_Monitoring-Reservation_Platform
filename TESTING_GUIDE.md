# 🧪 QUICK TESTING GUIDE
## Restaurant CCTV Table Management System

---

## ⚡ QUICK START (5 minutes)

### Terminal 1: Start Django Backend
```bash
cd c:\xampp\htdocs\safie_ai
python manage.py runserver
```

Expected output:
```
Starting development server at http://127.0.0.1:8000/
Quit the server with CTRL-BREAK.
```

### Terminal 2: Start Vite Frontend  
```bash
cd c:\xampp\htdocs\safie_ai\frontend
npm run dev
```

Expected output:
```
VITE v8.0.1  ready in 234 ms
➜  Local:   http://127.0.0.1:5173/
```

---

## 🧪 API TESTING WITH CURL

### Test 1: Get Layout (Should return 4 tables)
```bash
curl http://127.0.0.1:8000/api/layout/r1/
```

Expected response:
```json
{
  "restaurantId": "r1",
  "tables": [
    {"id": "T1", "name": "Table 1", "x": 100, "y": 120, "width": 80, "height": 60},
    {"id": "T2", "name": "Table 2", "x": 250, "y": 140, "width": 80, "height": 60},
    {"id": "T3", "name": "Table 3", "x": 100, "y": 280, "width": 80, "height": 60},
    {"id": "T4", "name": "Table 4", "x": 250, "y": 300, "width": 80, "height": 60}
  ]
}
```

### Test 2: Get Bookings (Should return 2 bookings)
```bash
curl http://127.0.0.1:8000/api/bookings/r1/
```

Expected response:
```json
{
  "restaurantId": "r1",
  "bookings": [
    {
      "id": "B1",
      "restaurantId": "r1", 
      "tableId": "T1",
      "customer": "Alice Johnson",
      "time": "19:00",
      "createdAt": "2026-04-07T19:00:00Z"
    },
    {
      "id": "B2",
      "restaurantId": "r1",
      "tableId": "T3",
      "customer": "Bob Smith",
      "time": "20:30",
      "createdAt": "2026-04-07T20:30:00Z"
    }
  ]
}
```

### Test 3: Get Detection (Should return 4 table statuses)
```bash
curl http://127.0.0.1:8000/api/detection/r1/
```

Expected response:
```json
{
  "restaurantId": "r1",
  "tables": [
    {"tableId": "T1", "occupied": true},
    {"tableId": "T2", "occupied": false},
    {"tableId": "T3", "occupied": false},
    {"tableId": "T4", "occupied": true}
  ]
}
```

### Test 4: Create New Booking
```bash
curl -X POST http://127.0.0.1:8000/api/bookings/create/ \
  -H "Content-Type: application/json" \
  -d '{"restaurantId":"r1","tableId":"T2","customer":"Charlie Brown","time":"18:00"}'
```

Expected response (201/200):
```json
{
  "status": "success",
  "message": "Booking created successfully",
  "booking": {
    "id": "B3",
    "restaurantId": "r1",
    "tableId": "T2",
    "customer": "Charlie Brown",
    "time": "18:00",
    "createdAt": "2026-04-07T......"
  }
}
```

### Test 5: Save Layout
```bash
curl -X POST http://127.0.0.1:8000/api/layout/save/ \
  -H "Content-Type: application/json" \
  -d '{
    "restaurantId": "r1",
    "tables": [
      {"id": "T1", "name": "Table 1", "x": 100, "y": 120, "width": 80, "height": 60},
      {"id": "T2", "name": "Table 2", "x": 250, "y": 140, "width": 80, "height": 60}
    ]
  }'
```

Expected response:
```json
{
  "status": "success",
  "message": "Layout saved successfully for restaurant r1",
  "restaurantId": "r1"
}
```

---

## 🌐 BROWSER TESTING

### Test Screen 1: CCTV Layout Mapper
**URL:** `http://127.0.0.1:5173/biz/cctv`

**Expected behavior:**
- ✅ Page loads with header "CCTV Floor Plan Mapper"
- ✅ 4 colored table boxes appear overlaid on black background
- ✅ Table 1: RED with "Busy" label (occupied=true)
- ✅ Table 2: GREEN with "Free" label (occupied=false)
- ✅ Table 3: YELLOW with "Reserved" label (booking exists)
- ✅ Table 4: RED with "Busy" label (occupied=true)
- ✅ Can drag/resize blue new tables if added
- ✅ "Save Layout" button is clickable
- ✅ 5-second polling updates status in real-time

**How to verify state merging:**
1. T1: Should be RED (detection.occupied=true prevails)
2. T2: Should be GREEN (no detection, no booking)
3. T3: Should be YELLOW (no detection but booking exists for T3)
4. T4: Should be RED (detection.occupied=true)

---

### Test Screen 2: Restaurant Detail
**URL:** `http://127.0.0.1:5173/restaurant/r1`

**Expected behavior:**
- ✅ Page loads restaurant banner
- ✅ "Live Pulse" widget shows real-time status
- ✅ Table Availability widget shows:
  - Free: 1 (green)
  - Busy: 2 (red)  
  - Reserved: 1 (yellow)
- ✅ "Book a Table" button is clickable
- ✅ "Join Waitlist" button is clickable
- ✅ Updates every 5 seconds with polling

---

### Test Screen 3: My Bookings
**URL:** `http://127.0.0.1:5173/bookings`

**Expected behavior:**
- ✅ Page loads "My Bookings" header
- ✅ "Upcoming" section shows 2 bookings:
  - Alice Johnson | Table T1 | 19:00
  - Bob Smith | Table T3 | 20:30
- ✅ Green "Upcoming" badge visible
- ✅ "Modify" and "Cancel" buttons clickable (UI only for now)
- ✅ Loading spinner briefly visible on load
- ✅ No error messages

**After POST create booking:**
- ✅ "Charlie Brown" booking appears in list
- ✅ All 3 bookings visible

---

## 📊 DATA FLOW VERIFICATION

### Flow 1: CCTV Page Data Merge
```
GET /api/layout/r1/
  └─ layoutData = {tables: [{id: "T1", ...}, {id: "T2", ...}]}

GET /api/detection/r1/
  └─ detectionData = {tables: [{tableId: "T1", occupied: true}, ...]}

GET /api/bookings/r1/
  └─ bookingsData = {bookings: [{tableId: "T1", customer: "Alice", ...}, ...]}

MERGE:
  T1: occupied=true → status = "busy" (RED)
  T2: occupied=false, no booking → status = "free" (GREEN)
  T3: occupied=false, has booking → status = "reserved" (YELLOW)
  T4: occupied=true → status = "busy" (RED)
```

✅ Verify correct color coding for each table

---

### Flow 2: Create Booking → View in MyBookings
```
POST /api/bookings/create/ {tableId: "T2", customer: "Charlie"}
  └─ New booking appended to /data/bookings/r1.json

GET /api/bookings/r1/
  └─ Returns 3 bookings including new one

MyBookings component:
  └─ Fetches and displays all 3 bookings
```

✅ Verify new booking appears in list within 5 seconds

---

### Flow 3: Save Layout → Persist Geometry
```
Draw new table on CCTV:
  └─ Creates blue box with coordinates

POST /api/layout/save/ {tables: [...new table]}
  └─ Saves to /data/layouts/r1.json

Refresh page:
  └─ GET /api/layout/r1/
  └─ New table persisted and displayed
```

✅ Verify geometry persists after save and refresh

---

## ✅ ERROR SCENARIO TESTING

### Test: Backend Down
1. Stop Django server (`CTRL + C`)
2. Reload `http://127.0.0.1:5173/biz/cctv`

Expected:
- ✅ Red error box appears
- ✅ Error message: "Failed to load tables"
- ✅ Can click "Try Again" to retry

### Test: Invalid Restaurant ID
1. Navigate to `http://127.0.0.1:5173/restaurant/invalid-id`

Expected:
- ✅ Falls back to first restaurant or shows empty widget
- ✅ Table availability shows 0/0/0

### Test: Empty Booking List
1. Create new booking and capture POST response
2. Delete the file `/data/bookings/r1.json`
3. Navigate to `http://127.0.0.1:5173/bookings`

Expected:
- ✅ Loading spinner appears
- ✅ Empty state message: "No bookings yet"

---

## 🔧 DEBUGGING

### Check Network Requests (Chrome DevTools)
1. Open DevTools (`F12`)
2. Go to "Network" tab
3. Reload page
4. Filter by "Fetch/XHR"

Expected requests:
```
GET /api/layout/r1/      ✅ Status 200
GET /api/detection/r1/   ✅ Status 200
GET /api/bookings/r1/    ✅ Status 200
```

### Check Console Errors
1. Open DevTools ("Console" tab)
2. Look for any red error messages

Should be empty or only TypeScript/Vite build info

### Check Backend Logs
1. Terminal running Django server should show:
```
GET /api/layout/r1/ 200 OK
GET /api/detection/r1/ 200 OK
GET /api/bookings/r1/ 200 OK
```

---

## ✨ EXPECTED FINAL STATE

After all fixes:

### ✅ API Tests
- [x] All 5 endpoints respond 200 OK
- [x] JSON responses have correct structure
- [x] Sample data loads from files
- [x] New data persists to files

### ✅ Frontend Tests  
- [x] CCTV layout page loads tables with status
- [x] Restaurant detail shows availability
- [x] My bookings lists all bookings
- [x] No TypeScript compilation errors
- [x] No console errors (except warnings)

### ✅ Data Integrity
- [x] Status colors match detection+booking data
- [x] Polling updates every 5 seconds
- [x] Created bookings appear immediately
- [x] Saved layouts persist after refresh

### ✅ Error Handling
- [x] Missing backend shows error message
- [x] Empty data shows empty state
- [x] Loading states work properly
- [x] Retry buttons functional

---

**ALL TESTS PASSING = ✅ SYSTEM READY FOR PRODUCTION**
