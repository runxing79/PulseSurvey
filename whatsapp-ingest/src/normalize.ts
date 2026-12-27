import { createHmac } from 'node:crypto';
import {
  WAMessageStubType,
  getContentType,
  jidNormalizedUser,
  normalizeMessageContent,
  type WAMessage,
  type WAMessageContent,
  type WAMessageKey,
  type WAMessageUpdate,
} from '@whiskeysockets/baileys';
import type { ArchiveEvent, Kind, MessageEvent } from '../site/contract.ts';

export type Context = {
  groupJid: string;
  authorSalt: string;
  /** The linked account's own ids. */
  me: { id?: string | null; lid?: string | null };
  isAdmin: (jids: string[]) => boolean;
  /** Names from the history sync, whose messages often carry none. */
  nameOf: (jid: string) => string | undefined;
};

type Content = Pick<MessageEvent, 'kind' | 'body' | 'mediaName'>;

/**
 * Both ids WhatsApp may use for a sender: a phone number and a "LID", which
 * hides it. The LID comes first because groups are moving to it.
 */
function senderJids(key: WAMessageKey, ctx: Context): string[] {
  const raw = key.fromMe
    ? [ctx.me.lid, ctx.me.id]
    : [key.participant, key.participantAlt];
  return raw
    .filter((jid) => typeof jid === 'string' && jid !== '')
    .map((jid) => jidNormalizedUser(jid ?? undefined))
    .sort((a, b) => Number(b.endsWith('@lid')) - Number(a.endsWith('@lid')));
}

/** Stable per person, and does not reveal the phone number. */
function authorId(jids: string[], ctx: Context): string | null {
  if (!jids[0]) return null;
  return createHmac('sha256', ctx.authorSalt)
    .update(jids[0])
    .digest('hex')
    .slice(0, 24);
}

function toMillis(seconds: WAMessage['messageTimestamp']): number | null {
  const value = typeof seconds === 'object' ? seconds?.toNumber() : seconds;
  return value && value > 0 ? Math.floor(value * 1000) : null;
}

function readContent(raw: WAMessageContent | null | undefined): Content | null {
  const content = normalizeMessageContent(raw);
  const type = getContentType(content);
  if (!content || !type) return null;
  const make = (
    kind: Kind,
    body?: string | null,
    mediaName?: string | null,
  ): Content => ({ kind, body: body || null, mediaName: mediaName || null });

  switch (type) {
    case 'conversation':
      return make('text', content.conversation);
    case 'extendedTextMessage':
      return make('text', content.extendedTextMessage?.text);
    case 'imageMessage':
      return make('image', content.imageMessage?.caption);
    case 'videoMessage':
      return make('video', content.videoMessage?.caption);
    case 'ptvMessage':
      return make('video');
    case 'audioMessage':
      return make('audio');
    case 'stickerMessage':
      return make('sticker');
    case 'documentMessage':
      return make(
        'document',
        content.documentMessage?.caption,
        content.documentMessage?.fileName,
      );
    case 'locationMessage':
      return make(
        'location',
        [content.locationMessage?.name, content.locationMessage?.address]
          .filter(Boolean)
          .join(', '),
      );
    case 'liveLocationMessage':
      return make('location', content.liveLocationMessage?.caption);
    case 'contactMessage':
      return make('contact', content.contactMessage?.displayName);
    case 'contactsArrayMessage':
      return make('contact', content.contactsArrayMessage?.displayName);
    case 'pollCreationMessage':
    case 'pollCreationMessageV2':
    case 'pollCreationMessageV3': {
      const poll = content[type];
      const options = poll?.options?.map((o) => `- ${o.optionName}`) ?? [];
      return make('poll', [poll?.name, ...options].filter(Boolean).join('\n'));
    }
    // Bookkeeping rather than messages. Edits and deletions, which arrive this
    // way, are reported separately through messages.update.
    case 'protocolMessage':
    case 'reactionMessage':
    case 'encReactionMessage':
    case 'pollUpdateMessage':
    case 'secretEncryptedMessage':
    case 'keepInChatMessage':
    case 'pinInChatMessage':
    case 'albumMessage':
    case 'senderKeyDistributionMessage':
    case 'messageContextInfo':
      return null;
    default:
      return make('other');
  }
}

function quotedId(raw: WAMessageContent | null | undefined): string | null {
  const content = normalizeMessageContent(raw);
  const type = getContentType(content);
  const inner = type && content?.[type];
  if (!inner || typeof inner !== 'object' || !('contextInfo' in inner)) {
    return null;
  }
  return inner.contextInfo?.stanzaId || null;
}

export function fromMessage(msg: WAMessage, ctx: Context): MessageEvent | null {
  const { key } = msg;
  if (key.remoteJid !== ctx.groupJid || !key.id) return null;
  // Everything without content is skipped. That includes messages this device
  // could not decrypt yet: storing a placeholder would block the real one.
  const content = readContent(msg.message);
  const sentAt = toMillis(msg.messageTimestamp);
  if (!content || !sentAt) return null;

  // History entries may name the sender on the message instead of on the key.
  const jids = senderJids(
    { ...key, participant: key.participant || msg.participant },
    ctx,
  );
  const known = jids.map(ctx.nameOf).find(Boolean);
  return {
    type: 'message',
    id: key.id,
    source: 'live',
    sentAt,
    authorId: authorId(jids, ctx),
    authorName: msg.pushName || known || null,
    ...content,
    quotedId: quotedId(msg.message),
  };
}

/** `update.key` belongs to whoever edited or deleted, not to the author. */
export function fromUpdate(
  { key, update }: WAMessageUpdate,
  ctx: Context,
  now = Date.now(),
): ArchiveEvent | null {
  if (key.remoteJid !== ctx.groupJid || !key.id) return null;
  const jids = senderJids(key, ctx);
  const actorId = authorId(jids, ctx);

  if (update.messageStubType === WAMessageStubType.REVOKE) {
    const byAdmin = ctx.isAdmin(jids);
    return { type: 'delete', id: key.id, at: now, actorId, byAdmin };
  }
  if (update.message?.editedMessage) {
    const content = readContent(update.message);
    if (!content) return null;
    const at = toMillis(update.messageTimestamp) ?? now;
    return { type: 'edit', id: key.id, at, actorId, body: content.body };
  }
  // A message that could not be decrypted at first, and now can be.
  if (update.message) return fromMessage({ ...update, key }, ctx);
  return null;
}
