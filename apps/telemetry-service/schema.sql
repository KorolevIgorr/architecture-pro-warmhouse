CREATE TABLE IF NOT EXISTS measurements (
    sensor_id INTEGER NOT NULL,
    measured_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    value NUMERIC(6,2) NOT NULL,
    unit TEXT NOT NULL,
    location TEXT NOT NULL,
    status TEXT NOT NULL,
    description TEXT NOT NULL,
    PRIMARY KEY (sensor_id, measured_at)
);
CREATE INDEX IF NOT EXISTS measurements_sensor_time ON measurements (sensor_id, measured_at DESC);
