"""
Management command: mock_safie_camera  (development only)

Point a restaurant at the simulated Mock Safie camera, and put its real camera back later.
The previous camera_url is saved to a backup file first, so the change is reversible and a
real camera configuration is never lost.

Usage:
    python manage.py mock_safie_camera --status
    python manage.py mock_safie_camera --attach 3
    python manage.py mock_safie_camera --detach 3
"""

import json
import os
from datetime import datetime

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from booking.models import Restaurant
from booking.services import mock_safie

BACKUP_DIR = os.path.join(str(settings.BASE_DIR), 'evaluation', 'mock_safie', 'camera_url_backups')


def _backup_path(restaurant_id):
    return os.path.join(BACKUP_DIR, 'restaurant_{0}.json'.format(restaurant_id))


class Command(BaseCommand):
    help = 'Attach / detach the Mock Safie simulated camera to a restaurant (DEBUG only).'

    def add_arguments(self, parser):
        group = parser.add_mutually_exclusive_group(required=True)
        group.add_argument('--attach', type=int, metavar='RESTAURANT_ID')
        group.add_argument('--detach', type=int, metavar='RESTAURANT_ID')
        group.add_argument('--status', action='store_true')

    def handle(self, *args, **opts):
        if not mock_safie.mock_safie_enabled():
            raise CommandError('Mock Safie is disabled. It needs DEBUG=True and MOCK_SAFIE_ENABLED=true in .env.')
        config = mock_safie.MockSafieConfig.from_settings()
        source = mock_safie.mock_source_for(config.device_id)

        if opts['status']:
            self.stdout.write('Mock device : {0}  ({1})'.format(config.device_id, source))
            self.stdout.write('Video       : {0}  exists={1}'.format(config.video_path or '(not set)',
                                                                     os.path.isfile(config.video_path or '')))
            self.stdout.write('Speed / loop: {0}x / {1}'.format(config.playback_speed, config.loop))
            for r in Restaurant.objects.filter(camera_url__istartswith=mock_safie.MOCK_SOURCE_PREFIX):
                self.stdout.write('Attached to : restaurant {0} "{1}"'.format(r.id, r.name))
            return

        if opts['attach'] is not None:
            restaurant = self._get(opts['attach'])
            if mock_safie.is_mock_source(restaurant.camera_url):
                self.stdout.write('Restaurant {0} already uses {1}'.format(restaurant.id, restaurant.camera_url))
                return
            if not os.path.isfile(config.video_path or ''):
                raise CommandError('MOCK_SAFIE_VIDEO_PATH does not point to a file: {0!r}'.format(config.video_path))
            path = _backup_path(restaurant.id)
            if os.path.exists(path):
                raise CommandError('Backup {0} already exists; detach first or move it away.'.format(path))
            os.makedirs(BACKUP_DIR, exist_ok=True)
            with open(path, 'w', encoding='utf-8') as f:
                json.dump({'restaurant_id': restaurant.id, 'restaurant_name': restaurant.name,
                           'previous_camera_url': restaurant.camera_url,
                           'saved_at': datetime.now().isoformat(timespec='seconds')}, f, indent=2)
            restaurant.camera_url = source
            restaurant.save(update_fields=['camera_url'])
            self.stdout.write(self.style.SUCCESS(
                'Restaurant {0} "{1}" now uses {2}. Previous camera_url saved to {3}'.format(
                    restaurant.id, restaurant.name, source, path)))
            return

        restaurant = self._get(opts['detach'])
        path = _backup_path(restaurant.id)
        if not os.path.exists(path):
            raise CommandError('No backup found at {0}; refusing to guess the real camera_url.'.format(path))
        with open(path, encoding='utf-8') as f:
            backup = json.load(f)
        restaurant.camera_url = backup.get('previous_camera_url')
        restaurant.save(update_fields=['camera_url'])
        os.replace(path, path.replace('.json', '.restored_{0}.json'.format(datetime.now().strftime('%Y%m%d%H%M%S'))))
        self.stdout.write(self.style.SUCCESS('Restaurant {0} camera_url restored to {1!r}'.format(
            restaurant.id, restaurant.camera_url)))

    def _get(self, restaurant_id):
        try:
            return Restaurant.objects.get(pk=restaurant_id)
        except Restaurant.DoesNotExist:
            raise CommandError('Restaurant {0} not found'.format(restaurant_id))
