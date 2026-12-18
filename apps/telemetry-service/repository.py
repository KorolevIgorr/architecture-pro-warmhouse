from pathlib import Path

from domain import Reading


class MeasurementRepository:
    def __init__(self, pool):
        self.pool = pool

    async def initialize(self):
        async with self.pool.connection() as connection:
            await connection.execute(Path('schema.sql').read_text())

    async def save(self, reading):
        async with self.pool.connection() as connection:
            await connection.execute('''
                INSERT INTO measurements (sensor_id, measured_at, value, unit, location, status, description)
                VALUES (%s,%s,%s,%s,%s,%s,%s)
                ON CONFLICT (sensor_id, measured_at) DO NOTHING
            ''', (int(reading.sensor_id), reading.timestamp, reading.value, reading.unit,
                  reading.location, reading.status, reading.description))

    @staticmethod
    def to_reading(row):
        if row is None:
            return None
        return Reading(sensor_id=str(row['sensor_id']), timestamp=row['measured_at'],
                       value=row['value'], unit=row['unit'], location=row['location'],
                       status=row['status'], description=row['description'])

    async def latest(self, sensor_id):
        async with self.pool.connection() as connection:
            cursor = await connection.execute('SELECT * FROM measurements WHERE sensor_id=%s ORDER BY measured_at DESC LIMIT 1', (sensor_id,))
            return self.to_reading(await cursor.fetchone())

    async def history(self, sensor_id, limit):
        async with self.pool.connection() as connection:
            cursor = await connection.execute('SELECT * FROM measurements WHERE sensor_id=%s ORDER BY measured_at DESC LIMIT %s', (sensor_id, limit))
            return [self.to_reading(row) for row in await cursor.fetchall()]
