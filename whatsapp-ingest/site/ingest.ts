/**
 * POST /api/ingest — called by the worker, never by a browser.
 *
 * Every statement is safe to repeat, so the worker can resend a batch whenever
 * it did not see the reply.
 */
import {
  KINDS,
  MAX_EVENTS,
  MAX_PAYLOAD_BYTES,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  matchText,
  verify,
  type ArchiveEvent,
  type IngestPayload,
} from './contract.ts';
import type { Database, Statement } from './database.ts';

const UPSERT = `
INSERT INTO messages (chat_id, id, source, sent_at, sent_minute, author_id,
  author_name, kind, body, media_name, quoted_id, match_text)
SELECT ?1, e.value->>'id', e.value->>'source', e.value->>'sentAt',
  e.value->>'minute', e.value->>'authorId', e.value->>'authorName',
  e.value->>'kind', e.value->>'body', e.value->>'mediaName',
  e.value->>'quotedId', e.value->>'match'
FROM json_each(?2) AS e
WHERE e.value->>'source' = 'live' OR NOT EXISTS (
  SELECT 1 FROM messages AS m
  WHERE m.chat_id = ?1 AND m.source = 'live'
    AND m.sent_minute = e.value->>'minute' AND m.match_text = e.value->>'match'
)
ON CONFLICT (chat_id, id) DO NOTHING`;

/** The live copy has a real id, so it replaces the one from an export. */
const DROP_EXPORT_COPIES = `
DELETE FROM messages WHERE chat_id = ?1 AND source = 'export' AND id IN (
  SELECT m.id FROM json_each(?2) AS e CROSS JOIN messages AS m
  WHERE e.value->>'source' = 'live' AND m.chat_id = ?1 AND m.source = 'export'
    AND m.sent_minute = e.value->>'minute' AND m.match_text = e.value->>'match'
)`;

/** Only the author can edit; WhatsApp leaves enforcing that to each client. */
const EDIT = `
UPDATE messages SET body = e.body, match_text = e.match, edited_at = e.at
FROM (SELECT value->>'id' AS id, value->>'body' AS body, value->>'match' AS match,
  value->>'at' AS at, value->>'actorId' AS actor FROM json_each(?2)) AS e
WHERE messages.chat_id = ?1 AND messages.id = e.id
  AND messages.author_id = e.actor AND messages.deleted_at IS NULL
  AND (messages.edited_at IS NULL OR messages.edited_at <= e.at)`;

/** Deleting for everyone removes the content here too, and leaves a marker. */
const DELETE = `
UPDATE messages SET body = NULL, media_name = NULL, match_text = '',
  deleted_at = e.at
FROM (SELECT value->>'id' AS id, value->>'at' AS at, value->>'actorId' AS actor,
  value->>'byAdmin' AS by_admin FROM json_each(?2)) AS e
WHERE messages.chat_id = ?1 AND messages.id = e.id
  AND messages.deleted_at IS NULL
  AND (messages.author_id = e.actor OR e.by_admin = 1)`;

const STATUS = `
INSERT INTO sync_status (chat_id, connected, last_seen_at) VALUES (?1, ?2, ?3)
ON CONFLICT (chat_id) DO UPDATE SET connected = excluded.connected,
  last_seen_at = excluded.last_seen_at`;

export async function handleIngest(
  request: Request,
  env: { db: Database; ingestSecret: string },
): Promise<Response> {
  if (request.method !== 'POST') return reply(405, 'method_not_allowed');
  if (Number(request.headers.get('content-length')) > MAX_PAYLOAD_BYTES) {
    return reply(413, 'too_large');
  }
  const raw = await request.text();
  const authentic = await verify(
    env.ingestSecret,
    request.headers.get(TIMESTAMP_HEADER),
    request.headers.get(SIGNATURE_HEADER),
    raw,
  );
  if (!authentic) return reply(401, 'bad_signature');

  const payload = parse(raw);
  if (!payload) return reply(400, 'bad_payload');

  const { chatId, events, status } = payload;
  const messages = events
    .filter((e) => e.type === 'message')
    .map((e) => ({
      ...e,
      minute: Math.floor(e.sentAt / 60_000),
      match: matchText(e.kind, e.body),
    }));
  // One edit per message: SQLite picks arbitrarily when several rows match.
  const edits = new Map<string, object>();
  for (const e of events
    .filter((e) => e.type === 'edit')
    .sort((a, b) => a.at - b.at)) {
    edits.set(`${e.id}|${e.actorId}`, {
      ...e,
      match: matchText('text', e.body),
    });
  }
  const deletes = events.filter((e) => e.type === 'delete');

  const statements: Statement[] = [];
  const add = (sql: string, rows: object[]) => {
    if (rows.length > 0) {
      statements.push(env.db.prepare(sql).bind(chatId, JSON.stringify(rows)));
    }
  };
  add(DROP_EXPORT_COPIES, messages);
  add(UPSERT, messages);
  add(EDIT, [...edits.values()]);
  add(DELETE, deletes);
  if (status) {
    statements.push(
      env.db.prepare(STATUS).bind(chatId, status.connected ? 1 : 0, Date.now()),
    );
  }
  if (statements.length > 0) await env.db.batch(statements);
  return Response.json({ ok: true, accepted: events.length });
}

function reply(status: number, error: string): Response {
  return Response.json({ ok: false, error }, { status });
}

function parse(raw: string): IngestPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { chatId, events, status } = value;
  if (!isId(chatId) || !Array.isArray(events) || events.length > MAX_EVENTS) {
    return null;
  }
  if (!events.every(isEvent)) return null;
  if (status === undefined) return { chatId, events };
  if (!isRecord(status) || typeof status.connected !== 'boolean') return null;
  return { chatId, events, status: { connected: status.connected } };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
const isId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 128;
const isTime = (v: unknown) => Number.isSafeInteger(v) && Number(v) > 0;
const isText = (v: unknown) => v === null || typeof v === 'string';

function isEvent(e: unknown): e is ArchiveEvent {
  if (!isRecord(e) || !isId(e.id)) return false;
  switch (e.type) {
    case 'message':
      return (
        (e.source === 'live' || e.source === 'export') &&
        isTime(e.sentAt) &&
        KINDS.some((k) => k === e.kind) &&
        [e.authorId, e.authorName, e.body, e.mediaName, e.quotedId].every(
          isText,
        )
      );
    case 'edit':
      return isTime(e.at) && isText(e.actorId) && isText(e.body);
    case 'delete':
      return (
        isTime(e.at) && isText(e.actorId) && typeof e.byAdmin === 'boolean'
      );
    default:
      return false;
  }
}
