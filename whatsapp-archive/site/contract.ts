/** What the page sends to the server. Shared by both. */

export const KINDS = [
  'text',
  'image',
  'video',
  'audio',
  'document',
  'sticker',
  'contact',
  'media',
  'system',
] as const;
export type Kind = (typeof KINDS)[number];

export type ChatMessage = {
  id: string;
  /** Epoch milliseconds. */
  sentAt: number;
  authorName: string | null;
  kind: Kind;
  body: string | null;
  mediaName: string | null;
  edited: boolean;
};

/**
 * A moment at which something was edited or deleted. Anything archived there
 * that is not in `keep` is an old version, and is removed.
 */
export type Revision = { sentAt: number; keep: string[] };

export type ImportBatch = { messages: ChatMessage[]; revisions: Revision[] };

export const MAX_ITEMS = 500;
export const MAX_BATCH_BYTES = 1_000_000;
