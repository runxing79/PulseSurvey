import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseExport } from '../src/parse-export.ts';

const SG = { timeZone: 'Asia/Singapore' };
const utc = (at?: number) => new Date(at ?? 0).toISOString();

const IOS = [
  '\ufeff[13/12/2026, 9:41:03\u202fPM] Family: \u200eMessages and calls are end-to-end encrypted.',
  '[13/12/2026, 9:41:03\u202fPM] ~\u202fAnn: first line',
  'second: line',
  '',
  'last line',
  '\u200e[13/12/2026, 9:42:00\u202fPM] Bob: \u200eimage omitted',
  '\u200e[13/12/2026, 9:43:00\u202fPM] Bob: \u200e<attached: 00000042-PHOTO-2026-12-13.jpg>',
  '\u200e[13/12/2026, 9:43:30\u202fPM] Bob: Plan.pdf • \u200e3 pages \u200edocument omitted',
  '[13/12/2026, 9:44:00\u202fPM] Ann: ok \u200e<This message was edited>',
  '[13/12/2026, 9:45:00\u202fPM] Ann: \u200eThis message was deleted.',
  '[14/12/2026, 12:05:00\u202fAM] +65 9123 4567: midnight',
].join('\r\n');

test('reads an iPhone export', () => {
  const events = parseExport(IOS, SG);
  assert.deepEqual(
    events.map((e) => [e.authorName, e.kind, e.body, e.mediaName]),
    [
      [null, 'system', 'Messages and calls are end-to-end encrypted.', null],
      ['Ann', 'text', 'first line\nsecond: line\n\nlast line', null],
      ['Bob', 'image', null, null],
      ['Bob', 'image', null, '00000042-PHOTO-2026-12-13.jpg'],
      ['Bob', 'document', null, 'Plan.pdf • 3 pages'],
      ['Ann', 'text', 'ok', null],
      ['Member …4567', 'text', 'midnight', null],
    ],
  );
  assert.equal(utc(events[1]?.sentAt), '2026-12-13T13:41:03.000Z');
  assert.equal(utc(events.at(-1)?.sentAt), '2026-12-13T16:05:00.000Z');
  assert.ok(!JSON.stringify(events).includes('9123'));
});

test('reads an Android export', () => {
  const events = parseExport(
    [
      '12/28/26, 21:41 - Ann added Bob',
      '12/28/26, 21:42 - Bob: IMG-20261228-WA0001.jpg (file attached)',
      'with a caption',
      '12/28/26, 21:43 - Bob: <Media omitted>',
      '12/28/26, 21:44 - Bob: see https://example.com: nice',
    ].join('\n'),
    SG,
  );
  assert.deepEqual(
    events.map((e) => [e.authorName, e.kind, e.body, e.mediaName]),
    [
      [null, 'system', 'Ann added Bob', null],
      ['Bob', 'image', 'with a caption', 'IMG-20261228-WA0001.jpg'],
      ['Bob', 'media', null, null],
      ['Bob', 'text', 'see https://example.com: nice', null],
    ],
  );
  assert.equal(utc(events[0]?.sentAt), '2026-12-28T13:41:00.000Z');
});

test('works out the date order, or asks', () => {
  const day = (date: string) => `${date}, 10:00 - Ann: x`;
  const parse = (dates: string[], dateOrder?: 'dmy' | 'mdy') =>
    parseExport(dates.map(day).join('\n'), { ...SG, dateOrder }).map((e) =>
      utc(e.sentAt).slice(0, 10),
    );
  // Every number is 12 or less, but only one reading runs forwards.
  assert.deepEqual(parse(['01/11/2026', '02/11/2026', '01/12/2026']), [
    '2026-11-01',
    '2026-11-02',
    '2026-12-01',
  ]);
  assert.throws(() => parse(['01/02/2026']), /--date-order/);
  assert.deepEqual(parse(['01/02/2026'], 'dmy'), ['2026-02-01']);
  assert.deepEqual(parse(['2026-12-01']), ['2026-12-01']);
});

test('ids survive a re-import, and repeats stay separate', () => {
  const text = '28/12/2026, 10:00 - Ann: ok\n28/12/2026, 10:00 - Ann: ok';
  const first = parseExport(text, SG).map((e) => e.id);
  const later = parseExport(`${text}\n28/12/2026, 10:01 - Ann: new`, SG);
  assert.equal(new Set(first).size, 2);
  assert.deepEqual(
    later.slice(0, 2).map((e) => e.id),
    first,
  );
});

test('follows daylight saving', () => {
  const at = (date: string) =>
    utc(
      parseExport(`${date}, 12:00 - Ann: x`, { timeZone: 'Europe/London' })[0]
        ?.sentAt,
    );
  assert.equal(at('28/01/2026'), '2026-01-28T12:00:00.000Z');
  assert.equal(at('28/07/2026'), '2026-07-28T11:00:00.000Z');
});

test('refuses a file that is not an export', () => {
  assert.throws(() => parseExport('hello', SG), /No messages found/);
});
