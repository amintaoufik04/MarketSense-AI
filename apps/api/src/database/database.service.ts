import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger('Database');
  readonly pool: Pool;

  constructor() {
    this.pool = new Pool({ connectionString: process.env.DATABASE_URL });
    this.pool.on('error', (error) => this.logger.error(`Erreur d'un client PostgreSQL inactif: ${error.message}`));
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
