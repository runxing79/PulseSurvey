/**
 * GET /api/messages — a page of messages, newest first.
 * GET /api/export   — everything that matches, as CSV.
 *
 * Both need a signed-in visitor. The worker's bypass token passes the Site's
 * sign-in gate but carries no identity, so it can write and never read.
 */
import type { Database } from './database.ts';

export type MessageRow = {
  id: string;
  sentAt: number;
  authorName: string;
  kind: string;
  body: string | null;
  mediaName: string | null;
  quotedId: string | null;
  quotedAuthor: string | null;
  quotedBody: string | null;
  editedAt: number | null;
  deletedAt: number | null;
};

type Env = { db: Database; chatId: string };
type Cursor = { sentAt: number; id: string };

const NAME = (table: string) => `COALESCE(${table}.author_name, (
  SELECT n.author_name FROM messages AS n WHERE n.chat_id = ${table}.chat_id
    AND n.author_id = ${table}.author_id AND n.author_name IS NOT NULL
  ORDER BY n.sent_at DESC LIMIT 1))`;

// instr() rather than LIKE: D1 rejects LIKE patterns over 50 bytes.
const SELECT = `
SELECT m.id, m.sent_at AS sentAt, COALESCE(${NAME('m')}, 'Unknown') AS authorName,
  m.kind, m.body, m.media_name AS mediaName, m.quoted_id AS quotedId,
  CASE WHEN q.id IS NULL THEN NULL ELSE COALESCE(${NAME('q')}, 'Unknown') END
    AS quotedAuthor,
  substr(q.body, 1, 200) AS quotedBody,
  m.edited_at AS editedAt, m.deleted_at AS deletedAt
FROM messages AS m
LEFT JOIN messages AS q ON q.chat_id = m.chat_id AND q.id = m.quoted_id
WHERE m.chat_id = ?1
  AND (?2 IS NULL OR instr(lower(m.body), lower(?2)) > 0)
  AND (?3 IS NULL OR m.kind = ?3)
  AND (?4 IS NULL OR m.sent_at >= ?4)
  AND (?5 IS NULL OR m.sent_at < ?5)
  AND (?6 IS NULL OR (m.sent_at, m.id) < (?6, ?7))
ORDER BY m.sent_at DESC, m.id DESC
LIMIT ?8`;

async function page(
  url: URL,
  env: Env,
  cursor: Cursor | null,
  limit: number,
): Promise<{ rows: MessageRow[]; next: Cursor | null }> {
  const text = (name: string) => url.searchParams.get(name)?.trim() || null;
  const time = (name: string) => {
    const value = Number(text(name) ?? Number.NaN);
    return Number.isSafeInteger(value) ? value : null;
  };
  const { results } = await env.db
    .prepare(SELECT)
    .bind(
      env.chatId,
      text('q'),
      text('kind'),
      time('from'),
      time('to'),
      cursor?.sentAt ?? null,
      cursor?.id ?? null,
      limit + 1,
    )
    .all<MessageRow>();
  const rows = results.slice(0, limit);
  const last = rows.at(-1);
  const next =
    results.length > limit && last
      ? { sentAt: last.sentAt, id: last.id }
      : null;
  return { rows, next };
}

const signedIn = (request: Request) =>
  Boolean(request.headers.get('oai-authenticated-user-email'));
const forbidden = () =>
  Response.json({ ok: false, error: 'sign_in_required' }, { status: 403 });
const PRIVATE = { 'cache-control': 'private, no-store' };

/** Query: q, kind, from, to (epoch ms), cursor, limit (1–200, default 50). */
export async function handleMessages(
  request: Request,
  env: Env,
): Promise<Response> {
  if (!signedIn(request)) return forbidden();
  const url = new URL(request.url);
  const [, sentAt, id] =
    /^(\d+)_(.+)$/.exec(url.searchParams.get('cursor') ?? '') ?? [];
  const limit = Math.min(
    Math.max(Number.parseInt(url.searchParams.get('limit') ?? '', 10) || 50, 1),
    200,
  );
  const { rows, next } = await page(
    url,
    env,
    sentAt && id ? { sentAt: Number(sentAt), id } : null,
    limit,
  );
  const { results } = await env.db
    .prepare(
      'SELECT connected, last_seen_at AS lastSeenAt FROM sync_status WHERE chat_id = ?1',
    )
    .bind(env.chatId)
    .all<{ connected: number; lastSeenAt: number }>();
  const sync = results[0];
  return Response.json(
    {
      ok: true,
      messages: rows,
      nextCursor: next ? `${next.sentAt}_${next.id}` : null,
      sync: sync
        ? { connected: sync.connected === 1, lastSeenAt: sync.lastSeenAt }
        : null,
    },
    { headers: PRIVATE },
  );
}

/** Same filters as handleMessages. */
export async function handleExport(
  request: Request,
  env: Env,
): Promise<Response> {
  if (!signedIn(request)) return forbidden();
  const url = new URL(request.url);
  const encoder = new TextEncoder();
  let cursor: Cursor | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // The byte-order mark makes Excel read the file as UTF-8.
      controller.enqueue(
        encoder.encode(
          '\ufeffsent_at,author,kind,body,media,edited,deleted\r\n',
        ),
      );
    },
    async pull(controller) {
      const { rows, next } = await page(url, env, cursor, 1000);
      const lines = rows.map((r) =>
        [
          new Date(r.sentAt).toISOString(),
          r.authorName,
          r.kind,
          r.body,
          r.mediaName,
          r.editedAt ? 'yes' : '',
          r.deletedAt ? 'yes' : '',
        ]
          .map(csvCell)
          .join(','),
      );
      if (lines.length > 0) {
        controller.enqueue(encoder.encode(`${lines.join('\r\n')}\r\n`));
      }
      cursor = next;
      if (!next) controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      ...PRIVATE,
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="whatsapp-messages.csv"',
    },
  });
}

function csvCell(value: string | null): string {
  let text = value ?? '';
  // Stops spreadsheets from running a message as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
