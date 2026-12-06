import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { MigrationService, PG_POOL } from './migration.service';

@Global()
@Module({
  providers: [
    DatabaseService,
    {
      provide: PG_POOL,
      useFactory: (database: DatabaseService) => database.pool,
      inject: [DatabaseService],
    },
    MigrationService,
  ],
  exports: [DatabaseService, PG_POOL, MigrationService],
})
export class DatabaseModule {}
