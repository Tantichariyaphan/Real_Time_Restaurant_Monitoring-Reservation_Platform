# 🗄️ MySQL Database Schema - Detailed Design

## Overview
Complete relational database design to replace JSON files. Supports multi-restaurant booking system with tables, customers, bookings, and CCTV detection zones.

---

## 📋 Tables Required

### 1. **restaurants** (Core)
```sql
CREATE TABLE restaurants (
  id VARCHAR(20) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  image VARCHAR(500),
  cuisine VARCHAR(100),
  rating DECIMAL(3, 2) DEFAULT 0.0,
  status ENUM('available', 'busy', 'full') DEFAULT 'available',
  waitTime INT DEFAULT 0,
  distance VARCHAR(20),
  crowdLevel ENUM('low', 'medium', 'high') DEFAULT 'low',
  address TEXT,
  phone VARCHAR(20),
  email VARCHAR(100),
  turnDurationMinutes INT DEFAULT 120,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  INDEX idx_status (status),
  INDEX idx_crowdLevel (crowdLevel)
);
```

**Sample Data:**
| id | name | cuisine | rating | status | turnDurationMinutes |
|----|------|---------|--------|--------|---------------------|
| r1 | Sakura Sushi Bar | Japanese | 4.8 | available | 120 |
| r2 | The Grind Coffee | Coffee & Brunch | 4.5 | busy | 120 |
| r3 | Spicy Wok | Thai | 4.2 | full | 120 |

---

### 2. **tables** (Floor Layout)
```sql
CREATE TABLE tables (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20) NOT NULL,
  tableCode VARCHAR(10) NOT NULL,  -- "T1", "T2", etc
  name VARCHAR(50),
  seats INT NOT NULL,
  x FLOAT NOT NULL,
  y FLOAT NOT NULL,
  width FLOAT NOT NULL DEFAULT 72.0,
  height FLOAT NOT NULL DEFAULT 72.0,
  zone VARCHAR(50),  -- "window", "quiet", "center", etc
  status ENUM('available', 'occupied', 'reserved', 'maintenance') DEFAULT 'available',
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  UNIQUE KEY unique_table (restaurantId, tableCode),
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_status (status),
  INDEX idx_zone (zone),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE CASCADE
);
```

**Sample Data:**
| id | restaurantId | tableCode | name | seats | x | y | zone | status |
|----|--------------|-----------|------|-------|------|------|--------|-----------|
| 1 | r1 | T1 | Table 1 | 2 | 154.3 | 84.4 | window | available |
| 2 | r1 | T2 | Table 2 | 4 | 154.0 | 179.3 | window | occupied |
| 3 | r1 | T3 | Table 3 | 4 | 153.6 | 271.9 | quiet | reserved |

---

### 3. **bookings** (Time-slot Reservations)
```sql
CREATE TABLE bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  bookingCode VARCHAR(20) UNIQUE NOT NULL,  -- "B1", "B2", etc
  restaurantId VARCHAR(20) NOT NULL,
  tableId INT NOT NULL,
  customerName VARCHAR(100) NOT NULL,
  customerPhone VARCHAR(20),
  customerEmail VARCHAR(100),
  
  -- TIME RANGE (replaces single "time" field)
  startTime DATETIME NOT NULL,
  endTime DATETIME NOT NULL,
  durationMinutes INT NOT NULL DEFAULT 120,
  
  -- Status tracking
  status ENUM('pending', 'confirmed', 'arrived', 'completed', 'cancelled') DEFAULT 'pending',
  guestCount INT,
  specialRequests TEXT,
  
  -- Audit
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_tableId (tableId),
  INDEX idx_status (status),
  INDEX idx_startTime (startTime),
  INDEX idx_timeRange (restaurantId, startTime, endTime),  -- For overlap detection
  INDEX idx_customerPhone (customerPhone),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE CASCADE,
  FOREIGN KEY (tableId) REFERENCES tables(id) ON DELETE CASCADE
);
```

**Sample Data:**
| id | bookingCode | restaurantId | tableId | customerName | startTime | endTime | status |
|----|-------------|--------------|---------|--------------|-----------|---------|--------|
| 1 | B1 | r1 | 1 | John Smith | 2026-04-19 18:00:00 | 2026-04-19 20:00:00 | confirmed |
| 2 | B2 | r1 | 2 | Sarah Jones | 2026-04-19 20:00:00 | 2026-04-19 22:00:00 | arrived |
| 3 | B3 | r1 | 3 | Mike Davis | 2026-04-20 19:00:00 | 2026-04-20 21:00:00 | pending |

