import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import makeWASocket, {
  DisconnectReason,
  isJidGroup,
  jidNormalizedUser,
  useSqliteAuthState as openLogin,
  type ReconnectContext,
} from '@whiskeysockets/baileys';
import { pino } from 'pino';
import { chatId, workerConfig } from './config.ts';
import { pickGroup } from './group.ts';
import { fromMessage, fromUpdate, type Context } from './normalize.ts';
import { Outbox } from './outbox.ts';
import { Sender } from './sender.ts';
import { postToSite } from './site-client.ts';

const MAX_PAIRING_ATTEMPTS = 5;
const PAIRING_RETRY_MS = 60_000;

const config = workerConfig();
const log = pino({ level: 'info', base: null });
mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });

const outbox = new Outbox(join(config.dataDir, 'outbox.db'));
const sender = new Sender({
  chatId,
  outbox,
  log,
  post: (payload) => postToSite(config, payload),
});
const auth = await openLogin({
  dbPath: join(config.dataDir, 'whatsapp-login.db'),
  driver: 'node:sqlite',
});

// Remembered after the first lookup, so renaming the group is harmless.
const groupSetting = `group:${config.group}`;
let groupJid = isJidGroup(config.group)
  ? config.group
  : outbox.getSetting(groupSetting);
let groupFound = () => {};
const groupReady = groupJid
  ? Promise.resolve()
  : new Promise<void>((resolve) => {
      groupFound = resolve;
    });

const admins = new Set<string>();
const names = new Map<string, string>();
let pairingAttempts = 0;
let codeRequested = false;
let stopping = false;

const isLinked = () => Boolean(auth.state.creds.account);

const sock = makeWASocket({
  auth: auth.state,
  logger: pino({ level: process.env.BAILEYS_LOG_LEVEL ?? 'error', base: null }),
  autoConnect: false,
  reconnect,
  // Stay invisible: the phone keeps its notifications and nobody sees this
  // account as online because of the archive.
  markOnlineOnConnect: false,
  // Other chats are not even decrypted.
  shouldIgnoreJid: (jid) =>
    groupJid ? jidNormalizedUser(jid) !== groupJid : !isJidGroup(jid),
});

const context = (): Context => ({
  groupJid: groupJid ?? '',
  authorSalt: config.authorSalt,
  me: auth.state.creds.me ?? {},
  isAdmin: (jids) => jids.some((jid) => admins.has(jid)),
  nameOf: (jid) => names.get(jid),
});

function archive(events: ReturnType<typeof fromUpdate>[]): void {
  outbox.add(events.filter((event) => event !== null));
  sender.wake();
}

sock.ev.on('creds.update', () => void auth.saveCreds());

sock.ev.on('messages.upsert', async ({ messages }) => {
  await groupReady;
  archive(messages.map((message) => fromMessage(message, context())));
});

sock.ev.on('messages.update', async (updates) => {
  await groupReady;
  archive(updates.map((update) => fromUpdate(update, context())));
});

// WhatsApp sends recent history once, right after linking.
sock.ev.on('messaging-history.set', async ({ messages, contacts }) => {
  await groupReady;
  for (const { id, lid, phoneNumber, notify, name } of contacts) {
    const known = notify || name;
    if (!known) continue;
    for (const jid of [id, lid, phoneNumber]) if (jid) names.set(jid, known);
  }
  const events = messages.map((message) => fromMessage(message, context()));
  archive(events);
  const found = events.filter(Boolean).length;
  if (found > 0) log.info({ found }, 'Received message history');
});

sock.ev.on('group-participants.update', ({ id, action }) => {
  if (id === groupJid && (action === 'promote' || action === 'demote')) {
    void loadAdmins();
  }
});

sock.ev.on('connection.update', ({ connection, qr }) => {
  if (qr && !codeRequested) {
    codeRequested = true;
    void requestCode();
  }
  if (connection === 'open') {
    pairingAttempts = 0;
    log.info('Connected to WhatsApp');
    void onOpen();
  } else if (connection === 'close') {
    sender.setConnected(false);
  }
});

async function requestCode(): Promise<void> {
  try {
    const code = await sock.requestPairingCode(config.phone);
    log.info(
      `Pairing code: ${code.slice(0, 4)}-${code.slice(4)}. On the phone: WhatsApp > Linked devices > Link a device > Link with phone number instead.`,
    );
  } catch (error) {
    log.error({ err: error }, 'WhatsApp refused to issue a pairing code');
  }
}

async function onOpen(): Promise<void> {
  try {
    if (!groupJid) {
      const groups = Object.values(await sock.groupFetchAllParticipating());
      const picked = pickGroup(groups, config.group);
      if (!picked.ok) {
        log.error(`${picked.reason} Set WA_GROUP and restart.`);
        return;
      }
      groupJid = picked.id;
      outbox.setSetting(groupSetting, groupJid);
    }
    await loadAdmins();
    groupFound();
    sender.setConnected(true);
    log.info('Archiving the group');
  } catch (error) {
    log.error(
      { err: error },
      'Could not read the group; is this account in it?',
    );
  }
}

async function loadAdmins(): Promise<void> {
  if (!groupJid) return;
  const { participants } = await sock.groupMetadata(groupJid);
  admins.clear();
  for (const { admin, id, lid, phoneNumber } of participants) {
    if (!admin) continue;
    for (const jid of [id, lid, phoneNumber]) {
      if (jid) admins.add(jidNormalizedUser(jid));
    }
  }
}

function reconnect(ctx: ReconnectContext): number | false {
  codeRequested = false;
  if (stopping) return false;
  if (ctx.statusCode === DisconnectReason.restartRequired) return 0;
  // Retrying these cannot work, and hammering WhatsApp risks the account.
  // Stay up anyway: exiting would make the host restart us in a loop.
  if (
    ctx.statusCode === DisconnectReason.loggedOut ||
    ctx.statusCode === DisconnectReason.forbidden ||
    ctx.statusCode === DisconnectReason.connectionReplaced
  ) {
    log.error(
      { statusCode: ctx.statusCode },
      'WhatsApp ended this session. To link again, delete whatsapp-login.db* from DATA_DIR and restart.',
    );
    return false;
  }
  if (!isLinked()) {
    pairingAttempts += 1;
    if (pairingAttempts >= MAX_PAIRING_ATTEMPTS) {
      log.error('Linking did not complete. Restart to get a new pairing code.');
      return false;
    }
    log.warn({ statusCode: ctx.statusCode }, 'Not linked yet, trying again');
    return PAIRING_RETRY_MS;
  }
  const delay = Math.min(1000 * 2 ** Math.min(ctx.attempt, 9), 300_000);
  log.warn({ statusCode: ctx.statusCode, delay }, 'Disconnected, reconnecting');
  return delay + Math.floor(Math.random() * 1000);
}

async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  await sock.destroy();
  await sender.stop();
  outbox.close();
  auth.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

// Nothing else keeps the process alive once a session has ended for good.
setInterval(() => {}, 2 ** 30);
sender.wake();
await sock.connect().catch((error: unknown) => {
  if (!stopping) log.error({ err: error }, 'Could not connect to WhatsApp');
});
