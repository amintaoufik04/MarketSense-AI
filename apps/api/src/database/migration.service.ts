import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createHash } from 'crypto';
import { Pool } from 'pg';
import { MIGRATIONS } from './migrations';

export const PG_POOL = 'PG_POOL';

@Injectable()
export class MigrationService implements OnModuleInit {
  private readonly logger = new Logger('Migrations');
  private inFlight: Promise<void> | null = null;

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  onModuleInit() {
    return this.run().catch(() => undefined);
  }

  run(): Promise<void> {
    if (!this.inFlight) {
      this.inFlight = this.apply().finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  private async apply() {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('marketsense_schema_migrations')::bigint)",
      );
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          name VARCHAR(255) PRIMARY KEY,
          checksum TEXT NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      const { rows } = await client.query<{ name: string; checksum: string }>(
        'SELECT name, checksum FROM schema_migrations',
      );
      const applied = new Map(rows.map((row) => [row.name, row.checksum]));

      for (const migration of MIGRATIONS) {
        const checksum = createHash('sha256').update(migration.sql).digest('hex');
        const existing = applied.get(migration.id);

        if (existing) {
          if (existing !== checksum) {
            throw new Error(`La migration ${migration.id} a été modifiée après son application.`);
          }
          continue;
        }

        await client.query(migration.sql);
        await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [
          migration.id,
          checksum,
        ]);
        this.logger.log(`Migration appliquée: ${migration.id}`);
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      this.logger.error(`Échec de l'application des migrations: ${(error as Error).message}`);
      throw error;
    } finally {
      client.release();
    }
  }
}
