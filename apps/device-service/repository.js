import { readFile } from 'node:fs/promises';

export class DeviceRepository {
  constructor(pool) { this.pool = pool; }

  async initialize() {
    await this.pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  }

  async list() {
    const result = await this.pool.query("SELECT * FROM devices WHERE registration_status = 'ACTIVE' ORDER BY id");
    return result.rows;
  }

  async get(id) {
    const result = await this.pool.query("SELECT * FROM devices WHERE id = $1 AND registration_status = 'ACTIVE'", [id]);
    return result.rows[0];
  }

  async create(device) {
    const result = await this.pool.query(
      'INSERT INTO devices (name, type, location, unit) VALUES ($1, $2, $3, $4) RETURNING *',
      [device.name, device.type, device.location, device.unit],
    );
    return result.rows[0];
  }

  async update(id, fields) {
    const keys = Object.keys(fields);
    const assignments = keys.map((key, index) => `${key} = $${index + 2}`);
    const result = await this.pool.query(
      `UPDATE devices SET ${assignments.join(', ')}, last_updated = NOW() WHERE id = $1 AND registration_status = 'ACTIVE' RETURNING *`,
      [id, ...keys.map(key => fields[key])],
    );
    return result.rows[0];
  }

  async disable(id) {
    const result = await this.pool.query("UPDATE devices SET registration_status = 'DISABLED', last_updated = NOW() WHERE id = $1 RETURNING id", [id]);
    return result.rowCount > 0;
  }
}
