import { DatabaseSync } from 'node:sqlite';
import { MAX_EVENTS, type ArchiveEvent } from '../site/contract.ts';

const MAX_BATCH_CHARS = 250_000;

/**
 * Events wait here, on disk, until the Site confirms them. WhatsApp delivers
 * each message once, so without this an outage on the Site would lose messages.
 */
export class Outbox {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS outbox (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL,
        rejected TEXT);
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  add(events: ArchiveEvent[]): void {
    if (events.length === 0) return;
    const insert = this.#db.prepare('INSERT INTO outbox (event) VALUES (?)');
    this.#db.exec('BEGIN');
    try {
      for (const event of events) insert.run(JSON.stringify(event));
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  /** The oldest events, in the order they happened. */
  peek(max = MAX_EVENTS): { seqs: number[]; events: ArchiveEvent[] } {
    const rows = this.#db
      .prepare(
        'SELECT seq, event FROM outbox WHERE rejected IS NULL ORDER BY seq LIMIT ?',
      )
      .all(max);
    const seqs: number[] = [];
    const events: ArchiveEvent[] = [];
    let size = 0;
    for (const row of rows) {
      const json = String(row.event);
      size += json.length;
      if (events.length > 0 && size > MAX_BATCH_CHARS) break;
      seqs.push(Number(row.seq));
      events.push(JSON.parse(json));
    }
    return { seqs, events };
  }

  remove(seqs: number[]): void {
    const statement = this.#db.prepare('DELETE FROM outbox WHERE seq = ?');
    for (const seq of seqs) statement.run(seq);
  }

  /** Sets an event aside so that it cannot block the ones behind it. */
  reject(seq: number, reason: string): void {
    this.#db
      .prepare('UPDATE outbox SET rejected = ? WHERE seq = ?')
      .run(reason, seq);
  }

  pending(): number {
    const row = this.#db
      .prepare('SELECT count(*) AS n FROM outbox WHERE rejected IS NULL')
      .get();
    return Number(row?.n);
  }

  getSetting(key: string): string | null {
    const row = this.#db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get(key);
    return row ? String(row.value) : null;
  }

  setSetting(key: string, value: string): void {
    this.#db
      .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run(key, value);
  }

  close(): void {
    this.#db.close();
  }
}
