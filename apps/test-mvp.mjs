import assert from 'node:assert/strict';

const app = process.env.APP_URL || 'http://localhost:8080';
const devices = process.env.DEVICE_URL || 'http://localhost:8082';

async function call(base, path, method = 'GET', body, expected = 200) {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  assert.equal(response.status, expected, `${method} ${path}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const created = await call(app, '/api/v1/sensors', 'POST', {
  name: `MVP integration ${Date.now()}`, type: 'temperature', location: 'Living Room', unit: '°C',
}, 201);
const id = created.id;

try {
  const metadata = await call(devices, `/devices/${id}`);
  assert.equal(metadata.name, created.name);
  assert.ok(!('value' in metadata), 'Device service must not own readings');
  const values = [];
  for (let i = 0; i < 3; i += 1) {
    const list = await call(app, '/api/v1/sensors');
    const reading = list.find(sensor => sensor.id === id);
    assert.equal(reading.status, 'active');
    assert.ok(reading.value >= 15 && reading.value <= 30);
    if (i > 0) assert.notEqual(reading.value, values.at(-1));
    values.push(reading.value);
  }
  const historyPath = `/api/v1/telemetry/sensors/${id}/measurements`;
  const history = await call(app, historyPath);
  assert.ok(history.length >= 3);
  await call(app, `/api/v1/telemetry/sensors/${id}/latest`);
  assert.equal((await call(app, historyPath)).length, history.length, 'Cached read must not collect a new measurement');

  await call(app, `/api/v1/sensors/${id}/value`, 'PATCH', { value: 0, status: 'active' });
  assert.equal((await call(app, `/api/v1/telemetry/sensors/${id}/latest`)).value, 0);
  await call(app, `/api/v1/sensors/${id}`, 'PUT', { name: 'Updated MVP sensor', location: 'Kitchen' });
  assert.equal((await call(app, `/api/v1/sensors/${id}`)).location, 'Kitchen');
  await call(app, historyPath + '?limit=0', 'GET', undefined, 422);
  await call(app, '/api/v1/sensors', 'POST', { name: 'Invalid', type: 'humidity', location: 'Room' }, 400);
  await call(app, `/api/v1/sensors/${id}`, 'DELETE');
  await call(app, `/api/v1/sensors/${id}`, 'GET', undefined, 404);
  await call(devices, `/devices/${id}`, 'GET', undefined, 404);
  await call(app, `/api/v1/telemetry/sensors/${id}/latest`, 'GET', undefined, 404);
  console.log(JSON.stringify({ result: 'PASS', sensorId: id, values, checks: 'CRUD, separate metadata, stored history, cached latest, manual zero, validation, soft deletion' }));
} finally {
  await call(app, `/api/v1/sensors/${id}`, 'DELETE');
}
