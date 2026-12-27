import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { IngestPayload } from '../site/contract.ts';
import { handleIngest } from '../site/ingest.ts';
import { Outbox } from '../src/outbox.ts';
import { Sender } from '../src/sender.ts';
import { SiteError, postToSite } from '../src/site-client.ts';
import { SECRET, message, openSite } from './helpers.ts';

const log = { info() {}, warn() {}, error() {} };

function openOutbox(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'outbox-'));
  const path = join(dir, 'outbox.db');
  t.after(() => rmSync(dir, { recursive: true }));
  return { path, outbox: new Outbox(path) };
}

async function serve(t: TestContext, listener: RequestListener) {
  const server = createServer(listener);
  await new Promise<void>((done) => server.listen(0, 'localhost', done));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    siteUrl: `http://localhost:${address.port}`,
    ingestSecret: SECRET,
    bypassToken: 'gate-token',
  };
}

test('delivers over HTTP, signed and with the bypass token', async (t) => {
  const { db, rows } = openSite();
  let gate: unknown;
  const config = await serve(t, async (req, res) => {
    gate = req.headers['oai-sites-authorization'];
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const reply = await handleIngest(
      new Request(`http://localhost${req.url}`, {
        method: 'POST',
        headers: Object.entries(req.headers).map(([k, v]) => [k, String(v)]),
        body: Buffer.concat(chunks),
      }),
      { db, ingestSecret: SECRET },
    );
    res.writeHead(reply.status).end(await reply.text());
  });
  const { outbox } = openOutbox(t);
  outbox.add(
    Array.from({ length: 450 }, (_, i) =>
      message({ id: `M${i}`, body: `é${i}` }),
    ),
  );
  const post = (payload: IngestPayload) => postToSite(config, payload);
  await new Sender({ chatId: 'main', outbox, post, log }).flush();
  assert.equal(rows().length, 450);
  assert.equal(outbox.pending(), 0);
  assert.equal(gate, 'Bearer gate-token');
  outbox.close();
});

test('a login page never counts as delivered', async (t) => {
  const payload = { chatId: 'main', events: [message()] };
  const redirect = await serve(t, (_, res) => {
    res.writeHead(302, { location: '/login' }).end();
  });
  const page = await serve(t, (_, res) => {
    res.writeHead(200).end('<html>Sign in</html>');
  });
  for (const config of [redirect, page]) {
    await assert.rejects(postToSite(config, payload), (error: unknown) => {
      assert.ok(error instanceof SiteError);
      assert.equal(error.permanent, false);
      assert.match(error.message, /SITES_BYPASS_TOKEN/);
      return true;
    });
  }
});

test('an outage loses nothing, even across a restart', async (t) => {
  const { path, outbox } = openOutbox(t);
  outbox.add([message({ id: 'A' }), message({ id: 'B' })]);
  const down = async () => {
    throw new Error('offline');
  };
  await assert.rejects(
    new Sender({ chatId: 'main', outbox, post: down, log }).flush(),
  );
  outbox.close();

  const reopened = new Outbox(path);
  const sent: string[] = [];
  const post = async ({ events }: IngestPayload) => {
    sent.push(...events.map((e) => e.id));
  };
  await new Sender({ chatId: 'main', outbox: reopened, post, log }).flush();
  assert.deepEqual(sent, ['A', 'B']);
  reopened.close();
});

test('one bad event does not block the rest', async (t) => {
  const { outbox } = openOutbox(t);
  outbox.add(['A', 'bad', 'C'].map((id) => message({ id })));
  const sent: string[] = [];
  const post = async ({ events }: IngestPayload) => {
    if (events.some((e) => e.id === 'bad')) throw new SiteError('400', true);
    sent.push(...events.map((e) => e.id));
  };
  await new Sender({ chatId: 'main', outbox, post, log }).flush();
  assert.deepEqual(sent, ['A', 'C']);
  assert.equal(outbox.pending(), 0);
  outbox.close();
});
