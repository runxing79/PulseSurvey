/** Runs in the browser: reads the export, then sends it in small batches. */
import { MAX_BATCH_BYTES, MAX_ITEMS, type ImportBatch } from './contract.ts';
import type { ParsedChat } from './parse-export.ts';

/** Accepts what WhatsApp shares: a .zip (iPhone, some Android) or a .txt. */
export async function readExportFile(file: Blob): Promise<string> {
  const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isZip = magic[0] === 0x50 && magic[1] === 0x4b;
  return isZip ? readChatFromZip(file) : file.text();
}

/**
 * Finds the one text file in the archive. It reads slices rather than the whole
 * file, because an export with media can be larger than a phone's memory.
 */
async function readChatFromZip(file: Blob): Promise<string> {
  const view = async (start: number, end: number) =>
    new DataView(await file.slice(start, end).arrayBuffer());
  const broken = () => new Error('This zip file is damaged or incomplete.');

  const tail = await view(Math.max(0, file.size - 65_557), file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw broken();
  const size = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  if (offset + size > file.size) throw broken();
  const directory = await view(offset, offset + size);

  for (let at = 0; at + 46 <= directory.byteLength;) {
    if (directory.getUint32(at, true) !== 0x02014b50) throw broken();
    const method = directory.getUint16(at + 10, true);
    const packedSize = directory.getUint32(at + 20, true);
    const nameLength = directory.getUint16(at + 28, true);
    const skip =
      directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true);
    const start = directory.getUint32(at + 42, true);
    const name = new TextDecoder().decode(
      new Uint8Array(directory.buffer, at + 46, nameLength),
    );
    at += 46 + nameLength + skip;
    // Shared documents may be .txt files too, but not with these names.
    if (!/(?:^|\/)(?:_chat|WhatsApp Chat[^/]*)\.txt$/i.test(name)) continue;

    const header = await view(start, start + 30);
    const data =
      start + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const packed = file.slice(data, data + packedSize);
    if (method === 0) return packed.text();
    if (method !== 8) throw broken();
    return new Response(
      packed.stream().pipeThrough(new DecompressionStream('deflate-raw')),
    ).text();
  }
  throw new Error('There is no WhatsApp chat in this zip file.');
}

/** Sends everything. If it fails part-way, calling it again is safe. */
export async function uploadChat(
  chat: Pick<ParsedChat, 'messages' | 'revisions'>,
  onProgress: (sent: number, total: number) => void,
  send: typeof fetch = fetch,
): Promise<void> {
  const total = chat.messages.length + chat.revisions.length;
  let sent = 0;
  onProgress(0, total);
  for (const batch of split(chat)) {
    const response = await send('/api/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(batch),
    });
    if (!response.ok) {
      throw new Error(
        response.status === 403
          ? 'This account is not allowed to import.'
          : `The import stopped (error ${response.status}). Try again; nothing will be duplicated.`,
      );
    }
    sent += batch.messages.length + batch.revisions.length;
    onProgress(sent, total);
  }
}

function* split(
  chat: Pick<ParsedChat, 'messages' | 'revisions'>,
): Generator<ImportBatch> {
  for (const messages of chunks(chat.messages))
    yield { messages, revisions: [] };
  // Last, so an old version only goes once its replacement is stored.
  for (const revisions of chunks(chat.revisions)) {
    yield { messages: [], revisions };
  }
}

function* chunks<T>(items: T[]): Generator<T[]> {
  let chunk: T[] = [];
  let size = 0;
  for (const item of items) {
    const itemSize = JSON.stringify(item).length + 1;
    if (
      chunk.length === MAX_ITEMS ||
      (chunk.length > 0 && size + itemSize > MAX_BATCH_BYTES - 1000)
    ) {
      yield chunk;
      chunk = [];
      size = 0;
    }
    chunk.push(item);
    size += itemSize;
  }
  if (chunk.length > 0) yield chunk;
}
