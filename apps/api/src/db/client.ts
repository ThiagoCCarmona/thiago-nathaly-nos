import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

export type AppDatabase = ReturnType<typeof createDb>['db'];

/** Creates a PostgreSQL connection pool and Drizzle ORM client bound to the schema. */
export function createDb(databaseUrl: string) {
  const pool = new Pool({ connectionString: databaseUrl });
  const db = drizzle(pool, { schema });
  return { db, pool };
}
