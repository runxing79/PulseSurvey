import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  WAMessageStubType,
  type WAMessage,
  type WAMessageContent,
} from '@whiskeysockets/baileys';
import { pickGroup } from '../src/group.ts';
import { fromMessage, fromUpdate, type Context } from '../src/normalize.ts';

const GROUP = '120363000000000000@g.us';
const ANN = '111111111111@lid';
const ANN_PHONE = '6591234567@s.whatsapp.net';
const ctx: Context = {
  groupJid: GROUP,
  authorSalt: 'salt',
  me: { id: '6580000000:7@s.whatsapp.net', lid: '999999999999:7@lid' },
  isAdmin: (jids) => jids.includes('222222222222@lid'),
  nameOf: (jid) => (jid === ANN ? 'Ann (history)' : undefined),
};

function received(
  message: WAMessageContent | null,
  over: Partial<WAMessage> = {},
): WAMessage {
  return {
    key: { remoteJid: GROUP, id: 'M1', fromMe: false, participant: ANN },
    messageTimestamp: 1_798_344_000,
    pushName: 'Ann',
    message,
    ...over,
  };
}
const read = (content: WAMessageContent) => {
  const event = fromMessage(received(content), ctx);
  return event && [event.kind, event.body, event.mediaName];
};

test('reads the common kinds of message', () => {
  assert.deepEqual(read({ conversation: 'hi' }), ['text', 'hi', null]);
  assert.deepEqual(
    read({
      ephemeralMessage: { message: { extendedTextMessage: { text: 'gone' } } },
    }),
    ['text', 'gone', null],
  );
  assert.deepEqual(read({ imageMessage: { caption: 'cat' } }), [
    'image',
    'cat',
    null,
  ]);
  assert.deepEqual(
    read({
      documentWithCaptionMessage: {
        message: { documentMessage: { fileName: 'a.pdf', caption: 'read' } },
      },
    }),
    ['document', 'read', 'a.pdf'],
  );
  assert.deepEqual(
    read({
      pollCreationMessageV3: {
        name: 'Lunch?',
        options: [{ optionName: 'Yes' }, { optionName: 'No' }],
      },
    }),
    ['poll', 'Lunch?\n- Yes\n- No', null],
  );
});

test('skips other chats, bookkeeping and undecryptable messages', () => {
  const elsewhere = received({ conversation: 'private' });
  elsewhere.key.remoteJid = ANN_PHONE;
  assert.equal(fromMessage(elsewhere, ctx), null);
  assert.equal(read({ reactionMessage: { text: '👍' } }), null);
  assert.equal(read({ protocolMessage: { type: 0 } }), null);
  const locked = received(null, {
    messageStubType: WAMessageStubType.CIPHERTEXT,
  });
  assert.equal(fromMessage(locked, ctx), null);
});

test('a message decrypted late arrives as an ordinary message', () => {
  const { key, message, messageTimestamp } = received({ conversation: 'late' });
  const event = fromUpdate({ key, update: { message, messageTimestamp } }, ctx);
  assert.equal(event?.type, 'message');
});

test('a sender keeps one id, which hides the phone number', () => {
  const content = { conversation: 'hi' };
  const a = fromMessage(received(content), ctx);
  const b = fromMessage(
    received(content, {
      key: {
        remoteJid: GROUP,
        id: 'M2',
        participant: ANN_PHONE,
        participantAlt: '111111111111:3@lid',
      },
      pushName: null,
    }),
    ctx,
  );
  assert.equal(a?.authorId, b?.authorId);
  assert.equal(b?.authorName, 'Ann (history)');
  assert.ok(!JSON.stringify([a, b]).includes('6591234567'));
  assert.ok(!JSON.stringify([a, b]).includes('111111111111'));

  const mine = received(content, {
    key: { remoteJid: GROUP, id: 'M3', fromMe: true },
  });
  assert.ok(fromMessage(mine, ctx)?.authorId);
});

test('quotes point at the original', () => {
  const event = fromMessage(
    received({
      extendedTextMessage: { text: 're', contextInfo: { stanzaId: 'M0' } },
    }),
    ctx,
  );
  assert.equal(event?.quotedId, 'M0');
});

test('edits and deletions name who made them', () => {
  const author = fromMessage(received({ conversation: 'x' }), ctx)?.authorId;
  const { key } = received(null);
  assert.deepEqual(
    fromUpdate(
      {
        key,
        update: {
          message: { editedMessage: { message: { conversation: 'fixed' } } },
          messageTimestamp: 1_798_344_060,
        },
      },
      ctx,
    ),
    {
      type: 'edit',
      id: 'M1',
      at: 1_798_344_060_000,
      actorId: author,
      body: 'fixed',
    },
  );
  const revoke = { message: null, messageStubType: WAMessageStubType.REVOKE };
  const byAnn = fromUpdate({ key, update: revoke }, ctx, 5);
  assert.deepEqual(byAnn, {
    type: 'delete',
    id: 'M1',
    at: 5,
    actorId: author,
    byAdmin: false,
  });
  const boss = { ...key, participant: '222222222222@lid' };
  const byBoss = fromUpdate({ key: boss, update: revoke }, ctx);
  assert.ok(byBoss?.type === 'delete' && byBoss.byAdmin);
});

test('a group is matched exactly or not at all', () => {
  const groups = [
    { id: '1@g.us', subject: 'Family ' },
    { id: '2@g.us', subject: 'Family trip' },
    { id: '3@g.us', subject: 'Work' },
    { id: '4@g.us', subject: 'Work' },
  ];
  assert.deepEqual(pickGroup(groups, 'Family'), { ok: true, id: '1@g.us' });
  assert.equal(pickGroup(groups, 'family').ok, false);
  assert.equal(pickGroup(groups, 'Work').ok, false);
});
