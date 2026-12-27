# WhatsApp group archive

A private ChatGPT Site that archives one WhatsApp group from the files WhatsApp's
own **Export chat** produces. Nothing connects to WhatsApp, so there is no
unofficial client and no risk to the account.

```
phone: Export chat ──> Site, in the browser: unzip, parse, preview
                                 │ batches
                                 v
                       Site, on the server: /api/import ──> D1
                                            page, search, CSV
```

`site/` holds the code and the prompt that ChatGPT turns into the Site. The page
around it is ChatGPT's work. `test/` needs no network: run `npm install`, then
`npm test` and `npm run typecheck`.

## Setup

1. Follow [`site/PROMPT.md`](site/PROMPT.md).
2. In the Site's settings, set `UPLOADER_EMAILS` to the email of your ChatGPT
   account. Until then nobody can import.
3. Review it, deploy it, and invite the people who may read it.

Tell the group. You are storing other people's messages, and in Singapore the
PDPA may apply.

## Adding messages

1. In WhatsApp, open the group, tap its name, then **Export chat → Without
   media**. Save the file.
2. On the Site, choose **Import chat** and check the preview.

Overlapping exports merge, so there is no need to remember where the last one
ended. WhatsApp limits an export to about 40,000 messages; as long as each one
reaches back to the previous one, the archive has no gaps.

If **Export chat** is missing, the group has _Advanced chat privacy_ turned on,
which blocks it.

## Good to know

- **Use the same phone and always "Without media".** iPhones record seconds and
  Android phones do not, so mixing them stores messages twice. So does mixing
  exports with and without media.
- **Edits and deletions** that show up in a later export replace the earlier
  version. Ones older than the export reaches do not.
- **Phone numbers** of senders who are not in your contacts are shortened to their
  last four digits before anything is sent. Numbers in message text are kept.
- **The phone's language should be English.** In others, messages import fine but
  media, edits and deletions are not recognised.
- **There is no undo,** and Sites has no built-in database backup. Use
  **Download CSV** now and then.
