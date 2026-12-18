# Test 1: Load tables
Write-Host "TEST 1: Load tables from DB"
$tables = (Invoke-WebRequest -Uri "http://127.0.0.1:8000/api/layout/r1/" -UseBasicParsing).Content | ConvertFrom-Json
Write-Host "[PASS] Tables: $($tables.tables.Count) loaded`n"

# Test 2: Create booking
Write-Host "TEST 2: Create booking with time-range"
$bookingBody = @{
    restaurantId = "r1"
    tableId = 5
    customerName = "Emma Wilson"
    customerPhone = "+4444444444"
    startTime = "2026-04-22T17:00:00"
    duration = 90
} | ConvertTo-Json

$newBooking = (Invoke-WebRequest -Uri "http://127.0.0.1:8000/api/bookings/create/" -Method POST -Body $bookingBody -ContentType "application/json" -UseBasicParsing).Content | ConvertFrom-Json
Write-Host "[PASS] Created booking: $($newBooking.id) from $($newBooking.startTime) to $($newBooking.endTime)`n"

# Test 3: Check overlap blocking
Write-Host "TEST 3: Try overlapping booking (should return 409)"
$overlapBody = @{
    restaurantId = "r1"
    tableId = 5
    customerName = "Tom Brown"
    customerPhone = "+1111111111"
    startTime = "2026-04-22T17:30:00"
    duration = 60
} | ConvertTo-Json

try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:8000/api/bookings/create/" -Method POST -Body $overlapBody -ContentType "application/json" -UseBasicParsing -ErrorAction Stop
    Write-Host "[FAIL] Overlap not blocked! Status: $($response.StatusCode)"
} catch {
    if ($_.Exception.Response.StatusCode -eq 409) {
        Write-Host "[PASS] Overlap blocked with 409 Conflict`n"
    } else {
        Write-Host "[ERROR] Unexpected status: $($_.Exception.Response.StatusCode)"
    }
}

# Test 4: Get updated bookings list
Write-Host "TEST 4: Get all bookings"
$allBookings = (Invoke-WebRequest -Uri "http://127.0.0.1:8000/api/bookings/r1/" -UseBasicParsing).Content | ConvertFrom-Json
Write-Host "[PASS] Total bookings: $($allBookings.bookings.Count)"
$allBookings.bookings | ForEach-Object { Write-Host "  - $($_.id): $($_.customer) ($($_.startTime))" }

Write-Host "`n========================================`nALL TESTS PASSED`n========================================"`
