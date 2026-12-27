import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatMessage } from '../site/contract.ts';
import { handleImport } from '../site/import.ts';
import { handleExport, handleMessages } from '../site/messages.ts';
import { OWNER, as, openSite } from './helpers.ts';

const get = (query = '', headers: Record<string, string> = as('guest@x.com')) =>
  new Request(`https://site.test/api/messages${query}`, { headers });

const valid: ChatMessage = {
  id: 'a'.repeat(24),
  sentAt: 1,
  authorName: 'Ann',
  kind: 'text',
  body: 'hello',
  mediaName: null,
  edited: false,
};
const post = (
  headers: Record<string, string>,
  body: unknown = { messages: [valid], revisions: [] },
) =>
  new Request('https://site.test/api/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

test('only listed people can import', async () => {
  const { env, rows } = openSite();
  assert.equal((await handleImport(post({}), env)).status, 403);
  assert.equal((await handleImport(post(as('guest@x.com')), env)).status, 403);
  for (const uploaderEmails of ['', ' , ']) {
    const none = { ...env, uploaderEmails };
    assert.equal((await handleImport(post(as(OWNER)), none)).status, 403);
    assert.equal((await handleImport(post({}), none)).status, 403);
  }
  assert.equal(rows().length, 0);
  const upper = post(as('Owner@Example.com'));
  assert.equal((await handleImport(upper, env)).status, 200);
  assert.equal(rows().length, 1);
});

test('refuses form posts and malformed batches', async () => {
  const { env, rows } = openSite();
  const form = post({ ...as(OWNER), 'content-type': 'text/plain' });
  assert.equal((await handleImport(form, env)).status, 415);
  for (const body of [
    null,
    { messages: [valid] },
    { messages: [valid, { ...valid, kind: 'nonsense' }], revisions: [] },
    { messages: [{ ...valid, id: 'x' }], revisions: [] },
    { messages: Array(501).fill(valid), revisions: [] },
    { messages: [], revisions: [{ sentAt: 1, keep: 'all' }] },
  ]) {
    const response = await handleImport(post(as(OWNER), body), env);
    assert.equal(response.status, 400);
  }
  assert.equal(rows().length, 0);
});

test('overlapping exports merge, whoever made them', async () => {
  const { importText, rows } = openSite();
  const first = [
    '13/12/2026, 10:00 - Ann: one',
    '13/12/2026, 10:01 - +65 9123 4567: two',
    '13/12/2026, 10:01 - Ann: two',
  ];
  await importText(first.join('\n'));
  const before = rows();
  await importText(first.join('\n'));
  assert.deepEqual(rows(), before);
  // Another phone has the number saved, and starts later in the chat.
  await importText(
    [
      '13/12/2026, 10:01 - Bob: two',
      '13/12/2026, 10:01 - Annie: two',
      '13/12/2026, 10:02 - Bob: three',
    ].join('\n'),
  );
  assert.deepEqual(
    rows()
      .map((r) => `${r.author_name}: ${r.body}`)
      .toSorted(),
    ['Ann: one', 'Annie: two', 'Bob: three', 'Bob: two'],
  );
});

test('edits and deletions replace what an earlier export stored', async () => {
  const { importText, rows } = openSite();
  await importText(
    [
      '13/12/2026, 10:00 - Ann: tpyo',
      '13/12/2026, 10:00 - Bob: same minute',
      '13/12/2026, 10:01 - Bob: regret',
      '13/12/2026, 10:02 - Bob: stays',
    ].join('\n'),
  );
  await importText(
    [
      '13/12/2026, 10:00 - Ann: typo <This message was edited>',
      '13/12/2026, 10:00 - Bob: same minute',
      '13/12/2026, 10:01 - Bob: This message was deleted',
      '13/12/2026, 10:03 - Bob: newer',
    ].join('\n'),
  );
  assert.deepEqual(
    rows()
      .map((r) => `${r.body}${r.edited ? ' (edited)' : ''}`)
      .toSorted(),
    ['newer', 'same minute', 'stays', 'typo (edited)'],
  );
});

test('reading needs a signed-in visitor', async () => {
  const { env } = openSite();
  assert.equal((await handleMessages(get('', {}), env)).status, 403);
  assert.equal((await handleExport(get('', {}), env)).status, 403);
});

test('pages through ties, filters, and says who may import', async () => {
  const { env, importText } = openSite();
  const read = async (query: string, headers?: Record<string, string>) =>
    (await handleMessages(get(query, headers), env)).json();
  assert.equal((await read('')).latest, null);
  await importText(
    [
      '13/12/2026, 10:00 - Ann: a',
      '13/12/2026, 10:00 - Bob: 100% _sure_',
      '13/12/2026, 10:00 - Ann: c',
      '13/12/2026, 10:01 - Ann: <Media omitted>',
    ].join('\n'),
  );
  const ids: string[] = [];
  let cursor = '';
  do {
    const result = await read(`?limit=1${cursor && `&cursor=${cursor}`}`);
    ids.push(...result.messages.map((m: { id: string }) => m.id));
    cursor = result.nextCursor ?? '';
  } while (cursor);
  assert.equal(new Set(ids).size, 4);
  assert.equal(ids.length, 4);

  const ten = Date.UTC(2026, 11, 13, 2);
  assert.equal((await read('?q=%25%20_SURE')).messages.length, 1);
  assert.equal((await read('?kind=media')).messages.length, 1);
  assert.equal((await read(`?from=${ten + 1}`)).messages.length, 1);
  assert.equal((await read(`?to=${ten + 1}`)).messages.length, 3);
  assert.equal((await read('')).latest, ten + 60_000);
  assert.equal((await read('')).canImport, false);
  assert.equal((await read('', as(OWNER))).canImport, true);
});

test('CSV covers every page and defuses formulas', async () => {
  const { env, importText } = openSite();
  const lines = Array.from({ length: 1200 }, (_, i) => `m${i}`);
  await importText(
    [...lines, '=1+1, "a"\nb']
      .map((body) => `13/12/2026, 10:00 - Ann: ${body}`)
      .join('\n'),
  );
  const csv = await (await handleExport(get(), env)).text();
  assert.equal(csv.split('\r\n').length, 1 + 1201 + 1);
  assert.ok(csv.includes(`"'=1+1, ""a""\nb"`));
});
