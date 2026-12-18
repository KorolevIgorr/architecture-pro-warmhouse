from datetime import datetime, timezone
from typing import Literal

import httpx
from fastapi import HTTPException
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError


class Reading(BaseModel):
    value: float = Field(ge=-9999.99, le=9999.99, multiple_of=0.01, allow_inf_nan=False)
    unit: Literal['°C']
    timestamp: AwareDatetime
    location: str
    status: Literal['active', 'inactive', 'stale']
    sensor_id: str
    sensor_type: Literal['temperature'] = 'temperature'
    description: str


class ManualReading(BaseModel):
    model_config = ConfigDict(extra='forbid')
    value: float = Field(ge=-9999.99, le=9999.99, multiple_of=0.01, allow_inf_nan=False, strict=True)
    status: Literal['active', 'inactive']


class DeviceDirectory:
    def __init__(self, client: httpx.AsyncClient, base_url: str):
        self.client = client
        self.base_url = base_url.rstrip('/')

    async def get(self, sensor_id: int):
        response = await self.client.get(f'{self.base_url}/internal/sensors/{sensor_id}')
        if response.status_code == 404:
            raise HTTPException(404, 'Sensor not found')
        response.raise_for_status()
        return response.json()

    async def by_location(self, location: str):
        response = await self.client.get(f'{self.base_url}/internal/sensors')
        response.raise_for_status()
        for device in response.json():
            if device['location'] == location:
                return device
        raise HTTPException(404, 'No registered sensor for this location')


class TemperatureClient:
    def __init__(self, client: httpx.AsyncClient, base_url: str):
        self.client = client
        self.base_url = base_url.rstrip('/')

    async def read(self, device):
        response = await self.client.get(
            f"{self.base_url}/temperature/{device['id']}",
            params={'location': device['location']},
        )
        response.raise_for_status()
        reading = Reading.model_validate(response.json())
        if reading.sensor_id != str(device['id']) or reading.location != device['location']:
            raise ValueError('Temperature response does not match the device')
        return reading


class TelemetryService:
    def __init__(self, repository, directory, source, max_age_seconds=300):
        self.repository = repository
        self.directory = directory
        self.source = source
        self.max_age_seconds = max_age_seconds

    async def sample(self, device):
        try:
            reading = await self.source.read(device)
        except (httpx.HTTPError, ValidationError, ValueError):
            previous = await self.repository.latest(device['id'])
            if previous is None:
                raise HTTPException(503, 'Temperature source unavailable; no saved reading')
            return previous.model_copy(update={'status': 'stale'})
        await self.repository.save(reading)
        return reading

    async def read(self, sensor_id):
        return await self.sample(await self.directory.get(sensor_id))

    async def read_location(self, location):
        return await self.sample(await self.directory.by_location(location))

    async def latest(self, sensor_id):
        await self.directory.get(sensor_id)
        reading = await self.repository.latest(sensor_id)
        if reading is None:
            raise HTTPException(404, 'No measurements yet')
        age = (datetime.now(timezone.utc) - reading.timestamp).total_seconds()
        if age > self.max_age_seconds:
            return reading.model_copy(update={'status': 'stale'})
        return reading

    async def history(self, sensor_id, limit):
        await self.directory.get(sensor_id)
        return await self.repository.history(sensor_id, limit)

    async def record(self, sensor_id, body):
        device = await self.directory.get(sensor_id)
        reading = Reading(value=body.value, unit='°C', timestamp=datetime.now(timezone.utc),
                          location=device['location'], status=body.status,
                          sensor_id=str(sensor_id), description='Manual sensor reading')
        await self.repository.save(reading)
        return reading
