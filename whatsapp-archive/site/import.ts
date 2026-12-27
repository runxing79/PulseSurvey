/**
 * POST /api/import — stores one batch of an exported chat.
 *
 * Safe to repeat: a message has the same id in every export, so overlapping
 * exports merge and an interrupted upload can simply be started again.
 */
import {
  KINDS,
  MAX_BATCH_BYTES,
  MAX_ITEMS,
  type ChatMessage,
  type ImportBatch,
  type Revision,
} from './contract.ts';
import type { Database, Statement } from './database.ts';
import { canImport } from './visitor.ts';

/** On a repeat only the name changes: contacts get saved and renamed. */
const STORE = `
INSERT INTO messages (id, sent_at, author_name, kind, body, media_name, edited)
SELECT value->>'id', value->>'sentAt', value->>'authorName', value->>'kind',
  value->>'body', value->>'mediaName', value->>'edited'
FROM json_each(?1) WHERE true
ON CONFLICT (id) DO UPDATE SET author_name = excluded.author_name`;

const REMOVE_OLD_VERSIONS = `
DELETE FROM messages WHERE id IN (
  SELECT m.id FROM json_each(?1) AS r CROSS JOIN messages AS m
  WHERE m.sent_at = r.value->>'sentAt' AND NOT EXISTS (
    SELECT 1 FROM json_each(r.value, '$.keep') AS k WHERE k.value = m.id
  )
)`;

export async function handleImport(
  request: Request,
  env: { db: Database; uploaderEmails: string },
): Promise<Response> {
  if (request.method !== 'POST') return reply(405, 'method_not_allowed');
  if (!canImport(request, env.uploaderEmails)) return reply(403, 'not_allowed');
  // Other websites cannot send this content type here without permission,
  // which keeps them from importing on the visitor's behalf.
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return reply(415, 'json_required');
  }
  const raw = await request.text();
  if (raw.length > MAX_BATCH_BYTES) return reply(413, 'too_large');
  const batch = parse(raw);
  if (!batch) return reply(400, 'bad_batch');

  const statements: Statement[] = [];
  const add = (sql: string, rows: object[]) => {
    if (rows.length > 0) {
      statements.push(env.db.prepare(sql).bind(JSON.stringify(rows)));
    }
  };
  add(STORE, batch.messages);
  add(REMOVE_OLD_VERSIONS, batch.revisions);
  if (statements.length > 0) await env.db.batch(statements);
  return Response.json({ ok: true });
}

function reply(status: number, error: string): Response {
  return Response.json({ ok: false, error }, { status });
}

function parse(raw: string): ImportBatch | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { messages, revisions } = value;
  if (!isList(messages, isMessage) || !isList(revisions, isRevision)) {
    return null;
  }
  return { messages, revisions };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isList = <T>(v: unknown, check: (x: unknown) => x is T): v is T[] =>
  Array.isArray(v) && v.length <= MAX_ITEMS && v.every(check);
const isId = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{24}$/.test(v);
const isTime = (v: unknown) => Number.isSafeInteger(v) && Number(v) > 0;
const isText = (v: unknown) => v === null || typeof v === 'string';

const isMessage = (m: unknown): m is ChatMessage =>
  isRecord(m) &&
  isId(m.id) &&
  isTime(m.sentAt) &&
  KINDS.some((kind) => kind === m.kind) &&
  typeof m.edited === 'boolean' &&
  [m.authorName, m.body, m.mediaName].every(isText);

const isRevision = (r: unknown): r is Revision =>
  isRecord(r) &&
  isTime(r.sentAt) &&
  Array.isArray(r.keep) &&
  r.keep.every(isId);
