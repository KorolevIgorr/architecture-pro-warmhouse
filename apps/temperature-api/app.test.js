import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test, before, after } from 'node:test';
import { createTemperatureServer } from './app.js';

let server;
let baseUrl;

before(async () => {
  server = createTemperatureServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

async function get(path) {
  const response = await fetch(baseUrl + path);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  return response.json();
}

test('location и sensorId соответствуют условию задания', async () => {
  for (const [id, location] of [['1', 'Living Room'], ['2', 'Bedroom'], ['3', 'Kitchen']]) {
    for (const path of [`/temperature?location=${encodeURIComponent(location)}`, `/temperature/${id}`, `/temperature?sensorId=${id}`]) {
      const result = await get(path);
      assert.equal(result.sensor_id, id);
      assert.equal(result.location, location);
    }
  }
});

test('ответ соответствует TemperatureResponse монолита', async () => {
  const result = await get('/temperature/1');
  assert.equal(typeof result.value, 'number');
  assert.ok(result.value >= 15 && result.value <= 30);
  assert.equal(result.unit, '°C');
  assert.equal(result.status, 'active');
  assert.equal(result.sensor_type, 'temperature');
  assert.equal(typeof result.description, 'string');
  assert.ok(Number.isFinite(Date.parse(result.timestamp)));
});

test('повторный опрос меняет значение, в том числе при чередовании датчиков', async () => {
  const previous = new Map();
  for (let round = 0; round < 10; round += 1) {
    for (const id of ['1', '2', '3']) {
      const result = await get(`/temperature/${id}`);
      assert.notEqual(result.value, previous.get(id));
      previous.set(id, result.value);
    }
  }
});

test('неизвестные комнаты и идентификаторы используют оговорённые значения', async () => {
  const noParameters = await get('/temperature');
  assert.equal(noParameters.location, 'Unknown');
  assert.equal(noParameters.sensor_id, '0');
  const unknownLocation = await get('/temperature?location=Garage');
  assert.equal(unknownLocation.location, 'Garage');
  assert.equal(unknownLocation.sensor_id, '0');
  const unknownId = await get('/temperature/999');
  assert.equal(unknownId.location, 'Unknown');
  assert.equal(unknownId.sensor_id, '999');
});

test('healthcheck, неизвестный маршрут и неподдерживаемый метод', async () => {
  assert.deepEqual(await get('/health'), { status: 'ok' });
  assert.equal((await fetch(baseUrl + '/missing')).status, 404);
  const post = await fetch(baseUrl + '/temperature', { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET');
  assert.equal((await fetch(baseUrl + '/temperature/%ZZ')).status, 400);
});
