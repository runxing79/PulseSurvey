import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleIngest } from '../site/ingest.ts';
import { handleExport, handleMessages } from '../site/messages.ts';
import { NOON, SECRET, message, openSite, signedRequest } from './helpers.ts';

const visitor = { 'oai-authenticated-user-email': 'someone@example.com' };
const get = (query = '', headers: Record<string, string> = visitor) =>
  new Request(`https://site.test/api/messages${query}`, { headers });

test('rejects unsigned, tampered, stale and wrongly signed requests', async () => {
  const { db, rows } = openSite();
  const env = { db, ingestSecret: SECRET };
  const body = JSON.stringify({ chatId: 'main', events: [message()] });
  const good = await signedRequest(body);
  const requests = [
    new Request('https://site.test/api/ingest', { method: 'POST', body }),
    new Request(good.url, {
      method: 'POST',
      headers: good.headers,
      body: body.replace('hello', 'forged'),
    }),
    await signedRequest(body, { at: Date.now() - 10 * 60_000 }),
    await signedRequest(body, { secret: 'x'.repeat(32) }),
  ];
  for (const request of requests) {
    assert.equal((await handleIngest(request, env)).status, 401);
  }
  const noSecret = { db, ingestSecret: '' };
  assert.equal((await handleIngest(good, noSecret)).status, 401);
  assert.equal(rows().length, 0);
});

test('rejects malformed events as a whole', async () => {
  const { ingest, rows } = openSite();
  const bad = { ...message({ id: 'A2' }), kind: 'nonsense' };
  // @ts-expect-error deliberately invalid
  assert.equal((await ingest([message(), bad])).status, 400);
  assert.equal(rows().length, 0);
});

test('storing the same batch twice changes nothing', async () => {
  const { ingest, rows } = openSite();
  const batch = [message(), message({ id: 'A2', body: 'again' })];
  assert.equal((await ingest(batch)).status, 200);
  const before = rows();
  await ingest(batch);
  assert.deepEqual(rows(), before);
  assert.equal(before.length, 2);
});

test('only the author can edit, and the newest edit wins', async () => {
  const { ingest, rows } = openSite();
  await ingest([message()]);
  await ingest([
    { type: 'edit', id: 'A1', at: NOON + 9, actorId: 'mallory', body: 'fake' },
    { type: 'edit', id: 'A1', at: NOON + 5, actorId: 'ann', body: 'second' },
    { type: 'edit', id: 'A1', at: NOON + 2, actorId: 'ann', body: 'first' },
  ]);
  assert.equal(rows()[0]?.body, 'second');
  await ingest([
    { type: 'edit', id: 'A1', at: NOON + 1, actorId: 'ann', body: 'late' },
  ]);
  assert.equal(rows()[0]?.body, 'second');
});

test('a delete needs the author or an admin, and removes the content', async () => {
  const { ingest, rows } = openSite();
  await ingest([message(), message({ id: 'A2' })]);
  const at = NOON + 1;
  const attempt = (id: string, actorId: string, byAdmin = false) =>
    ingest([{ type: 'delete', id, at, actorId, byAdmin }]);
  await attempt('A1', 'mallory');
  assert.equal(rows()[0]?.body, 'hello');
  await attempt('A1', 'ann');
  await attempt('A2', 'boss', true);
  for (const row of rows()) {
    assert.equal(row.body, null);
    assert.equal(row.match_text, '');
    assert.equal(row.deleted_at, at);
  }
  // Neither a replay nor a late edit brings the text back.
  await ingest([
    message(),
    { type: 'edit', id: 'A1', at: NOON + 99, actorId: 'ann', body: 'back' },
  ]);
  assert.equal(rows()[0]?.body, null);
});

test('export and live copies merge in either order', async () => {
  const live = message({ sentAt: NOON + 41_000, body: 'hi @6591234567 !' });
  const exported = message({
    id: 'export-1',
    source: 'export',
    authorId: 'export-ann',
    body: 'hi @\u2068Bob Tan\u2069 !',
  });
  const other = message({ id: 'export-2', source: 'export', body: 'older' });
  for (const order of [
    [live, exported],
    [exported, live],
  ]) {
    const { ingest, rows } = openSite();
    await ingest([other]);
    for (const event of order) await ingest([event]);
    assert.deepEqual(
      rows()
        .map((r) => r.id)
        .sort(),
      ['A1', 'export-2'],
    );
  }
});

test('reading needs a signed-in visitor; the worker has no identity', async () => {
  const { db } = openSite();
  const env = { db, chatId: 'main' };
  assert.equal((await handleMessages(get('', {}), env)).status, 403);
  assert.equal((await handleExport(get('', {}), env)).status, 403);
});

test('pages, filters, names, quotes and sync status', async () => {
  const { db, ingest } = openSite();
  const env = { db, chatId: 'main' };
  await ingest(
    [
      // Three share a timestamp, so paging has to break the tie by id.
      message({ id: 'A1', authorName: null }),
      message({ id: 'A2', body: '100% _sure_' }),
      message({ id: 'A3', authorId: 'zed', authorName: null, body: 'who?' }),
      message({
        id: 'A4',
        sentAt: NOON + 60_000,
        kind: 'image',
        quotedId: 'A1',
      }),
    ],
    { status: { connected: true } },
  );
  const read = async (query: string) =>
    (await handleMessages(get(query), env)).json();

  const ids: string[] = [];
  let cursor = '';
  do {
    const result = await read(`?limit=1${cursor && `&cursor=${cursor}`}`);
    ids.push(...result.messages.map((m: { id: string }) => m.id));
    cursor = result.nextCursor ?? '';
  } while (cursor);
  assert.deepEqual(ids, ['A4', 'A3', 'A2', 'A1']);

  const all = await read('');
  assert.equal(all.sync.connected, true);
  assert.equal(all.messages[0].quotedAuthor, 'Ann');
  assert.equal(all.messages[0].quotedBody, 'hello');
  assert.equal(all.messages[1].authorName, 'Unknown');
  assert.equal(all.messages[3].authorName, 'Ann');
  assert.equal((await read('?q=%25%20_SURE')).messages.length, 1);
  assert.equal((await read('?kind=image')).messages.length, 1);
  assert.equal((await read(`?from=${NOON + 1}`)).messages.length, 1);
  assert.equal((await read(`?to=${NOON + 1}`)).messages.length, 3);
});

test('CSV covers every page and defuses formulas', async () => {
  const { db, ingest } = openSite();
  for (let page = 0; page < 6; page += 1) {
    await ingest(
      Array.from({ length: 200 }, (_, i) =>
        message({ id: `M${page * 200 + i}`, sentAt: NOON + page * 200 + i }),
      ),
    );
  }
  await ingest([message({ id: 'X', sentAt: 1, body: '=1+1, "a"\nb' })]);
  const response = await handleExport(get(), { db, chatId: 'main' });
  const csv = await response.text();
  assert.equal(csv.split('\r\n').length, 1 + 1201 + 1);
  assert.ok(csv.includes(`"'=1+1, ""a""\nb"`));
});
