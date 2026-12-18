import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';

const locations = new Map([
  ['1', 'Living Room'],
  ['2', 'Bedroom'],
  ['3', 'Kitchen'],
]);

const sensorIds = new Map(
  [...locations].map(([sensorId, location]) => [location, sensorId]),
);

export function createTemperatureServer() {
  const previousValues = new Map();

  function temperatureFor(sensorId) {
    // Сотые доли градуса: от 15.00 до 30.00 включительно.
    let value = randomInt(1500, 3001);
    // Два соседних показания одного датчика должны отличаться даже после округления.
    if (value === previousValues.get(sensorId)) {
      value = value === 3000 ? 1500 : value + 1;
    }
    previousValues.set(sensorId, value);
    return value / 100;
  }

  return createServer((request, response) => {
    function json(status, data) {
      response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      response.end(JSON.stringify(data));
    }

    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      json(405, { error: 'Method not allowed' });
      return;
    }

    let url;
    let pathSensorId;
    try {
      url = new URL(request.url, 'http://localhost');
      const match = url.pathname.match(/^\/temperature\/([^/]+)$/);
      pathSensorId = match ? decodeURIComponent(match[1]) : '';
    } catch {
      json(400, { error: 'Invalid URL' });
      return;
    }

    if (url.pathname === '/health') {
      json(200, { status: 'ok' });
      return;
    }

    if (url.pathname !== '/temperature' && !pathSensorId) {
      json(404, { error: 'Not found' });
      return;
    }

    let sensorId = pathSensorId || url.searchParams.get('sensorId') || '';
    let location = url.searchParams.get('location') || '';

    if (!location) location = locations.get(sensorId) || 'Unknown';
    if (!sensorId) sensorId = sensorIds.get(location) || '0';

    json(200, {
      value: temperatureFor(sensorId),
      unit: '°C',
      timestamp: new Date().toISOString(),
      location,
      status: 'active',
      sensor_id: sensorId,
      sensor_type: 'temperature',
      description: 'Simulated temperature reading',
    });
  });
}
