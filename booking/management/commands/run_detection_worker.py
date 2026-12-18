"""
Management command: run_detection_worker

Runs a continuous detection loop that polls every POLL_INTERVAL seconds.
For each restaurant that has a camera_url configured, it calls
run_realtime_detection_for_restaurant(). The detect module itself enforces
a per-restaurant cooldown of _DETECTION_COOLDOWN_SECONDS (default 120 s),
so calling this frequently is safe — skipped restaurants are a no-op.

Usage:
    python manage.py run_detection_worker
    python manage.py run_detection_worker --interval 30
"""

import logging
import signal
import time

from django.core.management.base import BaseCommand

from booking.models import Restaurant
from booking.services.detect import run_realtime_detection_for_restaurant

logger = logging.getLogger(__name__)

DEFAULT_POLL_INTERVAL = 30  # seconds between loop iterations


class Command(BaseCommand):
    help = 'Background worker: runs YOLO detection for all restaurants every N seconds.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--interval',
            type=int,
            default=DEFAULT_POLL_INTERVAL,
            help=(
                f'Seconds between poll iterations (default: {DEFAULT_POLL_INTERVAL}). '
                'The detect module has its own 120 s per-restaurant cooldown, so '
                'setting this lower than 120 is fine — it just allows tighter scheduling.'
            ),
        )

    def handle(self, *args, **options):
        interval = options['interval']
        self.stdout.write(
            self.style.SUCCESS(
                f'Detection worker started (poll interval: {interval}s, '
                'per-restaurant cooldown: 120s). Press Ctrl+C to stop.'
            )
        )
        logger.info('Detection worker started — poll interval=%ds', interval)

        # Graceful shutdown on SIGTERM / SIGINT
        self._running = True

        def _shutdown(signum, frame):  # noqa: ANN001
            self.stdout.write(self.style.WARNING('\nShutting down detection worker…'))
            logger.info('Detection worker received signal %s — shutting down', signum)
            self._running = False

        signal.signal(signal.SIGINT, _shutdown)
        signal.signal(signal.SIGTERM, _shutdown)

        while self._running:
            self._run_cycle()
            # Sleep in short chunks so Ctrl+C is responsive
            for _ in range(interval):
                if not self._running:
                    break
                time.sleep(1)

        self.stdout.write(self.style.SUCCESS('Detection worker stopped.'))
        logger.info('Detection worker stopped.')

    def _run_cycle(self):
        """Fetch all restaurants with a camera_url and attempt detection."""
        try:
            restaurants = list(
                Restaurant.objects.filter(camera_url__isnull=False)
                .exclude(camera_url='')
                .only('id', 'name', 'camera_url')
            )
        except Exception:
            logger.exception('Failed to query restaurants — skipping cycle')
            return

        if not restaurants:
            logger.debug('No restaurants with camera_url found — skipping cycle')
            return

        logger.debug('Detection cycle: %d restaurant(s) to check', len(restaurants))

        for restaurant in restaurants:
            if not self._running:
                break
            try:
                run_realtime_detection_for_restaurant(restaurant)
            except Exception:
                logger.exception(
                    'Detection failed for restaurant_id=%s name=%s',
                    restaurant.id,
                    restaurant.name,
                )