---

### 4. **detection_zones** (CCTV Mapping)
```sql
CREATE TABLE detection_zones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20) NOT NULL,
  tableId INT NOT NULL,
  
  -- Zone coordinates on CCTV image
  x FLOAT NOT NULL,
  y FLOAT NOT NULL,
  width FLOAT NOT NULL,
  height FLOAT NOT NULL,
  
  -- Occupancy detection
  isOccupied BOOLEAN DEFAULT FALSE,
  occupancyLastUpdated TIMESTAMP,
  
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_tableId (tableId),
  INDEX idx_isOccupied (isOccupied),
  UNIQUE KEY unique_zone (restaurantId, tableId),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE CASCADE,
  FOREIGN KEY (tableId) REFERENCES tables(id) ON DELETE CASCADE
);
```

**Sample Data:**
| id | restaurantId | tableId | x | y | width | height | isOccupied |
|----|--------------|---------|------|------|-------|--------|-----------|
| 1 | r1 | 1 | 489.0 | 125.0 | 150.0 | 100.0 | false |
| 2 | r1 | 2 | 640.0 | 200.0 | 150.0 | 100.0 | true |

---

### 5. **customers** (Customer Profiles - Optional but Recommended)
```sql
CREATE TABLE customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  phone VARCHAR(20) UNIQUE,
  email VARCHAR(100) UNIQUE,
  firstName VARCHAR(50),
  lastName VARCHAR(50),
  totalBookings INT DEFAULT 0,
  totalNoShows INT DEFAULT 0,
  averageRating DECIMAL(3, 2),
  preferences TEXT,  -- JSON: dietary restrictions, allergies, seating preferences
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  INDEX idx_phone (phone),
  INDEX idx_email (email)
);
```

---

### 6. **users** (Admin/Staff)
```sql
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20),
  username VARCHAR(50) UNIQUE NOT NULL,
  email VARCHAR(100) UNIQUE NOT NULL,
  passwordHash VARCHAR(255) NOT NULL,
  role ENUM('owner', 'manager', 'staff', 'customer') DEFAULT 'staff',
  firstName VARCHAR(50),
  lastName VARCHAR(50),
  phone VARCHAR(20),
  isActive BOOLEAN DEFAULT TRUE,
  lastLoginAt TIMESTAMP,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_role (role),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE SET NULL
);
```

---

### 7. **restaurant_settings** (Configuration)
```sql
CREATE TABLE restaurant_settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20) UNIQUE NOT NULL,
  turnDurationMinutes INT DEFAULT 120,
  openingTime TIME DEFAULT '09:00:00',
  closingTime TIME DEFAULT '23:00:00',
  maxAdvanceBookingDays INT DEFAULT 30,
  minAdvanceBookingMinutes INT DEFAULT 30,
  requiresDeposit BOOLEAN DEFAULT FALSE,
  depositAmount DECIMAL(10, 2),
  cancellationPolicyMinutes INT DEFAULT 60,  -- 1 hour before booking
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE CASCADE
);
```

---

### 8. **audit_log** (Activity Tracking)
```sql
CREATE TABLE audit_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20),
  userId INT,
  action VARCHAR(50),  -- "CREATE_BOOKING", "CANCEL_BOOKING", "UPDATE_TABLE", etc
  tableName VARCHAR(50),
  recordId INT,
  oldValue JSON,
  newValue JSON,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_userId (userId),
  INDEX idx_action (action),
  INDEX idx_createdAt (createdAt),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE SET NULL,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE SET NULL
);
```

---

## 🔑 Key Relationships

```
restaurants (1)
  ├─ (1:N) → tables
  ├─ (1:N) → bookings
  ├─ (1:N) → detection_zones
  ├─ (1:N) → users
  ├─ (1:1) → restaurant_settings
  └─ (1:N) → audit_log

tables (1)
  ├─ (N:1) → restaurants
  ├─ (1:N) → bookings
  └─ (1:1) → detection_zones

bookings (N)
  ├─ (N:1) → restaurants
  ├─ (N:1) → tables
  └─ (N:1) → customers

users (1)
  └─ (N:1) → restaurants
```

---

## 📊 Complete SQL Setup Script

