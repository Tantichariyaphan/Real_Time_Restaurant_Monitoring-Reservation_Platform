#!/usr/bin/env python
"""
🚀 SAFIE AI - MySQL Database Setup Script
Converts project from JSON to MySQL database
"""

import os
import sys
import django

# Set up Django
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'safie_ai.settings')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

django.setup()

from django.core.management import call_command
from booking.models import Restaurant, Table, Booking, DetectionZone, RestaurantSettings
from datetime import datetime, timedelta
from django.utils import timezone


def main():
    print("=" * 70)
    print("🚀 SAFIE AI - MySQL Setup")
    print("=" * 70)

    # Step 1: Run migrations
    print("\n📦 Step 1: Running migrations...")
    try:
        call_command('makemigrations', 'booking')
        call_command('migrate')
        print("✓ Migrations completed")
    except Exception as e:
        print(f"✗ Migration error: {e}")
        return False

    # Step 2: Create sample restaurants
    print("\n🏢 Step 2: Creating sample restaurants...")
    restaurants_data = [
        {
            'id': 'r1',
            'name': 'Sakura Sushi Bar',
            'cuisine': 'Japanese',
            'rating': 4.8,
            'turn_duration_minutes': 120
        },
        {
            'id': 'r2',
            'name': 'The Grind Coffee',
            'cuisine': 'Coffee & Brunch',
            'rating': 4.5,
            'turn_duration_minutes': 90
        },
        {
            'id': 'r3',
            'name': 'Spicy Wok',
            'cuisine': 'Thai',
            'rating': 4.2,
            'turn_duration_minutes': 120
        }
    ]

    for rest_data in restaurants_data:
        restaurant, created = Restaurant.objects.get_or_create(
            id=rest_data['id'],
            defaults={
                'name': rest_data['name'],
                'cuisine': rest_data['cuisine'],
                'rating': rest_data['rating'],
                'turn_duration_minutes': rest_data['turn_duration_minutes'],
                'crowd_level': 'low'
            }
        )
        action = "✓ Created" if created else "- Exists:"
        print(f"{action} {rest_data['name']}")

        # Create restaurant settings
        RestaurantSettings.objects.get_or_create(
            restaurant=restaurant,
            defaults={
                'turn_duration_minutes': rest_data['turn_duration_minutes'],
            }
        )

    # Step 3: Create tables
    print("\n📊 Step 3: Creating tables...")
    r1 = Restaurant.objects.get(id='r1')
    tables_data = [
        {'code': 'T1', 'name': 'Table 1', 'seats': 2, 'x': 154.3, 'y': 84.4},
        {'code': 'T2', 'name': 'Table 2', 'seats': 4, 'x': 154.0, 'y': 179.3},
        {'code': 'T3', 'name': 'Table 3', 'seats': 4, 'x': 153.6, 'y': 271.9},
        {'code': 'T4', 'name': 'Table 4', 'seats': 4, 'x': 200.0, 'y': 200.0},
        {'code': 'T5', 'name': 'Table 5', 'seats': 6, 'x': 250.0, 'y': 250.0},
    ]

    for table_data in tables_data:
        table, created = Table.objects.get_or_create(
            restaurant=r1,
            table_code=table_data['code'],
            defaults={
                'name': table_data['name'],
                'seats': table_data['seats'],
                'x': table_data['x'],
                'y': table_data['y'],
                'width': 72.0,
                'height': 72.0,
            }
        )
        action = "✓ Created" if created else "- Exists:"
        print(f"{action} {table_data['code']}: {table_data['name']}")

        # Create detection zones
        DetectionZone.objects.get_or_create(
            restaurant=r1,
            table=table,
            defaults={
                'x': table_data['x'],
                'y': table_data['y'],
                'width': 150.0,
                'height': 100.0,
            }
        )

    # Step 4: Create sample bookings
    print("\n📅 Step 4: Creating sample bookings...")
    now = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)

    bookings_data = [
        {
            'code': 'B1',
            'table_code': 'T1',
            'customer': 'John Smith',
            'phone': '+1234567890',
            'start_time': now + timedelta(hours=18),
            'duration': 120
        },
        {
            'code': 'B2',
            'table_code': 'T2',
            'customer': 'Sarah Jones',
            'phone': '+9876543210',
            'start_time': now + timedelta(hours=20),
            'duration': 120
        },
        {
            'code': 'B3',
            'table_code': 'T3',
            'customer': 'Mike Davis',
            'phone': '+5555555555',
            'start_time': now + timedelta(days=1, hours=19),
            'duration': 120
        },
    ]

    for booking_data in bookings_data:
        table = Table.objects.get(restaurant=r1, table_code=booking_data['table_code'])
        start_time = booking_data['start_time']
        end_time = start_time + timedelta(minutes=booking_data['duration'])

        booking, created = Booking.objects.get_or_create(
            booking_code=booking_data['code'],
            defaults={
                'restaurant': r1,
                'table': table,
                'customer_name': booking_data['customer'],
                'customer_phone': booking_data['phone'],
                'start_time': start_time,
                'end_time': end_time,
                'duration_minutes': booking_data['duration'],
                'status': 'confirmed'
            }
        )
        action = "✓ Created" if created else "- Exists:"
        print(f"{action} {booking_data['code']}: {booking_data['customer']}")

    # Final Summary
    print("\n" + "=" * 70)
    print("✅ MySQL DATABASE SETUP COMPLETE!")
    print("=" * 70)
    print("\n📊 Database Summary:")
    print(f"  • Restaurants: {Restaurant.objects.count()}")
    print(f"  • Tables: {Table.objects.count()}")
    print(f"  • Bookings: {Booking.objects.count()}")
    print(f"  • Detection Zones: {DetectionZone.objects.count()}")
    print("\n🌐 API Endpoints:")
    print("  • GET  /api/layout/{restaurantId}/         - Load tables")
    print("  • POST /api/layout/save/                   - Save layout")
    print("  • GET  /api/bookings/{restaurantId}/       - Get bookings")
    print("  • POST /api/bookings/create/               - Create booking")
    print("  • GET  /api/detection/{restaurantId}/      - Get CCTV zones")
    print("  • POST /api/detection/save/                - Save CCTV zones")
    print("\n🚀 Ready to use! Start Django server:")
    print("   python manage.py runserver")
    print("=" * 70)

    return True


if __name__ == '__main__':
    try:
        success = main()
        sys.exit(0 if success else 1)
    except Exception as e:
        print(f"\n✗ ERROR: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
