import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import * as schema from '@/db/schema';

type DatabaseClient = ReturnType<typeof drizzle<typeof schema>>;

declare global {
  // Reuse the pool across hot reloads and across serverless-style module
  // instances so a deploy never opens more connections than it needs.
  // eslint-disable-next-line no-var
  var __teamPulseSql: ReturnType<typeof postgres> | undefined;
  // eslint-disable-next-line no-var
  var __teamPulseDb: DatabaseClient | undefined;
}

function connectionString() {
  const url = process.env.DATABASE_URL?.trim();

  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. Point it at a PostgreSQL database (on Render, use the internal connection string of the linked Postgres instance).',
    );
  }

  return url;
}

export function getDb(): DatabaseClient {
  if (globalThis.__teamPulseDb) return globalThis.__teamPulseDb;

  const sql = postgres(connectionString(), {
    max: Number(process.env.DATABASE_POOL_MAX ?? '5'),
    idle_timeout: 20,
    connect_timeout: 10,
    // Render's internal connection string speaks plaintext inside the private
    // network; external hosts require TLS. `prefer` handles both.
    ssl: process.env.DATABASE_SSL === 'disable' ? false : 'prefer',
  });

  const db = drizzle(sql, { schema });

  globalThis.__teamPulseSql = sql;
  globalThis.__teamPulseDb = db;

  return db;
}

export function getSql() {
  getDb();
  return globalThis.__teamPulseSql!;
}
