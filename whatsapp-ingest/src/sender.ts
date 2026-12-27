import type { Logger } from 'pino';
import type { IngestPayload } from '../site/contract.ts';
import type { Outbox } from './outbox.ts';
import { SiteError } from './site-client.ts';

const HEARTBEAT_MS = 10 * 60_000;
const MAX_BACKOFF_MS = 5 * 60_000;

type Options = {
  chatId: string;
  outbox: Outbox;
  post: (payload: IngestPayload) => Promise<void>;
  log: Pick<Logger, 'info' | 'warn' | 'error'>;
};

/** Moves events from the outbox to the Site, one batch at a time. */
export class Sender {
  readonly #options: Options;
  #connected = false;
  #statusDue = true;
  #failures = 0;
  #timer: NodeJS.Timeout | undefined;
  #running: Promise<void> | null = null;
  #stopped = false;

  constructor(options: Options) {
    this.#options = options;
  }

  setConnected(connected: boolean): void {
    if (connected !== this.#connected) this.#statusDue = true;
    this.#connected = connected;
    this.wake();
  }

  /** Call after adding to the outbox. Waits out the backoff after a failure. */
  wake(): void {
    if (this.#failures === 0) this.#schedule(500);
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    clearTimeout(this.#timer);
    await this.#running;
  }

  #schedule(delay: number): void {
    if (this.#stopped || this.#running) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#running = this.#run().finally(() => {
        this.#running = null;
        this.#schedule(this.#nextDelay());
      });
    }, delay);
  }

  #nextDelay(): number {
    if (this.#failures > 0) {
      return Math.min(1000 * 2 ** this.#failures, MAX_BACKOFF_MS);
    }
    if (this.#statusDue || this.#options.outbox.pending() > 0) return 500;
    this.#statusDue = true;
    return HEARTBEAT_MS;
  }

  async #run(): Promise<void> {
    try {
      await this.flush();
      this.#failures = 0;
    } catch (error) {
      this.#failures += 1;
      this.#options.log.error(
        { pending: this.#options.outbox.pending(), failures: this.#failures },
        `Could not reach the Site, will retry: ${describe(error)}`,
      );
    }
  }

  /** Sends everything that is waiting. Throws if the Site cannot take it now. */
  async flush(): Promise<void> {
    const { outbox, chatId, post, log } = this.#options;
    for (;;) {
      const { seqs, events } = outbox.peek();
      if (events.length === 0 && !this.#statusDue) return;
      const status = { connected: this.#connected };
      try {
        await post({ chatId, events, status });
        outbox.remove(seqs);
        if (events.length > 0) log.info({ sent: events.length }, 'Synced');
      } catch (error) {
        if (!(error instanceof SiteError) || !error.permanent || !seqs.length) {
          throw error;
        }
        await this.#sendOneByOne(seqs, events);
      }
      if (status.connected === this.#connected) this.#statusDue = false;
      if (this.#stopped) return;
    }
  }

  async #sendOneByOne(
    seqs: number[],
    events: IngestPayload['events'],
  ): Promise<void> {
    const { outbox, chatId, post, log } = this.#options;
    for (const [i, event] of events.entries()) {
      const seq = seqs[i];
      if (seq === undefined) continue;
      try {
        await post({ chatId, events: [event] });
        outbox.remove([seq]);
      } catch (error) {
        if (!(error instanceof SiteError) || !error.permanent) throw error;
        outbox.reject(seq, error.message);
        log.warn({ seq }, `The Site refused an event: ${error.message}`);
      }
    }
  }
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error
    ? `${error.message}: ${error.cause.message}`
    : error.message;
}
