# WhatsApp group archive

Copies one WhatsApp group into a private ChatGPT Site, as messages arrive.

```
WhatsApp ──> worker (Render) ──signed POST──> Site: /api/ingest ──> D1
              login + unsent                  Site: page, search, CSV
              messages on disk
_chat.txt ──> npm run backfill ─────────────┘
```

| Folder  | What it is                                                            |
| ------- | --------------------------------------------------------------------- |
| `src/`  | The worker, and the command that imports an exported chat             |
| `site/` | Server code and the prompt that ChatGPT turns into the Site           |
| `test/` | Tests for both. They need no network: `npm test`, `npm run typecheck` |

## Before you start

- **The worker uses an unofficial client** ([Baileys](https://github.com/WhiskeySockets/Baileys)),
  which breaks WhatsApp's terms. The linked number can be banned. Use a spare
  number that is a member of the group, not your main one.
- **Tell the group.** You are storing other people's messages, and in Singapore
  the PDPA may apply.

## Setup

**1. Create the Site.** Follow [`site/PROMPT.md`](site/PROMPT.md). Then:

- Run `openssl rand -hex 32` and save the result as `INGEST_SECRET` in the Site's
  settings.
- Deploy it, still private.
- Ask ChatGPT: _"Generate a Sign in with ChatGPT bypass token for this site so my
  service can call it."_ A private Site turns the worker away without it.

**2. Deploy the worker.** In Render, choose **New → Blueprint**, pick this
repository and set the Blueprint path to `whatsapp-ingest/render.yaml`. It is
separate from the survey's Blueprint. Fill in:

| Variable             | Value                                                          |
| -------------------- | -------------------------------------------------------------- |
| `SITE_URL`           | The Site's address                                             |
| `INGEST_SECRET`      | The same value as on the Site                                  |
| `SITES_BYPASS_TOKEN` | The token from step 1                                          |
| `WA_PHONE`           | The number to link, with country code                          |
| `WA_GROUP`           | The group's exact name, capitals and emoji included, or its id |

**3. Link WhatsApp.** The worker's log shows a pairing code. On the phone:
**Linked devices → Link a device → Link with phone number instead**. Check
`WA_GROUP` first: WhatsApp sends recent history only once, right after linking,
and a wrong name loses it. The log should say `Archiving the group`.

**4. Import older messages** (optional). In WhatsApp, open the group and choose
**Export chat → Without media**. Unzip it, then on your computer:

```bash
npm ci
cp .env.example .env      # SITE_URL, INGEST_SECRET and SITES_BYPASS_TOKEN
npm run backfill -- _chat.txt --dry-run
npm run backfill -- _chat.txt
```

Check the dates in the dry run before sending. Importing again is safe.

## How it behaves

- **Only that group.** Messages from other chats are not even decrypted.
- **Outages.** Unsent messages wait on disk and are retried until the Site
  confirms them.
- **Edits and deletions** are followed. Deleting for everyone also removes the
  text from the archive. Forged ones, where the sender is neither the author nor
  an admin, are ignored.
- **Phone numbers** of senders never leave the worker; the Site gets a keyed hash.
  Numbers written inside a message are kept as they are.
- **The worker can write but not read.** Reading requires a signed-in visitor.

## Limits

- Photos, voice notes and files are listed, but not stored. Reactions, poll votes
  and live "X joined" notices are skipped.
- Exports have no message ids, so overlaps are matched by minute and text. A
  media message may appear twice, and deleting an imported message in WhatsApp
  does not remove it here.
- Sites has no built-in database backup. Use **Export CSV** now and then.

## If it stops

| Log                                    | Do this                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `not answered by /api/ingest`          | Check `SITE_URL`, and generate a new bypass token. A new token replaces the old one.                   |
| `bad_signature`                        | `INGEST_SECRET` differs between Render and the Site. The Site may need publishing again to pick it up. |
| `This account is in no group called …` | Fix `WA_GROUP`. The log lists the groups it can see.                                                   |
| `WhatsApp ended this session`          | In the Render shell: `rm /var/data/whatsapp-login.db*`, then restart and link again.                   |
