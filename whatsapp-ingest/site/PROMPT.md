# Prompt for ChatGPT

Attach `contract.ts`, `database.ts`, `ingest.ts`, `messages.ts` and `schema.sql`
from this folder, then paste everything below the line.

---

Use @Sites to build a private website that archives one WhatsApp group chat.
Save a version for my review; do not deploy it until I say so.

**Use the attached files as they are.** They are tested and a separate service
depends on them. You may move them and adjust import paths, but do not rewrite
their logic, SQL or security checks. If something in them cannot work on Sites,
stop and tell me instead of changing it.

**Storage.** Add a D1 database and create its tables from `schema.sql` as a
migration. No R2 is needed.

**Secret.** Add a server-side secret called `INGEST_SECRET`. I will enter the
value myself in the Site's settings. Never show, log or send it to the browser.

**Routes.** All of them run on the server. `db` is the D1 binding and `chatId`
is `"main"`.

- `POST /api/ingest` → `handleIngest(request, { db, ingestSecret })`. Pass the
  request through untouched: the handler checks a signature over the raw body,
  so nothing may read or re-encode it first.
- `GET /api/messages` → `handleMessages(request, { db, chatId })`
- `GET /api/export` → `handleExport(request, { db, chatId })`

Do not add any other route that reads the database.

**Page.** One page that shows the archive through `GET /api/messages`:

- Messages grouped by day, newest at the bottom like a chat, opening at the
  latest. Load older ones on scrolling up, using `nextCursor` as `cursor`, and
  keep the scroll position when they arrive. Times in Asia/Singapore.
- Each message shows author, time and text, with a steady colour per author.
  Keep line breaks, make http(s) links clickable, and render everything as plain
  text, never as HTML.
- `quotedAuthor` and `quotedBody` appear as a small quote above the message.
- `editedAt` adds "edited". `deletedAt` replaces the content with "This message
  was deleted". For kinds other than `text`, show a label or icon for the kind
  with `mediaName` and `body` if present; the files themselves are not stored.
  `system` messages are small, centred and grey.
- A search box (`q`), a kind filter (`kind`) and a date range (`from` and `to`,
  in epoch milliseconds), kept in the URL. An "Export CSV" button opens
  `/api/export` with the same filters.
- A sync indicator from `sync`. Show "Live" if `connected` is true and
  `lastSeenAt` is under 30 minutes ago, otherwise a clear warning with the last
  time it was seen. If `sync` is null, show "Not connected yet".
- Loading, empty, no-results and error states. It has to work well on a phone,
  with a keyboard, and in light and dark mode.

**Access.** Only people I invite. Do not make it public.
