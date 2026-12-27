import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { MAX_EVENTS } from '../site/contract.ts';
import { chatId, siteConfig } from './config.ts';
import { parseExport, type DateOrder } from './parse-export.ts';
import { postToSite } from './site-client.ts';

const USAGE = `Usage: npm run backfill -- <_chat.txt> [options]

  --tz <zone>            Time zone of the phone that made the export
                         (default Asia/Singapore)
  --date-order dmy|mdy|ymd
                         Only needed if the file is ambiguous
  --dry-run              Show what was understood, and send nothing`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    tz: { type: 'string', default: 'Asia/Singapore' },
    'date-order': { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
  },
});
const [file] = positionals;
const isDateOrder = (value: string): value is DateOrder =>
  ['dmy', 'mdy', 'ymd'].includes(value);
const dateOrder = values['date-order'];

if (!file || (dateOrder !== undefined && !isDateOrder(dateOrder))) {
  console.error(USAGE);
  process.exit(2);
}

try {
  const events = parseExport(readFileSync(file, 'utf8'), {
    timeZone: values.tz,
    dateOrder,
  });
  const kinds = new Map<string, number>();
  for (const { kind } of events) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  const day = (at?: number) =>
    at ? new Date(at).toLocaleString('en-GB', { timeZone: values.tz }) : '-';
  console.log(
    `${events.length} messages, ${day(events[0]?.sentAt)} to ${day(events.at(-1)?.sentAt)} (${values.tz})`,
  );
  console.log([...kinds].map(([kind, n]) => `${kind}: ${n}`).join(', '));

  if (values['dry-run']) {
    console.log('Dry run: nothing was sent.');
  } else {
    const config = siteConfig();
    // Message bodies can be long, so batches stay well under the size limit.
    const size = MAX_EVENTS / 2;
    for (let i = 0; i < events.length; i += size) {
      await postToSite(config, { chatId, events: events.slice(i, i + size) });
      console.log(`Sent ${Math.min(i + size, events.length)}/${events.length}`);
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  console.error(
    'Running the same command again is safe: nothing is duplicated.',
  );
  process.exitCode = 1;
}
