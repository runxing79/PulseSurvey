/** Runs in the browser: turns the text of an exported chat into messages. */
import type { ChatMessage, Kind, Revision } from './contract.ts';

export type DateOrder = 'dmy' | 'mdy' | 'ymd';
export type ParseOptions = {
  /** Time zone of the phone that made the export, such as Asia/Singapore. */
  timeZone: string;
  /** Only needed when the file itself does not settle it. */
  dateOrder?: DateOrder;
};
export type ParsedChat = { messages: ChatMessage[]; revisions: Revision[] };

/** The page should ask the visitor, then parse again with `dateOrder` set. */
export class AmbiguousDatesError extends Error {
  constructor() {
    super('These dates could be day/month or month/day.');
    this.name = 'AmbiguousDatesError';
  }
}

// iOS:     [27/12/2026, 9:41:03 PM] Ann: hello
// Android: 27/12/2026, 21:41 - Ann: hello
const HEADER =
  /^\u200e?\[?(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4}),?\s(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\s?([ap])\.?\s?m\.?)?(?:\]\s|\s-\s)(.*)$/i;

type Entry = {
  date: [number, number, number];
  hour: number;
  minute: number;
  second: number;
  rest: string;
};

export async function parseExport(
  text: string,
  { timeZone, dateOrder }: ParseOptions,
): Promise<ParsedChat> {
  const entries = readEntries(text);
  const order = dateOrder ?? detectDateOrder(entries);
  const toUtc = zoneConverter(timeZone);
  const seen = new Map<string, number>();
  const revised = new Set<number>();
  const pending: Promise<ChatMessage>[] = [];

  for (const entry of entries) {
    const [year, month, day] = ymd(entry.date, order);
    const { hour, minute, second } = entry;
    const sentAt = toUtc(Date.UTC(year, month - 1, day, hour, minute, second));
    const content = readRest(entry.rest);
    if (!content || content.edited) revised.add(sentAt);
    if (!content) continue;
    // Exports have no ids. This one leaves the author out, because the same
    // person has another name on another phone, or once saved as a contact.
    // Counting repeats keeps two equal messages apart.
    const { kind, body, mediaName } = content;
    const key = JSON.stringify([sentAt, kind, body, mediaName]);
    const repeat = seen.get(key) ?? 0;
    seen.set(key, repeat + 1);
    pending.push(
      hash(`${key}#${repeat}`).then((id) => ({ id, sentAt, ...content })),
    );
  }

  const messages = await Promise.all(pending);
  const keep = new Map([...revised].map((at) => [at, new Array<string>()]));
  for (const { id, sentAt } of messages) keep.get(sentAt)?.push(id);
  return {
    messages,
    revisions: [...keep].map(([sentAt, ids]) => ({ sentAt, keep: ids })),
  };
}

async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest, 0, 12), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

/** Members who are not in the exporter's contacts appear as a phone number. */
function maskPhone(name: string): string {
  return /^\+[\d\s\u00a0()-]{7,}$/.test(name)
    ? `Member …${name.replace(/\D/g, '').slice(-4)}`
    : name;
}

function readEntries(text: string): Entry[] {
  const entries: Entry[] = [];
  for (const line of text.replace(/^\ufeff/, '').split(/\r?\n/)) {
    // Phones put a narrow no-break space before AM and PM.
    const match = HEADER.exec(line.replace(/[\u00a0\u202f]/g, ' '));
    const last = entries.at(-1);
    if (!match) {
      if (last) last.rest += `\n${line}`;
      continue;
    }
    const [, a, b, c, h, m, s, meridiem, rest = ''] = match;
    let hour = Number(h);
    if (meridiem) {
      hour = (hour % 12) + (meridiem.toLowerCase() === 'p' ? 12 : 0);
    }
    entries.push({
      date: [Number(a), Number(b), Number(c)],
      hour,
      minute: Number(m),
      second: Number(s ?? 0),
      rest,
    });
  }
  if (entries.length === 0) {
    throw new Error(
      'No messages found. Is this a WhatsApp "Export chat" file?',
    );
  }
  return entries;
}

function ymd(
  [a, b, c]: Entry['date'],
  order: DateOrder,
): [number, number, number] {
  const full = (year: number) => (year < 100 ? 2000 + year : year);
  if (order === 'ymd') return [full(a), b, c];
  return order === 'dmy' ? [full(c), b, a] : [full(c), a, b];
}

