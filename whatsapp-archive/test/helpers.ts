import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import type { Database, Statement } from '../site/database.ts';
import { handleImport } from '../site/import.ts';
import { parseExport } from '../site/parse-export.ts';
import { uploadChat } from '../site/upload.ts';

export const OWNER = 'owner@example.com';
export const SG = { timeZone: 'Asia/Singapore' };
export const as = (email: string) => ({
  'oai-authenticated-user-email': email,
});

type Value = string | number | null;
class FakeStatement implements Statement {
  readonly #statement: StatementSync;
  readonly #values: Value[];
  constructor(statement: StatementSync, values: Value[] = []) {
    this.#statement = statement;
    this.#values = values;
  }
  bind(...values: Value[]): FakeStatement {
    return new FakeStatement(this.#statement, values);
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.#statement.all(...this.#values) as T[] };
  }
}

/** D1 is SQLite, so node:sqlite with the same interface stands in for it. */
export function openSite() {
  const sqlite = new DatabaseSync(':memory:');
  const schema = new URL('../site/schema.sql', import.meta.url);
  sqlite.exec(readFileSync(schema, 'utf8'));
  const db: Database = {
    prepare: (sql) => new FakeStatement(sqlite.prepare(sql)),
    batch: async (statements) => {
      sqlite.exec('BEGIN');
      for (const statement of statements) await statement.all();
      sqlite.exec('COMMIT');
    },
  };
  const env = { db, uploaderEmails: `someone@example.com, ${OWNER}` };
  /** Stands in for the browser's fetch, signed in as the owner. */
  const send: typeof fetch = (path, init) => {
    const headers = new Headers(init?.headers);
    for (const [k, v] of Object.entries(as(OWNER))) headers.set(k, v);
    const request = new Request(`https://site.test${String(path)}`, {
      ...init,
      headers,
    });
    return handleImport(request, env);
  };
  const importText = async (text: string) => {
    const chat = await parseExport(text, { ...SG, dateOrder: 'dmy' });
    await uploadChat(chat, () => {}, send);
  };
  const rows = () =>
    sqlite.prepare('SELECT * FROM messages ORDER BY sent_at, id').all();
  return { env, send, importText, rows };
}
