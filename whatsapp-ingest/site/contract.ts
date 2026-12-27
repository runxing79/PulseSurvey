/**
 * The contract between the worker and the Site. Uses only Web APIs, so the same
 * file runs in Node and in the Site's Workers runtime.
 */

export const KINDS = [
  'text',
  'image',
  'video',
  'audio',
  'document',
  'sticker',
  'location',
  'contact',
  'poll',
  'media',
  'system',
  'other',
] as const;
export type Kind = (typeof KINDS)[number];

export type MessageEvent = {
  type: 'message';
  id: string;
  source: 'live' | 'export';
  /** Epoch milliseconds. */
  sentAt: number;
  authorId: string | null;
  authorName: string | null;
  kind: Kind;
  body: string | null;
  mediaName: string | null;
  quotedId: string | null;
};

export type EditEvent = {
  type: 'edit';
  id: string;
  at: number;
  actorId: string | null;
  body: string | null;
};

export type DeleteEvent = {
  type: 'delete';
  id: string;
  at: number;
  actorId: string | null;
  /** Group admins may delete other members' messages. */
  byAdmin: boolean;
};

export type ArchiveEvent = MessageEvent | EditEvent | DeleteEvent;

export type IngestPayload = {
  chatId: string;
  events: ArchiveEvent[];
  /** Sent by the live worker only, so the Site can show when sync stalls. */
  status?: { connected: boolean };
};

export const MAX_EVENTS = 200;
export const MAX_PAYLOAD_BYTES = 1_000_000;
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;
export const TIMESTAMP_HEADER = 'x-ingest-timestamp';
export const SIGNATURE_HEADER = 'x-ingest-signature';

/**
 * Text used to recognise the same message in an export and in the live feed,
 * which share no message id. Mentions are written differently in each (a name
 * in exports, a number in the feed), so they are reduced to "@".
 */
export function matchText(kind: Kind, body: string | null): string {
  const text = (body ?? '')
    .replace(/@\u2068[^\u2069]*\u2069/g, '@')
    .replace(/@\d{5,}/g, '@')
    .replace(/[\u200e\u200f\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  return text || `[${kind}]`;
}

const encoder = new TextEncoder();

function hmacKey(secret: string, usage: 'sign' | 'verify') {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage],
  );
}

export async function sign(
  secret: string,
  timestamp: string,
  body: string,
): Promise<string> {
  const mac = await crypto.subtle.sign(
    'HMAC',
    await hmacKey(secret, 'sign'),
    encoder.encode(`${timestamp}.${body}`),
  );
  return Array.from(new Uint8Array(mac), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

/** Constant-time check of a signature and its age. */
export async function verify(
  secret: string,
  timestamp: string | null,
  signature: string | null,
  body: string,
  now = Date.now(),
): Promise<boolean> {
  if (!secret || !timestamp || !signature) return false;
  if (!/^\d{13}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) {
    return false;
  }
  if (Math.abs(now - Number(timestamp)) > MAX_CLOCK_SKEW_MS) return false;
  const bytes = Uint8Array.from(signature.match(/../g) ?? [], (h) =>
    Number.parseInt(h, 16),
  );
  return crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret, 'verify'),
    bytes,
    encoder.encode(`${timestamp}.${body}`),
  );
}
