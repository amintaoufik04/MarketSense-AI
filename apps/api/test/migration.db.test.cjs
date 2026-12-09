const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const { requireTestDatabaseUrl } = require('./db-test-config.cjs');
const { MigrationService } = require('../dist/database/migration.service.js');
const { MIGRATIONS } = require('../dist/database/migrations.js');

const DATABASE_URL = requireTestDatabaseUrl();

test('applique les migrations concurrentes sans doublon', async () => {
  const schema = `migration_test_${randomUUID().replace(/-/g, '')}`;
  const admin = new Pool({ connectionString: DATABASE_URL });
  const first = new Pool({
    connectionString: DATABASE_URL,
    options: `-c search_path=${schema}`,
  });
  const second = new Pool({
    connectionString: DATABASE_URL,
    options: `-c search_path=${schema}`,
  });

  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await Promise.all([
      new MigrationService(first).run(),
      new MigrationService(second).run(),
    ]);

    const applied = await first.query(
      'SELECT name FROM schema_migrations ORDER BY name',
    );
    assert.deepEqual(
      applied.rows.map((row) => row.name),
      MIGRATIONS.map((migration) => migration.id),
    );
  } finally {
    await first.end().catch(() => undefined);
    await second.end().catch(() => undefined);
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await admin.end().catch(() => undefined);
  }
});
