import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, openAsBlob, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { parseExport } from '../site/parse-export.ts';
import { readExportFile, uploadChat } from '../site/upload.ts';
import { SG, openSite } from './helpers.ts';

const CHAT = '[13/12/2026, 9:41:03 PM] Ann: héllo 😀\n'.repeat(500);

/** Built with the real `zip` program, not with our own idea of the format. */
function zip(
  t: TestContext,
  files: Record<string, string>,
  ...flags: string[]
) {
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  t.after(() => rmSync(dir, { recursive: true }));
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(dir, name), text);
  }
  execFileSync('zip', ['-q', ...flags, 'out.zip', ...Object.keys(files)], {
    cwd: dir,
  });
  return openAsBlob(join(dir, 'out.zip'));
}

test('finds the chat in a zip, compressed or not', async (t) => {
  const files = {
    'notes.txt': 'a shared document',
    'photo.jpg': 'x'.repeat(100_000),
    '_chat.txt': CHAT,
  };
  assert.equal(await readExportFile(await zip(t, files)), CHAT);
  assert.equal(await readExportFile(await zip(t, files, '-0')), CHAT);
  const android = { 'WhatsApp Chat with Family.txt': CHAT };
  assert.equal(await readExportFile(await zip(t, android)), CHAT);
});

test('reads a plain text file', async () => {
  assert.equal(await readExportFile(new Blob([CHAT])), CHAT);
});

test('explains a zip it cannot use', async (t) => {
  const other = await zip(t, { 'notes.txt': 'x' });
  await assert.rejects(readExportFile(other), /no WhatsApp chat/);
  const whole = await zip(t, { '_chat.txt': CHAT });
  await assert.rejects(readExportFile(whole.slice(0, 200)), /damaged/);
});

test('sends big chats in batches the server accepts', async () => {
  const { send, rows } = openSite();
  const lines = Array.from({ length: 1300 }, (_, i) => `short ${i}`);
  const long = Array.from({ length: 40 }, (_, i) => `${i}"\\`.repeat(16_000));
  const text = [...lines, ...long]
    .map((body) => `13/12/2026, 10:00 - Ann: ${body}`)
    .join('\n');
  const progress: number[] = [];
  const chat = await parseExport(text, SG);
  await uploadChat(chat, (sent) => progress.push(sent), send);
  assert.equal(rows().length, 1340);
  assert.equal(progress.at(-1), 1340);
});

test('says when the server refuses', async () => {
  const chat = await parseExport('13/12/2026, 10:00 - Ann: x', SG);
  const refuse = async () => new Response('{}', { status: 403 });
  await assert.rejects(
    uploadChat(chat, () => {}, refuse),
    /not allowed/,
  );
});
