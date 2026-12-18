import os
from contextlib import asynccontextmanager

import httpx
import psycopg
from fastapi import FastAPI, Path, Query, Response
from fastapi.responses import JSONResponse
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool, PoolTimeout

from domain import DeviceDirectory, ManualReading, Reading, TelemetryService, TemperatureClient
from repository import MeasurementRepository


@asynccontextmanager
async def lifespan(app):
    async with AsyncConnectionPool(os.environ['DATABASE_URL'], min_size=1, max_size=5,
                                   timeout=3, kwargs={'row_factory': dict_row}) as pool:
        await pool.wait(timeout=15)
        repository = MeasurementRepository(pool)
        await repository.initialize()
        async with httpx.AsyncClient(timeout=2, limits=httpx.Limits(max_connections=20)) as client:
            app.state.pool = pool
            app.state.telemetry = TelemetryService(
                repository, DeviceDirectory(client, os.environ['DEVICE_SERVICE_URL']),
                TemperatureClient(client, os.environ['TEMPERATURE_API_URL']))
            yield


app = FastAPI(title='WarmHouse Telemetry MVP', version='1.0.0', lifespan=lifespan,
              description='Переходный API с числовыми ID монолита. Свежий опрос сохраняет измерение; latest/history читают БД.')


@app.exception_handler(httpx.HTTPError)
async def upstream_error(request, error):
    return JSONResponse(status_code=503, content={'error': 'Device service unavailable'})


@app.exception_handler(psycopg.Error)
@app.exception_handler(PoolTimeout)
async def database_error(request, error):
    return JSONResponse(status_code=503, content={'error': 'Telemetry storage unavailable'})


@app.get('/health')
async def health():
    async with app.state.pool.connection() as connection:
        await connection.execute('SELECT 1')
    return {'status': 'ok'}


@app.get('/temperature/{sensor_id}', response_model=Reading)
async def temperature(response: Response, sensor_id: int = Path(ge=1)):
    response.headers['Cache-Control'] = 'no-store'
    return await app.state.telemetry.read(sensor_id)


@app.get('/temperature', response_model=Reading)
async def temperature_location(response: Response, location: str = Query(min_length=1, max_length=100)):
    response.headers['Cache-Control'] = 'no-store'
    return await app.state.telemetry.read_location(location)


@app.get('/telemetry/sensors/{sensor_id}/latest', response_model=Reading)
async def latest(sensor_id: int = Path(ge=1)):
    return await app.state.telemetry.latest(sensor_id)


@app.get('/telemetry/sensors/{sensor_id}/measurements', response_model=list[Reading])
async def history(sensor_id: int = Path(ge=1), limit: int = Query(default=100, ge=1, le=500)):
    return await app.state.telemetry.history(sensor_id, limit)


@app.patch('/telemetry/sensors/{sensor_id}/value', response_model=Reading)
async def record(body: ManualReading, sensor_id: int = Path(ge=1)):
    return await app.state.telemetry.record(sensor_id, body)
