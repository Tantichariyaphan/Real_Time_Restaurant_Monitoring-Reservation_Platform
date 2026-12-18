from django.core.management.base import BaseCommand

from booking.models import DetectionZone


class Command(BaseCommand):
    help = 'Delete all DetectionZone records (removes stale pixel-based zones before re-mapping with normalized coords)'

    def handle(self, *args, **options):
        count = DetectionZone.objects.count()
        DetectionZone.objects.all().delete()
        self.stdout.write(self.style.SUCCESS(f'Deleted {count} DetectionZone record(s).'))