```sql
-- Create Database
CREATE DATABASE safie_ai_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE safie_ai_db;

-- 1. Restaurants
CREATE TABLE restaurants (
  id VARCHAR(20) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  image VARCHAR(500),
  cuisine VARCHAR(100),
  rating DECIMAL(3, 2) DEFAULT 0.0,
  status ENUM('available', 'busy', 'full') DEFAULT 'available',
  waitTime INT DEFAULT 0,
  distance VARCHAR(20),
  crowdLevel ENUM('low', 'medium', 'high') DEFAULT 'low',
  address TEXT,
  phone VARCHAR(20),
  email VARCHAR(100),
  turnDurationMinutes INT DEFAULT 120,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_status (status),
  INDEX idx_crowdLevel (crowdLevel)
);

-- 2. Tables
CREATE TABLE tables (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20) NOT NULL,
  tableCode VARCHAR(10) NOT NULL,
  name VARCHAR(50),
  seats INT NOT NULL,
  x FLOAT NOT NULL,
  y FLOAT NOT NULL,
  width FLOAT NOT NULL DEFAULT 72.0,
  height FLOAT NOT NULL DEFAULT 72.0,
  zone VARCHAR(50),
  status ENUM('available', 'occupied', 'reserved', 'maintenance') DEFAULT 'available',
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY unique_table (restaurantId, tableCode),
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_status (status),
  INDEX idx_zone (zone),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE CASCADE
);

-- 3. Bookings (WITH TIME RANGE!)
CREATE TABLE bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  bookingCode VARCHAR(20) UNIQUE NOT NULL,
  restaurantId VARCHAR(20) NOT NULL,
  tableId INT NOT NULL,
  customerName VARCHAR(100) NOT NULL,
  customerPhone VARCHAR(20),
  customerEmail VARCHAR(100),
  startTime DATETIME NOT NULL,
  endTime DATETIME NOT NULL,
  durationMinutes INT NOT NULL DEFAULT 120,
  status ENUM('pending', 'confirmed', 'arrived', 'completed', 'cancelled') DEFAULT 'pending',
  guestCount INT,
  specialRequests TEXT,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_tableId (tableId),
  INDEX idx_status (status),
  INDEX idx_startTime (startTime),
  INDEX idx_timeRange (restaurantId, startTime, endTime),
  INDEX idx_customerPhone (customerPhone),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE CASCADE,
  FOREIGN KEY (tableId) REFERENCES tables(id) ON DELETE CASCADE
);

-- 4. Detection Zones
CREATE TABLE detection_zones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20) NOT NULL,
  tableId INT NOT NULL,
  x FLOAT NOT NULL,
  y FLOAT NOT NULL,
  width FLOAT NOT NULL,
  height FLOAT NOT NULL,
  isOccupied BOOLEAN DEFAULT FALSE,
  occupancyLastUpdated TIMESTAMP,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_tableId (tableId),
  INDEX idx_isOccupied (isOccupied),
  UNIQUE KEY unique_zone (restaurantId, tableId),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE CASCADE,
  FOREIGN KEY (tableId) REFERENCES tables(id) ON DELETE CASCADE
);

-- 5. Customers
CREATE TABLE customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  phone VARCHAR(20) UNIQUE,
  email VARCHAR(100) UNIQUE,
  firstName VARCHAR(50),
  lastName VARCHAR(50),
  totalBookings INT DEFAULT 0,
  totalNoShows INT DEFAULT 0,
  averageRating DECIMAL(3, 2),
  preferences JSON,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_phone (phone),
  INDEX idx_email (email)
);

-- 6. Users
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20),
  username VARCHAR(50) UNIQUE NOT NULL,
  email VARCHAR(100) UNIQUE NOT NULL,
  passwordHash VARCHAR(255) NOT NULL,
  role ENUM('owner', 'manager', 'staff', 'customer') DEFAULT 'staff',
  firstName VARCHAR(50),
  lastName VARCHAR(50),
  phone VARCHAR(20),
  isActive BOOLEAN DEFAULT TRUE,
  lastLoginAt TIMESTAMP,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_role (role),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE SET NULL
);

-- 7. Restaurant Settings
CREATE TABLE restaurant_settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20) UNIQUE NOT NULL,
  turnDurationMinutes INT DEFAULT 120,
  openingTime TIME DEFAULT '09:00:00',
  closingTime TIME DEFAULT '23:00:00',
  maxAdvanceBookingDays INT DEFAULT 30,
  minAdvanceBookingMinutes INT DEFAULT 30,
  requiresDeposit BOOLEAN DEFAULT FALSE,
  depositAmount DECIMAL(10, 2),
  cancellationPolicyMinutes INT DEFAULT 60,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE CASCADE
);

-- 8. Audit Log
CREATE TABLE audit_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  restaurantId VARCHAR(20),
  userId INT,
  action VARCHAR(50),
  tableName VARCHAR(50),
  recordId INT,
  oldValue JSON,
  newValue JSON,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_restaurantId (restaurantId),
  INDEX idx_userId (userId),
  INDEX idx_action (action),
  INDEX idx_createdAt (createdAt),
  FOREIGN KEY (restaurantId) REFERENCES restaurants(id) ON DELETE SET NULL,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE SET NULL
);
```

