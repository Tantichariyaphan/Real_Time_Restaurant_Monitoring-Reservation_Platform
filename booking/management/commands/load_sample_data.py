from django.core.management.base import BaseCommand
from django.utils import timezone
from datetime import timedelta
from booking.models import Restaurant, Table, Booking, DetectionZone, RestaurantSettings


class Command(BaseCommand):
    help = 'Load sample data into MySQL database'

    def handle(self, *args, **options):
        self.stdout.write('🔄 Loading sample data...')

        # Create sample restaurants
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
            if created:
                self.stdout.write(self.style.SUCCESS(f'✓ Created restaurant: {rest_data["name"]}'))
            else:
                self.stdout.write(f'- Restaurant exists: {rest_data["name"]}')

            # Create restaurant settings
            RestaurantSettings.objects.get_or_create(
                restaurant=restaurant,
                defaults={
                    'turn_duration_minutes': rest_data['turn_duration_minutes'],
                }
            )

        # Create sample tables for r1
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
            if created:
                self.stdout.write(f'✓ Created table: {table_data["code"]}')
            else:
                self.stdout.write(f'- Table exists: {table_data["code"]}')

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

        # Create sample bookings for r1
        self.stdout.write('📅 Creating sample bookings...')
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
            {
                'code': 'B4',
                'table_code': 'T4',
                'customer': 'Emma Wilson',
                'phone': '+4444444444',
                'start_time': now + timedelta(days=1, hours=17),
                'duration': 90
            }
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
            if created:
                self.stdout.write(self.style.SUCCESS(f'✓ Created booking: {booking_data["code"]}'))
            else:
                self.stdout.write(f'- Booking exists: {booking_data["code"]}')

        self.stdout.write(self.style.SUCCESS('✅ Sample data loaded successfully!'))
