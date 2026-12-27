/**
 * GET /api/messages — a page of messages, newest first.
 * GET /api/export   — everything that matches, as CSV.
 *
 * Both need a signed-in visitor.
 */
import type { Database } from './database.ts';
import { canImport, isSignedIn } from './visitor.ts';

export type MessageRow = {
  id: string;
  sentAt: number;
  authorName: string | null;
  kind: string;
  body: string | null;
  mediaName: string | null;
  edited: number;
};

type Env = { db: Database };
type Cursor = { sentAt: number; id: string };

// instr() rather than LIKE: D1 rejects LIKE patterns over 50 bytes.
const SELECT = `
SELECT id, sent_at AS sentAt, author_name AS authorName, kind, body,
  media_name AS mediaName, edited
FROM messages
WHERE (?1 IS NULL OR instr(lower(body), lower(?1)) > 0)
  AND (?2 IS NULL OR kind = ?2)
  AND (?3 IS NULL OR sent_at >= ?3)
  AND (?4 IS NULL OR sent_at < ?4)
  AND (?5 IS NULL OR (sent_at, id) < (?5, ?6))
ORDER BY sent_at DESC, id DESC
LIMIT ?7`;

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

const forbidden = () =>
  Response.json({ ok: false, error: 'sign_in_required' }, { status: 403 });
const PRIVATE = { 'cache-control': 'private, no-store' };

/** Query: q, kind, from, to (epoch ms), cursor, limit (1–200, default 50). */
export async function handleMessages(
  request: Request,
  env: Env & { uploaderEmails: string },
): Promise<Response> {
  if (!isSignedIn(request)) return forbidden();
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
    .prepare('SELECT max(sent_at) AS latest FROM messages')
    .bind()
    .all<{ latest: number | null }>();
  return Response.json(
    {
      ok: true,
      messages: rows,
      nextCursor: next ? `${next.sentAt}_${next.id}` : null,
      latest: results[0]?.latest ?? null,
      canImport: canImport(request, env.uploaderEmails),
    },
    { headers: PRIVATE },
  );
}

/** Same filters as handleMessages. */
export async function handleExport(
  request: Request,
  env: Env,
): Promise<Response> {
  if (!isSignedIn(request)) return forbidden();
  const url = new URL(request.url);
  const encoder = new TextEncoder();
  let cursor: Cursor | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // The byte-order mark makes Excel read the file as UTF-8.
      controller.enqueue(
        encoder.encode('\ufeffsent_at,author,kind,body,media,edited\r\n'),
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
          r.edited ? 'yes' : '',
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
