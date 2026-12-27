# Prompt for ChatGPT

Attach the eight files from this folder: `contract.ts`, `database.ts`,
`import.ts`, `messages.ts`, `parse-export.ts`, `upload.ts`, `visitor.ts` and
`schema.sql`, then paste everything below the line.

---

Use @Sites to build a private website that archives one WhatsApp group chat from
the files WhatsApp's own "Export chat" produces. Save a version for my review; do
not deploy it until I say so.

**Use the attached files as they are.** They are tested. You may move them and
adjust import paths, but do not rewrite their logic, SQL or security checks. If
something in them cannot work on Sites, stop and tell me instead of changing it.

**Storage.** Add a D1 database and create its table from `schema.sql` as a
migration. Do not store the uploaded file anywhere. No R2 is needed.

**Setting.** Add a server-side environment variable called `UPLOADER_EMAILS`: a
comma-separated list of the ChatGPT account emails that may import. I will enter
the value myself in the Site's settings. If it is missing, pass an empty string,
which allows nobody. Never send it to the browser.

**Routes.** All of them run on the server. `db` is the D1 binding.

- `POST /api/import` → `handleImport(request, { db, uploaderEmails })`
- `GET /api/messages` → `handleMessages(request, { db, uploaderEmails })`
- `GET /api/export` → `handleExport(request, { db })`

Pass each request through with its headers unchanged: the handlers read the
signed-in visitor's identity from them. Do not add any other route that touches
the database.

**Reading page.** Shows the archive through `GET /api/messages`:

- Messages grouped by day, newest at the bottom like a chat, opening at the
  latest. Load older ones on scrolling up, using `nextCursor` as `cursor`, and
  keep the scroll position when they arrive. Times in Asia/Singapore.
- Each message shows author, time and text, with a steady colour per author.
  Keep line breaks, make http(s) links clickable, and render everything as plain
  text, never as HTML.
- `edited` adds a small "edited". For kinds other than `text`, show a label or
  icon for the kind with `mediaName` and `body` if present; the media itself is
  not stored. `system` messages have no author and are small, centred and grey.
- A search box (`q`), a kind filter (`kind`) and a date range (`from` and `to`,
  in epoch milliseconds), kept in the URL. A "Download CSV" button opens
  `/api/export` with the same filters.
- "Up to date until …" from `latest`, the time of the newest message.

**Import.** Show an "Import chat" button only when `canImport` is true. It opens
a dialog that works entirely in the browser, using the attached functions:

1. Choose a `.zip` or `.txt` file, by picker or drag and drop, and a time zone
   (default Asia/Singapore, labelled as that of the phone that made the export).
2. Read it with `readExportFile(file)`, then `parseExport(text, { timeZone })`.
   On an `AmbiguousDatesError`, ask whether dates are day/month or month/day,
   showing one from the file, and parse again with `dateOrder` set to `dmy` or
   `mdy`. Show the message of any other error.
3. **Preview before sending anything:** the number of messages, the first and
   last date, the authors, and the last three messages. Ask me to confirm that it
   is the right group, because importing cannot be undone.
4. Send it with `uploadChat(chat, onProgress)`, with a progress bar and a warning
   if I try to leave. On an error show its message and a "Try again" button that
   repeats this step. Then close the dialog and reload the messages.

**Throughout.** Loading, empty, no-results and error states. When the archive is
empty and `canImport` is true, explain how to export from WhatsApp: open the
group, tap its name, "Export chat", "Without media". It has to work well on a
phone, with a keyboard, and in light and dark mode.

**Access.** Only people I invite. Do not make it public.
