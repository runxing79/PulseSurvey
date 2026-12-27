import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  sign,
  type ArchiveEvent,
  type MessageEvent,
} from '../site/contract.ts';
import type { Database, Statement } from '../site/database.ts';
import { handleIngest } from '../site/ingest.ts';

export const SECRET = 'test-secret-test-secret-test-secret';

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
  const ingest = async (events: ArchiveEvent[], extra: object = {}) =>
    handleIngest(
      await signedRequest(JSON.stringify({ chatId: 'main', events, ...extra })),
      { db, ingestSecret: SECRET },
    );
  const rows = () =>
    sqlite.prepare('SELECT * FROM messages ORDER BY sent_at, id').all();
  return { db, ingest, rows };
}

export async function signedRequest(
  body: string,
  { secret = SECRET, at = Date.now() } = {},
): Promise<Request> {
  return new Request('https://site.test/api/ingest', {
    method: 'POST',
    headers: {
      [TIMESTAMP_HEADER]: String(at),
      [SIGNATURE_HEADER]: await sign(secret, String(at), body),
    },
    body,
  });
}

export const NOON = Date.UTC(2026, 11, 27, 4, 0, 0);

export function message(over: Partial<MessageEvent> = {}): MessageEvent {
  return {
    type: 'message',
    id: 'A1',
    source: 'live',
    sentAt: NOON,
    authorId: 'ann',
    authorName: 'Ann',
    kind: 'text',
    body: 'hello',
    mediaName: null,
    quotedId: null,
    ...over,
  };
}
