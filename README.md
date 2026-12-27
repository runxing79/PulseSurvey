# Team Pulse — anonymous survey

A short, anonymous team survey with a private, threshold-protected report.

- `/` — the five-step anonymous survey.
- `/report` — passcode-protected aggregate report with CSV export.

Submissions carry no identity: the client generates a random UUID purely to
make retries idempotent, and nothing links a row back to a person. The report
stays locked until at least **5** submissions exist, and free-text comments are
shuffled independently per question so answers cannot be re-joined into a
single person's response.

## Stack

Next.js 15 (App Router) · React 19 · Tailwind CSS 4 · shadcn/base-ui ·
Drizzle ORM · PostgreSQL.

## Local development

```bash
npm install
cp .env.example .env.local        # then edit DATABASE_URL and REPORT_ACCESS_PASSCODE
npm run db:migrate                # creates the survey_responses table
npm run dev
```

## Environment variables

| Variable                 | Required | Purpose                                                                                                                                  |
| ------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`           | yes      | PostgreSQL connection string.                                                                                                            |
| `REPORT_ACCESS_PASSCODE` | yes      | Passcode that unlocks `/report`. Without it the report is unreachable.                                                                   |
| `REPORT_SESSION_SECRET`  | no       | Signs the report session cookie. Defaults to the passcode; set it explicitly so a passcode change does not invalidate the cookie format. |
| `DATABASE_SSL`           | no       | Set to `disable` for a local database with no TLS.                                                                                       |
| `DATABASE_POOL_MAX`      | no       | Connection pool size (default `5`).                                                                                                      |

## Deploying to Render

`render.yaml` is a Render Blueprint that provisions the web service and a
PostgreSQL instance together.

1. Push this branch to GitHub.
2. In Render: **New → Blueprint**, pick this repository, and apply.
3. Render creates `team-pulse-db` and `team-pulse-survey`, wires `DATABASE_URL`
   from the database, and generates `REPORT_ACCESS_PASSCODE` and
   `REPORT_SESSION_SECRET`.
4. Read the generated passcode from the service's **Environment** tab — it is
   what unlocks `/report`.

Migrations run from the start command (`npm run db:migrate && npm run start`),
so the schema is applied on every deploy. The migration is idempotent.

The build runs `npm ci --include=dev`: Render sets `NODE_ENV=production`, which
makes npm omit devDependencies, but the build needs them (Tailwind's PostCSS
plugin, TypeScript). The migration runner is plain JavaScript and uses only
runtime dependencies, so the start command never needs a devDependency.

### Notes on the Render free tier

- Free web services sleep after ~15 minutes of inactivity; the first request
  after that takes a few seconds.
- Free PostgreSQL instances expire 30 days after creation. Upgrade the database
  to a paid plan before then, or the survey data is deleted with it.

## Scripts

| Script                            | Does                                      |
| --------------------------------- | ----------------------------------------- |
| `npm run dev`                     | Development server.                       |
| `npm run build`                   | Production build.                         |
| `npm run start`                   | Production server.                        |
| `npm run db:generate`             | Generate a migration from `db/schema.ts`. |
| `npm run db:migrate`              | Apply pending migrations.                 |
| `npm run lint` / `npm run format` | oxlint / oxfmt.                           |
| `npm run typecheck`               | `tsc --noEmit`.                           |

## WhatsApp group archive

[`whatsapp-ingest/`](whatsapp-ingest/README.md) is a separate service with its own
dependencies and Render Blueprint. It shares nothing with the survey.
