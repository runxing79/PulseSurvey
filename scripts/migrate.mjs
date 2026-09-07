import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

async function main() {
  const url = process.env.DATABASE_URL?.trim();

  if (!url) {
    throw new Error('DATABASE_URL is not set; cannot run migrations.');
  }

  const sql = postgres(url, {
    max: 1,
    ssl: process.env.DATABASE_SSL === 'disable' ? false : 'prefer',
    // Drizzle's bookkeeping uses CREATE ... IF NOT EXISTS, which emits a
    // NOTICE on every redeploy. Keep the deploy log clean.
    onnotice: () => {},
  });

  try {
    await migrate(drizzle(sql), { migrationsFolder: './drizzle' });
    console.log('Migrations applied.');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
