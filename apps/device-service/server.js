import { createServer } from 'node:http';
import pg from 'pg';
import { DeviceRepository } from './repository.js';
import { DeviceService, ApiError } from './service.js';
import { migrateLegacy } from './migration.js';

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16384) throw new ApiError(413, 'Request body too large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new ApiError(400, 'Invalid JSON'); }
}

export function createDeviceServer(service, pool) {
  return createServer(async (request, response) => {
    const send = (status, data) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(data === undefined ? undefined : JSON.stringify(data));
    };
    try {
      const url = new URL(request.url, 'http://localhost');
      if (request.method === 'GET' && url.pathname === '/health') {
        await pool.query('SELECT 1');
        send(200, { status: 'ok' }); return;
      }
      const collection = ['/devices', '/internal/sensors'].includes(url.pathname);
      const match = url.pathname.match(/^\/(?:devices|internal\/sensors)\/([1-9]\d*)$/);
      const id = match ? Number(match[1]) : null;
      if (match && !Number.isSafeInteger(id)) throw new ApiError(400, 'Invalid sensor ID');
      if (request.method === 'GET' && collection) { send(200, await service.list()); return; }
      if (request.method === 'GET' && match) { send(200, await service.get(id)); return; }
      if (url.pathname === '/devices' && request.method === 'POST') { send(201, await service.create(await readJson(request))); return; }
      if (match && url.pathname.startsWith('/devices/')) {
        if (request.method === 'PUT' || request.method === 'PATCH') { send(200, await service.update(id, await readJson(request))); return; }
        if (request.method === 'DELETE') { await service.remove(id); send(204); return; }
      }
      throw new ApiError(404, 'Route not found');
    } catch (error) {
      if (!(error instanceof ApiError)) console.error('Device request failed:', error.message);
      send(error.status || 503, { error: error instanceof ApiError ? error.message : 'Device storage unavailable' });
    }
  });
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 3000 });
pool.on('error', error => console.error('Device database connection:', error.message));
const repository = new DeviceRepository(pool);
await repository.initialize();
await migrateLegacy(pool, process.env.LEGACY_DATABASE_URL);
const server = createDeviceServer(new DeviceService(repository), pool);
server.listen(Number(process.env.PORT || 8082), '0.0.0.0', () => console.log('Device Service ready'));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => pool.end()));