/** Reads the order off the dates: chats run forwards and have 12 months. */
function detectDateOrder(entries: Entry[]): DateOrder {
  if (entries.some(({ date }) => date[0] > 31)) return 'ymd';
  const orders: DateOrder[] = ['dmy', 'mdy'];
  const possible = orders.filter((order) =>
    entries.every(({ date }) => {
      const [, month, day] = ymd(date, order);
      return month >= 1 && month <= 12 && day >= 1 && day <= 31;
    }),
  );
  const backwardSteps = (order: DateOrder) => {
    let previous = 0;
    let steps = 0;
    for (const { date } of entries) {
      const [year, month, day] = ymd(date, order);
      const time = Date.UTC(year, month - 1, day);
      if (time < previous) steps += 1;
      previous = time;
    }
    return steps;
  };
  const ranked = possible
    .map((order) => ({ order, steps: backwardSteps(order) }))
    .sort((a, b) => a.steps - b.steps);
  const [best, second] = ranked;
  if (!best || (second && second.steps === best.steps)) {
    throw new AmbiguousDatesError();
  }
  return best.order;
}

/** Turns wall-clock time in a zone into UTC, daylight saving included. */
function zoneConverter(timeZone: string): (wallClock: number) => number {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  const offsetAt = (utc: number) => {
    const p = Object.fromEntries(
      format.formatToParts(utc).map(({ type, value }) => [type, Number(value)]),
    );
    const wall = Date.UTC(
      p.year ?? 0,
      (p.month ?? 1) - 1,
      p.day,
      p.hour,
      p.minute,
      p.second,
    );
    return wall - utc;
  };
  return (wallClock) => {
    const guess = wallClock - offsetAt(wallClock);
    return wallClock - offsetAt(guess);
  };
}

type Content = Omit<ChatMessage, 'id' | 'sentAt'>;

const DELETED = /^(?:This message was deleted|You deleted this message)\b/i;
const SYSTEM =
  /end-to-end encrypted|\b(?:added|removed|created|left|joined|changed|turned|pinned|deleted this group)\b/i;
const EDITED = /\s*\u200e?<This message was edited>\s*$/i;
const OMITTED =
  /^(.*?)\s*\u200e?<?(image|video|audio|sticker|GIF|document|Contact card|Media) omitted>?$/i;
const ATTACHED =
  /^\u200e?(?:<attached: ([^>\n]+)>|(\S[^\n]*?) \(file attached\))(?:\n([\s\S]*))?$/;

/** Returns null for a message that was deleted for everyone. */
function readRest(rest: string): Content | null {
  const split = /^([^:\n]{1,100}): ([\s\S]*)$/.exec(rest);
  if (!split) return system(rest);
  const [, rawName = '', raw = ''] = split;
  // iOS files group notices under the group's name, behind an invisible mark.
  const marked = raw.startsWith('\u200e');
  const text = raw.replace(EDITED, '').trimEnd();
  const make = (
    kind: Kind,
    body?: string | null,
    mediaName?: string | null,
  ): Content => ({
    authorName: maskPhone(clean(rawName).replace(/^~\s*/, '')),
    kind,
    body: clean(body ?? '') || null,
    mediaName: clean(mediaName ?? '') || null,
    edited: EDITED.test(raw),
  });

  if (DELETED.test(clean(text))) return null;
  const attached = ATTACHED.exec(text);
  if (attached) {
    const name = clean(attached[1] ?? attached[2] ?? '');
    return make(kindOfFile(name), attached[3], name);
  }
  const omitted = OMITTED.exec(text);
  if (omitted) {
    const kind = OMITTED_KINDS[(omitted[2] ?? '').toLowerCase()] ?? 'media';
    return kind === 'document'
      ? make(kind, null, omitted[1])
      : make(kind, omitted[1]);
  }
  if (marked && SYSTEM.test(text)) return system(text);
  return make('text', text);
}

const OMITTED_KINDS: Record<string, Kind> = {
  image: 'image',
  video: 'video',
  gif: 'video',
  audio: 'audio',
  sticker: 'sticker',
  document: 'document',
  'contact card': 'contact',
};

const system = (text: string): Content => ({
  authorName: null,
  kind: 'system',
  body: clean(text),
  mediaName: null,
  edited: false,
});

/** Drops the invisible direction marks WhatsApp adds, also around mentions. */
const clean = (text: string) =>
  text.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();

function kindOfFile(name: string): Kind {
  const extension = name.split('.').at(-1)?.toLowerCase() ?? '';
  if (extension === 'webp') return 'sticker';
  if (/^(jpe?g|png|heic|gif)$/.test(extension)) return 'image';
  if (/^(mp4|mov|3gp|webm)$/.test(extension)) return 'video';
  if (/^(opus|m4a|mp3|ogg|aac|wav)$/.test(extension)) return 'audio';
  if (extension === 'vcf') return 'contact';
  return 'document';
}
