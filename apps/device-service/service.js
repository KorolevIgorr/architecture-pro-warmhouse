export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export class DeviceService {
  constructor(repository) { this.repository = repository; }

  validate(input, partial = false) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApiError(400, 'Expected a JSON object');
    const fields = {};
    const limits = { name: 100, type: 50, location: 100, unit: 20 };
    for (const [key, value] of Object.entries(input)) {
      if (!Object.hasOwn(limits, key)) throw new ApiError(400, `Unknown field: ${key}`);
      if (typeof value !== 'string' || !value.trim() || value.length > limits[key]) throw new ApiError(400, `Invalid ${key}`);
      fields[key] = value;
    }
    if (!partial) {
      for (const key of ['name', 'type', 'location']) if (!fields[key]) throw new ApiError(400, `Missing ${key}`);
      fields.unit ??= '°C';
    }
    if (fields.type && fields.type !== 'temperature') throw new ApiError(400, 'Only temperature sensors are supported in this MVP');
    if (fields.unit && fields.unit !== '°C') throw new ApiError(400, 'Temperature unit must be °C');
    if (!Object.keys(fields).length) throw new ApiError(400, 'Empty update');
    return fields;
  }

  list() { return this.repository.list(); }
  async get(id) {
    const device = await this.repository.get(id);
    if (!device) throw new ApiError(404, 'Sensor not found');
    return device;
  }
  create(input) { return this.repository.create(this.validate(input)); }
  async update(id, input) {
    const device = await this.repository.update(id, this.validate(input, true));
    if (!device) throw new ApiError(404, 'Sensor not found');
    return device;
  }
  async remove(id) {
    if (!await this.repository.disable(id)) throw new ApiError(404, 'Sensor not found');
  }
}