---

## 📥 Sample Data Insert

```sql
-- Insert restaurants
INSERT INTO restaurants (id, name, cuisine, rating, status, crowdLevel, turnDurationMinutes)
VALUES 
  ('r1', 'Sakura Sushi Bar', 'Japanese', 4.8, 'available', 'low', 120),
  ('r2', 'The Grind Coffee', 'Coffee & Brunch', 4.5, 'busy', 'medium', 90),
  ('r3', 'Spicy Wok', 'Thai', 4.2, 'full', 'high', 120);

-- Insert tables for r1
INSERT INTO tables (restaurantId, tableCode, name, seats, x, y, width, height, zone, status)
VALUES
  ('r1', 'T1', 'Table 1', 2, 154.3, 84.4, 72, 72, 'window', 'available'),
  ('r1', 'T2', 'Table 2', 4, 154.0, 179.3, 72, 72, 'window', 'occupied'),
  ('r1', 'T3', 'Table 3', 4, 153.6, 271.9, 72, 72, 'quiet', 'reserved'),
  ('r1', 'T4', 'Table 4', 4, 200.0, 200.0, 72, 72, 'center', 'available'),
  ('r1', 'T5', 'Table 5', 6, 250.0, 250.0, 72, 72, 'center', 'available');

-- Insert bookings with TIME RANGE
INSERT INTO bookings (bookingCode, restaurantId, tableId, customerName, customerPhone, startTime, endTime, durationMinutes, status)
VALUES
  ('B1', 'r1', 1, 'John Smith', '+1234567890', '2026-04-19 18:00:00', '2026-04-19 20:00:00', 120, 'confirmed'),
  ('B2', 'r1', 2, 'Sarah Jones', '+9876543210', '2026-04-19 20:00:00', '2026-04-19 22:00:00', 120, 'arrived'),
  ('B3', 'r1', 3, 'Mike Davis', '+5555555555', '2026-04-20 19:00:00', '2026-04-20 21:00:00', 120, 'pending'),
  ('B4', 'r1', 4, 'Emma Wilson', '+4444444444', '2026-04-20 17:00:00', '2026-04-20 18:30:00', 90, 'confirmed');

-- Insert restaurant settings
INSERT INTO restaurant_settings (restaurantId, turnDurationMinutes, openingTime, closingTime, maxAdvanceBookingDays)
VALUES
  ('r1', 120, '09:00:00', '23:00:00', 30),
  ('r2', 90, '07:00:00', '20:00:00', 30),
  ('r3', 120, '11:00:00', '22:00:00', 30);
```

---

## 🔍 Key Queries

### Check Table Availability (TIME RANGE LOGIC)
```sql
-- Find available tables for a specific time slot
SELECT t.id, t.tableCode, t.name, t.seats
FROM tables t
LEFT JOIN bookings b ON t.id = b.tableId
WHERE t.restaurantId = 'r1'
  AND t.status = 'available'
  AND (
    b.id IS NULL
    OR NOT (
      b.startTime < '2026-04-19 19:00:00'
      AND b.endTime > '2026-04-19 17:00:00'
    )
  )
  AND t.tableCode NOT IN (
    SELECT DISTINCT tableCode
    FROM bookings b2
    JOIN tables t2 ON b2.tableId = t2.id
    WHERE b2.restaurantId = 'r1'
      AND b2.status IN ('confirmed', 'arrived')
      AND b2.startTime < '2026-04-19 19:00:00'
      AND b2.endTime > '2026-04-19 17:00:00'
  );
```

