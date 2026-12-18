import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

import httpx
from fastapi import HTTPException
from pydantic import ValidationError

from domain import ManualReading, Reading, TelemetryService


class TelemetryTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.reading = Reading(value=22.5, unit='°C', timestamp=datetime.now(timezone.utc),
                               location='Living Room', status='active', sensor_id='7', description='Test')
        self.repository = AsyncMock()
        self.directory = AsyncMock()
        self.directory.get.return_value = {'id': 7, 'location': 'Living Room'}
        self.source = AsyncMock()
        self.source.read.return_value = self.reading
        self.service = TelemetryService(self.repository, self.directory, self.source)

    async def test_new_measurement_is_saved(self):
        result = await self.service.read(7)
        self.assertEqual(result.value, 22.5)
        self.repository.save.assert_awaited_once_with(self.reading)

    async def test_failed_source_returns_old_timestamp_as_stale_without_new_record(self):
        self.source.read.side_effect = httpx.ConnectError('offline')
        self.repository.latest.return_value = self.reading
        result = await self.service.read(7)
        self.assertEqual(result.status, 'stale')
        self.assertEqual(result.timestamp, self.reading.timestamp)
        self.repository.save.assert_not_awaited()

    async def test_failed_source_without_cache_returns_503(self):
        self.source.read.side_effect = httpx.ConnectError('offline')
        self.repository.latest.return_value = None
        with self.assertRaises(HTTPException) as error:
            await self.service.read(7)
        self.assertEqual(error.exception.status_code, 503)

    async def test_unknown_device_does_not_return_or_collect_measurements(self):
        self.directory.get.side_effect = HTTPException(404, 'Sensor not found')
        with self.assertRaises(HTTPException):
            await self.service.read(7)
        self.source.read.assert_not_awaited()
        self.repository.latest.assert_not_awaited()

    async def test_latest_reads_storage_without_hardware_and_marks_age(self):
        self.repository.latest.return_value = self.reading.model_copy(update={'timestamp': datetime.now(timezone.utc)-timedelta(minutes=10)})
        result = await self.service.latest(7)
        self.assertEqual(result.status, 'stale')
        self.source.read.assert_not_awaited()

    async def test_zero_is_valid_but_identity_and_nan_are_not(self):
        body = ManualReading(value=0, status='active')
        result = await self.service.record(7, body)
        self.assertEqual(result.value, 0)
        for values in [{'value': float('nan'), 'status': 'active'}, {'value': True, 'status': 'active'}, {'value': 20, 'status': 'active', 'sensor_id': '8'}]:
            with self.assertRaises(ValidationError):
                ManualReading(**values)


if __name__ == '__main__':
    unittest.main()
