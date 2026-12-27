import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  sign,
  type IngestPayload,
} from '../site/contract.ts';
import type { SiteConfig } from './config.ts';

export class SiteError extends Error {
  /** True when resending the same payload can never succeed. */
  readonly permanent: boolean;
  constructor(message: string, permanent: boolean) {
    super(message);
    this.permanent = permanent;
  }
}

export async function postToSite(
  config: SiteConfig,
  payload: IngestPayload,
): Promise<void> {
  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const response = await fetch(`${config.siteUrl}/api/ingest`, {
    method: 'POST',
    // A redirect means the sign-in gate caught us; following it would turn the
    // failure into a cheerful 200 from a login page.
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
    headers: {
      'content-type': 'application/json',
      [TIMESTAMP_HEADER]: timestamp,
      [SIGNATURE_HEADER]: await sign(config.ingestSecret, timestamp, body),
      ...(config.bypassToken && {
        'OAI-Sites-Authorization': `Bearer ${config.bypassToken}`,
      }),
    },
    body,
  });
  const text = await response.text();
  let result: { ok?: boolean; error?: string } | null = null;
  try {
    result = JSON.parse(text);
  } catch {
    // Not our handler: a login page, a proxy error or an unknown route.
  }
  if (response.ok && result?.ok === true) return;

  const ours = typeof result?.error === 'string';
  const hint = ours
    ? result?.error
    : 'not answered by /api/ingest; check SITE_URL and SITES_BYPASS_TOKEN';
  throw new SiteError(
    `Site replied ${response.status} (${hint})`,
    ours && (response.status === 400 || response.status === 413),
  );
}