### Check for Overlapping Bookings
```sql
-- Detect overlap: check if new booking conflicts with existing ones
SELECT b.id, b.bookingCode, b.startTime, b.endTime
FROM bookings b
WHERE b.restaurantId = 'r1'
  AND b.tableId = 1
  AND b.status IN ('confirmed', 'arrived', 'pending')
  AND NOT (b.endTime <= '2026-04-19 17:00:00' OR b.startTime >= '2026-04-19 19:00:00');
  -- Returns rows where: new.start < old.end AND new.end > old.start
```

### Get Currently Occupied Tables
```sql
-- Show which tables are currently occupied
SELECT t.tableCode, t.name, b.customerName, b.startTime, b.endTime
FROM tables t
LEFT JOIN bookings b ON t.id = b.tableId
WHERE t.restaurantId = 'r1'
  AND b.status IN ('confirmed', 'arrived')
  AND NOW() BETWEEN b.startTime AND b.endTime;
```

---

## 🔄 Migration from JSON to MySQL

### Step 1: Create Tables (use script above)

### Step 2: Write Migration Script
```python
# migration.py
import json
import mysql.connector
from datetime import datetime, timedelta

def migrate_json_to_mysql():
    conn = mysql.connector.connect(
        host="localhost",
        user="root",
        password="your_password",
        database="safie_ai_db"
    )
    cursor = conn.cursor()
    
    # Read JSON files and insert into MySQL
    with open('data/bookings/r1.json') as f:
        bookings_data = json.load(f)
    
    for booking in bookings_data['bookings']:
        start_time = datetime.fromisoformat(booking['time'])
        end_time = start_time + timedelta(minutes=120)  # 2 hour default
        
        cursor.execute("""
            INSERT INTO bookings (bookingCode, restaurantId, tableId, customerName, 
                                 startTime, endTime, durationMinutes, status, createdAt)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (
            booking['id'],
            booking['restaurantId'],
            booking['tableId'],
            booking['customer'],
            start_time,
            end_time,
            120,
            booking.get('status', 'pending'),
            booking['createdAt']
        ))
    
    conn.commit()
    cursor.close()
    conn.close()
```

---

## ⚙️ Configuration Notes

### Connection Settings
```env
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_secure_password
DB_NAME=safie_ai_db
DB_POOL_SIZE=10
```

### Django Integration
```python
# settings.py
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.mysql',
        'NAME': 'safie_ai_db',
        'USER': 'root',
        'PASSWORD': 'your_secure_password',
        'HOST': 'localhost',
        'PORT': '3306',
        'OPTIONS': {
            'charset': 'utf8mb4',
            'init_command': "SET sql_mode='STRICT_TRANS_TABLES'"
        }
    }
}
```

---

## 📈 Performance Optimization

### Key Indexes
- `bookings.idx_timeRange` (restaurantId, startTime, endTime) - for overlap detection
- `bookings.idx_startTime` - for date range queries
- `tables.idx_status` - for quick availability checks
- `detection_zones.idx_isOccupied` - for occupancy queries

### Query Optimization Tips
1. Always use indexed columns in WHERE clauses
2. Use prepared statements to prevent SQL injection
3. Consider caching frequently accessed data (restaurant settings)
4. Archive old bookings periodically for performance

---

## 🔐 Security Recommendations

1. **User Authentication**
   - Hash all passwords with bcrypt or argon2
   - Use JWT tokens for API authentication

2. **Data Validation**
   - Validate all inputs on backend
   - Use parameterized queries to prevent SQL injection

3. **Access Control**
   - Implement role-based access (RBAC)
   - Use foreign keys to enforce referential integrity

4. **Sensitive Data**
   - Encrypt customer phone/email if required
   - Use SSL/TLS for database connections

---

## 📊 Data Volume Estimates

| Table | Records/Day | Records/Year | Storage |
|-------|------------|-------------|---------|
| bookings | 50-200 | 18,250-73,000 | ~50 MB |
| detection_zones | 100-500 updates | 36,500-182,500 | ~10 MB |
| audit_log | 200-1000 | 73,000-365,000 | ~100 MB |
| **Total** | - | - | **~300 MB/year** |

---

## ✅ Summary

This database design:
- ✅ Replaces all JSON files
- ✅ Supports time-range booking logic
- ✅ Enforces referential integrity
- ✅ Optimized with strategic indexes
- ✅ Scalable for multi-restaurant system
- ✅ Auditable with audit_log table
- ✅ Secure with proper relationships
