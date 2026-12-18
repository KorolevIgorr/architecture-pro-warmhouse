import pg from 'pg';

// Однократный перенос метаданных. Обычные запросы сервиса не обращаются к БД монолита.
export async function migrateLegacy(pool, legacyUrl) {
  if (!legacyUrl) return;
  const target = await pool.connect();
  let legacy;
  try {
    await target.query('BEGIN');
    await target.query('SELECT pg_advisory_xact_lock(61001)');
    const done = await target.query("SELECT 1 FROM migrations WHERE name = 'legacy-sensors-v1'");
    if (done.rowCount) { await target.query('COMMIT'); return; }
    legacy = new pg.Client({ connectionString: legacyUrl, connectionTimeoutMillis: 5000 });
    await legacy.connect();
    await legacy.query('BEGIN READ ONLY');
    const { rows } = await legacy.query('SELECT id, name, type, location, unit, created_at, last_updated FROM sensors ORDER BY id');
    await legacy.query('COMMIT');
    for (const row of rows) {
      await target.query(
        'INSERT INTO devices (id, name, type, location, unit, created_at, last_updated) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING',
        [row.id, row.name, row.type, row.location, row.unit || '°C', row.created_at, row.last_updated],
      );
    }
    await target.query("SELECT setval(pg_get_serial_sequence('devices','id'), GREATEST(COALESCE(MAX(id),0),1), COALESCE(MAX(id),0)>0) FROM devices");
    await target.query("INSERT INTO migrations (name) VALUES ('legacy-sensors-v1')");
    await target.query('COMMIT');
    console.log(`Imported ${rows.length} legacy sensors`);
  } catch (error) {
    await target.query('ROLLBACK');
    throw error;
  } finally {
    if (legacy) await legacy.end();
    target.release();
  }
}
