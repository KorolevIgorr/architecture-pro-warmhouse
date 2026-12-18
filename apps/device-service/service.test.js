import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, DeviceService } from './service.js';

const device = { name: 'Living Room', type: 'temperature', location: 'Living Room' };

test('метаданные валидируются отдельно от измерений', () => {
  const service = new DeviceService({});
  assert.deepEqual(service.validate(device), { ...device, unit: '°C' });
  for (const invalid of [null, [], {}, { ...device, type: 'humidity' }, { ...device, value: 20 }, { ...device, name: '' }, { ...device, unit: 'F' }, JSON.parse('{"constructor":"oops"}')]) {
    assert.throws(() => service.validate(invalid), error => error instanceof ApiError && error.status === 400);
  }
  assert.throws(() => service.validate({}, true), /Empty update/);
});

test('изменение передаёт только разрешённые поля', async () => {
  const service = new DeviceService({ update: async (id, fields) => ({ id, ...fields }) });
  assert.deepEqual(await service.update(7, { name: 'Кухня' }), { id: 7, name: 'Кухня' });
  await assert.rejects(service.update(7, { status: 'active' }), error => error.status === 400);
});

test('отсутствующее и отключённое устройство дают 404', async () => {
  const service = new DeviceService({ get: async () => undefined, update: async () => undefined, disable: async () => false });
  await assert.rejects(service.get(99), error => error.status === 404);
  await assert.rejects(service.update(99, { name: 'New name' }), error => error.status === 404);
  await assert.rejects(service.remove(99), error => error.status === 404);
});
