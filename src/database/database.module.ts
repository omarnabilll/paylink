import { Global, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

@Injectable()
export class PostgresDatabase implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PostgresDatabase.name);
  readonly pool: Pool;

  constructor() {
    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      host: process.env.PGHOST ?? 'localhost',
      port: Number(process.env.PGPORT ?? 5432),
      database: process.env.PGDATABASE ?? 'paylink',
      user: process.env.PGUSER ?? 'paylink',
      password: process.env.PGPASSWORD ?? 'paylink_dev_password',
      max: Number(process.env.PGPOOL_MAX ?? 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ...(process.env.PGSSL === 'true' ? { ssl: { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false' } } : {}),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.pool.query('SELECT 1');
    if (process.env.DB_AUTO_MIGRATE !== 'false') {
      const migrationPath = join(__dirname, 'migrations', '001_initial_schema.sql');
      const migrationSql = await readFile(migrationPath, 'utf8');
      await this.pool.query(migrationSql);
      this.logger.log('Connected to PostgreSQL and applied PayLink schema');
    } else {
      this.logger.log('Connected to PostgreSQL (automatic migrations disabled)');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  query<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []): Promise<QueryResult<T>> {
    return this.pool.query<T>(sql, values);
  }

  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

@Global()
@Module({ providers: [PostgresDatabase], exports: [PostgresDatabase] })
export class DatabaseModule {}
